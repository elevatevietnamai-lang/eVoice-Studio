import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { LoaderCircleIcon, RefreshCwIcon, SettingsIcon, SparklesIcon } from 'lucide-react';
import { ApiError, apiJson } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { HelpHint } from '@/components/help-hint';
import { Reveal } from '@/components/motion';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { SimpleSelect } from '@/components/simple-select';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDubSession } from '../dub/dub-session';
import type { DubProject } from '../projects/project-format';

/** Mirrors backend/services/music_prompt_writer.py. */
export const MAX_LINES = 4000;
const MAX_NOTES = 1000;

export interface PromptLine {
  start: number;
  end: number;
  text: string;
  speaker_id?: string;
  direction?: string;
}

interface WriterProvider {
  ready: boolean;
  reason: 'disabled' | 'no_provider' | 'unconfigured' | null;
  provider_id: string | null;
  display_name: string | null;
  local: boolean | null;
}

/** What `POST /music/prompt-writer` returns. */
export interface AiPromptResult {
  suggestion: {
    caption: string;
    lyrics: string;
    bpm: number | null;
    key_scale: string;
    time_signature: string;
    duration: number;
    vocal_language: string;
    instrumental: boolean;
  };
  rationale: string;
  duration_clamped: boolean;
  analysis: { duration: number; lines: number; speakers: number; words_per_minute: number };
}

/** The values AI Prompt puts into the form, after the user's edits. */
export interface AiPromptDraft {
  prompt: string;
  lyrics: string;
  instrumental: boolean;
  bpm: string;
  keyScale: string;
  timeSignature: string;
  duration: number;
  vocalLanguage: string;
}

interface Source {
  title: string;
  duration: number | null;
  lines: PromptLine[];
}

const KNOWN_ERRORS = new Set(['provider_changed', 'provider_failed', 'bad_reply', 'no_transcript', 'too_long']);
const NOT_READY = new Set(['disabled', 'no_provider', 'unconfigured']);
const CURRENT = 'current';

const errorCode = (error: unknown) => {
  const detail = error instanceof ApiError ? error.detail : '';
  return detail.startsWith('prompt_writer:') ? detail.slice('prompt_writer:'.length) : '';
};

const num = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : NaN;
};

/** Timed transcript lines from dub segments (live or saved), skipping ones without text or timing. */
export function promptLines(segments: unknown): PromptLine[] {
  if (!Array.isArray(segments)) return [];
  const lines: PromptLine[] = [];
  for (const raw of segments) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const text = typeof row.text === 'string' && row.text.trim() ? row.text : row.text_original;
    const start = num(row.start);
    const end = num(row.end);
    if (typeof text !== 'string' || !text.trim() || !(end > start) || start < 0) continue;
    const cue = typeof row.direction === 'string' && row.direction ? row.direction : row.instruct;
    lines.push({
      start,
      end,
      text: text.slice(0, 4000),
      speaker_id: typeof row.speaker_id === 'string' ? row.speaker_id.slice(0, 128) : '',
      direction: typeof cue === 'string' ? cue.slice(0, 500) : '',
    });
    if (lines.length >= MAX_LINES) break;
  }
  return lines;
}

/** Saved projects keep segments as `dubSegments`; older snapshots as `segments`. */
export function projectLines(project: DubProject): PromptLine[] {
  const state = project.state ?? {};
  return promptLines('dubSegments' in state ? state.dubSegments : state.segments);
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function openLlmSettings() {
  // Imported on demand: the router imports this page.
  void import('@/router').then(({ router }) =>
    router.navigate({ to: '/settings/models/$family', params: { family: 'llm' } }),
  );
}

/**
 * "AI Prompt": drafts the music prompt from the transcript of the current dub or
 * a saved dub project. Opening it sends nothing: the dialog first shows which
 * LLM provider (from Settings → LLM Providers) would get the transcript and
 * whether it runs on this computer; only "Write prompt" sends. The answer comes
 * back as editable fields and reaches the form only through "Use in form".
 */
export function MusicAiPrompt({
  disabled,
  instrumental,
  describeKey,
  describeMeter,
  onApply,
}: {
  disabled: boolean;
  instrumental: boolean;
  describeKey: (value: string) => string;
  describeMeter: (value: string) => string;
  onApply: (draft: AiPromptDraft) => void;
}) {
  const { t, i18n } = useTranslation();
  const dub = useDubSession();
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<WriterProvider | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [notes, setNotes] = useState('');
  const [vocals, setVocals] = useState(!instrumental);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiPromptResult | null>(null);
  const [caption, setCaption] = useState('');
  const [bpm, setBpm] = useState('');
  const [lyrics, setLyrics] = useState('');

  const currentLines = useMemo(() => promptLines(dub.segments), [dub.segments]);
  const projects = useQuery({
    queryKey: ['music-ai-prompt', 'projects'],
    queryFn: ({ signal }) => apiJson<DubProject[]>('/projects', { signal }),
    enabled: open,
  });
  const projectId = sourceId && sourceId !== CURRENT ? sourceId : '';
  const project = useQuery({
    queryKey: ['music-ai-prompt', 'project', projectId],
    queryFn: ({ signal }) =>
      apiJson<DubProject>(`/projects/${encodeURIComponent(projectId)}`, { signal }),
    enabled: open && Boolean(projectId),
  });

  const sources = [
    ...(currentLines.length ? [{ value: CURRENT, label: t('musicStudio.ai_prompt_current_dub') }] : []),
    ...(projects.data ?? []).map((item) => ({ value: item.id, label: item.name || item.id })),
  ];

  const source: Source | null =
    sourceId === CURRENT
      ? { title: dub.filename || '', duration: dub.duration ?? null, lines: currentLines }
      : project.data
        ? {
            title: project.data.name || '',
            duration: project.data.duration ?? null,
            lines: projectLines(project.data),
          }
        : null;
  const length = source
    ? Math.max(source.duration ?? 0, ...source.lines.map((line) => line.end), 0)
    : 0;

  const refresh = async () => {
    setProvider(null);
    setCheckFailed(false);
    try {
      setProvider(await apiJson<WriterProvider>('/music/prompt-writer'));
    } catch {
      setCheckFailed(true);
    }
  };

  useEffect(() => {
    if (!open) return;
    setVocals(!instrumental);
    setResult(null);
    setError(null);
    void refresh();
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    // Pick the first source once the list is known.
    if (open && !sourceId && sources.length) setSourceId(sources[0].value);
  }, [open, sourceId, sources]);

  const write = async () => {
    if (!provider?.ready || !provider.provider_id || !source?.lines.length) return;
    setWriting(true);
    setError(null);
    try {
      const answer = await apiJson<AiPromptResult>('/music/prompt-writer', {
        method: 'POST',
        body: JSON.stringify({
          segments: source.lines,
          duration: source.duration,
          title: source.title.slice(0, 500),
          notes: notes.trim(),
          instrumental: !vocals,
          provider_id: provider.provider_id,
          language: i18n.resolvedLanguage ?? i18n.language ?? 'en',
        }),
      });
      setResult(answer);
      setCaption(answer.suggestion.caption);
      setBpm(answer.suggestion.bpm ? String(answer.suggestion.bpm) : '');
      setLyrics(answer.suggestion.lyrics);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) void refresh();
      const code = errorCode(failure);
      if (!NOT_READY.has(code))
        setError(KNOWN_ERRORS.has(code) ? `musicStudio.ai_prompt_error_${code}` : 'musicStudio.ai_prompt_error_generic');
    } finally {
      setWriting(false);
    }
  };

  const apply = () => {
    if (!result) return;
    const s = result.suggestion;
    onApply({
      prompt: caption.trim() || s.caption,
      lyrics: s.instrumental ? '' : lyrics,
      instrumental: s.instrumental,
      bpm: bpm.replace(/\D/g, '').slice(0, 3),
      keyScale: s.key_scale,
      timeSignature: s.time_signature,
      duration: s.duration,
      vocalLanguage: s.vocal_language,
    });
    setOpen(false);
  };

  const destination = provider?.display_name
    ? t(provider.local ? 'musicStudio.ai_prompt_sends_local' : 'musicStudio.ai_prompt_sends_remote', {
        provider: provider.display_name,
      })
    : null;
  const notReady = provider && !provider.ready;

  return (
    <>
      <span className="inline-flex items-center gap-0.5">
        <Button size="xs" variant="ghost" disabled={disabled} onClick={() => setOpen(true)}>
          <SparklesIcon />
          {t('musicStudio.ai_prompt')}
        </Button>
        <HelpHint label={t('musicStudio.ai_prompt')}>{t('musicStudio.ai_prompt_help')}</HelpHint>
      </span>
      <Dialog open={open} onOpenChange={(next) => !writing && setOpen(next)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t('musicStudio.ai_prompt_title')}</DialogTitle>
            <DialogDescription>{t('musicStudio.ai_prompt_intro')}</DialogDescription>
          </DialogHeader>

          {!provider && !checkFailed && (
            <p role="status" className="flex items-center gap-1 text-sm text-muted-foreground">
              <LoaderCircleIcon className="size-3.5 animate-spin" />
              {t('musicStudio.ai_prompt_checking')}
            </p>
          )}
          <Reveal>
            {checkFailed && (
              <p role="alert" className="text-sm text-destructive">
                {t('musicStudio.ai_prompt_error_generic')}
              </p>
            )}
          </Reveal>
          {notReady && (
            <div role="note" className="space-y-2 rounded-(--control-radius) bg-muted/40 p-3 text-sm">
              <p>
                {t(`musicStudio.ai_prompt_not_ready_${provider.reason ?? 'no_provider'}`, {
                  provider: provider.display_name ?? '',
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={openLlmSettings}>
                  <SettingsIcon />
                  {t('musicStudio.ai_prompt_open_settings')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void refresh()}>
                  <RefreshCwIcon />
                  {t('musicStudio.ai_prompt_recheck')}
                </Button>
              </div>
            </div>
          )}

          {provider?.ready && !result && (
            <div className="space-y-3 text-sm">
              {sources.length === 0 && !projects.isLoading ? (
                <p role="note" className="text-muted-foreground">
                  {t('musicStudio.ai_prompt_no_source')}
                </p>
              ) : (
                <label className="flex flex-col gap-1.5 font-medium">
                  {t('musicStudio.ai_prompt_source')}
                  <SimpleSelect
                    label={t('musicStudio.ai_prompt_source')}
                    value={sourceId}
                    items={sources}
                    disabled={writing}
                    onValueChange={setSourceId}
                    className="w-full"
                  />
                </label>
              )}
              {source && (
                <p className="text-muted-foreground" data-testid="ai-prompt-summary">
                  {source.lines.length
                    ? t('musicStudio.ai_prompt_summary', {
                        lines: source.lines.length,
                        length: clock(length),
                      })
                    : t('musicStudio.ai_prompt_no_transcript')}
                </p>
              )}
              <Textarea
                aria-label={t('musicStudio.ai_prompt_notes')}
                placeholder={t('musicStudio.ai_prompt_notes_placeholder')}
                maxLength={MAX_NOTES}
                rows={2}
                value={notes}
                disabled={writing}
                onChange={(event) => setNotes(event.target.value)}
              />
              <label className="flex items-center justify-between gap-2 font-medium">
                {t('musicStudio.ai_prompt_vocals')}
                <Switch checked={vocals} disabled={writing} onCheckedChange={setVocals} />
              </label>
              <p className="text-xs" data-testid="ai-prompt-destination">
                {destination} {t('musicStudio.ai_prompt_what_is_sent')}
              </p>
            </div>
          )}

          <Reveal>
            {result && (
              <div className="max-h-[60vh] space-y-3 overflow-y-auto text-sm">
                <Reveal>
                  {result.rationale && <p className="text-muted-foreground">{result.rationale}</p>}
                </Reveal>
                <label className="flex flex-col gap-1.5 font-medium">
                  {t('musicStudio.prompt')}
                  <Textarea
                    value={caption}
                    maxLength={1000}
                    rows={3}
                    onChange={(event) => setCaption(event.target.value)}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label className="flex flex-col gap-1.5 font-medium">
                    {t('musicStudio.bpm')}
                    <Input
                      inputMode="numeric"
                      value={bpm}
                      placeholder={t('musicStudio.auto')}
                      onChange={(event) => setBpm(event.target.value.replace(/\D/g, '').slice(0, 3))}
                    />
                  </label>
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium">{t('musicStudio.key')}</span>
                    <span>{describeKey(result.suggestion.key_scale) || t('musicStudio.auto')}</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium">{t('musicStudio.time_signature')}</span>
                    <span>
                      {describeMeter(result.suggestion.time_signature) || t('musicStudio.auto')}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium">{t('musicStudio.duration')}</span>
                    <span>{t('musicStudio.duration_value', { seconds: result.suggestion.duration })}</span>
                  </div>
                </div>
                <Reveal>
                  {result.duration_clamped && (
                    <p role="note" className="text-xs text-muted-foreground">
                      {t('musicStudio.ai_prompt_clamped', { seconds: result.suggestion.duration })}
                    </p>
                  )}
                </Reveal>
                <Reveal>
                  {!result.suggestion.instrumental && (
                    <label className="flex flex-col gap-1.5 font-medium">
                      {t('musicStudio.lyrics')}
                      <Textarea
                        value={lyrics}
                        maxLength={8000}
                        rows={6}
                        onChange={(event) => setLyrics(event.target.value)}
                      />
                    </label>
                  )}
                </Reveal>
                <p className="text-xs text-muted-foreground">{t('musicStudio.ai_prompt_review_note')}</p>
              </div>
            )}
          </Reveal>

          <Reveal>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {t(error)}
              </p>
            )}
          </Reveal>

          <DialogFooter>
            {result ? (
              <>
                <Button variant="outline" onClick={() => setResult(null)}>
                  {t('musicStudio.ai_prompt_back')}
                </Button>
                <Button disabled={!caption.trim()} onClick={apply}>
                  {t('musicStudio.ai_prompt_apply')}
                </Button>
              </>
            ) : (
              <>
                <DialogClose render={<Button variant="outline" />} disabled={writing}>
                  {t('common.cancel')}
                </DialogClose>
                {provider?.ready && (
                  <Button disabled={writing || !source?.lines.length} onClick={() => void write()}>
                    {writing ? <LoaderCircleIcon className="animate-spin" /> : <SparklesIcon />}
                    {writing ? t('musicStudio.ai_prompt_writing') : t('musicStudio.ai_prompt_write')}
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
