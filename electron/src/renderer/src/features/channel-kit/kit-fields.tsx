import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PlusIcon, Trash2Icon, UploadIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { SimpleSelect } from '@/components/simple-select';
import { apiPath } from '@/lib/api/client';
import { ASSET_ACCEPT, type AssetInfo, type AssetKind } from './kit-api';

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'flex flex-col gap-1 sm:col-span-2' : 'flex flex-col gap-1'}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  multiline,
  wide,
  placeholder,
  maxLength = 600,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  wide?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <Field label={label} wide={wide || multiline}>
      {multiline ? (
        <Textarea
          aria-label={label}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          rows={3}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          aria-label={label}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <Field label={label}>
      <Input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange(Number.isFinite(next) ? Math.min(max, Math.max(min, next)) : min);
        }}
      />
    </Field>
  );
}

export const parseLines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** One item per line (CTAs, hashtags, banned words…). */
export function WordsField({
  label,
  value,
  onChange,
  wide = true,
}: {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(value.join('\n'));
  const joined = value.join('\n');
  useEffect(() => {
    // Follow outside changes (a loaded Kit, an applied draft), not our own edits.
    setText((current) => (parseLines(current).join('\n') === joined ? current : joined));
  }, [joined]);
  return (
    <Field label={label} wide={wide}>
      <Textarea
        aria-label={label}
        value={text}
        rows={3}
        placeholder={t('channelKit.one_per_line')}
        onChange={(event) => {
          setText(event.target.value);
          onChange(parseLines(event.target.value));
        }}
      />
    </Field>
  );
}

export function SwitchField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm">
      <Switch id={id} checked={checked} onCheckedChange={(next) => onChange(Boolean(next))} />
      {label}
    </label>
  );
}

export function ChoiceField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: NoInfer<T>; label: string }[];
  onChange: (value: NoInfer<T>) => void;
}) {
  return (
    <Field label={label}>
      <SimpleSelect label={label} value={value} items={options} onValueChange={onChange} />
    </Field>
  );
}

export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent"
        />
        <Input
          aria-label={`${label} (hex)`}
          value={value}
          maxLength={7}
          className="font-mono"
          onChange={(event) => onChange(event.target.value.trim())}
        />
      </div>
    </Field>
  );
}

/**
 * A Kit file (logo, font, sound…). Uploads go straight into the Kit's asset
 * store; the section only points at the returned id until the Kit is saved.
 */
export function AssetField({
  label,
  kind,
  value,
  assets,
  onUpload,
  onChange,
}: {
  label: string;
  kind: AssetKind;
  value: string | null;
  assets: Record<string, AssetInfo>;
  onUpload: (file: File) => Promise<string | null>;
  onChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const info = value ? assets[value] : undefined;
  return (
    <Field label={label}>
      <div className="flex min-h-9 items-center gap-2">
        {info && kind === 'image' && (
          <img
            src={apiPath(info.url)}
            alt=""
            className="size-9 rounded border border-border bg-muted object-contain"
          />
        )}
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {info ? info.name : t('channelKit.no_file')}
        </span>
        <input
          ref={input}
          type="file"
          hidden
          accept={ASSET_ACCEPT[kind]}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            setBusy(true);
            try {
              const id = await onUpload(file);
              if (id) onChange(id);
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`${t('channelKit.upload')} — ${label}`}
          onClick={() => input.current?.click()}
        >
          <UploadIcon />
          {busy ? t('channelKit.uploading') : t('channelKit.upload')}
        </Button>
        {value && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`${t('channelKit.clear')} — ${label}`}
            onClick={() => onChange(null)}
          >
            <XIcon />
          </Button>
        )}
      </div>
    </Field>
  );
}

/** A list of cards with add / remove. */
export function ListEditor<T>({
  items,
  onChange,
  make,
  render,
  addLabel,
  max = 50,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  make: () => NoInfer<T>;
  render: (item: T, update: (patch: Partial<T>) => void, index: number) => ReactNode;
  addLabel: string;
  max?: number;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      {items.map((item, index) => (
        <div key={index} className="relative rounded-lg border border-border p-3 pr-11">
          <div className="grid gap-3 sm:grid-cols-2">
            {render(
              item,
              (patch) => onChange(items.map((x, i) => (i === index ? { ...x, ...patch } : x))),
              index,
            )}
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="absolute top-2 right-2"
            aria-label={t('channelKit.remove')}
            onClick={() => onChange(items.filter((_, i) => i !== index))}
          >
            <Trash2Icon />
          </Button>
        </div>
      ))}
      {items.length < max && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => onChange([...items, make()])}
        >
          <PlusIcon />
          {addLabel}
        </Button>
      )}
    </div>
  );
}
