import type { ComponentProps } from 'react';
import { useDetailsOpen } from '@/lib/details-motion';

/**
 * A `<details>` whose open state lives in React (an accordion, a remembered state). A plain
 * `open` prop snaps the card when the state changes; this one animates like a click
 * (lib/details-motion.ts) and reports clicks and keyboard toggles through `onOpenChange`.
 */
export function ControlledDetails({
  open,
  onOpenChange,
  ...props
}: Omit<ComponentProps<'details'>, 'open' | 'onToggle' | 'ref'> & {
  open: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const ref = useDetailsOpen(open);
  return (
    <details ref={ref} onToggle={(event) => onOpenChange?.(event.currentTarget.open)} {...props} />
  );
}
