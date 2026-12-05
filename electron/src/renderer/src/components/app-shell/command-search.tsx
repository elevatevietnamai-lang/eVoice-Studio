import { SearchIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isMac } from '@/components/bridge';
import { Kbd } from '@/components/ui/kbd';
import { cn } from '@/lib/utils';
import { ShellTooltip } from './shell-tooltip';

/**
 * The header's search field: opens the command palette. Wide headers centre it on the window
 * (absolute, so the account corner's width cannot push it off-centre); narrow ones keep a 32px icon
 * button on the right. It sits inside a container-query context, so it follows the pane, not the window.
 */
export function CommandSearch({ className }: { className?: string }) {
  const { t } = useTranslation();
  const label = t('preferences.search');
  return (
    // The wide field already shows "Search…" and its shortcut, so the tooltip says what it finds;
    // the shortcut stays for the narrow icon-only button.
    <ShellTooltip side="bottom" label={t('shell.search_hint')} accelerator="CmdOrCtrl+K">
      <button
        type="button"
        aria-label={label}
        onClick={() => window.dispatchEvent(new Event('voicestudio:commands'))}
        className={cn(
          'app-no-drag group flex size-8 shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
          // In the header's flow (WorkspaceHeader places it), so it shrinks instead of covering the actions.
          '@3xl:w-[min(26rem,38%)] @3xl:min-w-36 @3xl:shrink @3xl:justify-start @3xl:border-input @3xl:bg-control-fill @3xl:px-3',
          className,
        )}
      >
        <SearchIcon className="size-4 shrink-0" aria-hidden="true" />
        <span className="hidden min-w-0 flex-1 truncate text-left text-sm @3xl:block">{label}</span>
        <Kbd className="hidden @3xl:inline-flex">{isMac() ? '⌘K' : 'Ctrl K'}</Kbd>
      </button>
    </ShellTooltip>
  );
}
