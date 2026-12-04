import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import {
  APP_COMMANDS,
  APP_MENU_GROUPS,
  APP_MENU_LABELS,
  APP_MENU_PAGES,
  APP_MENU_PATHS,
  RENDERER_OWNED_ACCELERATORS,
  commandAccelerator,
  formatAccelerator,
} from '@shared/app-menu';
import { COMMAND_ICONS, destinations, groupLabel } from '@/components/app-shell/destinations';
import { shortcutSections } from '@/components/keyboard-cheatsheet';
import { routeTree } from '@/routes';
import { navigationEntries, paletteEntries } from './app-menu';

/**
 * Routes no menu lists, each with the reason. A new page fails `every route is in a menu` until it
 * joins the registry (`@shared/app-menu`) or this list.
 */
const NOT_IN_MENU: Record<string, string> = {
  '/pro': 'Plan comparison, opened from Support',
};

interface RouteNode {
  options?: { path?: string; component?: unknown };
  children?: RouteNode[] | Record<string, RouteNode>;
}

/** Top-level pages a user can land on: static paths with a component, Settings sections aside. */
function pageRoutes(): string[] {
  const children = (routeTree as unknown as RouteNode).children ?? [];
  return Object.values(children)
    .filter((route) => route.options?.component)
    .map((route) => route.options!.path!)
    .filter((path) => path.startsWith('/') && !path.includes('$'))
    .filter((path) => !path.startsWith('/settings/') || APP_MENU_PATHS.includes(path));
}

const t = ((key: string, options?: { app?: string }) =>
  options?.app ? `${key}:${options.app}` : key) as unknown as TFunction;
const desktop = { mac: false, nativeMenu: true };
const web = { mac: false, nativeMenu: false };

describe('page registry', () => {
  it('lists every route in a menu', () => {
    const routes = pageRoutes();
    expect(routes.length).toBeGreaterThan(10);
    for (const path of routes)
      expect(
        APP_MENU_PATHS.includes(path) || path in NOT_IN_MENU,
        `${path} is a page no menu lists: add it to APP_MENU_PAGES or NOT_IN_MENU`,
      ).toBe(true);
    for (const path of Object.keys(NOT_IN_MENU)) expect(routes).toContain(path);
  });

  it('only lists paths that are routes', () => {
    const routes = new Set(pageRoutes());
    for (const path of APP_MENU_PATHS)
      expect(routes.has(path) || path === '/settings', path).toBe(true);
  });

  it('keeps each group together, in the rail order', () => {
    const order = APP_MENU_PAGES.map((page) => page.group).filter(
      (group, index, all) => all.indexOf(group) === index,
    );
    expect(order).toEqual(APP_MENU_GROUPS.map((group) => group.id));
  });

  it('gives every accelerator to one item only', () => {
    const all = [
      ...APP_MENU_PAGES.flatMap((page) => ('accelerator' in page ? [page.accelerator] : [])),
      ...APP_COMMANDS.flatMap((command) => (command.accelerator ? [command.accelerator] : [])),
    ];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('command palette', () => {
  it('lists every page and command under the registry name, icon, group and order', () => {
    const entries = paletteEntries(t, desktop);
    expect(entries.map((entry) => entry.id)).toEqual([
      ...APP_MENU_PAGES.map((page) => `page:${page.path}`),
      ...APP_COMMANDS.filter((command) => !command.paletteHidden).map(
        (command) => `command:${command.id}`,
      ),
    ]);
    for (const destination of destinations) {
      const entry = entries.find(
        (item) => item.path === destination.to && item.id.startsWith('page:'),
      )!;
      expect(entry).toMatchObject({
        label: destination.label,
        icon: destination.icon,
        group: groupLabel(destination.group),
      });
    }
    for (const command of APP_COMMANDS.filter((item) => !item.paletteHidden))
      expect(entries.find((entry) => entry.id === `command:${command.id}`)).toMatchObject({
        icon: COMMAND_ICONS[command.id],
        label: t(APP_MENU_LABELS[command.label].key, { app: 'app.name' }),
      });
  });

  it('shows the same shortcut the native menu shows', () => {
    const entries = navigationEntries(t, desktop);
    for (const page of APP_MENU_PAGES)
      expect(entries.find((entry) => entry.id === `page:${page.path}`)!.shortcut).toBe(
        'accelerator' in page ? formatAccelerator(page.accelerator, false) : undefined,
      );
    for (const command of APP_COMMANDS) {
      const accelerator = commandAccelerator(command, false);
      expect(entries.find((entry) => entry.id === `command:${command.id}`)!.shortcut).toBe(
        command.key ?? (accelerator ? formatAccelerator(accelerator, false) : undefined),
      );
    }
  });

  it('shows menu shortcuts only where the native menu can fire them', () => {
    for (const entry of navigationEntries(t, web).filter((item) => item.shortcut))
      expect(
        entry.shortcut === '?' ||
          RENDERER_OWNED_ACCELERATORS.some(
            (accelerator) => formatAccelerator(accelerator, false) === entry.shortcut,
          ),
        entry.id,
      ).toBe(true);
  });
});

describe('keyboard shortcut sheet', () => {
  it('lists every page and command shortcut of the registry', () => {
    const shown = shortcutSections(t, desktop).flatMap((section) =>
      section.shortcuts.map((shortcut) => `${shortcut.label}=${shortcut.keys.join('+')}`),
    );
    for (const entry of navigationEntries(t, desktop).filter((item) => item.shortcut))
      expect(shown).toContain(`${entry.label}=${entry.shortcut}`);
  });

  it('lists every key the dub timeline handles', () => {
    const fs = (
      globalThis as unknown as {
        process: { getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, enc: 'utf8'): string } };
      }
    ).process.getBuiltinModule('node:fs');
    const dir = 'src/renderer/src/features/dub/timeline';
    const workspace = fs.readFileSync(`${dir}/timeline-workspace.tsx`, 'utf8');
    const track = fs.readFileSync(`${dir}/track-subtitles.tsx`, 'utf8');
    // Single keys the timeline announces (modifier combos such as Control+B are left out).
    const handled = new Set(
      [...workspace.matchAll(/aria-keyshortcuts="([^"]+)"/g)]
        .flatMap((match) => match[1].split(' '))
        .filter((key) => !key.includes('+')),
    );
    if (/event\.key === 'Delete'/.test(track)) handled.add('Delete');
    if (/toLowerCase\(\) === 's'/.test(track)) handled.add('S');
    expect(handled.size).toBeGreaterThanOrEqual(8);
    const timeline = shortcutSections(t, desktop).find((section) => section.id === 'timeline');
    const listed = new Set(timeline?.shortcuts.flatMap((shortcut) => shortcut.keys));
    expect([...handled].filter((key) => !listed.has(key))).toEqual([]);
  });
});
