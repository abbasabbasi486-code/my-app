const { app, BrowserWindow, BrowserView, ipcMain, session, shell } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const fs = require('fs');
const {
  detectShadLoginState,
  searchAndSendToRecipient,
  sendFileInOpenChat,
  sendTextInOpenChat,
  sleep,
} = require('./shad-automation.cjs');

const MAX_EXCEL_BYTES = 15 * 1024 * 1024;

function writeTempExcelFile(base64, rawName) {
  if (!base64 || typeof base64 !== 'string') {
    throw new Error('محتوای فایل اکسل ارسال نشده است.');
  }
  const cleanB64 = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const approxBytes = Math.floor((cleanB64.length * 3) / 4);
  if (approxBytes <= 0) {
    throw new Error('فایل اکسل خالی است.');
  }
  if (approxBytes > MAX_EXCEL_BYTES) {
    throw new Error('حجم فایل اکسل بیش از حد مجاز (۱۵ مگابایت) است.');
  }
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0 || buf.length > MAX_EXCEL_BYTES) {
    throw new Error('حجم فایل اکسل معتبر نیست.');
  }
  const base = path.basename(String(rawName || 'report.xlsx')).replace(/[^\w.\-\u0600-\u06FF]/g, '_');
  const safeName = base.toLowerCase().endsWith('.xlsx') ? base : `${base || 'report'}.xlsx`;
  const tempPath = path.join(
    os.tmpdir(),
    `stface-shad-${crypto.randomBytes(6).toString('hex')}-${safeName}`
  );
  fs.writeFileSync(tempPath, buf);
  return tempPath;
}

function cleanupTempFiles(paths) {
  for (const p of paths) {
    if (!p) continue;
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore temp cleanup errors
    }
  }
}

const SHAD_URL = 'https://web.shad.ir/';
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_PORT = Number(process.env.PORT) || 3000;

let mainWindow = null;
let shadView = null;
let shadPopoutWindow = null;
let serverProcess = null;
let appBaseUrl = `http://127.0.0.1:${DEFAULT_PORT}`;
let shadMode = 'hidden'; // 'hidden' | 'docked' | 'popout'
let lastBounds = null;
let queueAbortFlag = false;
let queueRunning = false;
let isExplicitQuit = false;

function getDesktopConfigPath() {
  return path.join(app.getPath('userData'), 'desktop-config.json');
}

function readDesktopConfig() {
  try {
    const p = getDesktopConfigPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        return {
          autoStart: Boolean(parsed.autoStart),
        };
      }
    }
  } catch {
    // ignore corrupt config
  }
  return { autoStart: app.isPackaged };
}

function writeDesktopConfig(cfg) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getDesktopConfigPath(), JSON.stringify(cfg, null, 2), 'utf-8');
  } catch {
    // ignore write error
  }
}

function applyLinuxAutostart(enabled) {
  const autostartDir = path.join(os.homedir(), '.config', 'autostart');
  const desktopFile = path.join(autostartDir, 'stface130-attendance.desktop');
  if (!enabled) {
    if (fs.existsSync(desktopFile)) fs.unlinkSync(desktopFile);
    return;
  }
  fs.mkdirSync(autostartDir, { recursive: true });
  const execPath = app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${ROOT_DIR}"`;
  const content = [
    '[Desktop Entry]',
    'Type=Application',
    `Name=ST-Face 130 Attendance`,
    `Comment=سامانه هوشمند حضور و غیاب ST-Face 130 (نسخه ${app.getVersion()})`,
    `Exec=${execPath} --autostart`,
    'Terminal=false',
    'Hidden=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
  fs.writeFileSync(desktopFile, content, 'utf-8');
}

function applyAutoStartSetting(enabled) {
  const desired = Boolean(enabled);
  try {
    if (process.platform === 'linux') {
      applyLinuxAutostart(desired);
    } else {
      app.setLoginItemSettings({
        openAtLogin: desired,
        path: process.execPath,
        args: app.isPackaged ? ['--autostart'] : [ROOT_DIR, '--autostart'],
      });
    }
    writeDesktopConfig({ autoStart: desired });
    return { ok: true, autoStart: desired, detail: desired ? 'اجرای خودکار پس از روشن شدن سیستم فعال شد.' : 'اجرای خودکار غیرفعال شد.' };
  } catch (err) {
    return {
      ok: false,
      autoStart: readDesktopConfig().autoStart,
      detail: err instanceof Error ? err.message : 'خطا در تغییر تنظیم اجرای خودکار سیستم‌عامل.',
    };
  }
}

function getEffectiveAutoStart() {
  try {
    if (process.platform === 'linux') {
      const desktopFile = path.join(os.homedir(), '.config', 'autostart', 'stface130-attendance.desktop');
      return fs.existsSync(desktopFile);
    }
    const settings = app.getLoginItemSettings({
      path: process.execPath,
      args: app.isPackaged ? ['--autostart'] : [ROOT_DIR, '--autostart'],
    });
    return Boolean(settings.openAtLogin);
  } catch {
    return readDesktopConfig().autoStart;
  }
}

function stopLocalServer() {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // ignore
    }
    serverProcess = null;
  }
}

function isAllowedShadUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'web.shad.ir' || parsed.hostname.endsWith('.shad.ir'))
    );
  } catch {
    return false;
  }
}

function checkPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host);
  });
}

function waitForServer(url, timeoutMs = 25000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get(`${url}/api/bootstrap`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else if (Date.now() - started > timeoutMs) {
          reject(new Error(`Server responded with status ${res.statusCode}`));
        } else {
          setTimeout(tryOnce, 450);
        }
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error('راه‌اندازی سرور داخلی سامانه بیش از حد طول کشید.'));
        } else {
          setTimeout(tryOnce, 450);
        }
      });
      req.setTimeout(2000, () => req.destroy());
    };
    tryOnce();
  });
}

async function ensureLocalServer() {
  // If user already started dev server externally, reuse it
  if (process.env.ELECTRON_START_URL) {
    appBaseUrl = process.env.ELECTRON_START_URL.replace(/\/+$/, '');
    await waitForServer(appBaseUrl, 20000);
    return;
  }

  const alreadyRunning = await checkPortOpen(DEFAULT_PORT);
  if (alreadyRunning) {
    appBaseUrl = `http://127.0.0.1:${DEFAULT_PORT}`;
    return;
  }

  const bundledServer = path.join(ROOT_DIR, 'dist-server', 'server.mjs');
  const useProdBundle = fs.existsSync(bundledServer) && fs.existsSync(path.join(ROOT_DIR, 'dist', 'index.html'));
  const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

  // In packaged builds (especially under C:\Program Files\), app root may be read-only or inside app.asar.
  // Windows throws ENOENT when spawn() receives a cwd pointing inside an .asar file.
  const isAsarRoot = ROOT_DIR.toLowerCase().includes('.asar');
  const safeUserDataRoot = app.getPath('userData');
  try {
    fs.mkdirSync(safeUserDataRoot, { recursive: true });
  } catch {
    // ignore
  }
  const spawnCwd = app.isPackaged || isAsarRoot ? safeUserDataRoot : ROOT_DIR;
  const writableDataDir = app.isPackaged || isAsarRoot
    ? path.join(safeUserDataRoot, 'data')
    : path.join(ROOT_DIR, 'data');

  if (app.isPackaged || isAsarRoot) {
    try {
      fs.mkdirSync(writableDataDir, { recursive: true });
      const targetDb = path.join(writableDataDir, 'attendance-db.json');
      const seedDb = path.join(ROOT_DIR, 'data', 'attendance-db.json');
      if (!fs.existsSync(targetDb) && fs.existsSync(seedDb)) {
        fs.copyFileSync(seedDb, targetDb);
      }
    } catch {
      // ignore seed copy errors; server will initialize default DB
    }
  }

  const env = {
    ...process.env,
    PORT: String(DEFAULT_PORT),
    APP_ROOT: ROOT_DIR,
    DATA_DIR: writableDataDir,
    NODE_ENV: useProdBundle ? 'production' : 'development',
  };

  const spawnErrorPromise = new Promise((_resolve, reject) => {
    if (useProdBundle) {
      serverProcess = spawn(process.execPath, [bundledServer], {
        cwd: spawnCwd,
        env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: 'pipe',
      });
    } else {
      serverProcess = spawn(cmd, ['tsx', 'server.ts'], {
        cwd: spawnCwd,
        env,
        stdio: 'pipe',
        shell: process.platform === 'win32',
      });
    }
    serverProcess.on('error', (err) => {
      reject(new Error(`خطا در اجرای سرور داخلی سامانه: ${err.message}`));
    });
  });

  serverProcess.stdout?.on('data', (d) => process.stdout.write(`[server] ${d}`));
  serverProcess.stderr?.on('data', (d) => process.stderr.write(`[server] ${d}`));

  appBaseUrl = `http://127.0.0.1:${DEFAULT_PORT}`;
  await Promise.race([waitForServer(appBaseUrl, 30000), spawnErrorPromise]);
}

function getShadSession() {
  return session.fromPartition('persist:shad');
}

function configureShadWebContents(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    if (isAllowedShadUrl(url)) {
      wc.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedShadUrl(targetUrl)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(targetUrl)) {
        shell.openExternal(targetUrl).catch(() => {});
      }
    }
  });

  wc.on('did-finish-load', async () => {
    emitShadState();
  });
  wc.on('did-navigate-in-page', () => {
    emitShadState();
  });
}

function getActiveShadWebContents() {
  if (shadPopoutWindow && !shadPopoutWindow.isDestroyed()) {
    return shadPopoutWindow.webContents;
  }
  if (shadView && !shadView.webContents.isDestroyed()) {
    return shadView.webContents;
  }
  return null;
}

function ensureShadView() {
  if (shadView && !shadView.webContents.isDestroyed()) return shadView;
  shadView = new BrowserView({
    webPreferences: {
      partition: 'persist:shad',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  configureShadWebContents(shadView.webContents);
  shadView.webContents.loadURL(SHAD_URL).catch((err) => {
    console.warn('Could not load web.shad.ir:', err.message);
  });
  return shadView;
}

async function emitShadState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const wc = getActiveShadWebContents();
  const loginState = wc ? await detectShadLoginState(wc) : { ready: false, loggedIn: false, url: '' };
  mainWindow.webContents.send('shad:state', {
    mode: shadMode,
    queueRunning,
    ...loginState,
  });
}

function applyDockedBounds(bounds) {
  if (!mainWindow || mainWindow.isDestroyed() || !bounds) return;
  const x = Math.max(0, Math.round(Number(bounds.x) || 0));
  const y = Math.max(0, Math.round(Number(bounds.y) || 0));
  const width = Math.max(0, Math.round(Number(bounds.width) || 0));
  const height = Math.max(0, Math.round(Number(bounds.height) || 0));
  if (width < 320 || height < 340) {
    hideDockedShadView();
    return;
  }
  lastBounds = { x, y, width, height };
  if (shadMode === 'popout') return;
  const wasHidden = shadMode !== 'docked';
  const view = ensureShadView();
  if (!mainWindow.getBrowserViews().includes(view)) {
    mainWindow.addBrowserView(view);
  }
  view.setBounds({ x, y, width, height });
  view.setAutoResize({ width: false, height: false });
  try {
    view.webContents.setZoomFactor(height < 460 ? 0.9 : 1.0);
  } catch {
    // ignore if webContents is not ready yet
  }
  shadMode = 'docked';
  if (wasHidden) {
    emitShadState();
  }
}

function hideDockedShadView() {
  if (mainWindow && !mainWindow.isDestroyed() && shadView) {
    try {
      mainWindow.removeBrowserView(shadView);
    } catch {
      // ignore
    }
  }
  if (shadMode === 'docked') {
    shadMode = 'hidden';
    emitShadState();
  }
}

function openShadPopoutWindow() {
  if (shadPopoutWindow && !shadPopoutWindow.isDestroyed()) {
    shadPopoutWindow.focus();
    return;
  }
  // Detach docked view while popout is open
  if (mainWindow && !mainWindow.isDestroyed() && shadView) {
    try {
      mainWindow.removeBrowserView(shadView);
    } catch {
      // ignore
    }
  }
  shadPopoutWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    title: 'پیام‌رسان شاد وب | ورود و ارسال یادآوری',
    autoHideMenuBar: true,
    webPreferences: {
      partition: 'persist:shad',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  configureShadWebContents(shadPopoutWindow.webContents);
  shadPopoutWindow.loadURL(SHAD_URL).catch(() => {});
  shadMode = 'popout';
  emitShadState();

  shadPopoutWindow.on('closed', () => {
    shadPopoutWindow = null;
    shadMode = 'hidden';
    if (lastBounds) {
      applyDockedBounds(lastBounds);
    } else {
      emitShadState();
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 980,
    minHeight: 680,
    title: '\u200B',
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
  });

  mainWindow.loadURL(appBaseUrl);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      if (isAllowedShadUrl(url)) {
        openShadPopoutWindow();
      } else {
        shell.openExternal(url).catch(() => {});
      }
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    shadView = null;
    if (shadPopoutWindow && !shadPopoutWindow.isDestroyed()) {
      shadPopoutWindow.close();
    }
  });
}

// IPC Handlers
ipcMain.handle('shad:set-bounds', async (_event, bounds) => {
  applyDockedBounds(bounds);
  return { ok: true, mode: shadMode };
});

ipcMain.handle('shad:hide', async () => {
  hideDockedShadView();
  return { ok: true };
});

ipcMain.handle('shad:reload', async () => {
  const wc = getActiveShadWebContents();
  if (wc) {
    wc.reload();
  } else {
    ensureShadView();
  }
  return { ok: true };
});

ipcMain.handle('shad:home', async () => {
  const wc = getActiveShadWebContents();
  if (wc) {
    await wc.loadURL(SHAD_URL).catch(() => {});
  } else {
    ensureShadView();
  }
  return { ok: true };
});

ipcMain.handle('shad:toggle-popout', async () => {
  if (shadPopoutWindow && !shadPopoutWindow.isDestroyed()) {
    shadPopoutWindow.close();
    return { ok: true, mode: 'docked' };
  }
  openShadPopoutWindow();
  return { ok: true, mode: 'popout' };
});

ipcMain.handle('shad:check-login', async () => {
  const wc = getActiveShadWebContents();
  if (!wc) {
    return { ready: false, loggedIn: false, mode: shadMode, queueRunning };
  }
  const st = await detectShadLoginState(wc);
  return { ...st, mode: shadMode, queueRunning };
});

ipcMain.handle('shad:clear-session', async () => {
  const ses = getShadSession();
  await ses.clearStorageData();
  const wc = getActiveShadWebContents();
  if (wc) {
    await wc.loadURL(SHAD_URL).catch(() => {});
  }
  emitShadState();
  return { ok: true };
});

ipcMain.handle('shad:send-open-chat', async (_event, payload) => {
  const wc = getActiveShadWebContents();
  if (!wc) {
    return { ok: false, detail: 'بخش پیام‌رسان شاد هنوز باز نشده است.' };
  }
  const text = String(payload?.message || '');
  const dryRun = Boolean(payload?.dryRun);
  if (!text.trim()) {
    return { ok: false, detail: 'متن پیام خالی است.' };
  }
  return sendTextInOpenChat(wc, text, dryRun);
});

ipcMain.handle('shad:send-file-open-chat', async (_event, payload) => {
  const wc = getActiveShadWebContents();
  if (!wc) {
    return { ok: false, detail: 'بخش پیام‌رسان شاد هنوز باز نشده است.' };
  }
  const dryRun = Boolean(payload?.dryRun);
  const text = String(payload?.message || '');
  const caption = String(payload?.file_caption || '');
  const hasFile = Boolean(payload?.file_base64);
  const sendMode =
    payload?.send_mode || (hasFile && !text.trim() ? 'excel' : hasFile ? 'both' : 'message');

  const tempFiles = [];
  try {
    let tempFilePath = '';
    if ((sendMode === 'excel' || sendMode === 'both') && hasFile) {
      tempFilePath = writeTempExcelFile(payload.file_base64, payload.file_name);
      tempFiles.push(tempFilePath);
    } else if (sendMode === 'excel' && !hasFile) {
      return { ok: false, detail: 'فایل اکسل برای ارسال آماده نشده است.' };
    }

    const parts = [];
    if ((sendMode === 'message' || sendMode === 'both') && text.trim()) {
      const textRes = await sendTextInOpenChat(wc, text, dryRun);
      if (!textRes.ok) return textRes;
      parts.push(textRes.detail);
      if (sendMode === 'both' && tempFilePath && !dryRun) {
        await sleep(900);
      }
    }

    if ((sendMode === 'excel' || sendMode === 'both') && tempFilePath) {
      const fileRes = await sendFileInOpenChat(wc, tempFilePath, caption, dryRun);
      if (!fileRes.ok) {
        return {
          ok: false,
          detail:
            parts.length > 0
              ? `متن ارسال شد اما ارسال فایل اکسل ناموفق بود: ${fileRes.detail}`
              : fileRes.detail,
        };
      }
      parts.push(fileRes.detail);
    }

    if (parts.length === 0) {
      return { ok: false, detail: 'محتوایی برای ارسال مشخص نشده است.' };
    }
    return { ok: true, detail: parts.join(' | ') };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'خطا در آماده‌سازی یا ارسال فایل اکسل.',
    };
  } finally {
    cleanupTempFiles(tempFiles);
  }
});

ipcMain.handle('shad:stop-queue', async () => {
  queueAbortFlag = true;
  return { ok: true };
});

ipcMain.handle('shad:start-queue', async (_event, payload) => {
  if (queueRunning) {
    return { ok: false, error: 'ارسال خودکار هم‌اکنون در حال اجرا است.' };
  }
  const items = Array.isArray(payload?.items) ? payload.items : [];
  if (items.length === 0) {
    return { ok: false, error: 'لیست ارسال خالی است.' };
  }
  const dryRun = Boolean(payload?.dryRun);
  const delayMs = Math.max(1200, Math.min(20000, Number(payload?.delayMs) || 3200));

  const wc = getActiveShadWebContents() || ensureShadView().webContents;
  if (shadMode === 'hidden' && lastBounds) {
    applyDockedBounds(lastBounds);
  }

  queueRunning = true;
  queueAbortFlag = false;
  emitShadState();

  const results = [];
  const tempFiles = [];
  const tempCache = new Map();
  let lastOpenedGroup = '';
  try {
    for (let i = 0; i < items.length; i++) {
      if (queueAbortFlag) {
        mainWindow?.webContents.send('shad:progress', {
          phase: 'stopped',
          index: i,
          total: items.length,
          message: 'ارسال خودکار توسط کاربر متوقف شد.',
        });
        break;
      }

      const rawItem = items[i];
      const item = { ...rawItem };
      if (rawItem.file_base64 && (rawItem.send_mode === 'excel' || rawItem.send_mode === 'both' || !rawItem.send_mode)) {
        const cacheKey = `${rawItem.file_name || ''}:${rawItem.file_base64.length}:${rawItem.file_base64.slice(0, 64)}`;
        let filePath = tempCache.get(cacheKey);
        if (!filePath) {
          try {
            filePath = writeTempExcelFile(rawItem.file_base64, rawItem.file_name);
            tempFiles.push(filePath);
            tempCache.set(cacheKey, filePath);
          } catch (err) {
            const rowResult = {
              emp_id: item.emp_id,
              emp_name: item.emp_name,
              date: item.date,
              status: item.status,
              chat_id: item.chat_id || item.phone || '—',
              message: item.message || item.file_caption || '',
              ok: false,
              detail: err instanceof Error ? err.message : 'خطا در آماده‌سازی فایل اکسل.',
              stage: 'excel_prepare_failed',
            };
            results.push(rowResult);
            mainWindow?.webContents.send('shad:progress', {
              phase: 'item_done',
              index: i,
              total: items.length,
              result: rowResult,
            });
            continue;
          }
        }
        item.file_path = filePath;
      }

      const isGroupItem = item.target_type === 'group' || Boolean(String(item.group_name || '').trim());
      const groupName = String(item.group_name || item.chat_id || '').trim();
      const reuseOpenGroup = Boolean(isGroupItem && groupName && lastOpenedGroup === groupName.toLowerCase());
      const searchLabel = isGroupItem
        ? groupName
        : (item.chat_id || '').trim() || (item.phone || '').trim() || 'بدون آیدی';

      mainWindow?.webContents.send('shad:progress', {
        phase: 'searching',
        index: i,
        total: items.length,
        emp_id: item.emp_id,
        emp_name: item.emp_name,
        chat_id: isGroupItem ? groupName : item.chat_id,
        message: isGroupItem
          ? `(${i + 1}/${items.length}) در حال ${reuseOpenGroup ? 'ارسال در گروه بازشده' : 'جستجوی گروه'} «${groupName}» برای «${item.emp_name}»...`
          : `(${i + 1}/${items.length}) در حال جستجوی آیدی «${searchLabel}» برای «${item.emp_name}»...`,
      });

      const sendRes = await searchAndSendToRecipient(wc, item, { dryRun, reuseOpenGroup });
      if (isGroupItem && sendRes.ok && groupName) {
        lastOpenedGroup = groupName.toLowerCase();
      } else if (isGroupItem && (sendRes.stage === 'group_not_found' || sendRes.stage === 'login_required')) {
        lastOpenedGroup = '';
      }

      const rowResult = {
        emp_id: item.emp_id,
        emp_name: item.emp_name,
        date: item.date,
        status: item.status,
        chat_id: isGroupItem ? `گروه: ${groupName}` : item.chat_id || item.phone || '—',
        message:
          item.message ||
          (item.file_name ? `[فایل اکسل: ${item.file_name}] ${item.file_caption || ''}`.trim() : ''),
        ok: Boolean(sendRes.ok),
        detail: sendRes.detail,
        stage: sendRes.stage,
      };
      results.push(rowResult);

      mainWindow?.webContents.send('shad:progress', {
        phase: 'item_done',
        index: i,
        total: items.length,
        result: rowResult,
      });

      if (sendRes.stage === 'login_required') {
        break;
      }

      if (i < items.length - 1 && !queueAbortFlag) {
        const jitter = Math.floor(Math.random() * 1400);
        await sleep(delayMs + jitter);
      }
    }

    mainWindow?.webContents.send('shad:progress', {
      phase: 'finished',
      total: items.length,
      results,
    });

    return { ok: true, results };
  } finally {
    cleanupTempFiles(tempFiles);
    queueRunning = false;
    queueAbortFlag = false;
    emitShadState();
  }
});

// App info, Auto-Start on Boot & Save-and-Exit IPC
ipcMain.handle('app:get-info', async () => {
  return {
    isElectron: true,
    version: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    autoStart: getEffectiveAutoStart(),
    userDataDir: app.getPath('userData'),
  };
});

ipcMain.handle('app:set-auto-start', async (_event, enabled) => {
  return applyAutoStartSetting(Boolean(enabled));
});

ipcMain.handle('app:save-and-exit', async () => {
  isExplicitQuit = true;
  if (shadPopoutWindow && !shadPopoutWindow.isDestroyed()) {
    try {
      shadPopoutWindow.destroy();
    } catch {
      // ignore
    }
    shadPopoutWindow = null;
  }
  stopLocalServer();
  setTimeout(() => {
    app.quit();
  }, 180);
  return { ok: true };
});

// Prevent multiple instances on always-on PCs (especially with auto-start on boot)
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// App lifecycle
app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  try {
    // Sync OS auto-start setting on first packaged launch if not explicitly disabled
    const cfg = readDesktopConfig();
    if (app.isPackaged && cfg.autoStart && !getEffectiveAutoStart()) {
      applyAutoStartSetting(true);
    }
    await ensureLocalServer();
    createMainWindow();
  } catch (err) {
    console.error('Failed to initialize Electron app:', err);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  stopLocalServer();
  if (process.platform !== 'darwin' || isExplicitQuit) {
    app.quit();
  }
});

app.on('before-quit', () => {
  stopLocalServer();
});
