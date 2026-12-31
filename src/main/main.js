const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  globalShortcut,
  shell,
  session,
  desktopCapturer,
  nativeImage,
} = require('electron');
const path = require('path');
const fs = require('fs');

const IS_DEV = process.argv.includes('--dev');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');

const DEFAULT_SETTINGS = {
  apiProvider: 'gemini', // 'gemini' | 'openai'
  apiKey: '',
  geminiBaseUrl: '', // Optional custom relay e.g. https://your-worker.workers.dev
  textModel: 'gemini-3.8-flash',
  liveModel: 'gemini-live-1',
  openaiBaseUrl: 'https://openrouter.ai/api/v1',
  openaiApiKey: '',
  openaiModel: 'google/gemini-2.5-flash',
  proxyUrl: '', // Optional e.g. http://127.0.0.1:7890 or socks5://127.0.0.1:10808
  persona: 'kogepan', // 'kogepan' | 'assistant'
  voiceName: 'Puck',
  micDeviceId: '', // '' = auto (try default then scan all available audioinput devices)
  useGoogleSearch: true,
  freeRoam: true,
  petScale: 1.0, // 0.8 | 1.0 | 1.25
  autoStart: false,
  alwaysOnTop: true,
  hotkey: 'CommandOrControl+Shift+K',
  petVisible: true,
};

let mainWindow = null;
let tray = null;
let settings = { ...DEFAULT_SETTINGS };
let isQuitting = false;

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
      settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch (err) {
    console.error('[DeskKogepan] Failed to load settings:', err);
  }
  return settings;
}

async function applyProxySettings() {
  try {
    const raw = (settings.proxyUrl || '').trim();
    if (!raw) {
      await session.defaultSession.setProxy({ mode: 'system' });
    } else {
      await session.defaultSession.setProxy({
        proxyRules: raw,
        proxyBypassRules: '<local>',
      });
    }
  } catch (err) {
    console.warn('[DeskKogepan] Failed to apply proxy settings:', err.message);
  }
}

function saveSettings(partial) {
  settings = { ...settings, ...partial };
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
  } catch (err) {
    console.error('[DeskKogepan] Failed to save settings:', err);
  }
  applySystemSettings();
  applyProxySettings();
  rebuildTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('settings:updated', settings);
  }
  return settings;
}

function applySystemSettings() {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try {
      app.setLoginItemSettings({
        openAtLogin: Boolean(settings.autoStart),
        path: process.execPath,
      });
    } catch (err) {
      console.warn('[DeskKogepan] Login item setting skipped:', err.message);
    }
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(Boolean(settings.alwaysOnTop), 'screen-saver');
  }
}

function getWorkArea() {
  return screen.getPrimaryDisplay().workArea;
}

function createMainWindow() {
  // Remove default Electron application menu completely so Windows never draws a frame/menubar
  Menu.setApplicationMenu(null);

  const workArea = getWorkArea();

  mainWindow = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    title: '',
    transparent: true,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    hasShadow: false,
    autoHideMenuBar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: Boolean(settings.alwaysOnTop),
    focusable: true,
    icon: path.join(__dirname, '../../assets/icons/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Belt-and-suspenders suppression of any native Windows titlebar/menu chrome
  mainWindow.removeMenu();
  mainWindow.setMenuBarVisibility(false);
  mainWindow.on('page-title-updated', (e) => {
    e.preventDefault();
  });

  mainWindow.setAlwaysOnTop(Boolean(settings.alwaysOnTop), 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  if (IS_DEV) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
      settings.petVisible = false;
      rebuildTrayMenu();
    }
  });

  // Keep overlay synced with Windows display / taskbar changes
  const syncBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const wa = getWorkArea();
    mainWindow.setBounds({
      x: wa.x,
      y: wa.y,
      width: wa.width,
      height: wa.height,
    });
    mainWindow.webContents.send('display:resized', wa);
  };

  screen.on('display-metrics-changed', syncBounds);
  screen.on('display-added', syncBounds);
  screen.on('display-removed', syncBounds);
}

const ACTION_MENU_ITEMS = [
  { id: 'idle', label: '1. 發呆放空' },
  { id: 'walk', label: '2. 自由散步' },
  { id: 'sleep', label: '3. 打瞌睡 zZz' },
  { id: 'milk', label: '4. 飲牛奶' },
  { id: 'sigh', label: '5. 蹲低厭世' },
  { id: 'jump', label: '6. 開心跳起' },
  { id: 'roll', label: '7. 碌地翻滾' },
  { id: 'think', label: '8. 放大鏡思考' },
  { id: 'talk', label: '9. 戴耳機對話' },
  { id: 'burn', label: '10. 烤焦冒煙' },
];

function sendToRenderer(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) {
    mainWindow.showInactive();
    settings.petVisible = true;
    rebuildTrayMenu();
  }
  mainWindow.webContents.send(channel, payload);
}

function rebuildTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: '💬 叫出迷你 Gemini 查詢 (Ctrl+Shift+K)',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('ui:open-mini-chat');
        }
      },
    },
    {
      label: '🎙️ 開啟 / 停止 Gemini Live 語音',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('ui:toggle-live');
        }
      },
    },
    { type: 'separator' },
    {
      label: '🐾 10 個焦麵包小動作',
      submenu: ACTION_MENU_ITEMS.map((item) => ({
        label: item.label,
        click: () => sendToRenderer('pet:trigger-action', item.id),
      })),
    },
    {
      label: '🚶 桌面自由走動',
      type: 'checkbox',
      checked: Boolean(settings.freeRoam),
      click: (menuItem) => saveSettings({ freeRoam: menuItem.checked }),
    },
    {
      label: '📏 公仔大小',
      submenu: [
        {
          label: '超迷你 (30%)',
          type: 'radio',
          checked: settings.petScale === 0.3,
          click: () => saveSettings({ petScale: 0.3 }),
        },
        {
          label: '迷你 (50%)',
          type: 'radio',
          checked: settings.petScale === 0.5,
          click: () => saveSettings({ petScale: 0.5 }),
        },
        {
          label: '小巧 (80%)',
          type: 'radio',
          checked: settings.petScale === 0.8,
          click: () => saveSettings({ petScale: 0.8 }),
        },
        {
          label: '標準 (100%)',
          type: 'radio',
          checked: settings.petScale === 1.0,
          click: () => saveSettings({ petScale: 1.0 }),
        },
        {
          label: '放大 (125%)',
          type: 'radio',
          checked: settings.petScale === 1.25,
          click: () => saveSettings({ petScale: 1.25 }),
        },
      ],
    },
    {
      label: '📌 永遠置頂',
      type: 'checkbox',
      checked: Boolean(settings.alwaysOnTop),
      click: (menuItem) => saveSettings({ alwaysOnTop: menuItem.checked }),
    },
    {
      label: '🪟 Windows 開機自動常駐',
      type: 'checkbox',
      checked: Boolean(settings.autoStart),
      click: (menuItem) => saveSettings({ autoStart: menuItem.checked }),
    },
    { type: 'separator' },
    {
      label: settings.petVisible ? '🙈 暫時隱藏焦麵包' : '👀 顯示焦麵包',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isVisible()) {
          mainWindow.hide();
          settings.petVisible = false;
        } else {
          mainWindow.showInactive();
          settings.petVisible = true;
        }
        rebuildTrayMenu();
      },
    },
    {
      label: '⚙️ 設定（API / 香港中轉 / 代理）',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('ui:open-settings');
        }
      },
    },
    { type: 'separator' },
    {
      label: '結束 DeskKogepan',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  const iconPath = path.join(__dirname, '../../assets/icons/tray.png');
  const trayIcon = nativeImage.createFromPath(iconPath);
  tray = new Tray(trayIcon);
  tray.setToolTip('DeskKogepan 焦麵包桌面寵物 — 右鍵選單 / 點擊叫出迷你 Gemini');
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) {
      mainWindow.show();
      settings.petVisible = true;
      rebuildTrayMenu();
    }
    mainWindow.focus();
    mainWindow.webContents.send('ui:open-mini-chat');
  });
  rebuildTrayMenu();
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const hotkey = settings.hotkey || 'CommandOrControl+Shift+K';
  try {
    globalShortcut.register(hotkey, () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (!mainWindow.isVisible()) {
        mainWindow.show();
        settings.petVisible = true;
        rebuildTrayMenu();
      }
      mainWindow.focus();
      mainWindow.webContents.send('ui:toggle-mini-chat');
    });
  } catch (err) {
    console.warn('[DeskKogepan] Failed to register global shortcut:', err.message);
  }
}

function setupPermissions() {
  // Allow microphone for Gemini Live voice inside the desktop pet
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      callback(true);
    } else {
      callback(false);
    }
  });
}

function setupIPC() {
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:save', (_event, partial) => saveSettings(partial));

  ipcMain.on('window:set-ignore-mouse', (_event, ignore) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
  });

  ipcMain.on('window:focus', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.focus();
  });

  ipcMain.handle('app:open-external', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
    return null;
  });

  ipcMain.handle('screen:capture-snapshot', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1024, height: 576 },
      });
      if (!sources.length) return null;
      const jpegBuf = sources[0].thumbnail.toJPEG(72);
      return jpegBuf.toString('base64');
    } catch (err) {
      console.error('[DeskKogepan] Screen capture failed:', err);
      return null;
    }
  });

  ipcMain.on('app:hide', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
      settings.petVisible = false;
      rebuildTrayMenu();
    }
  });

  ipcMain.on('app:quit', () => {
    isQuitting = true;
    app.quit();
  });
}

// Single instance lock so only one Kogepan roams the Windows desktop
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('ui:open-mini-chat');
    }
  });

  app.whenReady().then(async () => {
    loadSettings();
    await applyProxySettings();
    setupPermissions();
    setupIPC();
    createMainWindow();
    createTray();
    registerShortcuts();
    applySystemSettings();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', (e) => {
    // Keep resident in Windows system tray
    if (!isQuitting) {
      e.preventDefault();
    }
  });
}
