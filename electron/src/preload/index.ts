import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  BackendStatus,
  DataRelocationStage,
  SaveAudioRequest,
  SaveAudioResult,
  UpdateState,
  UpdateReleaseInfo,
  VoiceStudioBridge,
  RepairAgentEvent,
  AccountPublicState,
  PromoBrowserState,
} from './index.d';
import {
  APP_MENU_ACTION_CHANNEL,
  APP_MENU_LABELS_CHANNEL,
  APP_MENU_POPUP_CHANNEL,
  APP_NAVIGATE_CHANNEL,
  type AppMenuAction,
} from '../shared/app-menu';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const bridge: VoiceStudioBridge = {
  browser: {
    open: (url) => ipcRenderer.invoke('site-browser:open', url),
    close: () => ipcRenderer.invoke('site-browser:close'),
    state: () => ipcRenderer.invoke('site-browser:state'),
    navigate: (url) => ipcRenderer.invoke('site-browser:navigate', url),
    command: (action) => ipcRenderer.invoke('site-browser:command', action),
    bounds: (rect) => ipcRenderer.invoke('site-browser:bounds', rect),
    installed: () => ipcRenderer.invoke('site-browser:installed'),
    openExternal: (id) => ipcRenderer.invoke('site-browser:openExternal', id),
    onState: (callback) => subscribe('site-browser:changed', callback),
  },
  repair: {
    list: (options) => ipcRenderer.invoke('repair:list', options),
    getState: () => ipcRenderer.invoke('repair:getState'),
    chooseWorkspace: () => ipcRenderer.invoke('repair:chooseWorkspace'),
    start: (request) => ipcRenderer.invoke('repair:start', request),
    stop: () => ipcRenderer.invoke('repair:stop'),
    translate: (request) => ipcRenderer.invoke('repair:translate', request),
    research: (request) => ipcRenderer.invoke('repair:research', request),
    stopTranslation: () => ipcRenderer.invoke('repair:stopTranslation'),
    onTranslationEvent: (callback) => subscribe('repair:translationEvent', callback),
    onEvent: (callback) => subscribe<RepairAgentEvent>('repair:event', callback),
    geminiStatus: () => ipcRenderer.invoke('repair:geminiStatus'),
    geminiLoginStart: () => ipcRenderer.invoke('repair:geminiLoginStart'),
    geminiLoginSubmit: (code) => ipcRenderer.invoke('repair:geminiLoginSubmit', code),
    geminiLoginCancel: () => ipcRenderer.invoke('repair:geminiLoginCancel'),
  },
  permissions: {
    getState: () => ipcRenderer.invoke('permissions:getState'),
    openSettings: (kind) => ipcRenderer.invoke('permissions:openSettings', kind),
  },
  updates: {
    getState: () => ipcRenderer.invoke('updates:getState') as Promise<UpdateState>,
    check: () => ipcRenderer.invoke('updates:check') as Promise<UpdateState>,
    download: () => ipcRenderer.invoke('updates:download') as Promise<UpdateState>,
    dismiss: () => ipcRenderer.invoke('updates:dismiss') as Promise<UpdateState>,
    setChannel: (channel) =>
      ipcRenderer.invoke('updates:setChannel', channel) as Promise<UpdateState>,
    install: () => ipcRenderer.invoke('updates:install') as Promise<void>,
    listReleases: () => ipcRenderer.invoke('updates:listReleases') as Promise<UpdateReleaseInfo[]>,
    onState: (cb) => subscribe<UpdateState>('updates:state', cb),
  },
  watch: {
    pick: () => ipcRenderer.invoke('watch:pick'),
    scan: (token) => ipcRenderer.invoke('watch:scan', token),
    enqueue: (request) => ipcRenderer.invoke('watch:enqueue', request),
    stop: (token) => ipcRenderer.invoke('watch:stop', token),
  },
  app: {
    version: __APP_VERSION__,
    platform: process.platform,
    isDev: process.env.NODE_ENV === 'development' || !!process.env.ELECTRON_RENDERER_URL,
    onNavigate: (callback) => subscribe<string>(APP_NAVIGATE_CHANNEL, callback),
    menu: {
      setLabels: (labels) => ipcRenderer.invoke(APP_MENU_LABELS_CHANNEL, labels),
      popup: (point) => ipcRenderer.invoke(APP_MENU_POPUP_CHANNEL, point),
      onAction: (callback) => subscribe<AppMenuAction>(APP_MENU_ACTION_CHANNEL, callback),
    },
    isFullScreen: () => ipcRenderer.invoke('app:is-fullscreen'),
    onFullScreen: (callback) => subscribe<boolean>('app:fullscreen', callback),
    onPersistenceFlush: (callback) => {
      const listener = (_event: IpcRendererEvent, token: string) => {
        void (async () => {
          try {
            await callback();
          } finally {
            ipcRenderer.send('app:persistence-flushed', token);
          }
        })().catch(() => {});
      };
      ipcRenderer.on('app:flush-persistence', listener);
      return () => ipcRenderer.removeListener('app:flush-persistence', listener);
    },
  },
  account: {
    get: () => ipcRenderer.invoke('account:get') as Promise<AccountPublicState>,
    signIn: () => ipcRenderer.invoke('account:sign-in') as Promise<void>,
    cancelSignIn: () => ipcRenderer.invoke('account:cancel-sign-in') as Promise<void>,
    signOut: () => ipcRenderer.invoke('account:sign-out') as Promise<void>,
    setSwitches: (patch) =>
      ipcRenderer.invoke('account:set-switches', patch) as Promise<AccountPublicState>,
    updateProfile: (patch) =>
      ipcRenderer.invoke('account:update-profile', patch) as Promise<AccountPublicState>,
    onState: (cb) => subscribe<AccountPublicState>('account:state', cb),
  },
  promo: {
    browserState: () => ipcRenderer.invoke('promo:browserState'),
    installBrowser: () => ipcRenderer.invoke('promo:browserInstall'),
    onBrowserState: (cb) => subscribe<PromoBrowserState>('promo:browserChanged', cb),
    renderOverlay: (input, fps) => ipcRenderer.invoke('promo:renderOverlay', input, fps),
    cancelRender: () => ipcRenderer.invoke('promo:renderCancel'),
    previewTemplate: (input) => ipcRenderer.invoke('promo:previewTemplate', input),
    onRenderProgress: (cb) => subscribe<number>('promo:renderProgress', cb),
    renderStill: (input) => ipcRenderer.invoke('promo:stillRender', input),
    scenes: {
      list: () => ipcRenderer.invoke('promo:sceneList'),
      get: (id) => ipcRenderer.invoke('promo:sceneGet', id),
      save: (scene) => ipcRenderer.invoke('promo:sceneSave', scene),
      remove: (id) => ipcRenderer.invoke('promo:sceneDelete', id),
      importFile: () => ipcRenderer.invoke('promo:sceneImport'),
      exportFile: (scene) => ipcRenderer.invoke('promo:sceneExport', scene),
      preview: (request) => ipcRenderer.invoke('promo:scenePreview', request),
      render: (request, fps) => ipcRenderer.invoke('promo:sceneRender', request, fps),
    },
  },
  backend: {
    getStatus: () => ipcRenderer.invoke('backend:getStatus') as Promise<BackendStatus>,
    acknowledgeCrash: () => ipcRenderer.invoke('backend:acknowledgeCrash'),
    onStatus: (cb) => subscribe<BackendStatus>('backend:status', cb),
    setupRuntime: () => ipcRenderer.invoke('backend:setupRuntime') as Promise<void>,
    cleanSetupRuntime: () => ipcRenderer.invoke('backend:cleanSetupRuntime') as Promise<void>,
    setRuntimeRegion: (region) => ipcRenderer.invoke('backend:setRuntimeRegion', region),
    chooseRuntimeLocation: (title) => ipcRenderer.invoke('backend:chooseRuntimeLocation', title),
    useDefaultRuntimeLocation: () => ipcRenderer.invoke('backend:useDefaultRuntimeLocation'),
    restart: () => ipcRenderer.invoke('backend:restart') as Promise<void>,
    getConnection: () => ipcRenderer.invoke('backend:getConnection'),
    getHostSnapshot: () => ipcRenderer.invoke('backend:hostSnapshot'),
    testRemote: (input) => ipcRenderer.invoke('backend:testRemote', input),
    useRemote: (input) => ipcRenderer.invoke('backend:useRemote', input),
    useLocal: () => ipcRenderer.invoke('backend:useLocal'),
    websocketUrl: (path) => ipcRenderer.invoke('backend:websocketUrl', path),
  },
  gpu: {
    reportCompositorFailure: () => ipcRenderer.invoke('gpu:reportCompositorFailure') as Promise<void>,
    resetCacheAndRestart: () => ipcRenderer.invoke('gpu:resetCacheAndRestart') as Promise<void>,
  },
  maintenance: {
    scanReset: () => ipcRenderer.invoke('maintenance:scanReset'),
    purgeReset: (scopes) => ipcRenderer.invoke('maintenance:purgeReset', scopes),
    chooseDataDirectory: () => ipcRenderer.invoke('maintenance:chooseDataDirectory'),
    relocateDataDirectory: (authorization) =>
      ipcRenderer.invoke('maintenance:relocateDataDirectory', authorization),
    onRelocationProgress: (cb) =>
      subscribe<{ stage: DataRelocationStage }>('maintenance:relocationProgress', ({ stage }) =>
        cb(stage),
      ),
    scanUninstall: () => ipcRenderer.invoke('maintenance:scanUninstall'),
    purgeUninstall: (includeModels) =>
      ipcRenderer.invoke('maintenance:purgeUninstall', includeModels),
  },
  capture: {
    phase: (session, phase) => ipcRenderer.invoke('capture:phase', session, phase),
    getShortcut: () => ipcRenderer.invoke('capture:getShortcut'),
    onShortcutPressed: (callback) => subscribe<string>('capture:shortcutPressed', callback),
    setShortcut: (accelerator) => ipcRenderer.invoke('capture:setShortcut', accelerator),
    syncPreferences: (prefs) => ipcRenderer.invoke('capture:syncPreferences', prefs),
    ready: () => ipcRenderer.invoke('capture:ready'),
    accept: (session) => ipcRenderer.invoke('capture:accept', session),
    deliver: (session, sequence, text) =>
      ipcRenderer.invoke('capture:deliver', session, sequence, text),
    finish: (session) => ipcRenderer.invoke('capture:finish', session),
    cancel: (session) => ipcRenderer.invoke('capture:cancel', session),
    stop: () => ipcRenderer.invoke('capture:stop'),
    labels: (labels) => ipcRenderer.invoke('capture:labels', labels),
    onEvent: (callback) => subscribe('capture:event', callback),
  },
  files: {
    authorizeMediaTool: (kind) => ipcRenderer.invoke('files:authorizeMediaTool', kind),
    authorizeModelsDirectory: (reset = false) =>
      ipcRenderer.invoke('files:authorizeModelsDirectory', reset),
    authorizeMusicLora: (pick) => ipcRenderer.invoke('files:authorizeMusicLora', pick),
    extractScript: (input) => ipcRenderer.invoke('files:extractScript', input) as Promise<string>,
    saveAudio: (req: SaveAudioRequest) =>
      ipcRenderer.invoke('files:saveAudio', req) as Promise<SaveAudioResult>,
    saveData: (req) => ipcRenderer.invoke('files:saveData', req) as Promise<SaveAudioResult>,
    revealPath: (path) => ipcRenderer.invoke('files:revealPath', path) as Promise<void>,
    openExternal: (url) => ipcRenderer.invoke('files:openExternal', url) as Promise<void>,
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    close: () => ipcRenderer.send('window:close'),
    onMaximizedChange: (cb) => subscribe<boolean>('window:maximized', cb),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized') as Promise<boolean>,
  },
};

contextBridge.exposeInMainWorld('voicestudio', bridge);
