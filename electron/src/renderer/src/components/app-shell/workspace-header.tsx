import { Children, isValidElement, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CommandSearch } from './command-search';
import { cn } from '@/lib/utils';
import { isMac } from '@/components/bridge';
import { usePanelTitles } from '@/lib/store/workspace';

export function WorkspaceHeader({ children }: { children: ReactNode }) {
  // When the page's own panel already shows this heading at the top of the panel column, the
  // heading stays for screen readers only, so the page is named once. Other panels (the voice
  // library beside Home) leave it visible.
  const titles = usePanelTitles();
  const header = useRef<HTMLElement>(null);
  const [named, setNamed] = useState(false);
  useLayoutEffect(() => {
    const heading = header.current?.querySelector(':scope > h1')?.textContent?.trim();
    setNamed(Boolean(heading) && titles.includes(heading!));
  }, [titles, children]);
  return (
    <header
      ref={header}
      className={cn(
        'workspace-titlebar relative flex shrink-0 items-center gap-3 border-b border-border/50 px-5',
        !isMac() && 'native-controls-right',
        named && '[&>h1]:sr-only',
      )}
    >
      {withSearch(children)}
    </header>
  );
}

/**
 * Puts the search field in the header's flow, before the first right-hand
 * action (the first child with `ml-auto`), so it sits between the title and
 * the actions and can never cover them. Without such a child it goes last,
 * on the right.
 */
function withSearch(children: ReactNode): ReactNode {
  const items = Children.toArray(children);
  const actions = items.findIndex(
    (item) => isValidElement<{ className?: unknown }>(item) && typeof item.props.className === 'string' && /(^|\s)ml-auto(\s|$)/.test(item.props.className),
  );
  if (actions < 0) return [...items, <CommandSearch key="search" className="ml-auto" />];
  return [...items.slice(0, actions), <CommandSearch key="search" className="mx-auto" />, ...items.slice(actions)];
}
