import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HelpHint } from './help-hint';
import { TooltipProvider } from './tooltip';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(cleanup);

function renderHint() {
  return render(
    <TooltipProvider>
      <HelpHint>Leave empty for Global.</HelpHint>
    </TooltipProvider>,
  );
}

it('is a named button whose text screen readers reach without opening it', () => {
  renderHint();
  const button = screen.getByRole('button', { name: 'common.more_info' });
  expect(button).toHaveAttribute('type', 'button');
  expect(button).toHaveAccessibleDescription('Leave empty for Global.');
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('opens on click or tap, stays open on a second click and closes on Escape', async () => {
  renderHint();
  const button = screen.getByRole('button', { name: 'common.more_info' });
  await act(async () => fireEvent.click(button));
  expect(document.querySelector('[data-slot="tooltip-content"]')).toHaveTextContent(
    'Leave empty for Global.',
  );
  // A mouse opens it on hover first, so a click must not toggle it shut under the pointer.
  await act(async () => fireEvent.click(button));
  expect(button).toHaveAttribute('data-popup-open');
  await act(async () => fireEvent.keyDown(button, { key: 'Escape' }));
  expect(button).not.toHaveAttribute('data-popup-open');
});
