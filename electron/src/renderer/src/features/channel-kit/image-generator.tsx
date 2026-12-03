import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '@/components/motion';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ImageIcon, LoaderCircleIcon } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { apiPath } from '@/lib/api/client';
import { ChoiceField, SwitchField } from './kit-fields';
import {
  cancelImageJob,
  generateImage,
  getImageJob,
  getImageSources,
  imageErrorText,
  previewImage,
  type ImageJob,
  type ImagePreview,
  type ImageRequest,
  type ImageSize,
} from './image-api';
import type { Kit } from './kit-api';

const MAX_PROMPT = 2000;

/**
 * Make an illustration in the Kit's style with the image source chosen in
 * Settings. Two steps: Preview shows the exact prompt, the reference images,
 * where they go and how long it takes; only Generate sends that prompt. The
 * result joins the media library with an "AI image" provenance record.
 */
export function ImageGenerator({ kit }: { kit: Kit }) {
  const { t } = useTranslation();
  const sources = useQuery({ queryKey: ['image-sources'], queryFn: getImageSources });
  const [prompt, setPrompt] = useState('');
  const [character, setCharacter] = useState('');
  const [transparent, setTransparent] = useState(false);
  const [size, setSize] = useState<ImageSize>('square');
  const [preview, setPreview] = useState<ImagePreview | null>(null);
  const [job, setJob] = useState<ImageJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = (): ImageRequest => ({
    prompt,
    kit_id: kit.id,
    character_id: character || null,
    transparent,
    size,
  });

  useEffect(() => {
    if (!job || ['done', 'failed', 'cancelled'].includes(job.status)) return;
    const timer = window.setTimeout(async () => {
      try {
        setJob(await getImageJob(job.id));
      } catch (err) {
        setError(imageErrorText(t, err));
        setJob(null);
      }
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [job, t]);

  const active = sources.data?.active ?? 'off';
  const running = job && (job.status === 'queued' || job.status === 'running');

  const doPreview = async () => {
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewImage(request()));
    } catch (err) {
      setError(imageErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  const doGenerate = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const { job_id } = await generateImage({ ...request(), source_id: preview.source_id, prompt: preview.prompt });
      setJob(await getImageJob(job_id));
      setPreview(null);
    } catch (err) {
      setError(imageErrorText(t, err));
      void sources.refetch();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-(--card-radius) border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <ImageIcon className="size-4 text-muted-foreground" />
        <span className="text-sm font-semibold">{t('imageSources.generate_title')}</span>
      </div>
      {active === 'off' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {t('imageSources.off_hint')}
          <Link to="/settings/image-sources" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {t('imageSources.open_settings')}
          </Link>
        </div>
      ) : (
        <>
          <Textarea
            aria-label={t('imageSources.prompt')}
            placeholder={t('imageSources.prompt_placeholder')}
            value={prompt}
            maxLength={MAX_PROMPT}
            rows={3}
            disabled={Boolean(preview) || Boolean(running)}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <ChoiceField
              label={t('imageSources.character')}
              value={character}
              options={[
                { value: '', label: t('imageSources.no_character') },
                ...kit.characters.map((c) => ({ value: c.id, label: c.name })),
              ]}
              onChange={setCharacter}
            />
            <ChoiceField
              label={t('imageSources.size')}
              value={size}
              options={(['square', 'portrait', 'landscape'] as const).map((v) => ({
                value: v,
                label: t(`imageSources.size_${v}`),
              }))}
              onChange={setSize}
            />
            <div className="flex items-end pb-1">
              <SwitchField label={t('imageSources.transparent')} checked={transparent} onChange={setTransparent} />
            </div>
          </div>
          <Reveal>
            {!preview && !running && (
              <Button
                type="button"
                size="sm"
                className="self-start"
                disabled={!prompt.trim() || busy}
                onClick={() => void doPreview()}
              >
                {t('imageSources.preview')}
              </Button>
            )}
          </Reveal>
        </>
      )}

      <Reveal>
        {preview && (
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3" role="region"
            aria-label={t('imageSources.preview_title')}>
            <p className="text-sm font-medium">
              {t(preview.local ? 'imageSources.sends_local' : 'imageSources.sends_remote', {
                source: t(`imageSources.source_${preview.source_id}`),
                destination: preview.destination,
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t('imageSources.estimate', { seconds: preview.estimate_seconds })}
            </p>
            <pre className="max-h-48 overflow-auto rounded bg-background p-2 text-xs whitespace-pre-wrap">
              {preview.prompt}
            </pre>
          <Reveal>
            {preview.references.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <span className="w-full text-xs text-muted-foreground">{t('imageSources.references_sent')}</span>
                {preview.references.map((ref) => (
                  <img key={ref.key} src={apiPath(ref.url)} alt={ref.name} title={ref.name}
                    className="size-14 rounded border border-border object-cover" />
                ))}
              </div>
            )}
          </Reveal>
            <div className="flex gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => void doGenerate()}>
                {t('imageSources.generate')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setPreview(null)}>
                {t('imageSources.back')}
              </Button>
            </div>
          </div>
        )}
      </Reveal>

      <Reveal>
        {running && job && (
          <div className="flex flex-col gap-2" role="status">
            <div className="flex items-center gap-2 text-sm">
              <LoaderCircleIcon className="size-4 animate-spin" />
              {t(`imageSources.stage_${job.stage === 'waiting' || job.stage === 'saving' ? job.stage : 'running'}`)}
            </div>
            <Progress value={Math.round(job.progress * 100)} />
            <Button type="button" size="sm" variant="outline" className="self-start"
              onClick={() => void cancelImageJob(job.id).then(setJob).catch(() => undefined)}>
              {t('imageSources.cancel')}
            </Button>
          </div>
        )}
      </Reveal>

      <Reveal>
        {job?.status === 'done' && job.media && (
          <div className="flex flex-col gap-2">
            <img src={apiPath(job.media.url)} alt={job.media.name}
              className="max-h-72 self-start rounded border border-border bg-[repeating-conic-gradient(#8882_0_25%,transparent_0_50%)] bg-[length:16px_16px] object-contain" />
            <p className="text-xs text-muted-foreground">
              {t('imageSources.saved', { name: job.media.name })}
            </p>
            <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => setJob(null)}>
              {t('imageSources.another')}
            </Button>
          </div>
        )}
      </Reveal>
      <Reveal>
        {job?.status === 'failed' && (
          <p role="alert" className="text-xs text-destructive">
            {imageErrorText(t, job.error ?? '')}
          </p>
        )}
      </Reveal>
      <Reveal>
        {job?.status === 'cancelled' && (
          <p role="status" className="text-xs text-muted-foreground">{t('imageSources.cancelled')}</p>
        )}
      </Reveal>
      <Reveal>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </Reveal>
    </div>
  );
}
