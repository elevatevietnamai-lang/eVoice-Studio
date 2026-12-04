/**
 * The editor's Agent panel (bottom right): the user asks for an edit in
 * words; the agent plans it, runs the editor's commands one by one (each is
 * listed with its result) and the whole turn is one undo step.
 *
 * Before anything is sent the panel says which LLM provider gets the request,
 * whether it runs on this computer, and what is sent (the request, a summary
 * of the project with clip and file names, and command results). The provider
 * is the one set in Settings → LLM Providers; with none, the panel explains
 * that and the rest of the editor keeps working.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotIcon, CheckIcon, LoaderCircleIcon, SquareIcon, Undo2Icon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, apiJson, describeError } from '@/lib/api/client';
import { cn } from '@/lib/utils';
import { runTurn, type AgentMessage } from './agent/loop';
import type { ToolContext, ToolOutcome } from './agent/tools';
import type { ImagePreview } from './agent/kit';

export interface AgentProvider {
  ready: boolean;
  reason: 'disabled' | 'no_provider' | 'unconfigured' | null;
  provider_id: string | null;
  display_name: string | null;
  local: boolean | null;
  skills: string[];
}

const AUTO = 'auto';
const KNOWN_ERRORS = new Set(['provider_changed', 'provider_failed', 'too_large', 'bad_request']);

type Entry =
  | { kind: 'request'; text: string }
  | { kind: 'message'; text: string }
  | { kind: 'call'; id: string; name: string; outcome?: ToolOutcome }
  | { kind: 'error'; text: string };

export interface AgentTurnHooks {
  /** The project and revision now, and how a write lands (no undo step of its own). */
  context(): ToolContext;
  /** Called before the first write of a turn would record undo, and after the turn. */
  begin(): void;
  end(): void;
  /** True while nothing changed since the last turn ended, so its undo is the newest step. */
  canUndoTurn(): boolean;
  undoTurn(): void;
}

function summarize(outcome: ToolOutcome): string {
  if (!outcome.ok) return outcome.error ?? '';
  if (outcome.dry_run) return 'dry run';
  const change = outcome.change;
  if (!change) return '';
  const parts = [];
  if (change.added.length) parts.push(`+${change.added.length}`);
  if (change.removed.length) parts.push(`−${change.removed.length}`);
  if (change.changed.length) parts.push(`~${change.changed.length}`);
  if (change.length_before !== change.length_after) parts.push(`${change.length_before}s → ${change.length_after}s`);
  return parts.join(' ');
}

export function AgentPanel({
  hooks,
  disabled,
  confirmImage,
}: {
  hooks: AgentTurnHooks;
  disabled: boolean;
  /** Set here: asks the user before an image prompt is sent to the image source. */
  confirmImage: React.MutableRefObject<(preview: ImagePreview) => Promise<boolean>>;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<AgentProvider | null>(null);
  const [checking, setChecking] = useState(false);
  const [request, setRequest] = useState('');
  const [skill, setSkill] = useState(AUTO);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [running, setRunning] = useState(false);
  const [turnDone, setTurnDone] = useState(false);
  const history = useRef<AgentMessage[]>([]);
  const abort = useRef<AbortController | null>(null);
  const log = useRef<HTMLOListElement>(null);
  const [asking, setAsking] = useState<{ preview: ImagePreview; answer: (yes: boolean) => void } | null>(null);
  useEffect(() => {
    confirmImage.current = (preview) =>
      new Promise<boolean>((resolve) => {
        setOpen(true);
        setAsking({
          preview,
          answer: (yes) => {
            setAsking(null);
            resolve(yes);
          },
        });
      });
    return () => {
      confirmImage.current = async () => false;
    };
  }, [confirmImage]);

  const check = async () => {
    setChecking(true);
    try {
      setProvider(await apiJson<AgentProvider>('/editor/agent'));
    } catch {
      setProvider({ ready: false, reason: 'no_provider', provider_id: null, display_name: null, local: null, skills: [] });
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    if (open && !provider) void check();
  }, [open, provider]);
  useEffect(() => {
    log.current?.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
  }, [entries]);

  const run = async () => {
    const text = request.trim();
    if (!text || !provider?.ready || !provider.provider_id || running) return;
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setTurnDone(false);
    setRequest('');
    setEntries((current) => [...current, { kind: 'request', text }]);
    hooks.begin();
    try {
      const result = await runTurn({
        request: text,
        providerId: provider.provider_id,
        language: i18n.language,
        skill: skill === AUTO ? undefined : skill,
        history: history.current,
        ctx: hooks.context(),
        signal: controller.signal,
        onEvent: (event) => {
          if (event.kind === 'message') setEntries((current) => [...current, { kind: 'message', text: event.text }]);
          else if (event.kind === 'call')
            setEntries((current) => [...current, { kind: 'call', id: event.call.id, name: event.call.name.replace(/_/g, '.') }]);
          else
            setEntries((current) =>
              current.map((entry) => (entry.kind === 'call' && entry.id === event.call.id ? { ...entry, name: event.outcome.name, outcome: event.outcome } : entry)),
            );
        },
      });
      history.current = result.messages;
      if (result.truncated) setEntries((current) => [...current, { kind: 'error', text: t('editor.agent_truncated') }]);
    } catch (cause) {
      if (controller.signal.aborted) setEntries((current) => [...current, { kind: 'error', text: t('editor.agent_stopped') }]);
      else {
        const detail = cause instanceof ApiError ? cause.detail : '';
        const code = detail.startsWith('editor_agent:') ? detail.slice('editor_agent:'.length) : '';
        if (['disabled', 'no_provider', 'unconfigured', 'provider_changed'].includes(code)) void check();
        setEntries((current) => [
          ...current,
          { kind: 'error', text: KNOWN_ERRORS.has(code) ? t(`editor.agent_error_${code}`) : t('editor.agent_error_generic', { message: describeError(cause) }) },
        ]);
      }
    } finally {
      hooks.end();
      abort.current = null;
      setRunning(false);
      setTurnDone(true);
    }
  };

  if (!open)
    return (
      <Button
        className="absolute right-4 bottom-4 z-20 shadow-lg"
        size="sm"
        disabled={disabled}
        aria-expanded={false}
        onClick={() => setOpen(true)}
      >
        <BotIcon />
        {t('editor.agent')}
      </Button>
    );

  const sends = provider?.ready
    ? t(provider.local ? 'editor.agent_sends_local' : 'editor.agent_sends_remote', { provider: provider.display_name })
    : null;
  const undoable = turnDone && !running && hooks.canUndoTurn();

  return (
    <section
      aria-label={t('editor.agent')}
      className="absolute right-4 bottom-4 z-20 flex max-h-[min(36rem,calc(100%-2rem))] w-96 max-w-[calc(100%-2rem)] flex-col gap-2 rounded-(--card-radius) border border-border bg-card p-3 text-sm shadow-xl"
    >
      <header className="flex items-center gap-2">
        <BotIcon className="size-4" aria-hidden />
        <h2 className="flex-1 font-medium">{t('editor.agent')}</h2>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t('editor.agent_undo_turn')}
          title={t('editor.agent_undo_turn')}
          disabled={!undoable}
          onClick={() => {
            hooks.undoTurn();
            setTurnDone(false);
            setEntries((current) => [...current, { kind: 'message', text: t('editor.agent_undone') }]);
          }}
        >
          <Undo2Icon />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label={t('editor.agent_close')} onClick={() => setOpen(false)}>
          <XIcon />
        </Button>
      </header>
      {checking && !provider ? (
        <p className="text-xs text-muted-foreground" role="status">
          {t('editor.agent_checking')}
        </p>
      ) : provider && !provider.ready ? (
        <div className="flex flex-col gap-2 text-xs">
          <p>{t(`editor.agent_not_ready_${provider.reason ?? 'no_provider'}`, { provider: provider.display_name ?? '' })}</p>
          <p className="text-muted-foreground">{t('editor.agent_still_works')}</p>
          <Button size="sm" variant="outline" className="self-start" disabled={checking} onClick={() => void check()}>
            {t('editor.agent_recheck')}
          </Button>
        </div>
      ) : provider ? (
        <>
          <p className="text-xs text-muted-foreground">{sends}</p>
          {entries.length > 0 && (
            <ol ref={log} className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-1" aria-live="polite">
              {entries.map((entry, index) => (
                <li
                  key={index}
                  className={cn(
                    'rounded-lg px-2 py-1 text-xs',
                    entry.kind === 'request' && 'self-end bg-primary text-primary-foreground',
                    entry.kind === 'message' && 'bg-muted',
                    entry.kind === 'error' && 'text-destructive',
                    entry.kind === 'call' && 'flex items-center gap-1.5 font-mono',
                  )}
                >
                  {entry.kind === 'call' ? (
                    <>
                      {!entry.outcome ? (
                        <LoaderCircleIcon className="size-3 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
                      ) : entry.outcome.ok ? (
                        <CheckIcon className="size-3 shrink-0 text-emerald-600" aria-label={t('editor.agent_call_ok')} />
                      ) : (
                        <XIcon className="size-3 shrink-0 text-destructive" aria-label={t('editor.agent_call_failed')} />
                      )}
                      <span className="shrink-0">{entry.name}</span>
                      {entry.outcome && <span className="min-w-0 truncate text-muted-foreground">{summarize(entry.outcome)}</span>}
                    </>
                  ) : (
                    <span className="whitespace-pre-wrap">{entry.text}</span>
                  )}
                </li>
              ))}
            </ol>
          )}
          {asking && (
            <div role="alertdialog" aria-label={t('editor.agent_image_title')} className="flex flex-col gap-2 rounded-lg border border-border p-2 text-xs">
              <p className="font-medium">
                {t(asking.preview.local ? 'editor.agent_image_local' : 'editor.agent_image_remote', {
                  destination: asking.preview.destination,
                  seconds: Math.round(asking.preview.estimate_seconds),
                })}
              </p>
              <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-muted-foreground">{asking.preview.prompt}</p>
              {asking.preview.references.length > 0 && (
                <p className="text-muted-foreground">
                  {t('editor.agent_image_references', { names: asking.preview.references.map((item) => item.name).join(', ') })}
                </p>
              )}
              <div className="flex gap-2">
                <Button size="xs" onClick={() => asking.answer(true)}>
                  {t('editor.agent_image_send')}
                </Button>
                <Button size="xs" variant="outline" onClick={() => asking.answer(false)}>
                  {t('editor.agent_image_skip')}
                </Button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-1" role="group" aria-label={t('editor.agent_skill')}>
            {[AUTO, ...provider.skills].map((id) => (
              <Button key={id} size="xs" variant={skill === id ? 'default' : 'outline'} aria-pressed={skill === id} onClick={() => setSkill(id)}>
                {t(`editor.agent_skill_${id.replace(/-/g, '_')}`)}
              </Button>
            ))}
          </div>
          <Textarea
            value={request}
            rows={3}
            maxLength={4000}
            aria-label={t('editor.agent_request')}
            placeholder={t('editor.agent_placeholder')}
            onChange={(event) => setRequest(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void run();
            }}
          />
          <div className="flex items-center gap-2">
            {running ? (
              <Button size="sm" variant="outline" onClick={() => abort.current?.abort()}>
                <SquareIcon />
                {t('editor.agent_stop')}
              </Button>
            ) : (
              <Button size="sm" disabled={!request.trim() || disabled} onClick={() => void run()}>
                <BotIcon />
                {t('editor.agent_run')}
              </Button>
            )}
            {entries.length > 0 && !running && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  history.current = [];
                  setEntries([]);
                  setTurnDone(false);
                }}
              >
                {t('editor.agent_new')}
              </Button>
            )}
            <span className="ml-auto text-xs text-muted-foreground">{t('editor.agent_one_undo')}</span>
          </div>
        </>
      ) : null}
    </section>
  );
}
