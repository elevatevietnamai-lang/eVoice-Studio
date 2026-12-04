/**
 * "Open in editor": copies the Promo draft to a new video editor project on
 * disk and opens the editor on it. The draft itself is left as it was.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { FilmIcon, LoaderCircleIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiJson, describeError } from '@/lib/api/client';
import { createOnDisk, diskStore } from '@/features/video-editor/disk-library';
import { projectFromPromo } from '@/features/video-editor/from-promo';
import { NO_GRID, type BeatGrid } from './beat-grid';
import type { PromoDraft } from './promo-model';

export function OpenInEditor({ draft }: { draft: PromoDraft }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      let grid: BeatGrid = NO_GRID;
      if (draft.snapToBeats && draft.music && draft.shots.length > 1)
        grid = await apiJson<BeatGrid>(`/promo/beats/${encodeURIComponent(draft.music.id)}`);
      await createOnDisk(diskStore, projectFromPromo(draft, grid, t('promo.title')));
      await navigate({ to: '/editor' });
    } catch (cause) {
      setError(t('promo.open_in_editor_failed', { message: describeError(cause) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="ml-auto"
        disabled={busy || !draft.shots.length}
        title={t('promo.open_in_editor_hint')}
        onClick={() => void open()}
      >
        {busy ? <LoaderCircleIcon className="animate-spin motion-reduce:animate-none" aria-hidden /> : <FilmIcon />}
        {t('promo.open_in_editor')}
      </Button>
      {error && (
        <span role="alert" className="min-w-0 truncate text-xs text-destructive">
          {error}
        </span>
      )}
    </>
  );
}
