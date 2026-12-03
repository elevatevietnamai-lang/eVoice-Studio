import { NativeDictationSync } from '@/hooks/use-native-dictation';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { GenerationProvider } from '@/hooks/use-generate';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MotionProvider } from '@/components/motion';
import { WindowControls } from '@/components/app-shell/window-controls';
import { queryClient } from '@/lib/query';
import { router } from './router';
import { ErrorBoundary } from '@/components/error-boundary';
import { toast } from 'sonner';
import { AnalyticsConsentBanner, AnalyticsRuntime } from '@/components/analytics-consent';
import { CloudSyncRuntime } from '@/features/account/cloud-sync-runtime';
import { getBridge } from '@/components/bridge';
import { FirstSoundHandoff } from '@/components/first-sound-handoff';
import { stepAppearanceScale } from '@/hooks/use-appearance';
import { recordRouteBreadcrumb } from '@/lib/report-breadcrumb';
import { ModelInstallSync } from '@/hooks/use-model-install-sync';
import { RealtimeEventSync } from '@/hooks/use-realtime-events';
import { GenerateBudgetSync } from '@/hooks/use-generate-budget-sync';
import { runRendererTask } from '@/lib/global-error-recovery';
import { appMenuLabels, openAppMenuPath, SHORTCUTS_EVENT } from '@/lib/app-menu';
import { WebAuthGate } from '@/components/web-auth-gate';
import { ModelLicenceGate } from '@/features/settings/model-licence-acceptance';

const notifiedUpdates = new Set<string>();

function UpdateNotifier() {
  const { t } = useTranslation();
  useEffect(() => {
    const updates = getBridge()?.updates;
    if (!updates) return;
    return updates.onState((state) => {
      if (
        (state.status !== 'available' && state.status !== 'downloaded') ||
        !state.availableVersion ||
        notifiedUpdates.has(state.availableVersion)
      )
        return;
      notifiedUpdates.add(state.availableVersion);
      toast.info(t('update.toast_available', { version: state.availableVersion }), {
        action: {
          label: t('common.open'),
          onClick: () =>
            runRendererTask('Navigate to updates', () =>
              router.navigate({ to: '/settings/updates' }),
            ),
        },
      });
    });
  }, [t]);
  return null;
}

export function App() {
  const { t } = useTranslation();
  useEffect(() => {
    const record = () => recordRouteBreadcrumb();
    record();
    window.addEventListener('hashchange', record);
    return () => window.removeEventListener('hashchange', record);
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const direction =
        event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0'
          ? 0
          : event.key === '-' || event.code === 'Minus' || event.code === 'NumpadSubtract'
            ? -1
            : event.key === '+' || event.code === 'Equal' || event.code === 'NumpadAdd'
              ? 1
              : null;
      if (direction === null) return;
      event.preventDefault();
      event.stopPropagation();
      stepAppearanceScale(direction);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
  useEffect(() => {
    void window.voicestudio?.capture
      ?.labels({
        show: `${t('common.open')} ${t('app.name')}`,
        start: t('transcriptions.capture'),
        stop: t('clone.stop_recording'),
        settings: t('nav.settings'),
        exit: t('crash.field_exit'),
      })
      .catch(() => {});
  }, [t]);
  useEffect(() => {
    const app = getBridge()?.app;
    if (!app) return;
    return app.onNavigate((path) => {
      openAppMenuPath(path, (to) => router.navigate({ to }));
    });
  }, []);
  useEffect(() => {
    const menu = getBridge()?.app?.menu;
    if (!menu) return;
    void menu.setLabels(appMenuLabels(t)).catch(() => {});
  }, [t]);
  useEffect(() => {
    const menu = getBridge()?.app?.menu;
    if (!menu) return;
    return menu.onAction((action) => {
      if (action === 'command-palette') window.dispatchEvent(new Event('voicestudio:commands'));
      if (action === 'keyboard-shortcuts') window.dispatchEvent(new Event(SHORTCUTS_EVENT));
    });
  }, []);
  useEffect(() => {
    const app = getBridge()?.app;
    if (!app?.onPersistenceFlush) return;
    return app.onPersistenceFlush(async () => {
      const [{ flushLongformSessionPersistence }, { projectLibrary }, { flushEditorSaves }] = await Promise.all([
        import('@/features/longform/longform-session'),
        import('@/features/longform/project-library'),
        import('@/features/video-editor/disk-library'),
      ]);
      flushLongformSessionPersistence();
      await Promise.all([projectLibrary.flush(), flushEditorSaves()]);
    });
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <WebAuthGate>
          <NativeDictationSync />
          <ModelInstallSync />
          <RealtimeEventSync />
          <GenerateBudgetSync />
          <UpdateNotifier />
          <AnalyticsRuntime />
          <CloudSyncRuntime />
          <AnalyticsConsentBanner />
          <GenerationProvider>
            <FirstSoundHandoff />
            <TooltipProvider>
              <MotionProvider>
                <RouterProvider router={router} />
                <ModelLicenceGate />
                <Toaster richColors position="bottom-right" />
              </MotionProvider>
            </TooltipProvider>
          </GenerationProvider>
        </WebAuthGate>
      </ErrorBoundary>
      {/* Electron builds the drag region in document order: a drag titlebar that comes later
          covers an earlier no-drag button. Keep the window buttons last, outside the boundary. */}
      <WindowControls />
    </QueryClientProvider>
  );
}
