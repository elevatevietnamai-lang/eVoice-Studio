/**
 * The desktop application menu, shared by Electron main (which builds the native menu) and the
 * renderer (which translates its labels and follows its navigation). Main cannot import the
 * renderer catalog, so the renderer sends the translated labels over `APP_MENU_LABELS_CHANNEL`;
 * the English fallbacks here cover the moments before it does and must equal `en.json`
 * (`app-menu-labels.test.ts`).
 */

/** Renderer → main: translated labels, keyed by `AppMenuLabelId`. */
export const APP_MENU_LABELS_CHANNEL = 'app-menu:labels';
/** Renderer → main: open the whole menu at a window point (Windows and Linux menu button). */
export const APP_MENU_POPUP_CHANNEL = 'app-menu:popup';
/** Main → renderer: a menu command the renderer owns (not a page). */
export const APP_MENU_ACTION_CHANNEL = 'app-menu:action';
/** Main → renderer: open a page. The channel the tray already uses. */
export const APP_NAVIGATE_CHANNEL = 'app:navigate';

export type AppMenuAction = 'command-palette' | 'keyboard-shortcuts';
export const APP_MENU_ACTIONS: readonly AppMenuAction[] = ['command-palette', 'keyboard-shortcuts'];

/**
 * The rail's feature groups, in the rail's order. Every menu that lists pages (rail, Go menu,
 * command palette, keyboard shortcuts) groups and orders them by this list.
 */
export const APP_MENU_GROUPS = [
  { id: 'voice', key: 'nav.voice' },
  { id: 'stories', key: 'nav.stories' },
  { id: 'dub', key: 'nav.dub' },
  { id: 'more', key: 'nav.more' },
  { id: 'library', key: 'projects.title' },
] as const;
export type AppMenuGroup = (typeof APP_MENU_GROUPS)[number]['id'];

export interface AppMenuPage {
  /** The page's route. `app-navigation.test.ts` fails when a route is in no menu. */
  path: string;
  /** i18n key of the page's name in every menu. */
  key: string;
  fallback: string;
  /** i18n key of the one line under the name (rail menus, Home cards). */
  description: string;
  /** i18n key of a longer name for Home cards; `key` when absent. */
  title?: string;
  /** Shown as a card on Home. The first three are Home's primary actions. */
  home?: boolean;
  /** Electron accelerator. */
  accelerator?: string;
  group: AppMenuGroup;
}

/**
 * THE registry of pages: the rail, its group menus, Home, the native Go menu, the command palette
 * and the keyboard-shortcut sheet all read this list, so a page has one name, one icon
 * (`destinations.ts`, typed by path), one group and one shortcut everywhere. Order is menu order;
 * pages of a group stay together. Digits go to the main features.
 */
export const APP_MENU_PAGES = [
  {
    path: '/clone',
    key: 'nav.clone_short',
    fallback: 'Clone',
    title: 'nav.clone',
    description: 'clone.reference_hint',
    home: true,
    accelerator: 'CmdOrCtrl+1',
    group: 'voice',
  },
  {
    path: '/design',
    key: 'designWorkspace.title',
    fallback: 'Design',
    description: 'homeUi.design',
    home: true,
    accelerator: 'CmdOrCtrl+2',
    group: 'voice',
  },
  {
    path: '/personas',
    key: 'nav.saved',
    fallback: 'Saved',
    description: 'homeUi.saved',
    group: 'voice',
  },
  {
    path: '/gallery',
    key: 'nav.gallery',
    fallback: 'Gallery',
    description: 'gallery.subtitle',
    home: true,
    group: 'voice',
  },
  {
    path: '/stories',
    key: 'nav.stories',
    fallback: 'Stories',
    description: 'homeUi.stories',
    home: true,
    accelerator: 'CmdOrCtrl+8',
    group: 'stories',
  },
  {
    path: '/audiobook',
    key: 'audiobook.title',
    fallback: 'Audiobook',
    description: 'homeUi.audiobook',
    home: true,
    group: 'stories',
  },
  {
    path: '/music',
    key: 'musicStudio.title',
    fallback: 'Music Studio',
    description: 'homeUi.music',
    home: true,
    accelerator: 'CmdOrCtrl+5',
    group: 'stories',
  },
  {
    path: '/dub',
    key: 'dubWorkspace.title',
    fallback: 'Dubbing',
    description: 'homeUi.dub',
    home: true,
    accelerator: 'CmdOrCtrl+3',
    group: 'dub',
  },
  {
    path: '/editor',
    key: 'editor.title',
    fallback: 'Video editor',
    description: 'editor.description',
    home: true,
    accelerator: 'CmdOrCtrl+7',
    group: 'dub',
  },
  {
    path: '/promo',
    key: 'promo.title',
    fallback: 'Promo video',
    description: 'promo.description',
    home: true,
    accelerator: 'CmdOrCtrl+6',
    group: 'dub',
  },
  {
    path: '/channel-kit',
    key: 'channelKit.title',
    fallback: 'Channel',
    description: 'channelKit.menu_description',
    group: 'dub',
  },
  {
    path: '/batch',
    key: 'nav.batch_dub',
    fallback: 'Batch Dubbing',
    description: 'homeUi.batch',
    group: 'dub',
  },
  {
    path: '/transcriptions',
    key: 'nav.transcribe',
    fallback: 'Transcribe',
    description: 'homeUi.transcribe',
    home: true,
    accelerator: 'CmdOrCtrl+4',
    group: 'more',
  },
  {
    path: '/calls',
    key: 'workflows.title',
    fallback: 'Workflows',
    description: 'workflows.description',
    home: true,
    group: 'more',
  },
  {
    path: '/tools',
    key: 'tools.title',
    fallback: 'Tools',
    description: 'tools.desc',
    home: true,
    group: 'more',
  },
  {
    path: '/integrations',
    key: 'integrationCatalog.title',
    fallback: 'Integrations',
    description: 'integrationCatalog.description',
    group: 'more',
  },
  {
    path: '/projects',
    key: 'projects.title',
    fallback: 'Projects',
    description: 'homeUi.projects',
    accelerator: 'CmdOrCtrl+9',
    group: 'library',
  },
] as const satisfies readonly AppMenuPage[];
export type AppMenuPath = (typeof APP_MENU_PAGES)[number]['path'];

export const APP_MENU_HOME = '/';
export const APP_MENU_SETTINGS = '/settings';
/** Shortcuts for Home and Settings, shown in the menu and in the rail's tooltips. */
export const APP_MENU_HOME_ACCELERATOR = 'CmdOrCtrl+Shift+H';
export const APP_MENU_SETTINGS_ACCELERATOR = 'CmdOrCtrl+,';

/**
 * An Electron accelerator as the user reads it: `CmdOrCtrl+Shift+H` is `⌘⇧H` on macOS and
 * `Ctrl+Shift+H` elsewhere.
 */
export function formatAccelerator(accelerator: string, mac: boolean): string {
  const parts = accelerator.split('+').map((part) => {
    const key = part.toLowerCase();
    if (key === 'cmdorctrl' || key === 'commandorcontrol') return mac ? '⌘' : 'Ctrl';
    if (key === 'command' || key === 'cmd') return mac ? '⌘' : 'Win';
    if (key === 'control' || key === 'ctrl') return mac ? '⌃' : 'Ctrl';
    if (key === 'shift') return mac ? '⇧' : 'Shift';
    if (key === 'alt' || key === 'option') return mac ? '⌥' : 'Alt';
    return part.length === 1 ? part.toUpperCase() : part;
  });
  return parts.join(mac ? '' : '+');
}
export const APP_MENU_SUPPORT = '/settings/support';

/** Every path the menu may ask the renderer to open. */
export const APP_MENU_PATHS: readonly string[] = [
  APP_MENU_HOME,
  ...APP_MENU_PAGES.map((page) => page.path),
  APP_MENU_SETTINGS,
  APP_MENU_SUPPORT,
];

/** Menu labels other than the pages, with their i18n key and English text. */
export const APP_MENU_LABELS = {
  menu: { key: 'appMenu.menu', fallback: 'Menu' },
  file: { key: 'appMenu.file', fallback: 'File' },
  edit: { key: 'appMenu.edit', fallback: 'Edit' },
  view: { key: 'appMenu.view', fallback: 'View' },
  go: { key: 'appMenu.go', fallback: 'Go' },
  window: { key: 'appMenu.window', fallback: 'Window' },
  help: { key: 'appMenu.help', fallback: 'Help' },
  about: { key: 'appMenu.about', fallback: 'About {{app}}' },
  services: { key: 'appMenu.services', fallback: 'Services' },
  hide: { key: 'appMenu.hide', fallback: 'Hide {{app}}' },
  hideOthers: { key: 'appMenu.hide_others', fallback: 'Hide Others' },
  showAll: { key: 'appMenu.show_all', fallback: 'Show All' },
  quit: { key: 'appMenu.quit', fallback: 'Quit {{app}}' },
  exit: { key: 'appMenu.exit', fallback: 'Exit' },
  closeWindow: { key: 'appMenu.close_window', fallback: 'Close Window' },
  minimize: { key: 'windowControls.minimize', fallback: 'Minimize' },
  maximize: { key: 'windowControls.maximize', fallback: 'Maximize' },
  front: { key: 'appMenu.bring_all_to_front', fallback: 'Bring All to Front' },
  undo: { key: 'appMenu.undo', fallback: 'Undo' },
  redo: { key: 'appMenu.redo', fallback: 'Redo' },
  cut: { key: 'appMenu.cut', fallback: 'Cut' },
  copy: { key: 'appMenu.copy', fallback: 'Copy' },
  paste: { key: 'appMenu.paste', fallback: 'Paste' },
  selectAll: { key: 'appMenu.select_all', fallback: 'Select All' },
  commandPalette: { key: 'appMenu.command_palette', fallback: 'Command Palette…' },
  keyboardShortcuts: { key: 'keyboard.title', fallback: 'Keyboard shortcuts' },
  toggleFullScreen: { key: 'appMenu.toggle_full_screen', fallback: 'Toggle Full Screen' },
  home: { key: 'nav.home', fallback: 'Home' },
  settings: { key: 'appMenu.settings', fallback: 'Settings…' },
  support: { key: 'donate.title', fallback: 'Support' },
} as const;

export type AppMenuLabelId = keyof typeof APP_MENU_LABELS;
export const APP_MENU_LABEL_IDS = Object.keys(APP_MENU_LABELS) as AppMenuLabelId[];

/** Translated labels: every `AppMenuLabelId` plus every page path. */
export type AppMenuLabels = Record<string, string>;

/** Text values may carry `{{app}}`, the product name. */
export function englishAppMenuLabels(app: string): AppMenuLabels {
  const labels: AppMenuLabels = {};
  for (const id of APP_MENU_LABEL_IDS)
    labels[id] = APP_MENU_LABELS[id].fallback.replaceAll('{{app}}', app);
  for (const page of APP_MENU_PAGES) labels[page.path] = page.fallback;
  return labels;
}

/** Shortcuts the renderer already handles itself; the menu only shows them. */
export const RENDERER_OWNED_ACCELERATORS: readonly string[] = ['CmdOrCtrl+,', 'CmdOrCtrl+K'];

export type AppCommandId =
  | 'home'
  | 'command-palette'
  | 'keyboard-shortcuts'
  | 'toggle-full-screen'
  | 'settings'
  | 'support';

export interface AppCommand {
  id: AppCommandId;
  /** The label every menu shows (`APP_MENU_LABELS`). */
  label: AppMenuLabelId;
  /** Commands that open a page; the others are actions. */
  path?: string;
  /** Electron accelerator (`macAccelerator` on macOS when it differs). */
  accelerator?: string;
  macAccelerator?: string;
  /**
   * A key only the renderer listens for (`?`). Not an accelerator: the native menu does not show
   * it, or macOS would take the key from every text field.
   */
  key?: string;
  /** Not listed in the command palette (the palette itself). */
  paletteHidden?: boolean;
}

/**
 * THE registry of app commands, in menu order. The native menu, the command palette and the
 * keyboard-shortcut sheet list each one under the same label with the same shortcut; OS roles
 * (copy, minimize, quit…) belong to the native menu alone.
 */
export const APP_COMMANDS: readonly AppCommand[] = [
  { id: 'home', label: 'home', path: APP_MENU_HOME, accelerator: APP_MENU_HOME_ACCELERATOR },
  {
    id: 'command-palette',
    label: 'commandPalette',
    accelerator: 'CmdOrCtrl+K',
    paletteHidden: true,
  },
  { id: 'keyboard-shortcuts', label: 'keyboardShortcuts', key: '?' },
  {
    id: 'toggle-full-screen',
    label: 'toggleFullScreen',
    accelerator: 'F11',
    macAccelerator: 'Ctrl+Command+F',
  },
  {
    id: 'settings',
    label: 'settings',
    path: APP_MENU_SETTINGS,
    accelerator: APP_MENU_SETTINGS_ACCELERATOR,
  },
  { id: 'support', label: 'support', path: APP_MENU_SUPPORT, accelerator: 'F1' },
];

export function appCommand(id: AppCommandId): AppCommand {
  return APP_COMMANDS.find((command) => command.id === id)!;
}

/** The accelerator a command uses on this platform. */
export function commandAccelerator(command: AppCommand, mac: boolean): string | undefined {
  return (mac && command.macAccelerator) || command.accelerator;
}
