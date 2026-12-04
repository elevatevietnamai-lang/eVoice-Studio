import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '@/components/motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SimpleSelect } from '@/components/simple-select';
import {
  getImageSources,
  imageErrorText,
  PROMPT_TOKEN,
  IMAGE_SOURCE_IDS,
  updateImageSources,
  type ImageSources,
  type SourcesUpdate,
} from '@/features/channel-kit/image-api';
import { SettingsRow, SettingsSection } from './settings-layout';

type Active = ImageSources['active'];

/**
 * Settings → Image sources. Off by default; picking a source only selects it —
 * every generation still shows its prompt, references and destination first.
 */
export function ImageSourceSettings() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['image-sources'], queryFn: getImageSources });
  const [active, setActive] = useState<Active>('off');
  const [comfyUrl, setComfyUrl] = useState('');
  const [workflow, setWorkflow] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    const data = query.data;
    if (!data) return;
    setActive(data.active);
    setComfyUrl(data.settings.comfyui_url);
    setWorkflow(data.settings.comfyui_workflow);
    setBaseUrl(data.settings.openai_base_url);
    setModel(data.settings.openai_model);
  }, [query.data]);

  const save = async (body: SourcesUpdate) => {
    setBusy(true);
    setNote(null);
    try {
      const next = await updateImageSources(body);
      client.setQueryData(['image-sources'], next);
      setKey('');
      setNote({ text: t('imageSources.saved_settings') });
    } catch (err) {
      setNote({ text: imageErrorText(t, err), error: true });
    } finally {
      setBusy(false);
    }
  };

  const state = (id: string) => query.data?.sources.find((s) => s.id === id);
  const current = active === 'off' ? undefined : state(active);

  return (
    <SettingsSection icon={ImageIcon} title={t('imageSources.title')}>
      <SettingsRow id="image-source" title={t('imageSources.source')} description={t('imageSources.source_desc')}>
        <SimpleSelect
          label={t('imageSources.source')}
          value={active}
          disabled={busy || query.isPending}
          items={[
            { value: 'off', label: t('imageSources.off') },
            ...IMAGE_SOURCE_IDS.map((id) => ({ value: id, label: t(`imageSources.source_${id}`) })),
          ]}
          onValueChange={(value) => {
            setActive(value);
            void save({ active: value });
          }}
        />
      </SettingsRow>
      <Reveal>
        {active !== 'off' && (
          <div className="px-4 pb-2 text-sm">
            <p className="text-muted-foreground">{t(`imageSources.explain_${active}`, { token: PROMPT_TOKEN })}</p>
          <Reveal>
            {current && !current.available && (
              <p role="alert" className="mt-1 text-destructive">
                {imageErrorText(t, current.detail || 'unavailable')}
              </p>
            )}
          </Reveal>
          <Reveal>
            {current?.available && (
              <p role="status" className="mt-1 text-muted-foreground">
                {t(current.local ? 'imageSources.ready_local' : 'imageSources.ready_remote', {
                  destination: current.destination,
                })}
              </p>
            )}
          </Reveal>
          </div>
        )}
      </Reveal>
      <Reveal>
        {active === 'comfyui' && (
          <form
            className="flex flex-col gap-2 px-4 pb-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save({ active, comfyui_url: comfyUrl, comfyui_workflow: workflow });
            }}
          >
            <Input aria-label={t('imageSources.comfyui_url')} value={comfyUrl} spellCheck={false}
              onChange={(e) => setComfyUrl(e.target.value)} />
            <Textarea aria-label={t('imageSources.comfyui_workflow')} rows={5} value={workflow}
              placeholder={t('imageSources.comfyui_workflow_hint', { token: PROMPT_TOKEN })} className="font-mono text-xs"
              onChange={(e) => setWorkflow(e.target.value)} />
            <Button type="submit" size="sm" className="self-start" disabled={busy}>
              {t('common.save')}
            </Button>
          </form>
        )}
      </Reveal>
      <Reveal>
        {active === 'openai' && (
          <form
            className="flex flex-col gap-2 px-4 pb-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save({ active, openai_base_url: baseUrl, openai_model: model, ...(key ? { openai_key: key } : {}) });
            }}
          >
            <Input aria-label={t('imageSources.openai_base_url')} value={baseUrl} spellCheck={false}
              onChange={(e) => setBaseUrl(e.target.value)} />
            <Input aria-label={t('imageSources.openai_model')} value={model} spellCheck={false}
              onChange={(e) => setModel(e.target.value)} />
            <Input aria-label={t('imageSources.openai_key')} type="password" autoComplete="off" value={key}
              placeholder={query.data?.settings.openai_key_set ? t('imageSources.key_saved') : t('imageSources.openai_key')}
              onChange={(e) => setKey(e.target.value)} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={busy}>
                {t('common.save')}
              </Button>
            <Reveal>
              {query.data?.settings.openai_key_set && (
                <Button type="button" size="sm" variant="ghost" disabled={busy}
                  onClick={() => void save({ active, openai_key: '' })}>
                  {t('imageSources.clear_key')}
                </Button>
              )}
            </Reveal>
            </div>
          </form>
        )}
      </Reveal>
      <Reveal>
        {note && (
          <p role={note.error ? 'alert' : 'status'}
            className={note.error ? 'p-4 text-sm text-destructive' : 'p-4 text-sm text-muted-foreground'}>
            {note.text}
          </p>
        )}
      </Reveal>
    </SettingsSection>
  );
}
