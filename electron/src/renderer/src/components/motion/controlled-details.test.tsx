import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DisclosureHelp } from '@/components/help-hint';
import { ControlledDetails } from './controlled-details';

afterEach(cleanup);

function view(open: boolean) {
  return (
    <ControlledDetails open={open} data-testid="card">
      <summary>Title</summary>
      <p>Body</p>
    </ControlledDetails>
  );
}

/**
 * An accordion (What's new), a preset list that closes after a pick and a story input that opens
 * when a script arrives all drove `<details open={state}>`, which snapped. The first render
 * places the card; every later change animates.
 */
it('opens at once on mount, then animates state changes', () => {
  const animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel: vi.fn() }));
  HTMLDetailsElement.prototype.animate = animate as unknown as HTMLElement['animate'];
  const { getByTestId, rerender } = render(view(true));
  const details = getByTestId('card') as HTMLDetailsElement;
  expect(details.open).toBe(true);
  expect(animate).not.toHaveBeenCalled();

  rerender(view(false));
  expect(animate).toHaveBeenCalledTimes(1);
  expect(details.dataset.closing).toBe('true');
  delete (HTMLDetailsElement.prototype as Partial<HTMLDetailsElement>).animate;
});

/** Dub cast, burned-in subtitles and the story input sit inside a `?` hint wrapper. */
it('works inside DisclosureHelp, which finds the summary through the real <details>', () => {
  const animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel: vi.fn() }));
  HTMLDetailsElement.prototype.animate = animate as unknown as HTMLElement['animate'];
  const card = (open: boolean) => (
    <DisclosureHelp label="Cast" help="Drag a voice onto a speaker">
      {view(open)}
    </DisclosureHelp>
  );
  const { getByTestId, rerender } = render(card(false));
  const details = getByTestId('card') as HTMLDetailsElement;
  expect(details.querySelector('summary')!.style.paddingInlineEnd).not.toBe('');
  rerender(card(true));
  expect(details.open).toBe(true);
  expect(animate).toHaveBeenCalledTimes(1);
  delete (HTMLDetailsElement.prototype as Partial<HTMLDetailsElement>).animate;
});
