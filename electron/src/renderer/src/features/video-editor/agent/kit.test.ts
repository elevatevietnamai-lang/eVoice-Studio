import { describe, expect, it, vi } from 'vitest';
import { emptyProject, type EditorMedia, type EditorProject } from '../project';
import { addText, insertMedia } from '../timeline-ops';
import { runTool, type AgentServices, type ToolContext } from './tools';
import { projectDescriptor, type ImagePreview, type ImageSource, type KitProvider } from './kit';

const image: EditorMedia = { id: 'gen.png', kind: 'image', name: 'gen.png', url: '/audio/promo_media/gen.png', duration: null, width: 1024, height: 1536 };

const preview: ImagePreview = {
  source_id: 'codex',
  destination: 'Codex CLI',
  local: false,
  prompt: 'A red sneaker, brand palette #ff3300',
  references: [],
  estimate_seconds: 90,
};

function setup(extra: Partial<AgentServices> = {}) {
  const state = { project: emptyProject() as EditorProject, revision: 0 };
  const kits: KitProvider = {
    list: vi.fn(async () => [{ id: 'k1', name: 'Brand' }]),
    get: vi.fn(async () => ({ id: 'k1', name: 'Brand', identity: { palette: [{ hex: '#ff3300', role: 'primary' }], fonts: [{ family: 'Inter', role: 'body' }] }, audio: { brand_voice_id: 'v9' } })),
    check: vi.fn(async () => ({ ok: false, issues: [{ clip_id: 'x', code: 'missing_cta', severity: 'error' as const }] })),
  };
  const images: ImageSource = { preview: vi.fn(async () => preview), generate: vi.fn(async () => image) };
  const services = {
    kits,
    images,
    confirmImage: vi.fn(async () => true),
    aiMedia: new Set<string>(),
    ...extra,
  } as unknown as AgentServices;
  const ctx: ToolContext = {
    current: () => ({ project: state.project, revision: state.revision }),
    commit: (next) => {
      state.project = next;
      return ++state.revision;
    },
    services,
  };
  return { state, ctx, services, kits, images };
}

describe('kit commands', () => {
  it('reads a kit as brand rules', async () => {
    const { ctx } = setup();
    const outcome = await runTool('kit.get', { kit_id: 'k1' }, ctx);
    expect(outcome.result).toMatchObject({ palette: [{ hex: '#ff3300' }], fonts: [{ family: 'Inter' }], brand_voice_id: 'v9' });
  });

  it('checks the project against the kit', async () => {
    const { ctx, kits, state } = setup();
    state.project = addText(state.project, 0, 'Buy now').project;
    const outcome = await runTool('kit.check', { kit_id: 'k1', platform: 'tiktok' }, ctx);
    expect(outcome.result).toMatchObject({ ok: false, issues: [{ code: 'missing_cta' }] });
    const descriptor = vi.mocked(kits.check).mock.calls[0][1];
    expect(descriptor).toMatchObject({ platform: 'tiktok', aspect: '9:16', clips: [{ kind: 'text', text: 'Buy now', font: 'Inter' }] });
  });

  it('is unavailable without kits in the build', async () => {
    const { ctx } = setup({ kits: undefined });
    expect((await runTool('kit.list', {}, ctx)).error).toMatch(/^unavailable/);
  });
});

describe('image.generate', () => {
  it('asks the user, then places the image with a slow zoom and marks it as AI', async () => {
    const { ctx, services, state } = setup();
    const outcome = await runTool('image.generate', { prompt: 'sneaker', kit_id: 'k1', expected_revision: 0 }, ctx);
    expect(outcome.ok).toBe(true);
    expect(services.confirmImage).toHaveBeenCalledWith(preview);
    const clip = state.project.tracks.main.elements[0];
    expect(clip.type).toBe('image');
    expect(Object.keys(clip.animations ?? {})).toContain('transform.scaleX');
    expect(services.aiMedia!.has('gen.png')).toBe(true);
    expect(projectDescriptor(state.project, { aiMedia: services.aiMedia }).ai_content).toBe(true);
  });

  it('sends nothing when the user says no', async () => {
    const { ctx, images } = setup({ confirmImage: vi.fn(async () => false) } as Partial<AgentServices>);
    const outcome = await runTool('image.generate', { prompt: 'sneaker', expected_revision: 0 }, ctx);
    expect(outcome.error).toMatch(/^declined/);
    expect(images.generate).not.toHaveBeenCalled();
  });

  it('a dry run does not even ask', async () => {
    const { ctx, services, images } = setup();
    await runTool('image.generate', { prompt: 'sneaker', expected_revision: 0, dry_run: true }, ctx);
    expect(images.preview).not.toHaveBeenCalled();
    expect(services.confirmImage).not.toHaveBeenCalled();
  });

  it('without an image source the agent is told to do without', async () => {
    const { ctx } = setup({ images: undefined });
    expect((await runTool('image.generate', { prompt: 'x', expected_revision: 0 }, ctx)).error).toMatch(/^unavailable/);
  });
});

describe('projectDescriptor', () => {
  it('lists clips with times and transitions', () => {
    const video: EditorMedia = { id: 'v.mp4', kind: 'video', name: 'v', url: '', duration: 4, width: 1080, height: 1920, has_audio: true };
    const project = insertMedia(emptyProject(), video, 0).project;
    const descriptor = projectDescriptor(project);
    expect(descriptor).toMatchObject({ aspect: '9:16', duration: 4, ai_content: false, clips: [{ kind: 'video', start: 0, duration: 4 }] });
  });
});
