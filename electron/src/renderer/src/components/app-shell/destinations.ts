import {
  AudioLinesIcon,
  BlocksIcon,
  BookOpenIcon,
  ClapperboardIcon,
  FilmIcon,
  FingerprintIcon,
  FolderIcon,
  HeartHandshakeIcon,
  KeyboardIcon,
  LayersIcon,
  LayoutDashboardIcon,
  LibraryIcon,
  Maximize2Icon,
  MicIcon,
  MusicIcon,
  PaletteIcon,
  SearchIcon,
  SettingsIcon,
  SquarePlayIcon,
  UsersRoundIcon,
  WandSparklesIcon,
  WorkflowIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';
import {
  APP_MENU_GROUPS,
  APP_MENU_PAGES,
  type AppCommandId,
  type AppMenuGroup,
  type AppMenuPath,
} from '@shared/app-menu';
import { setWorkspace } from '@/lib/store/workspace';

export type DestinationGroup = AppMenuGroup;

export interface WorkspaceDestination {
  to: string;
  /** Short name for the menu. */
  label: string;
  /** Full name for Home cards; the menu label is used when absent. */
  title?: string;
  /** One line under the name, in the menu and on Home. */
  description: string;
  icon: LucideIcon;
  group: DestinationGroup;
  /** Shown as a card on Home. */
  home?: boolean;
  /** Runs when the link is followed. */
  activate?: () => void;
}

const openSaved = () => setWorkspace({ libraryTab: 'voices' });

/**
 * What only the renderer can add to a page of the shared registry (`@shared/app-menu`): its icon
 * and what runs before the link is followed. Keyed by path, so a page added to the registry
 * without an icon fails to compile.
 */
const PAGE_UI: Record<AppMenuPath, { icon: LucideIcon; activate?: () => void }> = {
  '/clone': { icon: FingerprintIcon, activate: openSaved },
  '/design': { icon: WandSparklesIcon },
  '/personas': { icon: UsersRoundIcon, activate: openSaved },
  '/gallery': { icon: LibraryIcon },
  '/stories': { icon: AudioLinesIcon },
  '/audiobook': { icon: BookOpenIcon },
  '/music': { icon: MusicIcon },
  '/dub': { icon: FilmIcon },
  '/editor': { icon: SquarePlayIcon },
  '/promo': { icon: ClapperboardIcon },
  '/channel-kit': { icon: PaletteIcon },
  '/batch': { icon: LayersIcon },
  '/transcriptions': { icon: MicIcon },
  '/calls': { icon: WorkflowIcon },
  '/tools': { icon: WrenchIcon },
  '/integrations': { icon: BlocksIcon },
  '/projects': { icon: FolderIcon },
};

/** The rail's group icons; the palette and the shortcut sheet head their groups with the name. */
export const GROUP_ICONS: Record<AppMenuGroup, LucideIcon> = {
  voice: FingerprintIcon,
  stories: AudioLinesIcon,
  dub: FilmIcon,
  more: WrenchIcon,
  library: FolderIcon,
};

/** One icon per app command, in the rail, the palette and the shortcut sheet alike. */
export const COMMAND_ICONS: Record<AppCommandId, LucideIcon> = {
  home: LayoutDashboardIcon,
  'command-palette': SearchIcon,
  'keyboard-shortcuts': KeyboardIcon,
  'toggle-full-screen': Maximize2Icon,
  settings: SettingsIcon,
  support: HeartHandshakeIcon,
};

/**
 * Every page of the shared registry with its icon: the rail, its group menus, Home and the
 * command palette all read this list, so names, order and icons cannot drift apart.
 */
export const destinations: readonly WorkspaceDestination[] = APP_MENU_PAGES.map((page) => ({
  to: page.path,
  label: page.key,
  title: 'title' in page ? page.title : undefined,
  description: page.description,
  icon: PAGE_UI[page.path].icon,
  group: page.group,
  home: 'home' in page ? page.home : undefined,
  activate: PAGE_UI[page.path].activate,
}));

export const groupLabel = (group: AppMenuGroup): string =>
  APP_MENU_GROUPS.find((entry) => entry.id === group)!.key;

export const inGroup = (group: DestinationGroup) =>
  destinations.filter((destination) => destination.group === group);
