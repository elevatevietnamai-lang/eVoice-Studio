import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en.json';
import {
  MODEL_LICENCE_REQUIRED_EVENT,
  modelLicenceRequirements,
  type ModelLicenceRequirement,
} from './model-license-contract';

const mock = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('@/lib/api/client', () => {
  class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly detail: string,
      readonly payload: unknown = null,
    ) {
      super(detail);
    }
  }
  return { apiJson: mock.api, ApiError };
});
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const value = key.split('.').reduce((acc: any, part) => acc?.[part], en);
      if (typeof value !== 'string') return (options?.defaultValue as string) ?? key;
      return value.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options?.[name] ?? ''));
    },
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/components/external-link', () => ({
  ExternalLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
import { ApiError } from '@/lib/api/client';
import {
  LICENCE_ACTIONS_CLASS,
  LicenceAcceptanceFooter,
  ModelLicenceGate,
  modelRepoName,
  useModelDisplayName,
  type AcceptableModel,
} from './model-licence-acceptance';

const gated: ModelLicenceRequirement = {
  repo_id: 'test/noncommercial',
  license: 'CC-BY-NC-4.0',
  category: 'noncommercial',
  fingerprint: `v1:${'a'.repeat(64)}`,
};

let host: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? '';
const button = (name: string) =>
  Array.from(document.querySelectorAll('button')).find((item) => item.textContent === name);
async function render(node: React.ReactNode) {
  const client = new QueryClient();
  await act(async () =>
    root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>),
  );
}

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mock.api.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('model licence acceptance', () => {
  it('parses only well-formed model_licence_required errors', () => {
    expect(
      modelLicenceRequirements({ detail: { code: 'model_licence_required', models: [gated] } }),
    ).toEqual([gated]);
    expect(modelLicenceRequirements({ detail: { code: 'other', models: [gated] } })).toBeNull();
    expect(
      modelLicenceRequirements({ detail: { code: 'model_licence_required', models: [{}] } }),
    ).toBeNull();
    expect(modelLicenceRequirements('nope')).toBeNull();
  });

  const pending = (repo: string, label = repo, category?: string): AcceptableModel => ({
    repo_id: repo,
    label,
    fingerprint: `v2:${repo.length.toString(16).padStart(64, '0')}`,
    required: true,
    accepted: false,
    category,
  });
  const boxes = () => Array.from(document.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];

  it('states VoiceStudio is not the licensor and needs a ticked box per model', async () => {
    await render(
      <LicenceAcceptanceFooter
        models={[pending('a/one', 'One', 'commercial'), pending('b/two', 'Two', 'noncommercial')]}
        onClose={() => {}}
      />,
    );
    expect(text()).toContain(en.modelLicense.acceptNotice);
    expect(document.querySelector('[data-licence-acceptance]')).not.toBeNull();
    expect(document.querySelectorAll('[data-license-category]')).toHaveLength(2);
    expect(
      Array.from(document.querySelectorAll('[data-license-category]')).map((element) =>
        element.getAttribute('data-license-category'),
      ),
    ).toEqual(['commercial', 'noncommercial']);
    expect(
      Array.from(document.querySelectorAll('[data-model-label]')).map((element) =>
        element.getAttribute('data-model-label'),
      ),
    ).toEqual(['One', 'Two']);
    expect(boxes().map((box) => box.closest('label')?.textContent)).toEqual([
      en.modelLicense.acceptCheckbox.replace('{{model}}', 'One'),
      en.modelLicense.acceptCheckbox.replace('{{model}}', 'Two'),
    ]);
    const acceptAll = button(en.modelLicense.acceptAll.replace('{{count}}', '2'))!;
    expect(acceptAll.disabled).toBe(true);
    await act(async () => boxes()[0].click());
    expect(acceptAll.disabled).toBe(true); // one box is not enough
    await act(async () => boxes()[1].click());
    expect(acceptAll.disabled).toBe(false);
  });

  it.each([['MacIntel'], ['Win32'], ['Linux x86_64']])(
    'draws the same action row on %s: one primary, nothing stretched, no withdrawals',
    async (nav) => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue(nav);
      await render(
        <LicenceAcceptanceFooter
          models={[pending('a/one', 'One'), { ...pending('b/two', 'Two'), accepted: true }]}
          onClose={() => {}}
        />,
      );
      const row = document.querySelector('[data-licence-actions]')!;
      expect(row.className).toBe(LICENCE_ACTIONS_CLASS);
      expect(row.className).not.toMatch(/flex-1|flex-row-reverse|bg-muted/);
      const labels = Array.from(row.querySelectorAll('button')).map((b) => b.textContent);
      expect(labels).toEqual([en.common.close, en.modelLicense.accept]);
      vi.restoreAllMocks();
    },
  );

  it('makes Close the primary action once nothing is pending', async () => {
    await render(
      <LicenceAcceptanceFooter models={[{ ...pending('a/one', 'One'), accepted: true }]} onClose={() => {}} />,
    );
    const row = document.querySelector('[data-licence-actions]')!;
    const buttons = Array.from(row.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent)).toEqual([en.common.close]);
    expect(buttons[0].className).toContain('bg-primary');
  });

  it('records each model separately with the fingerprint it showed', async () => {
    const onAccepted = vi.fn();
    mock.api.mockResolvedValue({ accepted: true });
    const models = [pending('a/one', 'One'), pending('bb/two', 'Two')];
    await render(<LicenceAcceptanceFooter models={models} onAccepted={onAccepted} onClose={() => {}} />);
    for (const box of boxes()) await act(async () => box.click());
    await act(async () => button(en.modelLicense.acceptAll.replace('{{count}}', '2'))!.click());
    expect(mock.api.mock.calls.map(([path, init]) => [path, JSON.parse(init.body)])).toEqual(
      models.map((m) => ['/models/licenses/accept', { repo_id: m.repo_id, fingerprint: m.fingerprint, accepted: true }]),
    );
    expect(onAccepted).toHaveBeenCalledOnce();
  });

  it('asks to review again when the terms changed', async () => {
    const onAccepted = vi.fn();
    mock.api.mockRejectedValue(new ApiError(409, 'x', { detail: { code: 'terms_changed' } }));
    await render(<LicenceAcceptanceFooter models={[pending('a/one')]} onAccepted={onAccepted} onClose={() => {}} />);
    await act(async () => boxes()[0].click());
    await act(async () => button(en.modelLicense.accept)!.click());
    expect(text()).toContain(en.modelLicense.acceptChanged);
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('withdraws from the accepted model\'s own row, named by display name', async () => {
    mock.api.mockResolvedValue({ accepted: false });
    const onRevoked = vi.fn();
    await render(
      <LicenceAcceptanceFooter
        models={[{ ...pending(gated.repo_id, 'Noncommercial'), accepted: true }]}
        onRevoked={onRevoked}
        onClose={() => {}}
      />,
    );
    expect(boxes()).toHaveLength(0);
    const row = document.querySelector(`[data-accepted-model="${gated.repo_id}"]`)!;
    expect(row.textContent).toContain(en.modelLicense.acceptedBadge);
    const withdraw = row.querySelector('button')!;
    expect(withdraw.textContent).toBe(en.modelLicense.revokeShort);
    expect(withdraw.getAttribute('aria-label')).toBe(
      en.modelLicense.revokeFor.replace('{{model}}', 'Noncommercial'),
    );
    expect(document.querySelector('[data-licence-actions]')!.textContent).toBe(en.common.close);
    await act(async () => withdraw.click());
    expect(mock.api).toHaveBeenCalledWith('/models/licenses/revoke', {
      method: 'POST',
      body: JSON.stringify({ repo_id: gated.repo_id }),
    });
    expect(onRevoked).toHaveBeenCalledOnce();
  });

  it('names models without their publisher, preferring the catalogue label', async () => {
    expect(modelRepoName('k2-fsa/OmniVoice')).toBe('OmniVoice');
    expect(modelRepoName('eustlb/higgs-audio-v2-tokenizer')).toBe('higgs-audio-v2-tokenizer');
    expect(modelRepoName('solo')).toBe('solo');
    const client = new QueryClient();
    const catalogue = vi.fn(async () => ({
      models: [{ repo_id: 'k2-fsa/OmniVoice', label: 'OmniVoice (k2)' }],
    }));
    let names: string[] = [];
    function Catalogue() {
      useQuery({ queryKey: ['model-catalogue'], queryFn: catalogue });
      return null;
    }
    function Names() {
      const name = useModelDisplayName();
      names = ['k2-fsa/OmniVoice', 'a/b'].map(name);
      return null;
    }
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Catalogue />
        </QueryClientProvider>,
      ),
    );
    await vi.waitFor(() => expect(catalogue).toHaveBeenCalledOnce());
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Catalogue />
          <Names />
        </QueryClientProvider>,
      ),
    );
    expect(names).toEqual(['OmniVoice (k2)', 'b']);
    // Reading names must not stop the catalogue's own observer from refetching.
    await act(async () => client.invalidateQueries({ queryKey: ['model-catalogue'] }));
    expect(catalogue).toHaveBeenCalledTimes(2);
    expect(client.getQueryState(['model-catalogue'])?.status).toBe('success');
  });

  it('shows the full licence of every blocked model when another page reports it', async () => {
    const second = { ...gated, repo_id: 'test/tokenizer', license: 'NOASSERTION', category: 'unknown' };
    mock.api.mockImplementation(async (path: string) => {
      const repo = path.replace('/models/licenses/details/', '');
      const model = repo === gated.repo_id ? gated : second;
      return {
        repo_id: repo,
        info: {
          registry_version: 'synthetic',
          registry_digest: 'd'.repeat(64),
          license: model.license,
          credit: `Holder of ${repo}`,
          license_category: model.category,
          review_status: 'unreviewed',
          commercial_inference: 'unknown',
          commercial_outputs: 'unknown',
          component_closure: 'incomplete',
          readiness: 'not_verified',
          blockers: [],
          enforcement: 'disclosure_only',
          evidence_url: `https://example.invalid/${repo}`,
        },
        acceptance: { ...model, required: true, accepted: false, state: 'not_accepted' },
        history: [],
      };
    });
    await render(<ModelLicenceGate />);
    expect(text()).not.toContain(en.modelLicense.requiredTitle);
    await act(async () => {
      window.dispatchEvent(new CustomEvent(MODEL_LICENCE_REQUIRED_EVENT, { detail: [gated, second] }));
    });
    await vi.waitFor(() => expect(text()).toContain('Holder of test/tokenizer'));
    expect(text()).toContain(en.modelLicense.requiredTitle);
    expect(text()).toContain('Holder of test/noncommercial');
    expect(text()).toContain(en.modelLicense.sectionAllows);
    expect(document.querySelector('a[href="https://example.invalid/test/tokenizer"]')).not.toBeNull();
    expect(boxes()).toHaveLength(2);
    expect(Array.from(document.querySelectorAll('summary')).map((el) => el.textContent)).toEqual(
      expect.arrayContaining(['1. noncommercialtest/noncommercial', '2. tokenizertest/tokenizer']),
    );
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('test/'))).toBe(false);
  });

  it('says the licences are accepted once they are, without assuming an action ran', async () => {
    let accepted = false;
    mock.api.mockImplementation(async (path: string) => {
      if (path === '/models/licenses/accept') return { accepted: (accepted = true) };
      if (path === '/models/licenses/revoke') return { accepted: (accepted = false) };
      return {
        repo_id: gated.repo_id,
        info: { license: gated.license, credit: 'Holder', license_category: gated.category },
        acceptance: { ...gated, required: true, accepted, state: accepted ? 'accepted' : 'not_accepted' },
        history: [],
      };
    });
    await render(<ModelLicenceGate />);
    await act(async () => {
      window.dispatchEvent(new CustomEvent(MODEL_LICENCE_REQUIRED_EVENT, { detail: [gated] }));
    });
    await vi.waitFor(() => expect(boxes()).toHaveLength(1));
    expect(text()).toContain(en.modelLicense.gateIntro);
    expect(document.querySelector('[data-licence-state]')?.getAttribute('data-licence-state')).toBe('pending');
    await act(async () => boxes()[0].click());
    await act(async () => button(en.modelLicense.accept)!.click());
    await vi.waitFor(() => expect(text()).toContain(en.modelLicense.acceptedTitle));
    expect(text()).not.toContain(en.modelLicense.requiredTitle);
    expect(text()).toContain(en.modelLicense.retryHint);
    // The subtitle and icon follow the state: no "tick its box" once accepted.
    expect(text()).toContain(en.modelLicense.gateAcceptedIntro);
    expect(text()).not.toContain(en.modelLicense.gateIntro);
    expect(document.querySelector('[data-licence-header] [data-license-category]')).toBeNull();
    // Withdrawing puts the dialog back into the pending state.
    await vi.waitFor(() => expect(button(en.modelLicense.revokeShort)).toBeDefined());
    await act(async () => button(en.modelLicense.revokeShort)!.click());
    await vi.waitFor(() => expect(text()).toContain(en.modelLicense.requiredTitle));
    expect(text()).toContain(en.modelLicense.gateIntro);
    await vi.waitFor(() => expect(boxes()).toHaveLength(1));
  });

  it('opens already accepted when every model is, without a stale request title', async () => {
    mock.api.mockImplementation(async () => ({
      repo_id: gated.repo_id,
      info: { license: gated.license, credit: 'Holder', license_category: gated.category },
      acceptance: { ...gated, required: true, accepted: true, state: 'accepted' },
      history: [],
    }));
    await render(<ModelLicenceGate />);
    await act(async () => {
      window.dispatchEvent(new CustomEvent(MODEL_LICENCE_REQUIRED_EVENT, { detail: [gated] }));
    });
    await vi.waitFor(() => expect(text()).toContain(en.modelLicense.acceptedTitle));
    expect(text()).toContain(en.modelLicense.gateAcceptedIntro);
    expect(boxes()).toHaveLength(0);
  });
});
