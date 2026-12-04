/**
 * What can go on the timeline, by category: a column of tabs down the panel's
 * left edge and the chosen category beside it. Only categories with something
 * in them today are shown. The last category opened is remembered.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRightLeftIcon,
  CaptionsIcon,
  FilmIcon,
  LoaderCircleIcon,
  Music2Icon,
  SlidersHorizontalIcon,
  SmileIcon,
  SparklesIcon,
  TypeIcon,
  type LucideIcon,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { HelpHint } from '@/components/help-hint';
import { FILTER_PRESETS } from '@/lib/opencut/color-filter';
import { MediaBin } from './media-bin';
import { StickerPicker } from './sticker-picker';
import { TRANSITIONS } from './transitions';
import type { EditorMedia, EditorProject } from './project';

export const RESOURCE_TABS = ['media', 'audio', 'text', 'stickers', 'transitions', 'filters'] as const;
export type ResourceTab = (typeof RESOURCE_TABS)[number];
const TAB_KEY = 'voicestudio.editor.resource-tab';

const ICONS: Record<ResourceTab, LucideIcon> = {
  media: FilmIcon,
  audio: Music2Icon,
  text: TypeIcon,
  stickers: SmileIcon,
  transitions: ArrowRightLeftIcon,
  filters: SlidersHorizontalIcon,
};

function storedTab(): ResourceTab {
  try {
    const value = localStorage.getItem(TAB_KEY);
    return RESOURCE_TABS.includes(value as ResourceTab) ? (value as ResourceTab) : 'media';
  } catch {
    return 'media';
  }
}

export interface ResourceActions {
  uploading: boolean;
  onUpload: (files: File[]) => void;
  onAdd: (media: EditorMedia, placement: 'main' | 'overlay') => void;
  missing: ReadonlySet<string>;
  onAddText: () => void;
  onAddTitle: () => void;
  captioning: boolean;
  onCaptions: () => void;
  onAddSticker: (id: string, name: string) => void;
  /** The transition of the selected main clip into the next one, or null when none is selected. */
  transition: string | null;
  onTransition: (type: string) => void;
  /** The look shared by the selected pictures ('' when they differ), or null when none is selected. */
  filter: string | null;
  onFilter: (preset: string) => void;
}

/** A category's own heading and the hint shown until something is selected. */
function Category({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <h2 className="flex items-center gap-1 text-xs font-medium">
        {title}
        {help ? <HelpHint label={title}>{help}</HelpHint> : null}
      </h2>
      {children}
    </section>
  );
}

export function ResourceRail({ project, actions }: { project: EditorProject; actions: ResourceActions }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<ResourceTab>(storedTab);
  const choose = (value: ResourceTab) => {
    setTab(value);
    try {
      localStorage.setItem(TAB_KEY, value);
    } catch {
      // Remembered for this session only.
    }
  };
  return (
    <Tabs
      orientation="vertical"
      value={tab}
      onValueChange={(value) => choose(value as ResourceTab)}
      className="-mx-1 flex min-h-0 flex-row items-start gap-3"
      data-slot="editor-resource-rail"
    >
      <TabsList aria-label={t('editor.resources')} className="sticky top-0 w-[4.75rem] shrink-0 gap-1">
        {RESOURCE_TABS.map((value) => {
          const Icon = ICONS[value];
          return (
            <TabsTrigger
              key={value}
              value={value}
              className="h-auto flex-col gap-1 px-0 py-2 text-[11px] leading-tight group-data-vertical/tabs:justify-center group-data-vertical/tabs:py-2"
            >
              <Icon aria-hidden />
              <span className="w-full text-center whitespace-normal">{t(`editor.tab_${value}`)}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>
      <div className="min-w-0 flex-1">
        <TabsContent value="media">
          <Category title={t('editor.tab_media')}>
            <MediaBin
              project={project}
              kinds={['video', 'image']}
              accept="video/*,image/*"
              importLabel={t('editor.import')}
              emptyLabel={t('editor.media_empty_visual')}
              uploading={actions.uploading}
              onUpload={actions.onUpload}
              onAdd={actions.onAdd}
              missing={actions.missing}
            />
          </Category>
        </TabsContent>
        <TabsContent value="audio">
          <Category title={t('editor.tab_audio')}>
            <MediaBin
              project={project}
              kinds={['audio']}
              accept="audio/*"
              importLabel={t('editor.import_audio')}
              emptyLabel={t('editor.audio_empty')}
              uploading={actions.uploading}
              onUpload={actions.onUpload}
              onAdd={actions.onAdd}
              missing={actions.missing}
            />
          </Category>
        </TabsContent>
        <TabsContent value="text">
          <Category title={t('editor.tab_text')}>
            <div className="grid gap-2">
              <Button size="sm" variant="outline" onClick={actions.onAddText}>
                <TypeIcon />
                {t('editor.add_text')}
              </Button>
              <Button size="sm" variant="outline" onClick={actions.onAddTitle}>
                <SparklesIcon />
                {t('editor.title_add')}
              </Button>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="outline" className="flex-1" disabled={actions.captioning} onClick={actions.onCaptions}>
                  {actions.captioning ? <LoaderCircleIcon className="animate-spin motion-reduce:animate-none" /> : <CaptionsIcon />}
                  {t(actions.captioning ? 'editor.captions_working' : 'editor.captions')}
                </Button>
                <HelpHint label={t('editor.captions')} className="size-7">
                  {t('editor.captions_hint')}
                </HelpHint>
              </div>
            </div>
          </Category>
        </TabsContent>
        <TabsContent value="stickers">
          <StickerPicker onAdd={actions.onAddSticker} />
        </TabsContent>
        <TabsContent value="transitions">
          <Category title={t('editor.tab_transitions')} help={t('editor.transition_hint')}>
            {actions.transition === null ? (
              <p className="text-xs text-muted-foreground">{t('editor.transitions_pick_clip')}</p>
            ) : null}
            <div className="grid grid-cols-2 gap-1.5">
              {TRANSITIONS.map((type) => (
                <Button
                  key={type}
                  size="sm"
                  variant={actions.transition === type ? 'secondary' : 'outline'}
                  className="h-auto min-h-8 py-1.5 leading-tight whitespace-normal"
                  aria-pressed={actions.transition === type}
                  disabled={actions.transition === null}
                  onClick={() => actions.onTransition(type)}
                >
                  {t(`editor.transition_${type}`)}
                </Button>
              ))}
            </div>
          </Category>
        </TabsContent>
        <TabsContent value="filters">
          <Category title={t('editor.tab_filters')}>
            {actions.filter === null ? <p className="text-xs text-muted-foreground">{t('editor.filters_pick_clip')}</p> : null}
            <div className="grid grid-cols-2 gap-1.5">
              {FILTER_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="sm"
                  variant={actions.filter === preset ? 'secondary' : 'outline'}
                  className="h-auto min-h-8 py-1.5 leading-tight whitespace-normal"
                  aria-pressed={actions.filter === preset}
                  disabled={actions.filter === null}
                  onClick={() => actions.onFilter(preset)}
                >
                  {t(`editor.filter_${preset}`)}
                </Button>
              ))}
            </div>
          </Category>
        </TabsContent>
      </div>
    </Tabs>
  );
}
