import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '@/components/motion';
import { FileTextIcon, LoaderCircleIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  draftFromGuideline,
  guidelineProvider,
  isImageGuideline,
  kitErrorCode,
  type GuidelineProvider,
  type KitBody,
} from './kit-api';

type Draft = Partial<KitBody>;
const DRAFT_SECTIONS = [
  'basics',
  'identity',
  'motion',
  'voice_tone',
  'audience',
  'products',
  'formats',
  'captions',
  'legal',
] as const;
type DraftSection = (typeof DRAFT_SECTIONS)[number];

const KNOWN_ERRORS = new Set([
  'disabled',
  'no_provider',
  'unconfigured',
  'provider_changed',
  'provider_failed',
  'bad_reply',
  'unreadable',
  'empty',
  'file_type',
  'too_large',
]);

/** Non-empty values of a drafted object, so applying never blanks what the user typed. */
function filled<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v !== null)),
  ) as Partial<T>;
}

/** Merge the chosen draft sections into the Kit: lists are appended, fields filled. */
export function applyDraft(kit: KitBody, draft: Draft, chosen: ReadonlySet<DraftSection>): KitBody {
  const next = structuredClone(kit);
  if (chosen.has('basics')) {
    if (draft.name) next.name = draft.name;
    if (draft.description) next.description = draft.description;
  }
  if (chosen.has('identity') && draft.identity) {
    const { logos = [], palette = [], fonts = [], ...rest } = draft.identity;
    next.identity = {
      ...next.identity,
      ...filled(rest),
      logos: [...next.identity.logos, ...logos],
      palette: [...next.identity.palette, ...palette],
      fonts: [...next.identity.fonts, ...fonts],
    };
  }
  for (const key of ['motion', 'voice_tone', 'captions', 'legal'] as const) {
    const value = draft[key];
    if (chosen.has(key) && value) (next as unknown as Record<string, unknown>)[key] = { ...next[key], ...filled(value) };
  }
  for (const key of ['audience', 'products', 'formats'] as const) {
    const value = draft[key];
    if (chosen.has(key) && value) (next as unknown as Record<string, unknown>)[key] = [...next[key], ...value];
  }
  return next;
}

function present(draft: Draft): DraftSection[] {
  return DRAFT_SECTIONS.filter((s) => (s === 'basics' ? draft.name || draft.description : draft[s]));
}

/**
 * Brand guideline → draft. A text or PDF guideline goes to the LLM provider
 * from Settings, named here before anything is sent; an image is read on this
 * machine. The draft is shown section by section and only the sections the
 * user keeps are merged into the (still unsaved) Kit.
 */
export function GuidelineImport({ kit, onApply }: { kit: KitBody; onApply: (kit: KitBody) => void }) {
  const { t, i18n } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [provider, setProvider] = useState<GuidelineProvider | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [chosen, setChosen] = useState<Set<DraftSection>>(new Set());

  const pick = async (next: File) => {
    setFile(next);
    setDraft(null);
    setError(null);
    setProvider(null);
    if (!isImageGuideline(next.name)) {
      try {
        setProvider(await guidelineProvider());
      } catch {
        setError(t('channelKit.guideline_error_generic'));
      }
    }
  };

  const read = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const result = await draftFromGuideline(file, provider?.provider_id ?? '', i18n.language || 'en');
      const sections = present(result.draft);
      if (!sections.length) setError(t('channelKit.guideline_nothing'));
      setDraft(result.draft);
      setChosen(new Set(sections));
    } catch (err) {
      const code = kitErrorCode(err);
      setError(t(KNOWN_ERRORS.has(code) ? `channelKit.guideline_error_${code}` : 'channelKit.guideline_error_generic'));
      if (['disabled', 'no_provider', 'unconfigured', 'provider_changed'].includes(code))
        setProvider(await guidelineProvider().catch(() => null));
    } finally {
      setBusy(false);
    }
  };

  const image = file ? isImageGuideline(file.name) : false;
  const canRead = file && (image || provider?.ready) && !busy;

  return (
    <div className="flex flex-col gap-3 rounded-(--card-radius) border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <FileTextIcon className="size-4 text-muted-foreground" />
        <span className="text-sm font-semibold">{t('channelKit.guideline_title')}</span>
        <span className="text-xs text-muted-foreground">{t('channelKit.guideline_hint')}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          hidden
          accept=".pdf,.md,.markdown,.txt,.png,.jpg,.jpeg,.webp"
          onChange={(event) => {
            const next = event.target.files?.[0];
            event.target.value = '';
            if (next) void pick(next);
          }}
        />
        <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
          {t('channelKit.guideline_choose')}
        </Button>
        {file && <span className="truncate text-sm">{file.name}</span>}
      </div>
      <Reveal>
        {file && (
          <p className="text-xs text-muted-foreground" role="status">
            {image
              ? t('channelKit.guideline_local')
              : provider === null
                ? t('channelKit.guideline_checking')
                : provider.ready
                  ? t(provider.local ? 'channelKit.guideline_send_local' : 'channelKit.guideline_send_remote', {
                      name: provider.display_name ?? provider.provider_id ?? '',
                    })
                  : t(`channelKit.guideline_error_${provider.reason ?? 'disabled'}`)}
          </p>
        )}
      </Reveal>
      <Reveal>
        {file && (
          <Button type="button" size="sm" className="self-start" disabled={!canRead} onClick={() => void read()}>
            {busy && <LoaderCircleIcon className="animate-spin" />}
            {busy ? t('channelKit.guideline_reading') : t('channelKit.guideline_read')}
          </Button>
        )}
      </Reveal>
      <Reveal>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </Reveal>
      <Reveal>
        {draft && present(draft).length > 0 && (
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">{t('channelKit.guideline_review')}</p>
            {present(draft).map((section) => (
              <label key={section} className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={chosen.has(section)}
                  onCheckedChange={(on) => {
                    const next = new Set(chosen);
                    if (on) next.add(section);
                    else next.delete(section);
                    setChosen(next);
                  }}
                />
                <span>
                  <span className="font-medium">
                    {section === 'basics' ? t('channelKit.name') : t(`channelKit.section_${section}`)}
                  </span>
                  <span className="ml-2 line-clamp-2 text-xs break-all text-muted-foreground">
                    {summarize(section === 'basics' ? { name: draft.name, description: draft.description } : draft[section])}
                  </span>
                </span>
              </label>
            ))}
            <Button
              type="button"
              size="sm"
              className="self-start"
              disabled={chosen.size === 0}
              onClick={() => {
                onApply(applyDraft(kit, draft, chosen));
                setDraft(null);
                setFile(null);
              }}
            >
              {t('channelKit.guideline_apply')}
            </Button>
          </div>
        )}
      </Reveal>
    </div>
  );
}

function summarize(value: unknown): string {
  const parts: string[] = [];
  const walk = (v: unknown) => {
    if (parts.length > 12) return;
    if (typeof v === 'string' && v) parts.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object')
      Object.entries(v).forEach(([k, x]) => k !== 'id' && walk(x));
  };
  walk(value);
  return parts.join(' · ');
}
