import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
  }),
}));

import { emptyDraft } from './promo-model';
import { StillExport } from './still-export';

afterEach(() => {
  cleanup();
  delete (window as { voicestudio?: unknown }).voicestudio;
});

function bridge(renderStill: (input: unknown) => Promise<unknown>) {
  const spy = vi.fn(renderStill);
  (window as { voicestudio?: unknown }).voicestudio = { promo: { renderStill: spy } };
  return spy;
}

const media = {
  id: 'aaaaaaaaaaaaaaaa.png',
  kind: 'image',
  name: 'still-thumbnail.png',
  duration: 0,
  width: 1280,
  height: 720,
  url: '/promo/media/aaaaaaaaaaaaaaaa.png',
};

describe('StillExport', () => {
  it('says stills need the desktop app in a browser', () => {
    render(<StillExport draft={emptyDraft()} busy={false} />);
    expect(screen.getByText('promo.still_desktop_only')).toBeTruthy();
  });

  it('exports a still with the draft logo and offers the PNG', async () => {
    const renderStill = bridge(async () => ({ ok: true, media }));
    const draft = {
      ...emptyDraft(),
      logo: { ...media, id: '0123456789abcdef.png', name: 'logo.png' },
    } as ReturnType<typeof emptyDraft>;
    render(<StillExport draft={draft} busy={false} />);
    const button = () =>
      screen.getByText('promo.still_export').closest('button') as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('promo.still_text'), {
      target: { value: '  Summer sale ' },
    });
    fireEvent.change(screen.getByLabelText('promo.still_badge'), { target: { value: '-30%' } });
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByRole('img')).toBeTruthy());
    expect(renderStill.mock.calls[0][0]).toMatchObject({
      template: 'thumbnail',
      title: 'Summer sale',
      subtitle: '',
      badge: '-30%',
      logoId: '0123456789abcdef.png',
    });
    const link = screen.getByText(/promo.still_download/).closest('a') as HTMLAnchorElement;
    expect(link.getAttribute('download')).toBe('still-thumbnail.png');
  });

  it('explains a refused input', async () => {
    bridge(async () => ({ ok: false, code: 'invalid_input', detail: 'title' }));
    render(<StillExport draft={emptyDraft()} busy={false} />);
    fireEvent.change(screen.getByLabelText('promo.still_text'), { target: { value: 'X' } });
    fireEvent.click(screen.getByText('promo.still_export'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('promo.still_error_invalid_input'),
    );
  });
});
