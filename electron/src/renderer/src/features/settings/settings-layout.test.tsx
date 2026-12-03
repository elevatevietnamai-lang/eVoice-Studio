import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Reveal } from '@/components/motion';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SettingsRow } from './settings-layout';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(cleanup);

// jsdom has no layout, so these pin the class contract that keeps rows from collapsing
// (DESIGN.md §8). The browser check is the pronunciation "Add entry" row at 960 px.
function row(props: Partial<Parameters<typeof SettingsRow>[0]> = {}) {
  const { container } = render(
    <TooltipProvider>
      <SettingsRow id="row" title="Add entry" {...props}>
        <input aria-label="term" />
      </SettingsRow>
    </TooltipProvider>,
  );
  const label = container.querySelector('[data-slot="settings-row-label"]')!;
  const controls = container.querySelector('[data-slot="settings-row-controls"]')!;
  return { container, label, controls };
}

it('keeps a floor under the label and lets a wide control group shrink and wrap', () => {
  const { label, controls } = row();
  // Before: the label was `flex-1` (basis 0) and the controls `0 1 auto` at full one-line width,
  // so the label got about 40 px and broke one word per line.
  expect(label.className).toContain('@2xl:min-w-48');
  expect(label.className).toContain('@2xl:flex-[1_1_16rem]');
  expect(controls.className).toContain('@2xl:flex-[0_1_auto]');
  expect(controls.className).toContain('flex-wrap');
  expect(controls.className).toContain('min-w-0');
});

it('keeps a stacked form row stacked at every width', () => {
  const { label, controls, container } = row({ layout: 'stacked' });
  expect(container.innerHTML).not.toContain('@2xl:flex-row');
  expect(label.className).not.toContain('@2xl:min-w-48');
  expect(controls.className).not.toContain('@2xl:justify-end');
});

it('makes a card its own query container', () => {
  const { container } = row({ variant: 'card' });
  expect(container.querySelector('[data-slot="settings-row"]')!.className).toContain('@container');
});

it('puts helper text behind a "?" hint beside the title', () => {
  row({ hint: 'Leave empty for Global.' });
  const hint = screen.getByRole('button', { name: 'common.more_info' });
  expect(hint).toHaveAccessibleDescription('Leave empty for Global.');
  expect(screen.getByRole('heading', { name: 'Add entry' }).parentElement).toContainElement(hint);
});

it('lets a Reveal block shrink inside a flex or grid parent', () => {
  render(
    <Reveal className="basis-full">
      <p>Hugging Face access is required.</p>
    </Reveal>,
  );
  const block = screen.getByText('Hugging Face access is required.').parentElement!;
  expect(block.className).toContain('min-w-0');
  expect(block.className).toContain('basis-full');
});
