// Adapted from T3 Code's settingsLayout and WorkspacePageContainer (MIT).
// See electron/T3CODE-LICENSE.txt.
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { HelpHint } from '@/components/help-hint';
import { cn } from '@/lib/utils';

export function SettingsContent({
  children,
  fullBleed = false,
}: {
  children: ReactNode;
  fullBleed?: boolean;
}) {
  return (
    <div
      className={cn(
        '@container min-h-0 min-w-0 flex-1',
        fullBleed ? 'overflow-hidden' : 'overflow-y-auto [scrollbar-gutter:stable]',
      )}
    >
      <div
        className={cn(
          'flex w-full min-w-0 flex-col',
          fullBleed ? 'h-full min-h-0' : 'gap-6 px-4 pt-6 pb-12 @xl:px-6',
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function SettingsSection({
  title,
  help,
  children,
  icon: Icon,
  contentVariant = 'rows',
}: {
  title: string;
  /** What the section is for, behind a "?" beside its title (DESIGN.md). */
  help?: ReactNode;
  children: ReactNode;
  icon?: LucideIcon;
  contentVariant?: 'rows' | 'cards';
}) {
  return (
    <section className="min-w-0 space-y-2.5">
      <div className="flex min-h-7 items-center gap-1 px-1">
        <h2 className="flex items-center gap-2 text-sm font-normal tracking-[-0.005em] text-foreground/80">
          {Icon && <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
          {title}
        </h2>
        {help && <HelpHint label={title}>{help}</HelpHint>}
      </div>
      <div
        className={cn(
          contentVariant === 'rows'
            ? 'glass-panel overflow-hidden rounded-(--card-radius) border border-border bg-card [&>*+*]:border-t [&>*+*]:border-border/50'
            : 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3',
        )}
      >
        {children}
      </div>
    </section>
  );
}

export function SettingsRow({
  className,
  id,
  title,
  titleHidden = false,
  description,
  help,
  children,
  variant = 'row',
  layout = 'inline',
  active = false,
}: {
  className?: string;
  id: string;
  title: ReactNode;
  titleHidden?: boolean;
  /** Status, values and what the user agrees to: stays visible under the title. */
  description?: ReactNode;
  /**
   * What the setting does, behind a "?" beside the title (DESIGN.md). It sits next to the
   * heading, not inside it, so the control group's accessible name stays the title alone.
   */
  help?: ReactNode;
  children: ReactNode;
  variant?: 'row' | 'card';
  /**
   * `inline` puts the controls beside the label once the pane is wide enough; `stacked` keeps
   * them under it at every width. Use `stacked` for a form row of several fields (DESIGN.md §8).
   */
  layout?: 'inline' | 'stacked';
  active?: boolean;
}) {
  const inline = variant === 'row' && layout === 'inline';
  return (
    <div
      data-slot="settings-row"
      data-active={active || undefined}
      className={cn(
        'min-w-0 px-4 py-3',
        // A card is its own query container: `@` classes inside it follow the card's width,
        // not the page's (DESIGN.md §8).
        variant === 'card' &&
          '@container glass-panel min-h-40 rounded-(--card-radius) border border-border bg-card data-[active]:border-foreground/40',
        className,
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-col items-stretch gap-3',
          inline && '@2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-x-8',
          variant === 'card' && 'h-full',
        )}
      >
        {/* The label keeps a 12 rem floor beside the controls, so a wide control group wraps
            instead of crushing the title into one word per line (DESIGN.md §8). */}
        <div
          data-slot="settings-row-label"
          className={cn(
            'min-w-0 flex-1 space-y-1',
            inline && '@2xl:flex-[1_1_16rem] @2xl:min-w-48',
          )}
        >
          {help && !titleHidden ? (
            <div className="flex min-w-0 items-center gap-1">
              <h3
                tabIndex={-1}
                id={id}
                className="min-h-5 min-w-0 text-sm font-medium tracking-[-0.005em]"
              >
                {title}
              </h3>
              <HelpHint label={typeof title === 'string' ? title : ''}>{help}</HelpHint>
            </div>
          ) : (
            <h3
              tabIndex={-1}
              id={id}
              className={
                titleHidden ? 'sr-only' : 'min-h-5 text-sm font-medium tracking-[-0.005em]'
              }
            >
              {title}
            </h3>
          )}
          {description && (
            <div
              className={cn(
                'text-[13px] leading-[1.45] text-muted-foreground',
                variant === 'card' && '[overflow-wrap:anywhere]',
              )}
            >
              {description}
            </div>
          )}
        </div>
        <div
          role="group"
          aria-labelledby={id}
          data-slot="settings-row-controls"
          className={cn(
            'flex min-w-0 max-w-full flex-wrap items-center gap-2 [&_input]:max-w-full [&_button]:max-w-full',
            inline && '@2xl:flex-[0_1_auto] @2xl:justify-end',
            variant === 'card' && 'mt-auto justify-start',
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function SettingsRowsSkeleton({ label, rows = 2 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border/50">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex min-h-14 items-center gap-6 px-4 py-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-full max-w-52 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            <div className="h-2.5 w-full max-w-72 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
          </div>
          <div className="h-7 w-20 shrink-0 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  );
}
