import { useId, useState, type ReactNode } from 'react';
import { CircleHelpIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from 'cn';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

/**
 * The one "?" help hint (DESIGN.md §4): explanatory helper text sits behind a small icon button
 * next to the label it explains, instead of a paragraph under it. It opens on hover, keyboard
 * focus and click or tap, and closes on Escape, when the pointer leaves or when focus moves on. The text also stays in the DOM, visually hidden
 * and wired to the button with `aria-describedby`, so screen readers read it without opening the
 * popup. Warnings and errors a person must see at once stay visible text, never a hint.
 */
function HelpHint({
  children,
  label,
  className,
}: {
  children: ReactNode;
  /** Accessible name of the button; defaults to "More info". */
  label?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        render={
          <button
            type="button"
            data-slot="help-hint"
            aria-label={label ?? t('common.more_info')}
            aria-describedby={descriptionId}
            // Click or tap only opens: a mouse has already opened it on hover, so a toggle would
            // close it under the pointer. Escape, leaving or moving focus away closes it.
            onClick={() => setOpen(true)}
            className={cn(
              'inline-flex size-5 shrink-0 cursor-help items-center justify-center rounded-full align-middle text-muted-foreground outline-none transition-colors duration-200 ease-(--ease-standard) hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none [&_svg]:size-3.5',
              className,
            )}
          />
        }
      >
        <CircleHelpIcon aria-hidden="true" />
      </TooltipTrigger>
      <span id={descriptionId} className="sr-only">
        {children}
      </span>
      <TooltipContent surface="theme" className="block max-w-72 text-left leading-[1.45]">
        {children}
      </TooltipContent>
    </Tooltip>
  );
}

export { HelpHint };
