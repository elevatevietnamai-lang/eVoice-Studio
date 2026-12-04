import { createTrayIcon } from './tray-icon';
import { installWatchFolders } from './watch-folders';
import { installNativeCapture } from './native-capture';
import { isTrustedRenderer } from './trusted-renderer';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, nativeImage, session, shell, Tray, type IpcMainInvokeEvent } from 'electron';
import { electronApp, is, optimizer } from '@electron-toolkit/utils';
import { BackendSupervisor, backendRoot } from './backend';
import { assertTrustedMainFrame, registerIpc, wireWindowMaximizeEvents } from './ipc';
import { registerPromoIpc } from './promo-ipc';
import { APP_ORIGIN, installAppProtocol, registerAppScheme } from './protocol';
import { electronProxyPort, startDevBackendProxy } from './dev-backend-proxy';
import { DesktopUpdater, registerUpdateIpc } from './updater';
import { registerRepairAgents } from './repair-agents';
import { installRendererPermissions } from './media-permissions';
import { installBlankWindowGuard } from './blank-window-guard';
import { shouldOpenDevTools } from './devtools-policy';
import {
  installMainProcessErrorHandlers,
  MainErrorJournal,
  observeMainProcessTask,
} from './main-error-journal';
import { activateLiveWindow, isLiveWindow } from './window-safety';
import { startAccount } from './account';
import { installAppIdentity } from './app-identity';
import { installAppMenu } from './app-menu';
import {
  checkGpuFingerprint,
  gpuFingerprint,
  prepareGpuCacheBeforeReady,
  registerGpuCacheIpc,
} from './gpu-cache';
import { APP_ID, PRODUCT_NAME } from '../../../config/app-config.mjs';

// Packaged GUI launches can inherit a short-lived terminal pipe. When that
// launcher exits, diagnostic console writes emit EPIPE asynchronously and can
// otherwise take down the healthy Electron main process. In-app log rings keep
// the same backend events, so a closed stdout/stderr sink is safe to ignore.
process.stdout?.on('error', () => {});
process.stderr?.on('error', () => {});

const here = dirname(fileURLToPath(import.meta.url));
const PRELOAD_PATH = join(here, '../preload/index.mjs');
const RENDERER_DIR = join(here, '../renderer');

// DESIGN.md dark canvas, so the first paint matches the app; the caption buttons are drawn by the renderer (window-controls.tsx).
const BACKGROUND = '#030305';

installAppIdentity(app);
registerAppScheme();

const mainErrors = new MainErrorJournal(
  join(app.getPath('userData'), 'main-process-errors.json'),
  app.getVersion(),
);
installMainProcessErrorHandlers(mainErrors);

let mainWindow: BrowserWindow | null = null;
let closeWatch: (() => void) | null = null;
let supervisor: BackendSupervisor | null = null;
let quitting = false;
let tray: Tray | null = null;
let closeCapture: (() => void) | null = null;
let closeDevProxy: (() => Promise<void>) | null = null;
let closeUpdates: (() => void) | null = null;
let closeRepairAgents: (() => void) | null = null;
let closeAccount: (() => void) | null = null;
let quitPreparation: Promise<void> | null = null;
let appMenu: ReturnType<typeof installAppMenu> | null = null;

const PERSISTENCE_FLUSH_REQUEST = 'app:flush-persistence';
const PERSISTENCE_FLUSHED = 'app:persistence-flushed';

async function flushRendererPersistence(): Promise<void> {
  const owner = mainWindow;
  if (!owner || owner.isDestroyed() || owner.webContents.isDestroyed()) return;
  const token = randomUUID();
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      ipcMain.removeListener(PERSISTENCE_FLUSHED, acknowledge);
      resolve();
    };
    const acknowledge = (event: Electron.IpcMainEvent, received: unknown) => {
      if (event.sender === owner.webContents && received === token) finish();
    };
    const timeout = setTimeout(finish, 2500);
    ipcMain.on(PERSISTENCE_FLUSHED, acknowledge);
    try {
      owner.webContents.send(PERSISTENCE_FLUSH_REQUEST, token);
    } catch {
      finish();
    }
  });
}

async function tearDownNativeResources(): Promise<void> {
  closeWatch?.();
  closeWatch = null;
  closeCapture?.();
  closeCapture = null;
  closeUpdates?.();
  closeUpdates = null;
  closeRepairAgents?.();
  closeRepairAgents = null;
  closeAccount?.();
  closeAccount = null;
  tray?.destroy();
  tray = null;
  const proxyTeardown = closeDevProxy?.() ?? Promise.resolve();
  closeDevProxy = null;
  await Promise.allSettled([supervisor?.shutdown() ?? Promise.resolve(), proxyTeardown]);
}

function beginOrderlyQuit(flushPersistence = true): Promise<void> {
  if (quitPreparation) return quitPreparation;
  quitPreparation = (async () => {
    if (flushPersistence) await flushRendererPersistence();
    const teardown = tearDownNativeResources();
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 5000));
    await Promise.race([teardown, timeout]);
    quitting = true;
    app.quit();
  })();
  return quitPreparation;
}

/**
 * Caches written for another adapter or driver are marked for removal and the
 * app restarts once, before any window opens, so they go before the GPU
 * process opens them. A run on the dev server keeps going (the relaunched app
 * would lose it); its next start clears them.
 */
async function gpuFingerprintCheck(clearedThisLaunch: boolean): Promise<'ok' | 'relaunch'> {
  const info = await Promise.race([
    app.getGPUInfo('basic').catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
  ]);
  const verdict = checkGpuFingerprint({
    dir: app.getPath('sessionData'),
    electronVersion: process.versions.electron,
    gpu: gpuFingerprint(info),
    clearedThisLaunch,
  });
  if (verdict !== 'relaunch' || process.env.ELECTRON_RENDERER_URL) return 'ok';
  console.log('[gpu-cache] GPU or driver changed; restarting to clear the GPU caches');
  quitting = true;
  app.relaunch();
  app.exit(0);
  return 'relaunch';
}

function brandIconPath(file: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'brand', file)
    : join(backendRoot(), 'electron', 'build', 'icons', file);
}

ipcMain.handle(
  'app:is-fullscreen',
  (event) => BrowserWindow.fromWebContents(event.sender)?.isFullScreen() ?? false,
);

function createWindow(): BrowserWindow {
  const appUrl =
    is.dev && process.env.ELECTRON_RENDERER_URL
      ? process.env.ELECTRON_RENDERER_URL
      : `${APP_ORIGIN}/index.html`;
  const win = new BrowserWindow({
    icon: brandIconPath(process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: BACKGROUND,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 12, y: 10 } } : {}),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      // ESM preload scripts (electron-vite emits .mjs) require an unsandboxed renderer.
      sandbox: false,
      nodeIntegration: false,
    },
  });

  win.on('enter-full-screen', () => win.webContents.send('app:fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('app:fullscreen', false));
  win.on('ready-to-show', () => activateLiveWindow(win));
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (process.platform === 'darwin') {
      observeMainProcessTask(
        flushRendererPersistence().finally(() => {
          if (!win.isDestroyed()) win.destroy();
        }),
        mainErrors,
        'Window persistence flush',
      );
      return;
    }
    observeMainProcessTask(beginOrderlyQuit(), mainErrors, 'Orderly quit');
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
    if (process.platform !== 'darwin' && !quitting) app.quit();
  });
  wireWindowMaximizeEvents(win);
  appMenu?.attach(win);
  installBlankWindowGuard(
    win,
    appUrl,
    app.getLocale(),
    process.env.ELECTRON_RENDERER_URL,
    async () => {
      await win.webContents.session.clearCache();
      app.relaunch();
      // The independent fallback has no mounted persistence handler to flush.
      await beginOrderlyQuit(false);
    },
  );

  win.webContents.setWindowOpenHandler(({ url }) => {
    void openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (isOwnUrl(url)) return;
    event.preventDefault();
    void openOutside(url);
  });

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    // The blank-window guard owns bounded renderer recovery; consume the load
    // promise so a transient dev-server/package read failure is not uncaught.
    void win.loadURL(appUrl).catch(() => {});
    if (shouldOpenDevTools()) win.webContents.openDevTools({ mode: 'detach' });
  } else {
    void win.loadURL(appUrl).catch(() => {});
  }
  return win;
}

function isOwnUrl(url: string): boolean {
  const dev = process.env.ELECTRON_RENDERER_URL;
  return isTrustedRenderer(url, dev);
}

async function openOutside(url: string): Promise<void> {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      await shell.openExternal(parsed.toString());
    }
  } catch {
    /* unparsable URLs are simply dropped */
  }
}

if (process.env.VOICESTUDIO_ALLOW_MULTIPLE_INSTANCES !== '1' && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    activateLiveWindow(mainWindow);
  });

  // Holding the instance lock and before the GPU process opens them: stale
  // GPU caches go now (gpu-cache.ts).
  const gpuCacheCleared = prepareGpuCacheBeforeReady({
    dir: app.getPath('sessionData'),
    electronVersion: process.versions.electron,
  });

  void app
    .whenReady()
    .then(async () => {
      if ((await gpuFingerprintCheck(gpuCacheCleared !== null)) === 'relaunch') return;
      electronApp.setAppUserModelId(APP_ID);
      appMenu = installAppMenu({
        application: app,
        menu: Menu,
        ipcMain,
        getWindow: () => mainWindow,
        assertTrusted: assertTrustedMainFrame,
        version: __APP_VERSION__,
        platform: process.platform,
      });
      installRendererPermissions(session.defaultSession, process.env.ELECTRON_RENDERER_URL);
      app.on('browser-window-created', (_event, window) => optimizer.watchWindowShortcuts(window));

      const backend = new BackendSupervisor();
      supervisor = backend;
      console.log(`[supervisor] backend root: ${backendRoot()} (packaged=${app.isPackaged})`);
      backend.subscribe((s) => {
        const detail = s.message ? ` — ${s.message}` : '';
        console.log(`[supervisor] stage=${s.stage} managed=${s.managed} port=${s.port}${detail}`);
      });
      installAppProtocol(
        () => backend.baseUrl,
        RENDERER_DIR,
        () => backend.requestHeaders(),
      );
      registerIpc(
        backend,
        () => mainWindow,
        async () => {
          quitting = true;
          await tearDownNativeResources();
          app.exit(0);
        },
      );
      registerPromoIpc(backend, () => mainWindow, assertTrustedMainFrame, backendRoot);
      registerGpuCacheIpc({
        ipcMain,
        assertTrusted: (event) => assertTrustedMainFrame(event as IpcMainInvokeEvent, mainWindow),
        dir: () => app.getPath('sessionData'),
        electronVersion: process.versions.electron,
        restart: async () => {
          app.relaunch();
          await beginOrderlyQuit();
        },
      });
      // Before backend.start(): the backend inherits the token-bridge env.
      closeAccount = await startAccount({
        getMainWindow: () => mainWindow,
        isRemoteBackend: () => backend.connection.remote,
        notifyBackend: async (path) => {
          if (backend.connection.remote) return;
          await fetch(`${backend.baseUrl}${path}`, {
            method: 'POST',
            headers: backend.requestHeaders(),
            signal: AbortSignal.timeout(5000),
          });
        },
      });
      closeRepairAgents = await registerRepairAgents(
        backend,
        backendRoot(),
        () => mainWindow,
        () => mainErrors.recent(),
      );
      if (is.dev) {
        const proxy = await startDevBackendProxy(
          () => backend.baseUrl,
          () => backend.requestHeaders(),
          electronProxyPort(process.env.VOICESTUDIO_ELECTRON_PROXY_PORT),
          process.env.ELECTRON_RENDERER_URL
            ? [new URL(process.env.ELECTRON_RENDERER_URL).origin]
            : [],
        );
        closeDevProxy = proxy.close;
      }
      const updater = new DesktopUpdater();
      const closeUpdateIpc = registerUpdateIpc(
        updater,
        () => mainWindow,
        async () => {
          await flushRendererPersistence();
          await tearDownNativeResources();
          quitting = true;
        },
      );
      const startupUpdateCheck = setTimeout(
        () => observeMainProcessTask(updater.check(true), mainErrors, 'Startup update check'),
        10_000,
      );
      const periodicUpdateCheck = setInterval(
        () => observeMainProcessTask(updater.check(true), mainErrors, 'Periodic update check'),
        6 * 60 * 60 * 1_000,
      );
      closeUpdates = () => {
        clearTimeout(startupUpdateCheck);
        clearInterval(periodicUpdateCheck);
        closeUpdateIpc();
      };
      mainWindow = createWindow();
      closeWatch = installWatchFolders(
        () => mainWindow,
        () => backend.baseUrl,
        () => backend.requestHeaders(),
      );
      const icon = nativeImage.createFromPath(brandIconPath('icon.png'));
      if (process.platform === 'darwin') app.dock?.setIcon(icon);
      tray = new Tray(createTrayIcon(brandIconPath('32x32.png')));
      tray.setToolTip(PRODUCT_NAME);
      closeCapture = installNativeCapture(PRELOAD_PATH, tray, () => mainWindow);
      tray.on('click', () => {
        if (!isLiveWindow(mainWindow)) mainWindow = createWindow();
        activateLiveWindow(mainWindow);
      });
      observeMainProcessTask(backend.start(), mainErrors, 'Backend startup');

      app.on('activate', () => {
        if (!isLiveWindow(mainWindow)) mainWindow = createWindow();
      });
    })
    .catch((error) => {
      // Keep initialization failures out of Node's unhandled-rejection path,
      // while retaining durable evidence for the next launch and repair agent.
      mainErrors.record(error, 'unhandledRejection');
      console.error('[startup] Electron initialization failed', error);
      app.exit(1);
    });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // The first pass gives renderer persistence a bounded chance to settle, then
  // tears native resources down. The second pass exits without re-entering.
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    observeMainProcessTask(beginOrderlyQuit(), mainErrors, 'Orderly quit');
  });
}
