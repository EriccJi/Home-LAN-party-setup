const $ = (s) => document.querySelector(s);

const state = {
  data: null,          // 账本：{games, records, settings}
  filter: '',
  scan: null,          // 自动扫描结果缓存
  scanBusy: false,
  pendingGame: null,   // 待定时长的游戏
  timer: null,         // {remaining, total, gameId, interval, paused}
  activeSession: null, // {gameId, plannedSec}
  isFull: false        // 是否处于全屏
};

// ---------------- 初始化 ----------------

async function init() {
  state.data = await window.api.loadData();
  resizeFx();
  window.addEventListener('resize', resizeFx);
  renderWallpaper();
  renderRecent();
  renderAll();
  bindEvents();
  window.api.onLaunchError((msg) => showMsg(t('launch_fail'), msg));
  // 应用已保存的语言
  const savedLang = (state.data.settings && state.data.settings.language) || 'zh';
  window.__lang = savedLang;
  applyI18n();
  const ls = document.getElementById('langSelect');
  if (ls) ls.value = savedLang;
}

// ---------------- 壁纸 ----------------

function renderWallpaper() {
  const w = document.getElementById('wallpaper');
  const v = document.getElementById('bgVideo');
  const s = state.data.settings;
  if (s.wallpaperType === 'video' && s.wallpaperVideo) {
    w.className = '';
    w.style.backgroundImage = '';
    v.src = 'file:///' + s.wallpaperVideo.replace(/\\/g, '/');
    v.classList.remove('hidden');
    v.play().catch(() => {});
  } else {
    v.classList.add('hidden');
    v.removeAttribute('src');
    if (s.wallpaperType === 'file' && s.wallpaperPath) {
      w.className = '';
      w.style.backgroundImage = `url("file:///${s.wallpaperPath.replace(/\\/g, '/')}")`;
    } else {
      w.className = 'wall-' + (s.wallpaperId || 'w1');
      w.style.backgroundImage = '';
    }
  }
}

function setWallpaper(type, idOrPath) {
  const s = state.data.settings;
  if (type === 'video') { s.wallpaperType = 'video'; s.wallpaperVideo = idOrPath; }
  else if (type === 'file') { s.wallpaperType = 'file'; s.wallpaperPath = idOrPath; s.wallpaperVideo = null; }
  else { s.wallpaperType = 'builtin'; s.wallpaperId = idOrPath; s.wallpaperPath = null; s.wallpaperVideo = null; }
  persist();
  renderWallpaper();
}

// ---------------- 渲染游戏 ----------------

function iconHtml(game) {
  if (game.iconPath) {
    const url = 'file:///' + game.iconPath.replace(/\\/g, '/');
    return `<div class="icon"><img src="${url}" onerror="this.parentNode.innerHTML=letterHtml('${escapeHtml(game.name)}')"></div>`;
  }
  return `<div class="icon">${letterHtml(escapeHtml(game.name))}</div>`;
}

function letterHtml(name) {
  const ch = (name || '?').trim().charAt(0) || '?';
  return `<div class="letter">${escapeHtml(ch)}</div>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay = d.toDateString() === now.toDateString();
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (sameDay) return '今天 ' + hm;
  if (d.toDateString() === yest.toDateString()) return '昨天 ' + hm;
  const diff = Math.floor((now - d) / 86400000);
  if (diff < 7) return diff + ' 天前';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function cardHtml(game) {
  const rec = state.data.records[game.id];
  const meta = rec && rec.count > 0
    ? `${game.platform} · ${fmtTime(rec.lastPlayed)}`
    : `${game.platform} · 还没玩过`;
  return `
    <div class="game-card" data-id="${game.id}">
      <button class="del-btn" data-del="${game.id}" title="从启动器删除">✕</button>
      <button class="info-btn" data-info="${game.id}" title="详情 / 设置">⚙</button>
      ${iconHtml(game)}
      <div class="name">${escapeHtml(game.name)}</div>
      <div class="meta">${escapeHtml(meta)}</div>
    </div>`;
}

function renderRecent() {
  const list = Object.entries(state.data.records)
    .filter(([id]) => state.data.games.some((g) => g.id === id))
    .sort((a, b) => b[1].lastPlayed - a[1].lastPlayed)
    .slice(0, 6)
    .map(([id]) => state.data.games.find((g) => g.id === id));
  const el = document.getElementById('recentList');
  el.innerHTML = list.length
    ? list.map(cardHtml).join('')
    : '<div class="empty-tip">' + t('recent_empty') + '</div>';
}

function renderAll() {
  const kw = state.filter.trim().toLowerCase();
  const games = state.data.games
    .filter((g) => !kw || g.name.toLowerCase().includes(kw));
  const el = document.getElementById('allList');
  el.innerHTML = games.length
    ? games.map(cardHtml).join('')
    : (state.data.games.length
      ? '<div class="empty-tip">' + t('no_match', { q: escapeHtml(state.filter.trim()) }) + '</div>'
      : '<div class="empty-tip">' + t('all_empty') + '</div>');
}

// ---------------- 启动游戏与计时 ----------------

async function launchAndRecord(game, minutes) {
  state.pendingGame = null;
  const res = await window.api.launchGame(game, game.args);
  if (!res.ok) { showMsg('打不开这个游戏', res.msg); return; }
  const rec = state.data.records[game.id] || { count: 0, lastPlayed: 0, totalSeconds: 0, history: [] };
  state.data.records[game.id] = { ...rec, count: rec.count + 1, lastPlayed: Date.now() };
  persist();
  renderRecent();
  renderAll();
  if (minutes) startTimer(minutes * 60, game.id);
}

function onGameClick(game) {
  state.pendingGame = game;
  show('modalTime');
}

function startTimer(totalSeconds, gameId) {
  stopTimer();
  state.timer = { remaining: totalSeconds, total: totalSeconds, gameId: gameId || null, interval: null, paused: false };
  state.activeSession = gameId ? { gameId, plannedSec: totalSeconds } : null;
  updateTimerPill();
  show('timerPill');
  state.timer.interval = setInterval(() => {
    if (state.timer.paused) return;
    state.timer.remaining -= 1;
    if (state.timer.remaining <= 0) {
      stopTimer();
      window.api.showWindow(); // 后台运行时也把窗口叫回来提醒
      show('modalTimeUp');
    } else {
      updateTimerPill();
    }
  }, 1000);
}

function stopTimer() {
  if (state.timer && state.timer.interval) clearInterval(state.timer.interval);
  const t = state.timer;
  state.timer = null;
  hide('timerPill');
  closeModal('modalTimer');
  if (t && t.gameId && state.activeSession) {
    const elapsed = Math.max(0, state.activeSession.plannedSec - t.remaining);
    recordSession(t.gameId, elapsed);
    state.activeSession = null;
  }
}

function recordSession(gameId, seconds) {
  if (!seconds || seconds <= 0) return;
  const rec = state.data.records[gameId] || { count: 0, lastPlayed: 0, totalSeconds: 0, history: [] };
  rec.totalSeconds = (rec.totalSeconds || 0) + seconds;
  rec.history = rec.history || [];
  rec.history.push({ ts: Date.now(), sec: seconds });
  if (rec.history.length > 500) rec.history = rec.history.slice(-500);
  state.data.records[gameId] = rec;
  persist();
}

function openTimerModal() {
  if (!state.timer) return;
  updateTimerPill();
  document.getElementById('btnTimerPause').textContent = state.timer.paused ? t('resume') : t('pause');
  show('modalTimer');
}

function togglePause() {
  if (!state.timer) return;
  state.timer.paused = !state.timer.paused;
  document.getElementById('btnTimerPause').textContent = state.timer.paused ? t('resume') : t('pause');
  updateTimerPill();
}

function editTimerMinutes() {
  const input = document.getElementById('editMin');
  const val = parseInt(input.value, 10);
  if (!val || val < 1 || val > 999) {
    showMsg(t('time_invalid'), t('time_invalid_text'));
    return;
  }
  if (!state.timer) return;
  state.timer.remaining = val * 60;
  state.timer.total = val * 60;
  state.timer.paused = false;
  document.getElementById('btnTimerPause').textContent = t('pause');
  input.value = '';
  updateTimerPill();
  showMsg(t('time_edited'), t('time_edited_text', { n: val }));
}

function startCustomTime() {
  const input = document.getElementById('customMin');
  const val = parseInt(input.value, 10);
  if (!val || val < 1 || val > 999) {
    showMsg('时间不对', '请输入 1 到 999 之间的分钟数。');
    return;
  }
  const game = state.pendingGame;
  closeModal('modalTime');
  input.value = '';
  if (game) launchAndRecord(game, val);
}

function updateTimerPill() {
  if (!state.timer) return;
  const text = fmtSeconds(state.timer.remaining);
  document.getElementById('timerText').textContent = text;
  const big = document.getElementById('timerBig');
  if (big) big.textContent = text;
  const stateEl = document.getElementById('timerState');
  if (stateEl) stateEl.textContent = state.timer.paused ? t('paused') : t('running');
}

function fmtSeconds(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

// ---------------- 添加游戏 ----------------

async function openAddModal() {
  show('modalAdd');
  switchTab('scan');
  await fillScanDrives();
  if (!state.scan && !state.scanBusy) await doScan();
}

async function fillScanDrives() {
  const sel = document.getElementById('scanDrive');
  const current = sel.value;
  let drives = [];
  try { drives = await window.api.getDrives(); } catch {}
  // 保留第一项"全盘"
  sel.innerHTML = `<option value="" data-i18n="scan_drive_all">${t('scan_drive_all')}</option>`;
  for (const d of drives) {
    const letter = d.toUpperCase().replace(/[^A-Z]/g, '');
    if (!letter) continue;
    const opt = document.createElement('option');
    opt.value = letter;
    opt.textContent = `${letter}:`;
    sel.appendChild(opt);
  }
  sel.value = current && [...sel.options].some((o) => o.value === current) ? current : '';
}

async function doScan(force = false) {
  if (state.scanBusy && !force) return;
  state.scanBusy = true;
  const deep = document.getElementById('chkDeep') && document.getElementById('chkDeep').checked;
  const drive = document.getElementById('scanDrive') ? document.getElementById('scanDrive').value : '';
  document.getElementById('scanHint').textContent = deep ? t('scanning_deep') : t('scanning');
  document.getElementById('scanHint').classList.remove('hidden');
  document.getElementById('scanList').innerHTML = '';
  hide('btnScanSave');
  try {
    state.scan = await window.api.scanGames({ deep, drive });
    renderScan();
  } finally {
    state.scanBusy = false;
  }
}

function renderScan() {
  const hint = document.getElementById('scanHint');
  const listEl = document.getElementById('scanList');
  const rawItems = state.scan || [];
  const q = document.getElementById('scanFilter') ? document.getElementById('scanFilter').value.trim().toLowerCase() : '';
  const items = q
    ? rawItems.filter((it) => (it.name || '').toLowerCase().includes(q) || (it.platform || '').toLowerCase().includes(q))
    : rawItems;

  if (!rawItems.length) {
    hint.textContent = t('scan_empty');
    hint.classList.remove('hidden');
    listEl.innerHTML = '';
    return;
  }
  if (!items.length && q) {
    hint.textContent = t('scan_filter_empty', { q });
    hint.classList.remove('hidden');
    listEl.innerHTML = '';
    show('btnScanSave');
    return;
  }

  hint.classList.add('hidden');
  listEl.innerHTML = items.map((it) => {
    const icon = it.iconPath
      ? `<img src="file:///${it.iconPath.replace(/\\/g, '/')}" onerror="this.remove()">`
      : '';
    return `
      <div class="scan-item ${it.alreadyAdded ? 'disabled' : ''}" data-key="${it.key}">
        <input type="checkbox" ${it.alreadyAdded ? 'disabled' : ''} ${it.alreadyAdded ? 'checked' : ''}>
        <div class="letter">${icon || escapeHtml((it.name || '?').charAt(0))}</div>
        <div class="sinfo">
          <div class="sname">${escapeHtml(it.name)}</div>
          <div class="splat">${escapeHtml(it.platform)}</div>
        </div>
      </div>`;
  }).join('');
  show('btnScanSave');
}

async function saveScanned() {
  const checked = [...document.querySelectorAll('#scanList input:checked:not(:disabled)')];
  if (!checked.length) { showMsg(t('no_select'), t('no_select_text')); return; }
  const keys = new Set(checked.map((c) => c.closest('.scan-item').dataset.key));
  const items = (state.scan || []).filter((it) => keys.has(it.key));
  let added = 0;
  for (const it of items) {
    if (state.data.games.some((g) => g.key === it.key)) continue;
    let iconPath = it.iconPath || null;
    // exe 类游戏在加入时才提取图标（扫描阶段为了快不提取）
    if (!iconPath && it.launchType === 'exe' && it.exePath) {
      try { iconPath = (await window.api.extractIcon(it.exePath)) || null; } catch { iconPath = null; }
    }
    state.data.games.push({
      id: crypto.randomUUID(),
      key: it.key,
      name: it.name,
      platform: it.platform,
      iconPath: iconPath,
      exePath: it.exePath || null,
      launchType: it.launchType,
      steamAppId: it.steamAppId || null,
      epicAppName: it.epicAppName || null
    });
    added++;
  }
  if (!added) { showMsg(t('dup_added'), ''); return; }
  persist();
  closeModal('modalAdd');
  renderRecent();
  renderAll();
  showMsg(t('added_n', { n: added }), '');
}

async function saveManual() {
  const name = document.getElementById('mName').value.trim();
  const exe = document.getElementById('mExe').value.trim();
  if (!name) { showMsg(t('no_name'), t('no_name_text')); return; }
  if (!exe) { showMsg(t('no_exe'), t('no_exe_text')); return; }
  const platform = document.getElementById('mPlatform').value;
  const icon = document.getElementById('mIcon').value.trim() || null;
  const key = 'manual:' + exe.toLowerCase();
  if (state.data.games.some((g) => g.key === key)) {
    showMsg(t('dup_game'), t('dup_game_text')); return;
  }
  state.data.games.push({
    id: crypto.randomUUID(),
    key,
    name,
    platform,
    iconPath: icon,
    exePath: exe,
    launchType: 'exe',
    steamAppId: null,
    epicAppName: null
  });
  persist();
  closeModal('modalAdd');
  document.getElementById('mName').value = '';
  document.getElementById('mExe').value = '';
  document.getElementById('mIcon').value = '';
  renderRecent();
  renderAll();
  showMsg(t('added_n', { n: 1 }), '');
}

// ---------------- 提示 ----------------

function showMsg(title, text) {
  document.getElementById('msgTitle').textContent = title;
  document.getElementById('msgText').textContent = text;
  show('modalMsg');
}

// ---------------- 工具 ----------------

function show(id) { document.getElementById(id).classList.remove('hidden'); }
function hide(id) { document.getElementById(id).classList.add('hidden'); }

// 关闭弹窗时触发粒子破碎（仅对可见的 modal）
function closeModal(id) {
  const el = document.getElementById(id);
  if (el && !el.classList.contains('hidden')) {
    const m = el.querySelector('.modal');
    if (m) burst(m.getBoundingClientRect());
  }
  hide(id);
}

// ---------------- 粒子破碎效果 ----------------
const fx = document.getElementById('fxCanvas');
const fxCtx = fx.getContext('2d');
let fxParticles = [];
let fxRAF = null;
const SAKURA_COLORS = ['#ffd6e7', '#ffc0d4', '#ff9ebb', '#ffb7c5', '#ffd0e0', '#ffe3ee'];

function resizeFx() {
  const dpr = window.devicePixelRatio || 1;
  fx.width = window.innerWidth * dpr;
  fx.height = window.innerHeight * dpr;
  fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function burst(rect) {
  const count = 28;
  for (let i = 0; i < count; i++) {
    const x = rect.left + Math.random() * rect.width;
    const y = rect.top + Math.random() * rect.height;
    fxParticles.push({
      x, y,
      vx: (Math.random() - 0.5) * 1.2,
      vy: 0.6 + Math.random() * 1.4,
      size: 10 + Math.random() * 10,
      color: SAKURA_COLORS[(Math.random() * SAKURA_COLORS.length) | 0],
      life: 1,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.06,
      phase: Math.random() * Math.PI * 2,
      sway: 0.5 + Math.random() * 1.2
    });
  }
  if (!fxRAF) fxRAF = requestAnimationFrame(fxLoop);
}

function drawPetal(p) {
  const s = p.size;
  fxCtx.save();
  fxCtx.translate(p.x, p.y);
  fxCtx.rotate(p.rot);
  fxCtx.globalAlpha = Math.max(0, p.life);
  fxCtx.fillStyle = p.color;
  // 樱花花瓣：两道贝塞尔曲线合成的叶片形
  fxCtx.beginPath();
  fxCtx.moveTo(0, -s * 0.5);
  fxCtx.bezierCurveTo(s * 0.5, -s * 0.5, s * 0.5, s * 0.5, 0, s * 0.5);
  fxCtx.bezierCurveTo(-s * 0.5, s * 0.5, -s * 0.5, -s * 0.5, 0, -s * 0.5);
  fxCtx.fill();
  // 中央淡淡的缺口高光，更像花瓣
  fxCtx.globalAlpha = Math.max(0, p.life) * 0.45;
  fxCtx.fillStyle = 'rgba(255,255,255,0.85)';
  fxCtx.beginPath();
  fxCtx.ellipse(0, 0, s * 0.12, s * 0.32, 0, 0, Math.PI * 2);
  fxCtx.fill();
  fxCtx.restore();
}

function fxLoop() {
  fxCtx.clearRect(0, 0, fx.width, fx.height);
  for (const p of fxParticles) {
    p.phase += 0.05;
    p.x += p.vx + Math.sin(p.phase) * p.sway; // 左右摇摆飘落
    p.y += p.vy;
    p.vy += 0.015;                            // 轻微加速下落
    p.rot += p.vr;
    p.life -= 0.006;                          // 缓慢淡出
    drawPetal(p);
  }
  fxParticles = fxParticles.filter((p) => p.life > 0 && p.y < window.innerHeight + 50);
  if (fxParticles.length) {
    fxRAF = requestAnimationFrame(fxLoop);
  } else {
    fxRAF = null;
    fxCtx.clearRect(0, 0, fx.width, fx.height);
  }
}

function persist() {
  window.api.saveData(state.data);
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.getElementById('tabScan').classList.toggle('hidden', name !== 'scan');
  document.getElementById('tabManual').classList.toggle('hidden', name !== 'manual');
}

// ---------------- 删除游戏 ----------------

let deleteTarget = null;

function onListClick(e) {
  const del = e.target.closest('.del-btn');
  if (del) { askDelete(del.dataset.del); return; }
  const info = e.target.closest('.info-btn');
  if (info) { openGameDetail(info.dataset.info); return; }
  const card = e.target.closest('.game-card');
  if (!card) return;
  const game = state.data.games.find((g) => g.id === card.dataset.id);
  if (game) onGameClick(game);
}

function askDelete(id) {
  const game = state.data.games.find((g) => g.id === id);
  if (!game) return;
  deleteTarget = id;
  document.getElementById('cfmTitle').textContent = t('confirm_delete', { name: game.name });
  document.getElementById('cfmText').textContent = t('confirm_text');
  show('modalConfirm');
}

function confirmDelete() {
  if (!deleteTarget) return;
  state.data.games = state.data.games.filter((g) => g.id !== deleteTarget);
  delete state.data.records[deleteTarget];
  deleteTarget = null;
  persist();
  renderRecent();
  renderAll();
  closeModal('modalConfirm');
}

// ---------------- 游戏详情 ----------------

let detailGame = null;

function flashGameMsg(t) { document.getElementById('gameMsg').textContent = t; }

function openGameDetail(id) {
  const game = state.data.games.find((g) => g.id === id);
  if (!game) return;
  detailGame = game;
  document.getElementById('gameTitle').textContent = game.name;
  document.getElementById('gPlatform').textContent = game.platform || '其他';
  document.getElementById('gArgs').value = game.args || '';
  document.getElementById('gSave').value = game.savePath || '';
  document.getElementById('gShot').value = game.shotPath || '';
  document.getElementById('gameMsg').textContent = '';
  show('modalGame');
}

function saveGameArgs() {
  if (!detailGame) return;
  detailGame.args = document.getElementById('gArgs').value.trim();
  persist();
  renderAll();
  flashGameMsg('启动参数已保存，下次开玩生效。');
}

async function detectGamePaths() {
  if (!detailGame) return;
  const res = await window.api.detectPaths(detailGame);
  if (!res) { flashGameMsg('无法自动探测（非 Steam/Epic 安装的游戏）。你可以手动填写路径。'); return; }
  if (res.save) { detailGame.savePath = res.save; document.getElementById('gSave').value = res.save; }
  document.getElementById('gShot').value = res.screenshot || res.install || '';
  if (!res.save) document.getElementById('gSave').value = res.install || '';
  detailGame.shotPath = document.getElementById('gShot').value;
  persist();
  flashGameMsg('已自动探测 Steam 存档/截图路径，已填入；也可手动改。');
}

async function openGamePath(kind) {
  if (!detailGame) return;
  const p = kind === 'save' ? detailGame.savePath : kind === 'shot' ? detailGame.shotPath : null;
  if (!p) { flashGameMsg('请先填写或自动探测路径。'); return; }
  const r = await window.api.openPath(p);
  if (!r.ok) flashGameMsg(r.msg || '打不开这个路径。');
}

async function openInstall() {
  if (!detailGame) return;
  const res = await window.api.detectPaths(detailGame);
  const p = res && res.install;
  if (!p) { flashGameMsg('找不到安装位置。'); return; }
  const r = await window.api.openPath(p);
  if (!r.ok) flashGameMsg(r.msg || '打不开安装位置。');
}

async function validateGameFile() {
  if (!detailGame) return;
  const res = await window.api.validateGame(detailGame);
  if (res.ok) flashGameMsg(res.msg);
  else flashGameMsg((res.msg || '无法校验') + (res.needManual ? '（需你在平台客户端里手动点验证）' : ''));
}

function deleteFromDetail() {
  if (!detailGame) return;
  const id = detailGame.id;
  detailGame = null;
  closeModal('modalGame');
  askDelete(id);
}

// ---------------- 游玩统计 ----------------

function renderStats() {
  let weekSec = 0, totalSec = 0, sessions = 0;
  const daySec = new Array(7).fill(0);
  const now = Date.now();
  const dayMs = 86400000;
  for (const g of state.data.games) {
    const rec = state.data.records[g.id];
    if (!rec) continue;
    totalSec += rec.totalSeconds || 0;
    sessions += rec.count || 0;
    for (const h of (rec.history || [])) {
      const d = Math.floor((now - h.ts) / dayMs);
      if (d >= 0 && d < 7) { daySec[6 - d] += h.sec; weekSec += h.sec; }
    }
  }
  document.getElementById('statWeek').textContent = Math.round(weekSec / 60);
  document.getElementById('statTotal').textContent = Math.round(totalSec / 60);
  document.getElementById('statSessions').textContent = sessions;
  drawStatsChart(daySec);
  drawTopGames();
}

function drawStatsChart(daySec) {
  const cv = document.getElementById('statsChart');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  const pad = 32;
  const max = Math.max(60, ...daySec);
  const labels = ['day_6', 'day_5', 'day_4', 'day_3', 'day_2', 'day_1', 'day_0'].map((k) => t(k));
  const bw = (W - pad * 2) / 7;
  ctx.textAlign = 'center';
  for (let i = 0; i < 7; i++) {
    const x = pad + i * bw;
    const h = (daySec[i] / max) * (H - pad * 2);
    ctx.fillStyle = 'rgba(122,162,255,0.85)';
    ctx.fillRect(x + 6, H - pad - h, bw - 12, h);
    ctx.fillStyle = 'rgba(238,241,247,0.55)';
    ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.fillText(labels[i], x + bw / 2, H - 12);
    if (daySec[i] > 0) {
      ctx.fillStyle = '#ffb35c';
      ctx.fillText(Math.round(daySec[i] / 60) + 'm', x + bw / 2, H - pad - h - 5);
    }
  }
}

function drawTopGames() {
  const arr = state.data.games
    .map((g) => ({ g, sec: (state.data.records[g.id] || {}).totalSeconds || 0 }))
    .filter((x) => x.sec > 0)
    .sort((a, b) => b.sec - a.sec)
    .slice(0, 5);
  const el = document.getElementById('statsTop');
  if (!arr.length) { el.innerHTML = '<div class="empty-tip">' + t('top_empty') + '</div>'; return; }
  el.innerHTML = arr.map((x, i) => `
    <div class="top-row">
      <span class="top-rank">${i + 1}</span>
      <span class="top-name">${escapeHtml(x.g.name)}</span>
      <span class="top-min">${Math.round(x.sec / 60)} 分钟</span>
    </div>`).join('');
}

// ---------------- 事件 ----------------

function bindEvents() {
  document.getElementById('search').addEventListener('input', (e) => {
    state.filter = e.target.value;
    renderAll();
  });

  document.getElementById('allList').addEventListener('click', onListClick);
  document.getElementById('recentList').addEventListener('click', onListClick);

  // 定时长
  document.querySelectorAll('#modalTime .time-options .btn').forEach((b) => {
    b.addEventListener('click', () => {
      const game = state.pendingGame;
      closeModal('modalTime');
      if (game) launchAndRecord(game, parseInt(b.dataset.min, 10));
    });
  });
  document.getElementById('btnPlayNow').addEventListener('click', () => {
    const game = state.pendingGame;
    closeModal('modalTime');
    if (game) launchAndRecord(game, null);
  });
  document.getElementById('btnTimeCancel').addEventListener('click', () => {
    state.pendingGame = null;
    closeModal('modalTime');
  });
  document.getElementById('btnCustomTime').addEventListener('click', startCustomTime);
  document.getElementById('customMin').addEventListener('keydown', (e) => { if (e.key === 'Enter') startCustomTime(); });

  // 到点提醒
  document.getElementById('btnPlus10').addEventListener('click', () => {
    if (state.timer) state.timer.remaining += 600;
    updateTimerPill();
    closeModal('modalTimeUp');
  });
  document.getElementById('btnTimeUpClose').addEventListener('click', () => {
    closeModal('modalTimeUp');
  });

  // 倒计时胶囊点击打开管理弹窗
  document.getElementById('timerPill').addEventListener('click', openTimerModal);

  // 倒计时管理弹窗
  document.getElementById('btnTimerClose').addEventListener('click', () => closeModal('modalTimer'));
  document.getElementById('btnTimerPause').addEventListener('click', togglePause);
  document.getElementById('btnTimerEnd').addEventListener('click', () => {
    stopTimer();
    showMsg(t('timer_ended'), t('timer_ended_text'));
  });
  document.getElementById('btnEditTime').addEventListener('click', editTimerMinutes);
  document.getElementById('editMin').addEventListener('keydown', (e) => { if (e.key === 'Enter') editTimerMinutes(); });

  // 添加游戏
  document.getElementById('btnAdd').addEventListener('click', openAddModal);
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  document.getElementById('btnScanSave').addEventListener('click', saveScanned);
  document.getElementById('btnManualSave').addEventListener('click', saveManual);
  document.getElementById('btnPickExe').addEventListener('click', async () => {
    const res = await window.api.pickExe();
    if (res && res.exe) {
      document.getElementById('mExe').value = res.exe;
      if (res.icon && !document.getElementById('mIcon').value.trim()) {
        document.getElementById('mIcon').value = res.icon;
      }
    }
  });
  document.getElementById('btnPickIcon').addEventListener('click', async () => {
    const p = await window.api.pickIcon();
    if (p) document.getElementById('mIcon').value = p;
  });

  // 扫描控制
  document.getElementById('btnStartScan').addEventListener('click', () => doScan(true));
  document.getElementById('scanDrive').addEventListener('change', () => doScan(true));
  document.getElementById('chkDeep').addEventListener('change', () => doScan(true));
  document.getElementById('scanFilter').addEventListener('input', () => renderScan());

  // 窗口：最小化 / 关闭方式选择
  document.getElementById('btnMin').addEventListener('click', () => window.api.minimize());
  document.getElementById('btnQuit').addEventListener('click', () => show('modalClose'));
  document.getElementById('btnCloseBg').addEventListener('click', () => { closeModal('modalClose'); window.api.hideToTray(); });
  document.getElementById('btnCloseMin').addEventListener('click', () => { closeModal('modalClose'); window.api.minimize(); });
  document.getElementById('btnCloseQuit').addEventListener('click', () => { closeModal('modalClose'); window.api.quit(); });

  // 删除确认
  document.getElementById('btnCfmOk').addEventListener('click', confirmDelete);
  document.getElementById('btnCfmCancel').addEventListener('click', () => { deleteTarget = null; closeModal('modalConfirm'); });

  // 设置
  document.getElementById('btnSettings').addEventListener('click', () => show('modalSettings'));
  document.querySelectorAll('.wall-item').forEach((w) => {
    w.addEventListener('click', () => setWallpaper('builtin', w.dataset.wall));
  });
  document.getElementById('btnPickWallpaper').addEventListener('click', async () => {
    const p = await window.api.pickWallpaper();
    if (p) setWallpaper('file', p);
  });

  // 提示框
  document.getElementById('btnMsgOk').addEventListener('click', () => closeModal('modalMsg'));

  // 点遮罩关闭
  ['modalAdd', 'modalSettings', 'modalMsg', 'modalClose', 'modalConfirm', 'modalTime', 'modalTimer', 'modalGame', 'modalStats'].forEach((id) => {
    document.getElementById(id).addEventListener('click', (e) => {
      if (e.target === document.getElementById(id)) {
        if (id === 'modalTime') state.pendingGame = null;
        closeModal(id);
      }
    });
  });

  // 游玩统计
  document.getElementById('btnStats').addEventListener('click', () => { renderStats(); show('modalStats'); });
  document.getElementById('btnStatsClose').addEventListener('click', () => closeModal('modalStats'));

  // 游戏详情
  document.getElementById('btnGameClose').addEventListener('click', () => closeModal('modalGame'));
  document.getElementById('btnSaveArgs').addEventListener('click', saveGameArgs);
  document.getElementById('btnDetectPaths').addEventListener('click', detectGamePaths);
  document.getElementById('btnOpenSave').addEventListener('click', () => openGamePath('save'));
  document.getElementById('btnOpenShot').addEventListener('click', () => openGamePath('shot'));
  document.getElementById('btnOpenInstall').addEventListener('click', openInstall);
  document.getElementById('btnValidate').addEventListener('click', validateGameFile);
  document.getElementById('btnGameDelete').addEventListener('click', deleteFromDetail);

  // 视频壁纸
  document.getElementById('btnPickVideo').addEventListener('click', async () => {
    const p = await window.api.pickVideo();
    if (p) setWallpaper('video', p);
  });

  // 语言切换
  const langSel = document.getElementById('langSelect');
  if (langSel) langSel.addEventListener('change', (e) => setLanguage(e.target.value));

  // 窗口全屏切换按钮
  const btnFs = document.getElementById('btnRestore');
  btnFs.addEventListener('click', () => {
    window.api.toggleFullscreen();
    state.isFull = !state.isFull;
    reflectFullscreen();
  });

  // 右下角拖拽缩放手柄
  bindResizeGrip();
}

function bindResizeGrip() {
  const grip = document.getElementById('resizeGrip');
  if (!grip) return;
  let startX = 0, startY = 0, startW = 0, startH = 0, dragging = false;
  const MIN_W = 820, MIN_H = 560;
  grip.addEventListener('pointerdown', (e) => {
    dragging = true;
    startX = e.clientX; startY = e.clientY;
    startW = window.innerWidth; startH = window.innerHeight;
    try { grip.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
  });
  grip.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const w = Math.max(MIN_W, startW + (e.clientX - startX));
    const h = Math.max(MIN_H, startH + (e.clientY - startY));
    window.api.setBounds(w, h);
  });
  grip.addEventListener('pointerup', (e) => {
    dragging = false;
    try { grip.releasePointerCapture(e.pointerId); } catch {}
  });
  grip.addEventListener('pointercancel', () => { dragging = false; });
}

// 根据当前全屏状态刷新右上角按钮图标/提示与缩放手柄可见性
function reflectFullscreen() {
  const btn = document.getElementById('btnRestore');
  if (!btn) return;
  const grip = document.getElementById('resizeGrip');
  if (state.isFull) {
    btn.textContent = '⤡';
    btn.setAttribute('title', t('fs_exit'));
    if (grip) grip.style.display = 'none';
  } else {
    btn.textContent = '⤢';
    btn.setAttribute('title', t('fs_enter'));
    if (grip) grip.style.display = '';
  }
}

init();
