const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Tray, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile, spawn } = require('child_process');
const crypto = require('crypto');

let mainWindow = null;
let tray = null;
const SMOKE = process.argv.includes('--smoke'); // 仅自检用，不影响正常启动

const ps = (p) => p.replace(/\\/g, '/');

function dataFile() {
  return path.join(app.getPath('userData'), 'launcher-data.json');
}

function defaultData() {
  return {
    games: [],
    records: {},
    settings: { wallpaperType: 'builtin', wallpaperId: 'w1', wallpaperPath: null, wallpaperVideo: null }
  };
}

function loadData() {
  try {
    const raw = fs.readFileSync(dataFile(), 'utf8');
    const d = JSON.parse(raw);
    d.games = Array.isArray(d.games) ? d.games : [];
    d.records = d.records || {};
    d.settings = Object.assign(defaultData().settings, d.settings || {});
    return d;
  } catch {
    return defaultData();
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(dataFile(), JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (e) {
    return false;
  }
}

// ---------------- 自动扫描 ----------------

function walkLnk(dir, acc) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkLnk(full, acc);
    else if (entry.name.toLowerCase().endsWith('.lnk')) acc.push(full);
  }
  return acc;
}

function runPowerShell(script) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 60000 },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve(stdout);
      }
    );
  });
}

async function parseLnkBatch(lnkPaths) {
  if (!lnkPaths.length) return [];
  const tmpFile = path.join(app.getPath('temp'), `lnklist-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(lnkPaths), 'utf8');
  const script = [
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$paths = Get-Content -Raw -Encoding UTF8 '${tmpFile}' | ConvertFrom-Json`,
    '$sh = New-Object -ComObject WScript.Shell',
    '$out = @()',
    'foreach($p in $paths){',
    '  try {',
    '    $sc = $sh.CreateShortcut($p)',
    '    $out += [PSCustomObject]@{ lnk=$p; target=$sc.TargetPath; icon=$sc.IconLocation }',
    '  } catch {}',
    '}',
    '$out | ConvertTo-Json -Compress -Depth 3'
  ].join('\n');
  try {
    const stdout = await runPowerShell(script);
    if (!stdout) return [];
    const arr = JSON.parse(stdout.trim());
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
}

const NOT_GAME_RE = /uninstall|卸载|readme|帮助中心|用户手册|安装向导/i;
const COMMON_APPS_RE = /browser|chrome|edge|firefox|wechat|微信|wps|office|winrar|360|baidu|thunder|迅雷|爱奇艺|优酷|腾讯视频|qq音乐|网易云音乐|酷狗|钉钉|企业微信|wework|potplayer|everything|steam\.exe|epicgameslauncher|battle\.net|wegame|腾讯会议|tomeet|qq\.exe|tim\.exe|微信读书|向日葵|obs64|obs\.exe|vlc|kmplayer/i;

function detectPlatform(target) {
  const t = target.toLowerCase();
  if (/steamapps|\\steam\\|steam\\/i.test(t)) return 'Steam';
  if (/epic games|epicgames/i.test(t)) return 'Epic';
  if (/battle\.net|blizzard|overwatch|diablo|call of duty/i.test(t)) return '战网';
  if (/wegame/i.test(t)) return 'WeGame';
  if (/riot|league of legends|英雄联盟|valorant/i.test(t)) return '拳头';
  if (/genshin|mihoyo|miyoushe|原神|米哈游|honkai|崩坏|star rail|星穹铁道/i.test(t)) return '米哈游';
  if (/netease|网易|逆水寒|永劫无间|梦幻西游|大话西游/i.test(t)) return '网易';
  if (/tencent|穿越火线|地下城|dnf|cf_|qq游戏/i.test(t)) return '腾讯';
  return '其他';
}

function extractIconFile(iconLoc) {
  if (!iconLoc) return null;
  const clean = iconLoc.split(',')[0].trim().replace(/^"|"$/g, '');
  if (!clean) return null;
  const ext = path.extname(clean).toLowerCase();
  if (['.ico', '.png', '.jpg', '.jpeg', '.webp', '.bmp'].includes(ext) && fs.existsSync(clean)) return clean;
  return null;
}

async function extractExeIcon(filePath) {
  try {
    let exePath = filePath;
    if (filePath.toLowerCase().endsWith('.lnk')) {
      try {
        const link = shell.readShortcutLink(filePath);
        exePath = link.target || filePath;
      } catch {}
    }
    if (!fs.existsSync(exePath)) return null;
    const icon = await app.getFileIcon(exePath, { size: 'large' });
    if (!icon || icon.isEmpty()) return null;
    const png = icon.toPNG();
    const dir = path.join(app.getPath('userData'), 'icons');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `${crypto.randomUUID()}.png`);
    fs.writeFileSync(dest, png);
    return ps(dest);
  } catch (e) {
    return null;
  }
}

async function scanShortcuts() {
  const dirs = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs') : null,
    process.env.ProgramData ? path.join(process.env.ProgramData, 'Microsoft/Windows/Start Menu/Programs') : null
  ].filter(Boolean);
  const lnks = [];
  for (const dir of dirs) walkLnk(dir, lnks);
  const parsed = await parseLnkBatch(lnks);
  const seen = new Set();
  const results = [];
  for (const it of parsed) {
    const target = (it.target || '').trim();
    if (!target) continue;
    if (!/\.(exe|bat|cmd)$/i.test(target)) continue;
    if (NOT_GAME_RE.test(it.lnk)) continue;
    if (COMMON_APPS_RE.test(target)) continue;
    const key = target.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const platform = detectPlatform(target);
    results.push({
      key: 'lnk:' + target.toLowerCase(),
      name: path.basename(target).replace(/\.(exe|bat|cmd)$/i, ''),
      platform,
      iconPath: extractIconFile(it.icon) || await extractExeIcon(target) || null,
      exePath: target,
      launchType: 'exe',
      steamAppId: null,
      epicAppName: null,
      alreadyAdded: false
    });
  }
  return results;
}

function regQuery(key, valueName) {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/v', valueName], { windowsHide: true, timeout: 15000 }, (err, stdout) => {
      if (err) return resolve(null);
      const m = stdout.match(/REG_SZ\s+(.+)/i);
      resolve(m ? m[1].trim() : null);
    });
  });
}

async function scanSteam() {
  const out = [];
  const steamPath = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  if (!steamPath) return out;
  const appsDir = path.join(steamPath, 'steamapps');
  if (!fs.existsSync(appsDir)) return out;
  let files = [];
  try { files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f)); } catch { return out; }
  for (const f of files) {
    const content = fs.readFileSync(path.join(appsDir, f), 'utf8');
    const appId = (content.match(/"AppID"\s+"(\d+)"/) || [])[1];
    const name = (content.match(/"Name"\s+"(.*)"/) || [])[1];
    if (!appId || !name) continue;
    const state = (content.match(/"StateFlags"\s+"(\d+)"/) || [])[1];
    if (state && (parseInt(state, 10) & 4) !== 4) continue; // 只收完整安装的
    out.push({
      key: 'steam:' + appId,
      name: name.replace(/\\"/g, '"'),
      platform: 'Steam',
      iconPath: null,
      exePath: null,
      launchType: 'steam',
      steamAppId: appId,
      epicAppName: null,
      alreadyAdded: false
    });
  }
  return out;
}

async function scanEpic() {
  const out = [];
  let appDataPath =
    (await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Epic Games\\EpicGamesLauncher', 'AppDataPath')) ||
    (await regQuery('HKLM\\SOFTWARE\\Epic Games\\EpicGamesLauncher', 'AppDataPath'));
  if (!appDataPath) {
    // 常见默认位置兜底
    const fallback = 'C:\\ProgramData\\Epic\\EpicGamesLauncher';
    if (fs.existsSync(fallback)) appDataPath = fallback;
  }
  if (!appDataPath) return out;
  const manifestsDir = path.join(appDataPath, 'Data', 'Manifests');
  if (!fs.existsSync(manifestsDir)) return out;
  let files = [];
  try { files = fs.readdirSync(manifestsDir).filter((f) => f.toLowerCase().endsWith('.item')); } catch { return out; }
  for (const f of files) {
    try {
      const item = JSON.parse(fs.readFileSync(path.join(manifestsDir, f), 'utf8'));
      if (!item.DisplayName || !item.AppName) continue;
      out.push({
        key: 'epic:' + item.AppName,
        name: item.DisplayName,
        platform: 'Epic',
        iconPath: null,
        exePath: null,
        launchType: 'epic',
        steamAppId: null,
        epicAppName: item.AppName,
        alreadyAdded: false
      });
    } catch {}
  }
  return out;
}

// 扫描 .exe 时跳过的目录 / 文件名（排除明显不是游戏的）
const EXE_SKIP_DIR_RE = /windows|system32|syswow64|\$recycle|programdata[\\/]microsoft|common files|redistributable|vc_redist|microsoft visual|windowsapps|windows defender|windows mail|windows media|windows nt|windows photo|windows security|webview|edgecore|application data|node_modules|windows\.?net|dosdevices/i;
const EXE_SKIP_NAME_RE = /unins|卸载|setup|installer|crashsender|vcredist|redist|patcher|update|c\+\+|dotnet|dxsetup|vc_runtime|driver|dpinst|node|python|java|jre\b|chrome|edge|firefox|steam|epicgameslauncher|battle\.?net|wegame|腾讯会议|qq\.exe|everything|potplayer|vlc|obs|thunder|迅雷|wechat|微信|wps|office|钉钉|企业微信|qq音乐|网易云|酷狗|爱奇艺|优酷|腾讯视频|百度|360|向日葵/i;

function steamLibraries(steamPath) {
  const out = [];
  const vf = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  try {
    const txt = fs.readFileSync(vf, 'utf8');
    const re = /"path"\s+"([^"]+)"/g;
    let m;
    while ((m = re.exec(txt))) out.push(m[1].replace(/\\\\/g, '\\'));
  } catch {}
  out.push(path.join(steamPath, 'steamapps', 'common'));
  return out;
}

function getFixedDrives() {
  const out = [];
  for (let c = 65; c <= 90; c++) {
    const d = String.fromCharCode(c) + ':';
    try { if (fs.existsSync(d + '\\')) out.push(d + '\\'); } catch {}
  }
  const sys = (process.env.SystemDrive || 'C:').replace(/\\/g, '') + '\\';
  if (!out.includes(sys)) out.unshift(sys);
  return out;
}

// 递归收集目录下的 .exe（带跳过规则、数量与超时上限）
async function walkExes(root, acc, ctx) {
  if (acc.length >= ctx.max || Date.now() > ctx.deadline) return;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (acc.length >= ctx.max || Date.now() > ctx.deadline) return;
    const full = path.join(root, e.name);
    ctx.scanned++;
    if (e.isDirectory()) {
      if (EXE_SKIP_DIR_RE.test(full)) continue;
      await walkExes(full, acc, ctx);
    } else if (e.isFile() && /\.exe$/i.test(e.name)) {
      if (EXE_SKIP_NAME_RE.test(e.name)) continue;
      acc.push(full);
    }
  }
}

async function handleScan(opts = {}) {
  const { deep = false, drive = '' } = (opts && typeof opts === 'object') ? opts : { deep: !!opts };
  const selectedDrive = (drive || '').toUpperCase().replace(/[:\\\s]/g, '');

  const data = loadData();
  const owned = new Set(data.games.map((g) => g.key));
  const [shortcuts, steam, epic] = await Promise.all([scanShortcuts(), scanSteam(), scanEpic()]);

  const exes = [];
  const roots = [];
  function maybePush(p) { if (p && fs.existsSync(p)) roots.push(p); }

  if (selectedDrive) {
    maybePush(`${selectedDrive}:\\Program Files`);
    maybePush(`${selectedDrive}:\\Program Files (x86)`);
    maybePush(`${selectedDrive}:\\Games`);
    maybePush(`${selectedDrive}:\\Steam`);
    maybePush(`${selectedDrive}:\\SteamLibrary`);
    maybePush(`${selectedDrive}:\\ProgramData\\Battle.net`);
  } else {
    if (process.env.ProgramFiles) maybePush(process.env.ProgramFiles);
    if (process.env['ProgramFiles(x86)']) maybePush(process.env['ProgramFiles(x86)']);
    ['C:\\Games', 'C:\\ProgramData\\Battle.net', 'D:\\Games', 'D:\\Steam'].forEach(maybePush);
  }
  const steamPath = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  if (steamPath) {
    steamLibraries(steamPath).forEach((p) => {
      if (!fs.existsSync(p)) return;
      if (selectedDrive) {
        const pDrive = p.charAt(0).toUpperCase();
        if (pDrive === selectedDrive) roots.push(p);
      } else {
        roots.push(p);
      }
    });
  }

  const ctx = {
    max: deep ? 2500 : 1200,
    scanned: 0,
    scanCap: deep ? 300000 : 90000,
    deadline: Date.now() + (deep ? 110000 : 40000)
  };
  for (const r of roots) {
    if (Date.now() > ctx.deadline) break;
    await walkExes(r, exes, ctx);
  }
  if (deep) {
    const drivesToScan = selectedDrive ? [`${selectedDrive}:\\`] : getFixedDrives();
    for (const d of drivesToScan) {
      if (Date.now() > ctx.deadline) break;
      await walkExes(d, exes, ctx);
    }
  }

  const exeCandidates = exes.map((exe) => ({
    key: 'exe:' + exe.toLowerCase(),
    name: path.basename(exe).replace(/\.exe$/i, ''),
    platform: detectPlatform(exe),
    iconPath: null,
    exePath: exe,
    launchType: 'exe',
    steamAppId: null,
    epicAppName: null,
    alreadyAdded: false
  }));

  const all = [...shortcuts, ...steam, ...epic, ...exeCandidates];
  const seen = new Set();
  const merged = [];
  for (const item of all) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    item.alreadyAdded = owned.has(item.key);
    merged.push(item);
  }
  merged.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  return merged;
}

// ---------------- 启动游戏 ----------------

function parseArgs(raw) {
  if (!raw || typeof raw !== 'string') return [];
  // 按空格切分，支持带引号的参数
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(raw))) out.push(m[1] ?? m[2] ?? m[3]);
  return out.filter(Boolean);
}

async function launchGame(game, rawArgs) {
  const extra = parseArgs(rawArgs);
  // Steam 游戏：找到 steam.exe 用命令行启动（比协议唤起稳）
  if (game.launchType === 'steam' && game.steamAppId) {
    const steamPath = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
    const steamExe = steamPath ? path.join(steamPath, 'steam.exe') : null;
    if (steamExe && fs.existsSync(steamExe)) {
      const child = spawn(steamExe, ['-applaunch', String(game.steamAppId), ...extra], {
        cwd: path.dirname(steamExe), detached: true, stdio: 'ignore', windowsHide: true
      });
      child.on('error', () => { shell.openExternal('steam://rungameid/' + game.steamAppId); });
      child.unref();
      return { ok: true };
    }
    shell.openExternal('steam://rungameid/' + game.steamAppId);
    return { ok: true };
  }
  if (game.launchType === 'epic' && game.epicAppName) {
    // Epic 协议不支持透传启动参数，忽略 extra
    shell.openExternal('com.epicgames.launcher://apps/' + encodeURIComponent(game.epicAppName) + '?action=launch&silent=true');
    return { ok: true };
  }
  if (game.exePath) {
    let exePath = game.exePath;
    if (/\.lnk$/i.test(exePath)) {
      try {
        const link = shell.readShortcutLink(exePath);
        if (link.target && /\.(exe|bat|cmd)$/i.test(link.target)) exePath = link.target;
      } catch {}
    }
    if (!fs.existsSync(exePath)) {
      return { ok: false, msg: '找不到游戏文件：' + exePath + '。请把游戏删掉重新添加，重新选一次程序位置。' };
    }
    const isBat = /\.(bat|cmd)$/i.test(exePath);
    const child = isBat
      ? spawn('cmd.exe', ['/c', exePath, ...extra], { detached: true, stdio: 'ignore', windowsHide: true })
      : spawn(exePath, extra, {
          cwd: path.dirname(exePath), // 关键：从游戏自己的目录启动，否则很多游戏起不来
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        });
    child.on('error', (err) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        const hint = err.code === 'EACCES'
          ? '没有权限启动「' + game.name + '」。请完全退出启动器，右键「启动家用网吧.bat」→「以管理员身份运行」，再试一次。'
          : '启动「' + game.name + '」失败：' + err.message;
        mainWindow.webContents.send('launch-error', hint);
      }
    });
    child.unref();
    return { ok: true };
  }
  return { ok: false, msg: '这个游戏缺少启动信息，请删除后重新添加' };
}

// ---------------- 验证游戏 / 路径 ----------------

async function validateGame(game) {
  if (game.launchType === 'steam' && game.steamAppId) {
    shell.openExternal('steam://validate/' + game.steamAppId);
    return { ok: true, msg: '已让 Steam 开始校验「' + game.name + '」，进度在 Steam 游戏库里查看。' };
  }
  if (game.launchType === 'epic' && game.epicAppName) {
    return { ok: false, needManual: true, msg: 'Epic 没有一键校验命令。请在 Epic 客户端里：库 → 右键游戏 → 管理 → 校验文件。' };
  }
  return { ok: false, msg: '这一款不是 Steam/Epic 安装的游戏，启动器没法自动校验，请到它原本的平台里处理。' };
}

async function detectPaths(game) {
  if (game.launchType === 'steam' && game.steamAppId) {
    const steamPath = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
    if (!steamPath) return null;
    const userdata = path.join(steamPath, 'userdata');
    let save = null;
    if (fs.existsSync(userdata)) {
      const uids = fs.readdirSync(userdata).filter((d) => /^\d+$/.test(d));
      for (const uid of uids) {
        const remote = path.join(userdata, uid, game.steamAppId, 'remote');
        if (fs.existsSync(remote)) { save = remote; break; }
      }
    }
    return {
      install: path.join(steamPath, 'steamapps', 'common'),
      save,
      screenshot: save
    };
  }
  if (game.exePath) {
    let exePath = game.exePath;
    if (/\.lnk$/i.test(exePath)) {
      try {
        const link = shell.readShortcutLink(exePath);
        if (link.target) exePath = link.target;
      } catch {}
    }
    return { install: path.dirname(exePath), save: null, screenshot: null };
  }
  return null;
}

// ---------------- 选文件 ----------------

async function pickAndCopy(category, filters, title) {
  const res = await dialog.showOpenDialog(mainWindow, {
    title,
    properties: ['openFile'],
    filters
  });
  if (res.canceled || !res.filePaths.length) return null;
  const src = res.filePaths[0];
  const dir = path.join(app.getPath('userData'), category);
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(src) || '.png';
  const dest = path.join(dir, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}${ext}`);
  fs.copyFileSync(src, dest);
  return ps(dest);
}

// ---------------- 窗口与托盘 ----------------

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (SMOKE) return;
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
    tray.setToolTip('家用网吧');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开家用网吧', click: showMainWindow },
      { type: 'separator' },
      { label: '完全退出', click: () => app.quit() }
    ]));
    tray.on('click', showMainWindow); // 左键单击恢复界面
  } catch (e) {
    tray = null; // 托盘创建失败不阻塞使用（不影响主窗口）
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    frame: false,
    resizable: true,
    minWidth: 820,
    minHeight: 560,
    show: !SMOKE,
    backgroundColor: '#0d0f14',
    autoHideMenuBar: true,
    title: '家用网吧',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
  if (SMOKE) {
    mainWindow.webContents.on('console-message', (_e, _l, msg) => console.log('[renderer]', msg));
    mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
      console.log('[fail-load]', code, desc);
      app.exit(1);
    });
    setTimeout(() => {
      console.log('SMOKE OK');
      app.exit(0);
    }, 4000);
  }
}

ipcMain.handle('data:load', () => loadData());
ipcMain.handle('data:save', (_e, data) => saveData(data));
ipcMain.handle('games:scan', (_e, opts) => handleScan(opts || {}));
ipcMain.handle('system:getDrives', () => getFixedDrives().map((d) => d.replace(/[\\:]/g, '')));
ipcMain.handle('games:launch', (_e, game, rawArgs) => launchGame(game, rawArgs));
ipcMain.handle('games:validate', (_e, game) => validateGame(game));
ipcMain.handle('games:detectPaths', (_e, game) => detectPaths(game));
ipcMain.handle('shell:openPath', (_e, p) => {
  if (!p || !fs.existsSync(p)) return { ok: false, msg: '这个路径不存在：' + p };
  const err = shell.openPath(p);
  return { ok: !err, err };
});
ipcMain.on('app:minimize', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize(); });
ipcMain.on('app:hideToTray', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide(); });
ipcMain.on('app:show', () => showMainWindow());
ipcMain.on('app:quit', () => app.quit());
ipcMain.on('app:setBounds', (_e, w, h) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    const ww = Math.max(820, Math.min(4000, parseInt(w, 10) || 820));
    const hh = Math.max(560, Math.min(3000, parseInt(h, 10) || 560));
    mainWindow.setSize(ww, hh, false);
  }
});
ipcMain.on('app:toggleFullscreen', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  }
});
ipcMain.handle('games:extractIcon', (_e, filePath) => extractExeIcon(filePath));
ipcMain.handle('dialog:pickWallpaper', () => pickAndCopy('wallpapers', [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }], '选择一张图片当壁纸'));
ipcMain.handle('dialog:pickIcon', () => pickAndCopy('icons', [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'ico', 'webp', 'bmp'] }], '选择游戏图标图片'));
ipcMain.handle('dialog:pickVideo', () => pickAndCopy('wallpapers', [{ name: '视频', extensions: ['mp4', 'webm', 'mov', 'mkv'] }], '选择一个视频当动态壁纸'));
ipcMain.handle('dialog:pickExe', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '选择游戏的启动程序（exe 或快捷方式）',
    properties: ['openFile'],
    filters: [{ name: '程序', extensions: ['exe', 'lnk'] }]
  });
  if (res.canceled || !res.filePaths.length) return null;
  let exe = ps(res.filePaths[0]);
  if (exe.toLowerCase().endsWith('.lnk')) {
    try {
      const link = shell.readShortcutLink(res.filePaths[0]);
      if (link.target && /\.(exe|bat|cmd)$/i.test(link.target)) exe = ps(link.target);
    } catch {}
  }
  const iconPath = await extractExeIcon(exe);
  return { exe, icon: iconPath };
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createTray();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
