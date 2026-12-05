import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, LoaderCircleIcon, SaveIcon, SquareIcon, Wand2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PipelineFailure } from '@/components/pipeline-failure';
import { Reveal } from '@/components/motion';
import { getBridge } from '@/components/bridge';
import { ApiError, apiFetch, apiJson, apiPath, describeError } from '@/lib/api/client';
import { consumeTaskStream } from '@/lib/api/event-stream';
import { saveExport } from '@/lib/export-history';

export type UpscaleModel = 'realesrgan-x4plus' | 'realesr-animevideov3';

export interface UpscaleStatus {
  installed: boolean;
  supported: boolean;
  download_bytes: number | null;
  source: string;
  active_job: string | null;
}

export interface UpscaleJob {
  id: string;
  state: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  stage: string;
  progress: number;
  error: string | null;
  message: string | null;
  detail: Record<string, unknown>;
  name: string;
  output: { width?: number; height?: number };
  result_ready: boolean;
}

/** Error codes the backend sends that have their own explanation. */
export const UPSCALE_ERROR_CODES = [
  'already_hd',
  'busy',
  'disk_full',
  'ffmpeg_failed',
  'ffmpeg_missing',
  'gpu_busy',
  'gpu_out_of_memory',
  'install_failed',
  'no_video_stream',
  'no_vulkan_gpu',
  'not_installed',
  'unsupported_platform',
  'upload_failed',
  'upscale_failed',
] as const;

const STAGES = ['probe', 'extract', 'upscale', 'finalize'] as const;

/** The translated explanation for a backend error code, or the backend's own message. */
export function upscaleErrorMessage(
  t: (key: string, options?: Record<string, unknown>) => string,
  code: string | null | undefined,
  fallback: string,
  detail: Record<string, unknown> = {},
): string {
  return code && (UPSCALE_ERROR_CODES as readonly string[]).includes(code)
    ? t(`video_upscale.errors.${code}`, detail)
    : fallback;
}

function errorFrom(error: unknown): { code: string | null; message: string; detail: Record<string, unknown> } {
  if (error instanceof ApiError && error.payload && typeof error.payload === 'object') {
    const detail = (error.payload as { detail?: unknown }).detail;
    if (detail && typeof detail === 'object' && 'error' in detail) {
      const record = detail as Record<string, unknown>;
      return { code: String(record.error), message: String(record.message ?? ''), detail: record };
    }
  }
  return { code: null, message: describeError(error), detail: {} };
}

// Survives leaving the page: the job keeps running in the backend.
let rememberedJob: string | null = null;

export function VideoUpscale() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [installProgress, setInstallProgress] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [model, setModel] = useState<UpscaleModel>('realesrgan-x4plus');
  const [jobId, setJobId] = useState<string | null>(rememberedJob);
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const status = useQuery({
    queryKey: ['video-upscale-status'],
    queryFn: () => apiJson<UpscaleStatus>('/video-upscale/status'),
    retry: false,
  });
  const activeJob = status.data?.active_job ?? null;
  useEffect(() => {
    if (activeJob && !jobId) setJobId(activeJob);
  }, [activeJob, jobId]);
  useEffect(() => {
    rememberedJob = jobId;
  }, [jobId]);

  const job = useQuery({
    queryKey: ['video-upscale-job', jobId],
    queryFn: () => apiJson<UpscaleJob>(`/video-upscale/jobs/${jobId}`),
    enabled: Boolean(jobId),
    retry: false,
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return state === 'done' || state === 'error' || state === 'cancelled' ? false : 1000;
    },
  });
  useEffect(() => {
    // A job the backend no longer knows (restart): start fresh.
    if (job.error instanceof ApiError && job.error.status === 404) setJobId(null);
  }, [job.error]);

  const install = async () => {
    setFailure(null);
    setInstallProgress(0);
    try {
      await consumeTaskStream('/video-upscale/install-stream', (event) => {
        if (event.type === 'progress') setInstallProgress(Number(event.progress) || 0);
        if (event.type === 'error')
          throw Object.assign(new Error(String(event.reason || '')), { code: event.error });
        return event.type === 'done';
      });
      await queryClient.invalidateQueries({ queryKey: ['video-upscale-status'] });
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      setFailure(
        upscaleErrorMessage(
          t,
          typeof code === 'string' ? code : null,
          t('video_upscale.errors.install_failed') + ' ' + describeError(error),
        ),
      );
    } finally {
      setInstallProgress(null);
    }
  };

  const start = async () => {
    if (!file) return;
    setFailure(null);
    setUploading(true);
    try {
      const body = new FormData();
      body.append('video', file);
      body.append('model', model);
      const response = await apiFetch('/video-upscale/jobs', { method: 'POST', body });
      const created = (await response.json()) as UpscaleJob;
      queryClient.setQueryData(['video-upscale-job', created.id], created);
      setJobId(created.id);
    } catch (error) {
      const parsed = errorFrom(error);
      setFailure(upscaleErrorMessage(t, parsed.code, parsed.message, parsed.detail));
    } finally {
      setUploading(false);
    }
  };

  const cancel = async () => {
    if (!jobId) return;
    try {
      const snapshot = await apiJson<UpscaleJob>(`/video-upscale/jobs/${jobId}/cancel`, {
        method: 'POST',
      });
      queryClient.setQueryData(['video-upscale-job', jobId], snapshot);
    } catch (error) {
      setFailure(describeError(error));
    }
  };

  const save = async (current: UpscaleJob) => {
    const url = apiPath(`/video-upscale/jobs/${current.id}/result`);
    const name = `${current.name}-1080p.mp4`;
    try {
      if (getBridge()) await saveExport(url, name);
      else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        anchor.click();
      }
    } catch (error) {
      setFailure(describeError(error));
    }
  };

  const reset = () => {
    setJobId(null);
    setFile(null);
    setFailure(null);
    void queryClient.invalidateQueries({ queryKey: ['video-upscale-status'] });
  };

  const current = jobId ? job.data : undefined;
  const running = current?.state === 'queued' || current?.state === 'running';
  const stage = (STAGES as readonly string[]).includes(current?.stage ?? '')
    ? current!.stage
    : 'probe';

  let body: React.ReactNode = null;
  if (status.isPending) body = null;
  else if (status.isError)
    body = <PipelineFailure fallback={describeError(status.error)} />;
  else if (!status.data.supported)
    body = <p className="text-sm text-muted-foreground">{t('video_upscale.errors.unsupported_platform')}</p>;
  else if (!status.data.installed)
    body = (
      <section className="space-y-3 rounded-(--card-radius) border border-border/50 p-4">
        <h3 className="text-sm font-medium">{t('video_upscale.install_title')}</h3>
        <p className="text-sm text-muted-foreground">
          {t('video_upscale.install_consent', {
            size: Math.round((status.data.download_bytes ?? 0) / 1_000_000),
            source: status.data.source,
          })}
        </p>
        <Button size="sm" variant="outline" disabled={installProgress !== null} onClick={install}>
          {installProgress !== null ? (
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <DownloadIcon className="size-4" aria-hidden="true" />
          )}
          {t('video_upscale.install')}
        </Button>
        {installProgress !== null && (
          <Progress
            value={Math.round(installProgress * 100)}
            aria-label={t('video_upscale.install')}
          />
        )}
      </section>
    );
  else if (current && running)
    body = (
      <section className="space-y-3" aria-live="polite">
        <p className="text-sm">
          {t(`video_upscale.stage.${stage}`)} · {Math.round(current.progress * 100)}%
        </p>
        <Progress
          value={Math.round(current.progress * 100)}
          aria-label={t('video_upscale.progress')}
        />
        <Button variant="outline" onClick={cancel}>
          <SquareIcon className="size-4" aria-hidden="true" />
          {t('video_upscale.cancel')}
        </Button>
      </section>
    );
  else if (current?.state === 'done')
    body = (
      <section className="space-y-3">
        <p className="text-sm">
          {t('video_upscale.done', {
            width: current.output.width,
            height: current.output.height,
          })}
        </p>
        <video
          className="w-full rounded-(--card-radius) bg-black"
          controls
          src={apiPath(`/video-upscale/jobs/${current.id}/result`)}
        />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void save(current)}>
            <SaveIcon className="size-4" aria-hidden="true" />
            {t('video_upscale.save')}
          </Button>
          <Button variant="outline" onClick={reset}>
            {t('video_upscale.another')}
          </Button>
        </div>
      </section>
    );
  else
    body = (
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        {current?.state === 'cancelled' && (
          <p className="text-sm text-muted-foreground">{t('video_upscale.cancelled')}</p>
        )}
        <Reveal>
          {current?.state === 'error' && (
            <PipelineFailure
              fallback={upscaleErrorMessage(
                t,
                current.error,
                current.message || t('video_upscale.errors.upscale_failed'),
                current.detail,
              )}
              onDismiss={reset}
            />
          )}
        </Reveal>
        <label className="flex min-w-0 flex-col gap-1.5 text-label font-medium">
          <span>{t('video_upscale.video')}</span>
          <Input
            type="file"
            accept="video/*"
            disabled={uploading}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <div className="space-y-1.5">
          <p className="text-label font-medium">{t('video_upscale.model')}</p>
          <ToggleGroup
            value={[model]}
            onValueChange={(value) => {
              const next = value[0];
              if (next === 'realesrgan-x4plus' || next === 'realesr-animevideov3') setModel(next);
            }}
            aria-label={t('video_upscale.model')}
          >
            <ToggleGroupItem value="realesrgan-x4plus">{t('video_upscale.model_general')}</ToggleGroupItem>
            <ToggleGroupItem value="realesr-animevideov3">
              {t('video_upscale.model_anime')}
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="text-xs text-muted-foreground">
            {t(
              model === 'realesrgan-x4plus'
                ? 'video_upscale.model_general_help'
                : 'video_upscale.model_anime_help',
            )}
          </p>
        </div>
        <Button type="submit" disabled={!file || uploading}>
          {uploading ? (
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Wand2Icon className="size-4" aria-hidden="true" />
          )}
          {t('video_upscale.start')}
        </Button>
      </form>
    );

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h2 className="text-lg font-medium">{t('video_upscale.title')}</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{t('video_upscale.desc')}</p>
      </div>
      <Reveal>
        {failure && <PipelineFailure fallback={failure} onDismiss={() => setFailure(null)} />}
      </Reveal>
      {body}
    </div>
  );
}
