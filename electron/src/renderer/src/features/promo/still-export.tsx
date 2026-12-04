import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageIcon, LoaderCircleIcon } from 'lucide-react';
import type { PromoOverlayMedia, PromoStillInput } from '../../../../preload/index.d';
import { getBridge } from '@/components/bridge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiPath } from '@/lib/api/client';
import { LOGO_ID } from './scene-model';
import { STILL_LIMITS, STILL_TEMPLATES, type StillTemplate } from './still-export-model';
import type { PromoDraft } from './promo-model';
import { Reveal } from '@/components/motion';

const KNOWN_ERRORS = new Set(['invalid_input', 'local_backend_required']);

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-label font-medium">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/**
 * A still PNG for the promo (a video thumbnail, a story poster, a square post),
 * drawn by Satori with the bundled fonts in main; no Chrome, no network. The
 * draft's logo goes in when it is a PNG, JPEG or WebP.
 */
export function StillExport({ draft, busy }: { draft: PromoDraft; busy: boolean }) {
  const { t } = useTranslation();
  const bridge = getBridge();
  const [template, setTemplate] = useState<StillTemplate>('thumbnail');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [badge, setBadge] = useState('');
  const [background, setBackground] = useState('#0b0b0b');
  const [accent, setAccent] = useState('#f97316');
  const [color, setColor] = useState('#ffffff');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PromoOverlayMedia | null>(null);

  const shell = (children: React.ReactNode) => (
    <section className="space-y-3 rounded-(--card-radius) border border-border/60 bg-background/35 p-3">
      <h2 className="flex items-center gap-1.5 text-sm font-medium">
        <ImageIcon className="size-4" />
        {t('promo.still_title')}
      </h2>
      {children}
    </section>
  );

  if (!bridge?.promo?.renderStill) {
    return shell(<p className="text-xs text-muted-foreground">{t('promo.still_desktop_only')}</p>);
  }

  const logoId = draft.logo && LOGO_ID.test(draft.logo.id) ? draft.logo.id : null;
  const locked = busy || working;

  const run = async () => {
    if (locked || !title.trim()) return;
    setError(null);
    setResult(null);
    setWorking(true);
    const input: PromoStillInput = {
      template,
      title: title.trim(),
      subtitle: subtitle.trim(),
      badge: badge.trim(),
      background,
      accent,
      color,
      logoId,
    };
    try {
      const outcome = await bridge.promo.renderStill(input);
      if (outcome.ok) setResult(outcome.media);
      else
        setError(
          KNOWN_ERRORS.has(outcome.code)
            ? t(`promo.still_error_${outcome.code}`)
            : t('promo.anim_error_generic', { code: outcome.code }),
        );
    } catch (cause) {
      setError(t('promo.anim_error_generic', { code: String(cause) }));
    } finally {
      setWorking(false);
    }
  };

  return shell(
    <>
      <p className="text-xs text-muted-foreground">{t('promo.still_hint')}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Field label={t('promo.still_template')}>
          <Select
            items={STILL_TEMPLATES.map((id) => ({
              value: id,
              label: t(`promo.still_template_${id}`),
            }))}
            value={template}
            disabled={locked}
            onValueChange={(value) => setTemplate(value as StillTemplate)}
          >
            <SelectTrigger aria-label={t('promo.still_template')} className="h-8 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STILL_TEMPLATES.map((id) => (
                <SelectItem key={id} value={id}>
                  {t(`promo.still_template_${id}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('promo.still_text')}>
          <Input
            value={title}
            maxLength={STILL_LIMITS.title}
            disabled={locked}
            className="h-8"
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label={t('promo.still_subtitle')}>
          <Input
            value={subtitle}
            maxLength={STILL_LIMITS.subtitle}
            disabled={locked}
            className="h-8"
            onChange={(event) => setSubtitle(event.target.value)}
          />
        </Field>
        <Field label={t('promo.still_badge')}>
          <Input
            value={badge}
            maxLength={STILL_LIMITS.badge}
            disabled={locked}
            className="h-8"
            onChange={(event) => setBadge(event.target.value)}
          />
        </Field>
        <Field label={t('promo.still_background')}>
          <Input
            type="color"
            value={background}
            disabled={locked}
            className="h-8 p-1"
            onChange={(event) => setBackground(event.target.value)}
          />
        </Field>
        <Field label={t('promo.anim_accent')}>
          <Input
            type="color"
            value={accent}
            disabled={locked}
            className="h-8 p-1"
            onChange={(event) => setAccent(event.target.value)}
          />
        </Field>
        <Field label={t('promo.anim_color')}>
          <Input
            type="color"
            value={color}
            disabled={locked}
            className="h-8 p-1"
            onChange={(event) => setColor(event.target.value)}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={locked || !title.trim()} onClick={() => void run()}>
          {working ? (
            <LoaderCircleIcon className="animate-spin motion-reduce:animate-none" />
          ) : (
            <ImageIcon />
          )}
          {t('promo.still_export')}
        </Button>
        {result && (
          <a
            className="text-xs underline underline-offset-2"
            href={apiPath(result.url)}
            download={result.name}
          >
            {t('promo.still_download', { name: result.name })}
          </a>
        )}
      </div>
      <Reveal>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </Reveal>
      {result && (
        <img
          src={apiPath(result.url)}
          alt={t('promo.still_preview_alt')}
          className="max-h-48 w-auto rounded-lg border border-border/60"
        />
      )}
    </>,
  );
}
