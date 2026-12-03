import { CommandIcon, FilmIcon, KeyboardIcon, ScissorsIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { getBridge, isMac } from '@/components/bridge';
import { GROUP_ICONS } from '@/components/app-shell/destinations';
import { navigationEntries, type ShortcutHost } from '@/lib/app-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';

interface Shortcut {
  keys: string[];
  label: string;
}

export interface ShortcutSection {
  id: string;
  title: string;
  icon: typeof CommandIcon;
  shortcuts: Shortcut[];
}

/**
 * The sheet's sections. App commands and pages come from the shared registry with the shortcut
 * the native menu and the palette show, and only where it can fire (digits need the desktop menu).
 */
export function shortcutSections(t: TFunction, host: ShortcutHost): ShortcutSection[] {
  const modifier = host.mac ? '⌘' : 'Ctrl';
  const entries = navigationEntries(t, host).filter((entry) => entry.shortcut);
  const commands = entries.filter((entry) => entry.id.startsWith('command:'));
  const pages = entries.filter((entry) => entry.id.startsWith('page:'));
  return [
    {
      id: 'app',
      title: t('keyboard.nav'),
      icon: CommandIcon,
      shortcuts: [
        ...commands.map((entry) => ({ keys: [entry.shortcut!], label: entry.label })),
        { keys: ['Esc'], label: t('keyboard.nav_closeModal') },
      ],
    },
    ...(pages.length
      ? [
          {
            id: 'pages',
            title: t('appMenu.go'),
            icon: GROUP_ICONS.voice,
            shortcuts: pages.map((entry) => ({ keys: [entry.shortcut!], label: entry.label })),
          },
        ]
      : []),
    {
      id: 'segments',
      title: t('keyboard.segmentEditor'),
      icon: ScissorsIcon,
      shortcuts: [
        { keys: [modifier, 'D'], label: t('keyboard.seg_split') },
        { keys: [modifier, 'M'], label: t('keyboard.seg_merge') },
        { keys: [modifier, 'Shift', 'M'], label: t('keyboard.seg_merge_prev') },
        { keys: [modifier, 'Z'], label: t('keyboard.seg_undo') },
        { keys: [modifier, 'Shift', 'Z'], label: t('keyboard.seg_redo') },
      ],
    },
    {
      // Keys handled by the dub timeline (timeline-workspace and track-subtitles).
      id: 'timeline',
      title: t('keyboard.timeline'),
      icon: FilmIcon,
      shortcuts: [
        { keys: ['Space'], label: t('keyboard.tl_playPause') },
        { keys: ['J'], label: t('keyboard.tl_back') },
        { keys: ['K'], label: t('keyboard.tl_pause') },
        { keys: ['L'], label: t('keyboard.tl_play') },
        { keys: ['B'], label: t('keyboard.tl_split') },
        { keys: ['N'], label: t('keyboard.tl_add') },
        { keys: ['Delete'], label: t('keyboard.tl_delete') },
        { keys: ['S'], label: t('keyboard.tl_snap') },
      ],
    },
  ];
}

export function KeyboardCheatsheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const sections = shortcutSections(t, {
    mac: isMac(),
    nativeMenu: Boolean(getBridge()?.app?.menu),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 p-5 sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-foreground">
              <KeyboardIcon className="size-4" />
            </span>
            {t('keyboard.title')}
          </DialogTitle>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2">
          {sections.map(({ id, title, icon: Icon, shortcuts }) => (
            <section key={id} className="min-w-0">
              <h3 className="mb-2 flex items-center gap-2 border-b border-border/60 pb-2 text-xs font-medium text-muted-foreground">
                <Icon className="size-3.5" />
                {title}
              </h3>
              <div className="space-y-1">
                {shortcuts.map((shortcut) => (
                  <div
                    key={shortcut.label}
                    className="flex min-h-8 items-center justify-between gap-3 rounded-lg px-2"
                  >
                    <span className="text-xs text-muted-foreground">{shortcut.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {shortcut.keys.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        <p className="text-center text-[11px] text-muted-foreground">
          {t('keyboard.footer', { interpolation: { escapeValue: false } }).replace(/<\/?1>/g, '')}
        </p>
      </DialogContent>
    </Dialog>
  );
}
