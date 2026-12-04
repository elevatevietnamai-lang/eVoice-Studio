import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { runRendererTask } from '@/lib/global-error-recovery';
import { isImeComposing } from '@/lib/ime';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useHistory } from '@/hooks/use-history';
import { useProfiles } from '@/hooks/use-profiles';
import { useGenerateClone } from '@/hooks/use-generate';
import { setWorkspace } from '@/lib/store/workspace';
import { openTake } from '@/lib/store/takes';
import { selectCloneProfile } from '@/lib/store/reference';
import { patchCloneSettings } from '@/lib/store/clone-settings';
import { cn } from '@/lib/utils';
import { Kbd } from '@/components/ui/kbd';
import { getBridge, isMac } from '@/components/bridge';
import { KeyboardCheatsheet } from '@/components/keyboard-cheatsheet';
import { paletteEntries, SHORTCUTS_EVENT } from '@/lib/app-menu';
import {
  HistoryIcon,
  PlayIcon,
  SearchIcon,
  UsersRoundIcon,
  WandSparklesIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react';
import {
  designDraftFromTake,
  readDraft,
  replaceRecipe,
  restoreDesignProfile,
  writeDraft,
} from '@/features/design/design-draft';

/** The renderer's full-screen toggle (the native menu's item calls the window's own). */
function toggleDocumentFullScreen(): Promise<void> {
  return document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
}

interface CommandItem {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  shortcut?: string;
  run: () => void | Promise<void>;
}

export function CommandPalette() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const history = useHistory();
  const profiles = useProfiles();
  const generation = useGenerateClone();
  useEffect(() => {
    const show = () => {
      setQuery('');
      setActive(0);
      setOpen(true);
    };
    const key = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.repeat) return;
      const target = event.target;
      const editing =
        target instanceof HTMLElement &&
        (target.matches('input, textarea') || target.isContentEditable);
      if (!editing && (event.key === '?' || (event.shiftKey && event.key === '/'))) {
        event.preventDefault();
        setOpen(false);
        setShortcutsOpen((value) => !value);
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        show();
      }
      if (event.key === ',') {
        event.preventDefault();
        runRendererTask('Keyboard navigation to settings', () => navigate({ to: '/settings' }));
      }
    };
    const showShortcuts = () => {
      setOpen(false);
      setShortcutsOpen(true);
    };
    window.addEventListener('keydown', key);
    window.addEventListener('voicestudio:commands', show);
    window.addEventListener(SHORTCUTS_EVENT, showShortcuts);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('voicestudio:commands', show);
      window.removeEventListener(SHORTCUTS_EVENT, showShortcuts);
    };
  }, [navigate]);
  const actionGroup = t('nav.clone');
  const personaGroup = t('nav.persona');
  const takeGroup = t('clone.history_title');
  const host = { mac: isMac(), nativeMenu: Boolean(getBridge()?.app?.menu) };
  const modifier = host.mac ? '⌘' : 'Ctrl';
  // Pages and app commands come from the shared registry, as in the rail and the native menu.
  const navigation: CommandItem[] = paletteEntries(t, host).map((entry) => ({
    id: entry.id,
    label: entry.label,
    group: entry.group,
    icon: entry.icon,
    shortcut: entry.shortcut,
    run: () => {
      if (entry.command === 'keyboard-shortcuts') return setShortcutsOpen(true);
      if (entry.command === 'toggle-full-screen') return toggleDocumentFullScreen();
      entry.activate?.();
      if (entry.path) return navigate({ to: entry.path });
    },
  }));
  const source: CommandItem[] = [
    ...navigation,
    ...(generation.canGenerate
      ? [
          {
            id: 'generate',
            label: t('clone.synthesize'),
            group: actionGroup,
            icon: PlayIcon,
            shortcut: `${modifier} ↵`,
            run: () => generation.generate(),
          },
        ]
      : generation.isGenerating
        ? [
            {
              id: 'cancel',
              label: t('clone.cancel_generation'),
              group: actionGroup,
              icon: XIcon,
              run: () => generation.cancel(),
            },
          ]
        : []),
    ...(profiles.data ?? []).map((profile) => ({
      id: 'voice-' + profile.id,
      label: profile.name,
      group: personaGroup,
      icon: profile.kind === 'design' ? WandSparklesIcon : UsersRoundIcon,
      run: async () => {
        if (generation.isGenerating) return;
        if (profile.kind === 'design') {
          const current = readDraft();
          const restored = restoreDesignProfile(profile, current.seed);
          writeDraft(
            replaceRecipe(current, {
              attrs: restored.attrs,
              seed: restored.seed,
              profileId: restored.profileId,
            }),
          );
          patchCloneSettings({ language: restored.language });
          await navigate({ to: '/design' });
          return;
        }
        selectCloneProfile(profile);
        await navigate({ to: '/clone' });
      },
    })),
    {
      id: 'takes',
      label: t('clone.history_title'),
      group: takeGroup,
      icon: HistoryIcon,
      run: () => {
        setWorkspace({ libraryTab: 'takes' });
        return navigate({ to: '/clone' });
      },
    },
    ...(history.data ?? [])
      .filter((item) => item.mode === 'clone' || item.mode === 'design')
      .map((item) => ({
        id: 'take-' + item.id,
        label: item.text,
        group: takeGroup,
        icon: item.mode === 'design' ? WandSparklesIcon : HistoryIcon,
        run: async () => {
          openTake(item);
          if (item.mode === 'design') {
            writeDraft(designDraftFromTake(item));
            await navigate({ to: '/design' });
          } else {
            await navigate({ to: '/clone' });
          }
        },
      })),
  ];
  const items = source
    .filter((item) => item.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .slice(0, 30);
  const run = (index: number) => {
    const item = items[index];
    if (!item) return;
    setOpen(false);
    runRendererTask(`Command palette: ${item.id}`, item.run);
  };
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-16 max-w-xl translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
          aria-describedby={undefined}
        >
          <DialogTitle className="sr-only">{t('preferences.search')}</DialogTitle>
          <div className="flex items-center gap-2.5 border-b border-border px-4">
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              autoFocus
              role="combobox"
              aria-expanded={open}
              aria-controls="command-results"
              aria-activedescendant={items[active] ? `command-${items[active].id}` : undefined}
              aria-label={t('preferences.search')}
              placeholder={t('preferences.search')}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              className="h-12 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              onKeyDown={(event) => {
                if (isImeComposing(event)) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const next =
                    (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) %
                    Math.max(1, items.length);
                  setActive(next);
                  document
                    .getElementById(`command-${items[next]?.id}`)
                    ?.scrollIntoView({ block: 'nearest' });
                }
                if (event.key === 'Enter') {
                  event.preventDefault();
                  run(active);
                }
              }}
            />
            <Kbd>Esc</Kbd>
          </div>
          <div
            id="command-results"
            role="listbox"
            aria-label={t('preferences.search')}
            className="max-h-[min(24rem,60dvh)] overflow-y-auto p-2"
          >
            {items.map((item, index) => {
              const Icon = item.icon;
              const startsGroup = index === 0 || items[index - 1]?.group !== item.group;
              return (
                <div key={item.id} role="presentation">
                  {startsGroup && (
                    <p className="px-2.5 pt-2.5 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      {item.group}
                    </p>
                  )}
                  <button
                    id={`command-${item.id}`}
                    role="option"
                    aria-selected={active === index}
                    tabIndex={-1}
                    className={cn(
                      'group flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm text-foreground outline-none transition-colors ',
                      active === index ? 'bg-(--sidebar-row-selected)' : 'hover:bg-accent',
                    )}
                    onMouseMove={() => setActive(index)}
                    onClick={() => run(index)}
                  >
                    <Icon
                      className={cn(
                        'size-4 shrink-0 transition-colors ',
                        active === index ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
                  </button>
                </div>
              );
            })}
            {!items.length && (
              <p className="p-6 text-center text-sm text-muted-foreground">
                {t('preferences.no_matches')}
              </p>
            )}
          </div>
          <div className="flex items-center gap-4 border-t border-border px-4 py-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>↵</Kbd>
            </span>
          </div>
        </DialogContent>
      </Dialog>
      <KeyboardCheatsheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </>
  );
}
