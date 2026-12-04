/**
 * The editor's state when its GPU compositor cannot draw: the preview would
 * stay black and an export would be empty frames, so it says so, export is
 * off, and the desktop app offers to reset the graphics cache and restart.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LoaderCircleIcon, RotateCcwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getBridge } from '@/components/bridge';
import {
  compositorHealth,
  onCompositorHealth,
  type CompositorHealth,
} from '@/lib/opencut/compositor-health';

export function useCompositorHealth(): CompositorHealth {
  const [health, setHealth] = useState(compositorHealth);
  useEffect(() => {
    setHealth(compositorHealth());
    return onCompositorHealth(setHealth);
  }, []);
  return health;
}

export function GpuProblem({ health }: { health: CompositorHealth }) {
  const { t } = useTranslation();
  const [resetting, setResetting] = useState(false);
  const [failed, setFailed] = useState(false);
  if (health.state !== 'broken') return null;
  const gpu = getBridge()?.gpu;
  const reset = async () => {
    if (!gpu) return;
    setResetting(true);
    setFailed(false);
    try {
      await gpu.resetCacheAndRestart();
    } catch {
      setFailed(true);
      setResetting(false);
    }
  };
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
    >
      <span className="min-w-0 flex-1 text-destructive">
        {t('editor.gpu_unavailable')}{' '}
        {gpu ? t('editor.gpu_reset_hint') : t('editor.gpu_reload_hint')}
        {failed ? ` ${t('editor.gpu_reset_failed')}` : ''}
      </span>
      {gpu && (
        <Button size="sm" variant="outline" disabled={resetting} onClick={() => void reset()}>
          {resetting ? (
            <LoaderCircleIcon className="animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <RotateCcwIcon />
          )}
          {t('editor.gpu_reset')}
        </Button>
      )}
    </div>
  );
}
