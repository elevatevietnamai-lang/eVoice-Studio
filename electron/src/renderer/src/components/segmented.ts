/**
 * Nested corners stay concentric (DESIGN.md): an inner corner equals the outer corner minus the
 * inset between them, so the two curves run parallel.
 *
 * - Segmented frame: 12 px frame (the card corner), 4 px inset, 8 px items. Each item keeps the
 *   control corner of a lone Button, so it never reads squarer than the buttons beside it.
 *   The look of TabsList and ToggleGroup, for groups built from Buttons.
 * - Chip tray: the same 12/4/8 corners around a wrapping set of chips.
 *
 * Items never run into each other: a text item whose label does not fit wraps inside itself and
 * grows taller (never below its size's height) instead of spilling over its neighbour; icon-only
 * items (`icon-*` sizes) stay square. Buttons are
 * `shrink-0 whitespace-nowrap` on their own, so in a `grid-cols-N` or `flex-1` row a long
 * translated label drew over the next item.
 *
 * Call sites add only layout (flex, grid, wrap, width); the frame sets its items' corners and fit.
 */
export const segmentedItemFitClass =
  '[&>[data-size=xs]]:min-w-0 [&>[data-size=xs]]:shrink [&>[data-size=xs]]:whitespace-normal [&>[data-size=xs]]:text-center [&>[data-size=xs]]:[text-wrap:balance] [&>[data-size=xs]]:h-auto [&>[data-size=xs]]:min-h-6 [&>[data-size=sm]]:min-w-0 [&>[data-size=sm]]:shrink [&>[data-size=sm]]:whitespace-normal [&>[data-size=sm]]:text-center [&>[data-size=sm]]:[text-wrap:balance] [&>[data-size=sm]]:h-auto [&>[data-size=sm]]:min-h-7 [&>[data-size=default]]:min-w-0 [&>[data-size=default]]:shrink [&>[data-size=default]]:whitespace-normal [&>[data-size=default]]:text-center [&>[data-size=default]]:[text-wrap:balance] [&>[data-size=default]]:h-auto [&>[data-size=default]]:min-h-8';

/**
 * The chosen item is raised like a ToggleGroup's pressed item and the active tab (DESIGN.md):
 * `bg-background`, or `bg-control-fill` with the 1 px input edge in dark. A `secondary` Button
 * alone is `bg-secondary`, the same colour as the `bg-muted` frame, so the choice did not show.
 */
export const segmentedChosenClass =
  '[&>[data-variant=secondary]]:bg-background [&>[data-variant=secondary]]:text-foreground dark:[&>[data-variant=secondary]]:border-input dark:[&>[data-variant=secondary]]:bg-control-fill';

export const segmentedFrameClass = `gap-1 rounded-(--card-radius) bg-muted p-1 [&>*]:rounded-lg ${segmentedItemFitClass} ${segmentedChosenClass}`;

export const chipTrayClass = `gap-1 rounded-(--card-radius) border border-border/50 bg-muted/15 p-1 [&>*]:rounded-lg ${segmentedItemFitClass} ${segmentedChosenClass}`;
