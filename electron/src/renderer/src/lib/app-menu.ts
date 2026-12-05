import type { TFunction } from 'i18next';
import type { LucideIcon } from 'lucide-react';
import {
  APP_COMMANDS,
  APP_MENU_LABEL_IDS,
  APP_MENU_LABELS,
  APP_MENU_PAGES,
  APP_MENU_PATHS,
  RENDERER_OWNED_ACCELERATORS,
  commandAccelerator,
  formatAccelerator,
  type AppCommandId,
  type AppMenuLabels,
} from '@shared/app-menu';
import { COMMAND_ICONS, destinations, groupLabel } from '@/components/app-shell/destinations';
import { runRendererTask } from '@/lib/global-error-recovery';

/** Opens the keyboard-shortcut sheet from anywhere (the native menu's View item). */
export const SHORTCUTS_EVENT = 'voicestudio:shortcuts';

/** The native menu's labels in the current language, for `app.menu.setLabels`. */
export function appMenuLabels(t: TFunction): AppMenuLabels {
  const app = t('app.name');
  const labels: AppMenuLabels = {};
  for (const id of APP_MENU_LABEL_IDS) labels[id] = t(APP_MENU_LABELS[id].key, { app });
  for (const page of APP_MENU_PAGES) labels[page.path] = t(page.key);
  return labels;
}

/**
 * Follows a page the native menu (or the tray) asked for, the way the rail does: the page's own
 * `activate` runs first (Clone and Saved open the saved-voices tab). Paths the menu does not list
 * are ignored, so the channel cannot open arbitrary routes.
 */
export function openAppMenuPath(
  path: unknown,
  navigate: (to: string) => void | Promise<void>,
): boolean {
  if (typeof path !== 'string' || !APP_MENU_PATHS.includes(path)) return false;
  destinations.find((destination) => destination.to === path)?.activate?.();
  runRendererTask(`App menu: ${path}`, () => navigate(path));
  return true;
}

/** Where shortcuts can fire: the renderer's own keys work everywhere, the rest need the native menu. */
export interface ShortcutHost {
  mac: boolean;
  /** The desktop app, whose main process owns the native menu's accelerators. */
  nativeMenu: boolean;
}

/** The shortcut text to show for an accelerator or renderer key, or undefined when it cannot fire here. */
export function shortcutText(
  { accelerator, key }: { accelerator?: string; key?: string },
  host: ShortcutHost,
): string | undefined {
  if (key) return key;
  if (!accelerator) return undefined;
  if (!host.nativeMenu && !RENDERER_OWNED_ACCELERATORS.includes(accelerator)) return undefined;
  return formatAccelerator(accelerator, host.mac);
}

export interface NavigationEntry {
  /** `page:/dub` or `command:settings`. */
  id: string;
  label: string;
  /** Group heading, translated. */
  group: string;
  icon: LucideIcon;
  shortcut?: string;
  /** A page path, or a command id for actions. */
  path?: string;
  command?: AppCommandId;
  activate?: () => void;
}

/**
 * Every page and app command, in registry order, under the registry's names, icons, groups and
 * shortcuts: the command palette lists exactly these, and the shortcut sheet those with a key.
 */
export function navigationEntries(t: TFunction, host: ShortcutHost): NavigationEntry[] {
  const app = t('app.name');
  const pages = destinations.map((destination): NavigationEntry => {
    const page = APP_MENU_PAGES.find((entry) => entry.path === destination.to)!;
    return {
      id: `page:${destination.to}`,
      label: t(destination.label),
      group: t(groupLabel(destination.group)),
      icon: destination.icon,
      shortcut: shortcutText(
        { accelerator: 'accelerator' in page ? page.accelerator : undefined },
        host,
      ),
      path: destination.to,
      activate: destination.activate,
    };
  });
  const commands = APP_COMMANDS.map((command): NavigationEntry => ({
    id: `command:${command.id}`,
    label: t(APP_MENU_LABELS[command.label].key, { app }),
    group: t('shell.group_app'),
    icon: COMMAND_ICONS[command.id],
    shortcut: shortcutText(
      { accelerator: commandAccelerator(command, host.mac), key: command.key },
      host,
    ),
    path: command.path,
    command: command.path ? undefined : command.id,
  }));
  return [...pages, ...commands];
}

/** The command palette's navigation rows: every entry but the palette itself. */
export function paletteEntries(t: TFunction, host: ShortcutHost): NavigationEntry[] {
  return navigationEntries(t, host).filter(
    (entry) => !APP_COMMANDS.find((command) => `command:${command.id}` === entry.id)?.paletteHidden,
  );
}
