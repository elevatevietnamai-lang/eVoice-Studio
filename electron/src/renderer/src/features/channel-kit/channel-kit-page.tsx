import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, PaletteIcon, PlusIcon, SaveIcon, Trash2Icon, UploadIcon } from 'lucide-react';
import { WorkspaceHeader } from '@/components/app-shell/workspace-header';
import { SecondarySidebar } from '@/components/workspace-sidebar';
import { Button } from '@/components/ui/button';
import { apiPath } from '@/lib/api/client';
import { saveLocalFile } from '@/lib/local-export';
import { cn } from '@/lib/utils';
import {
  bodyOf,
  createKit,
  deleteKit,
  emptyKit,
  exportKit,
  getKit,
  importKit,
  kitErrorCode,
  listKits,
  saveKit,
  uploadAsset,
  type Kit,
  type KitBody,
} from './kit-api';
import { KitEditor } from './kit-editor';
import { GuidelineImport } from './guideline-import';
import { ImageGenerator } from './image-generator';
import { Reveal } from '@/components/motion';

const KNOWN_ERRORS = new Set([
  'bad_bundle',
  'newer_kit',
  'bad_asset',
  'asset_type',
  'asset_size',
  'kit_size',
  'missing_asset',
  'too_many',
  'not_found',
]);

export function ChannelKitPage() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const kits = useQuery({ queryKey: ['kits'], queryFn: listKits });
  const [selected, setSelected] = useState<string | null>(null);
  const [kit, setKit] = useState<Kit | null>(null);
  const [draft, setDraft] = useState<KitBody | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const fail = (err: unknown) => {
    const code = kitErrorCode(err);
    setMessage({ text: t(KNOWN_ERRORS.has(code) ? `channelKit.error_${code}` : 'channelKit.error_generic'), error: true });
  };

  const open = async (id: string) => {
    if (dirty && !window.confirm(t('channelKit.discard_changes'))) return;
    setMessage(null);
    try {
      const loaded = await getKit(id);
      setSelected(id);
      setKit(loaded);
      setDraft(bodyOf(loaded));
      setDirty(false);
    } catch (err) {
      fail(err);
    }
  };

  useEffect(() => {
    const first = kits.data?.kits[0]?.id;
    if (!selected && first) void open(first);
    // Open the newest Kit once the list arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kits.data]);

  const refreshList = () => client.invalidateQueries({ queryKey: ['kits'] });

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    run(async () => {
      if (dirty && !window.confirm(t('channelKit.discard_changes'))) return;
      const made = await createKit(emptyKit(t('channelKit.new_kit')));
      await refreshList();
      setSelected(made.id);
      setKit(made);
      setDraft(bodyOf(made));
      setDirty(false);
    });

  const save = () =>
    run(async () => {
      if (!kit || !draft) return;
      const saved = await saveKit(kit.id, draft);
      setKit(saved);
      setDraft(bodyOf(saved));
      setDirty(false);
      await refreshList();
      setMessage({ text: t('channelKit.saved') });
    });

  const remove = () =>
    run(async () => {
      if (!kit || !window.confirm(t('channelKit.delete_confirm', { name: kit.name }))) return;
      await deleteKit(kit.id);
      setSelected(null);
      setKit(null);
      setDraft(null);
      setDirty(false);
      await refreshList();
    });

  const doExport = () =>
    run(async () => {
      if (!kit) return;
      if (dirty) {
        setMessage({ text: t('channelKit.save_before_export'), error: true });
        return;
      }
      const blob = await exportKit(kit.id);
      const saved = await saveLocalFile(blob, `${kit.name.replace(/[\\/:*?"<>|]+/g, '-') || 'kit'}.evkit`);
      if (!saved?.canceled) setMessage({ text: t('channelKit.exported') });
    });

  const doImport = (file: File) =>
    run(async () => {
      const imported = await importKit(file);
      await refreshList();
      setSelected(imported.id);
      setKit(imported);
      setDraft(bodyOf(imported));
      setDirty(false);
      setMessage({ text: t('channelKit.imported', { name: imported.name }) });
    });

  const upload = async (file: File): Promise<string | null> => {
    if (!kit) return null;
    try {
      const asset = await uploadAsset(kit.id, file);
      setKit((current) => (current ? { ...current, assets: { ...current.assets, [asset.id]: asset } } : current));
      setDirty(true);
      return asset.id;
    } catch (err) {
      fail(err);
      return null;
    }
  };

  const list = kits.data?.kits ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <WorkspaceHeader>
        <h1 className="text-sm font-medium">{t('channelKit.title')}</h1>
      </WorkspaceHeader>
      <div className="flex min-h-0 flex-1 @max-[40rem]:flex-col">
        <SecondarySidebar
          title={t('channelKit.title')}
          icon={PaletteIcon}
          variant="controls"
          className="space-y-2"
          titleAction={
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t('channelKit.new_kit')}
              disabled={busy} onClick={() => void create()}>
              <PlusIcon />
            </Button>
          }
        >
          <p className="text-xs text-muted-foreground">{t('channelKit.description_long')}</p>
          <input
            ref={importInput}
            type="file"
            hidden
            accept=".evkit,.zip"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void doImport(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => void create()}>
              <PlusIcon />
              {t('channelKit.new_kit')}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => importInput.current?.click()}>
              <UploadIcon />
              {t('channelKit.import')}
            </Button>
          </div>
          {list.length === 0 && !kits.isPending && (
            <p className="text-sm text-muted-foreground">{t('channelKit.empty')}</p>
          )}
          <ul className="flex flex-col gap-1" aria-label={t('channelKit.title')}>
            {list.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={item.id === selected ? 'true' : undefined}
                  onClick={() => void open(item.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent',
                    item.id === selected && 'bg-accent font-medium',
                  )}
                >
                  {item.logo_url ? (
                    <img src={apiPath(item.logo_url)} alt="" className="size-6 rounded object-contain" />
                  ) : (
                    <PaletteIcon className="size-4 text-muted-foreground" />
                  )}
                  <span className="truncate">{item.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </SecondarySidebar>

        <main className="min-h-0 flex-1 overflow-y-auto p-5">
          {kit && draft ? (
            <div className="mx-auto flex max-w-4xl flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto truncate text-lg font-semibold">{draft.name || kit.name}</h2>
                <Button type="button" size="sm" disabled={busy || !dirty} onClick={() => void save()}>
                  <SaveIcon />
                  {t('channelKit.save')}
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void doExport()}>
                  <DownloadIcon />
                  {t('channelKit.export')}
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy}
                  aria-label={t('channelKit.delete')} onClick={() => void remove()}>
                  <Trash2Icon />
                </Button>
              </div>
              {message && (
                <p role={message.error ? 'alert' : 'status'}
                  className={cn('text-sm', message.error ? 'text-destructive' : 'text-muted-foreground')}>
                  {message.text}
                </p>
              )}
              <GuidelineImport kit={draft} onApply={(next) => { setDraft(next); setDirty(true); }} />
              <KitEditor
                kit={draft}
                assets={kit.assets}
                onUpload={upload}
                onChange={(next) => {
                  setDraft(next);
                  setDirty(true);
                }}
              />
              <ImageGenerator kit={kit} />
            </div>
          ) : (
            <div className="mx-auto flex max-w-md flex-col items-center gap-3 pt-16 text-center">
              <PaletteIcon className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{t('channelKit.description_long')}</p>
              <Reveal>
                {message && <p role="alert" className="text-sm text-destructive">{message.text}</p>}
              </Reveal>
              <Button type="button" disabled={busy} onClick={() => void create()}>
                <PlusIcon />
                {t('channelKit.new_kit')}
              </Button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
