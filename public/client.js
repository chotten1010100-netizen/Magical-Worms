import {
  W, H, UNIT_R, ABILITIES, MOVE_BUDGET,
  WALK_SPEED, JUMP_VY, GRAVITY, LAVA_Y,
  KOTH_RADIUS, KOTH_SCORE_TO_WIN,
  isSolid, decodeTerrain,
} from '/shared/physics.js';
import { MAPS, generateTerrain } from '/shared/maps.js';
import { ROLES, ROLE_ORDER, abilitiesForRole } from '/shared/roles.js';

const DISCORD_CLIENT_ID = 'YOUR_APPLICATION_ID';
let discordSdk = null, discordUser = null;

async function initDiscord() {
  const embedded = window.parent !== window
    && (location.host.includes('discordsays')
        || new URLSearchParams(location.search).has('frame_id'));
  if (!embedded) { console.log('[discord] not embedded'); return; }
  try {
    const { DiscordSDK } = await import('@discord/embedded-app-sdk');
    discordSdk = new DiscordSDK(DISCORD_CLIENT_ID);
    await discordSdk.ready();
    const auth = await discordSdk.commands.authenticate();
    discordUser = auth.user;
  } catch (err) { console.warn('[discord] auth failed', err); }
}

const sprites = { 0: null, 1: null };
const roleSprites = {};
let roleIconsImage = null;
let spritesLoading = true;

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error(`failed ${src}`));
    img.src = src;
  });
}
function fetchJson(src) {
  return fetch(src).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
}

async function loadSprites() {
  for (const team of [0, 1]) {
    const teamKey = team === 0 ? 'starlight' : 'moonlight';
    try {
      const meta = await fetchJson(`/public/sprites/${teamKey}.json`);
      const img = await loadImage(`/public/sprites/${teamKey}.png`);
      sprites[team] = { img, meta };
    } catch {}
    await Promise.all(ROLE_ORDER.map(async (roleId) => {
      try {
        const meta = await fetchJson(`/public/sprites/${teamKey}-${roleId}.json`);
        const img = await loadImage(`/public/sprites/${teamKey}-${roleId}.png`);
        roleSprites[`${team}_${roleId}`] = { img, meta };
      } catch {}
    }));
  }
  spritesLoading = false;
  updateHud();
}

async function loadRoleIcons() {
  try { roleIconsImage = await loadImage('/public/sprites/roles.png'); } catch {}
  updateLobbyUI();
}

function getSpriteFor(u) {
  if (!u) return null;
  const candidates = [];
  if (u.roleId) candidates.push(roleSprites[`${u.team}_${u.roleId}`]);
  candidates.push(sprites[u.team]);
  for (const s of candidates) {
    const m = s && s.meta;
    if (m && m.frameWidth && m.frameHeight && m.animations && m.animations.idle) return s;
  }
  return null;
}

const ICON_GRID_COLS = 4, ICON_CELL_SIZE = 128;

function drawRoleIcon(canvas, roleId, pixelSize) {
  const role = ROLES[roleId]; if (!role) return;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, pixelSize, pixelSize);
  const idx = ROLE_ORDER.indexOf(roleId);
  if (roleIconsImage && idx >= 0) {
    const col = idx % ICON_GRID_COLS, row = Math.floor(idx / ICON_GRID_COLS);
    g.imageSmoothingEnabled = true;
    g.drawImage(roleIconsImage,
      col * ICON_CELL_SIZE, row * ICON_CELL_SIZE, ICON_CELL_SIZE, ICON_CELL_SIZE,
      0, 0, pixelSize, pixelSize);
    return;
  }
  g.fillStyle = role.color + '33';
  g.beginPath(); g.arc(pixelSize / 2, pixelSize / 2, pixelSize * 0.44, 0, Math.PI * 2); g.fill();
  g.strokeStyle = role.color;
  g.lineWidth = Math.max(1, pixelSize * 0.04);
  g.stroke();
  g.fillStyle = role.color;
  g.font = `bold ${pixelSize * 0.5}px system-ui`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(role.name[0], pixelSize / 2, pixelSize / 2 + pixelSize * 0.03);
}

function makeIconCanvas(roleId, cssSize) {
  const dpr = window.devicePixelRatio || 1;
  const c = document.createElement('canvas');
  c.width = cssSize * dpr; c.height = cssSize * dpr;
  c.style.width = cssSize + 'px'; c.style.height = cssSize + 'px';
  c.className = 'role-icon';
  drawRoleIcon(c, roleId, cssSize * dpr);
  return c;
}

const mapImages = {};
const thumbCache = new Map();
const MAP_THUMB_SEED = 54321;

async function preloadMapImages() {
  for (const [mapId, map] of Object.entries(MAPS)) {
    if (!map.bitmapFile) continue;
    try { mapImages[mapId] = await loadImage(map.bitmapFile); } catch {}
  }
  thumbCache.clear();
  updateLobbyUI();
}

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const TEAM_NAMES = ['Starlight', 'Moonlight'];
const TEAM_COLORS = ['#ff6ec7', '#5ad2ff'];

const terrainCanvas = document.createElement('canvas');
terrainCanvas.width = W; terrainCanvas.height = H;
const terrainCtx = terrainCanvas.getContext('2d');
const terrainImageData = terrainCtx.createImageData(W, H);
let terrainDirty = true;

const LAVA_BUBBLES = Array.from({ length: 60 }, () => ({
  x: Math.random(),
  r: 3 + Math.random() * 6,
  speed: 0.4 + Math.random() * 0.8,
  phase: Math.random() * 3,
}));

const camera = {
  x: W / 2, y: H / 2,
  zoom: 1.0, targetZoom: 1.0, zoomMin: 0.55, zoomMax: 2.0,
  dragging: false, dragStartX: 0, dragStartY: 0,
  dragStartCamX: 0, dragStartCamY: 0,
  manualX: null, manualY: null,
};

const S = {
  terrain: new Uint8Array(W * H),
  units: [],
  flags: [],
  scores: [0, 0],
  gameMode: 'tdm',
  youId: null, myUnitId: null,
  phase: 'connecting',
  activeTeam: -1,
  submittedUnitIds: new Set(),
  turnEndsAt: 0, wind: 0,
  abilityId: 'star', aiming: false, aim: null,
  shake: 0, winner: undefined, lobby: null,
};

const M = { keys: new Set(), vy: 0, grounded: true, jumpHeld: false, jumpsUsed: 0,
            lastSentAt: 0, lastSentX: 0, lastSentY: 0, moving: false };

let animQueue = [];
let currentAnim = null;
let finalUnits = null;
let floaters = [];
let ws = null;

const unitAnims = new Map();
const activeShooters = new Map();
const activeHurt = new Map();
const fallAnims = new Map();

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const name = encodeURIComponent(discordUser?.username || '');
  const qs = name ? `?name=${name}` : '';
  ws = new WebSocket(`${proto}://${location.host}/${qs}`);
  ws.onclose = () => { setStatus('Disconnected - reconnecting...'); setTimeout(connect, 1500); };
  ws.onmessage = (ev) => handleMessage(JSON.parse(ev.data));
}

function handleMessage(msg) {
  switch (msg.type) {
    case 'welcome': S.youId = msg.youId; break;
    case 'state':
      S.terrain = decodeTerrain(msg.terrain); terrainDirty = true;
      S.units = msg.units;
      S.flags = msg.flags || [];
      S.scores = msg.scores || [0, 0];
      S.gameMode = msg.gameMode || 'tdm';
      S.phase = msg.phase; S.activeTeam = msg.activeTeam;
      S.submittedUnitIds = new Set(msg.submittedUnitIds || []);
      S.turnEndsAt = msg.turnEndsAt; S.wind = msg.wind;
      S.myUnitId = null;
      resetM(); break;
    case 'lobbyState': S.lobby = msg; break;
    case 'mapPreview': S.terrain = decodeTerrain(msg.terrain); terrainDirty = true; break;
    case 'returnedToLobby':
      S.phase = 'lobby'; S.units = []; S.flags = []; S.scores = [0, 0];
      S.submittedUnitIds = new Set();
      S.activeTeam = -1; S.myUnitId = null; S.winner = undefined;
      S.aim = null; S.aiming = false; S.lobby = null;
      fallAnims.clear();
      if (msg.terrain) { S.terrain = decodeTerrain(msg.terrain); terrainDirty = true; }
      break;
    case 'units':
      S.units = msg.units;
      if (msg.flags) S.flags = msg.flags;
      if (msg.scores) S.scores = msg.scores;
      if (!S.myUnitId) {
        const mine = S.units.find(u => u.ownerId === S.youId);
        if (mine) S.myUnitId = mine.id;
      }
      break;
    case 'flagUpdate':
      S.flags = msg.flags;
      if (msg.scores) S.scores = msg.scores;
      break;
    case 'turnStart':
      fallAnims.clear();
      S.phase = 'aiming'; S.activeTeam = msg.team;
      S.turnEndsAt = msg.endsAt; S.wind = msg.wind;
      S.submittedUnitIds = new Set();
      if (msg.gameMode) S.gameMode = msg.gameMode;
      if (msg.flags) S.flags = msg.flags;
      if (msg.scores) S.scores = msg.scores;
      {
        const m = myUnit();
        const kit = m ? abilitiesForRole(m.roleId) : null;
        S.abilityId = kit ? kit.standard : 'star';
      }
      S.aim = null;
      resetM(); break;
    case 'shotQueued':
      S.submittedUnitIds.add(msg.unitId); S.units = msg.units; break;
    case 'unitSkipped': S.submittedUnitIds.add(msg.unitId); break;
    case 'positions':
      for (const up of msg.updates) {
        if (up.id === S.myUnitId) continue;
        const u = S.units.find(x => x.id === up.id);
        if (u) { u.x = up.x; u.y = up.y; u.movedDistance = up.movedDistance; }
      } break;
    case 'turnResolve':
      if (msg.flags) S.flags = msg.flags;
      if (msg.scores) S.scores = msg.scores;
      handleTurnResolve(msg); break;
    case 'gameOver':
      S.phase = 'over';
      S.winner = msg.winner;
      if (msg.scores) S.scores = msg.scores;
      break;
  }
  updateHud();
  updateLobbyUI();
}

function resetM() {
  M.vy = 0; M.grounded = true; M.jumpHeld = false; M.jumpsUsed = 0;
  M.keys.clear(); M.moving = false;
  const me = myUnit();
  if (me) { M.lastSentX = me.x; M.lastSentY = me.y; }
}

function handleTurnResolve(msg) {
  S.phase = 'animating';
  finalUnits = msg.units;
  animQueue = msg.events.map(e => ({
    ...e, i: 0, acc: 0,
    speed: e.frames.length / Math.max(0.01, e.flightMs / 1000),
    stage: 'fly', boomT: 0,
  }));
  currentAnim = null;
}

function buildThumb(mapId) {
  if (thumbCache.has(mapId)) return thumbCache.get(mapId);
  const c = document.createElement('canvas');
  c.width = 240; c.height = 135;
  const g = c.getContext('2d');
  const img = mapImages[mapId];
  if (img) {
    g.drawImage(img, 0, 0, c.width, c.height);
  } else {
    const bmp = generateTerrain(mapId, MAP_THUMB_SEED);
    const data = g.createImageData(c.width, c.height);
    for (let py = 0; py < c.height; py++) {
      for (let px = 0; px < c.width; px++) {
        const wx = Math.floor(px / c.width * W);
        const wy = Math.floor(py / c.height * H);
        const solid = bmp[wy * W + wx];
        const i = (py * c.width + px) * 4;
        if (solid) { data.data[i] = 122; data.data[i+1] = 73; data.data[i+2] = 184; data.data[i+3] = 255; }
        else { data.data[i] = 20; data.data[i+1] = 10; data.data[i+2] = 35; data.data[i+3] = 255; }
      }
    }
    g.putImageData(data, 0, 0);
  }
  thumbCache.set(mapId, c);
  return c;
}

function updateLobbyUI() {
  const lobbyEl = document.getElementById('lobby');
  if (S.phase !== 'lobby' || !S.lobby) { lobbyEl.classList.add('hidden'); return; }
  lobbyEl.classList.remove('hidden');

  const L = S.lobby;
  const isHost = L.hostId === S.youId;
  const me = L.players.find(p => p.id === S.youId);
  const myTeam = me ? me.team : null;
  const myRole = me ? me.roleId : null;

  for (let team = 0; team < 2; team++) {
    const countEl = document.getElementById(`count-${team}`);
    const listEl = document.getElementById(`list-${team}`);
    const btn = document.getElementById(`join-${team}`);
    const members = L.players.filter(p => p.team === team);
    countEl.textContent = `${members.length}/${L.teamSize}`;
    listEl.innerHTML = '';
    if (members.length === 0) {
      const li = document.createElement('li');
      li.style.opacity = '0.4'; li.textContent = '(empty)';
      listEl.appendChild(li);
    }
    for (const p of members) {
      const li = document.createElement('li');
      if (p.id === S.youId) li.classList.add('you');
      const nameSpan = document.createElement('span');
      nameSpan.textContent = p.name;
      li.appendChild(nameSpan);
      if (p.roleId && ROLES[p.roleId]) {
        const rs = document.createElement('span');
        rs.className = 'role'; rs.textContent = ROLES[p.roleId].name;
        rs.style.color = ROLES[p.roleId].color;
        li.appendChild(rs);
      }
      if (p.id === L.hostId) {
        const b = document.createElement('span');
        b.className = 'badge'; b.textContent = 'Host';
        li.appendChild(b);
      }
      listEl.appendChild(li);
    }
    const isFull = members.length >= L.teamSize;
    if (myTeam === team) {
      btn.textContent = 'Leave Team';
      btn.classList.add('your-team');
      btn.disabled = false;
      btn.onclick = () => ws.send(JSON.stringify({ type: 'selectTeam', team: null }));
    } else if (isFull) {
      btn.textContent = 'Team Full';
      btn.classList.remove('your-team');
      btn.disabled = true; btn.onclick = null;
    } else {
      btn.textContent = `Join ${TEAM_NAMES[team]}`;
      btn.classList.remove('your-team');
      btn.disabled = false;
      btn.onclick = () => ws.send(JSON.stringify({ type: 'selectTeam', team }));
    }
  }

  // Modes
  const modesEl = document.getElementById('modes');
  modesEl.innerHTML = '';
  for (const m of L.modes) {
    const div = document.createElement('div');
    div.className = 'mode-option';
    if (isHost) div.classList.add('host');
    if (m.id === L.selectedMode) div.classList.add('selected');
    const n = document.createElement('div');
    n.className = 'mode-name'; n.textContent = m.name; div.appendChild(n);
    const d = document.createElement('div');
    d.className = 'mode-desc'; d.textContent = m.description; div.appendChild(d);
    if (isHost) div.onclick = () => ws.send(JSON.stringify({ type: 'selectMode', mode: m.id }));
    modesEl.appendChild(div);
  }

  // Roles
  const rolesEl = document.getElementById('roles');
  rolesEl.innerHTML = '';
  for (const r of L.roles) {
    const div = document.createElement('div');
    div.className = 'role-card';
    div.style.setProperty('--role-color', r.color);
    const owner = L.players.find(p => p.team === myTeam && p.roleId === r.id);
    const enemyOwner = L.players.find(p => p.team !== myTeam && p.roleId === r.id);
    const isMine = myRole === r.id;
    const isTakenByTeammate = owner && owner.id !== S.youId;
    if (isMine) div.classList.add('mine');
    else if (isTakenByTeammate) div.classList.add('taken');
    else if (enemyOwner) div.classList.add('enemy');
    if (myTeam !== null && !isMine && !isTakenByTeammate) {
      div.classList.add('pickable');
      div.onclick = () => ws.send(JSON.stringify({ type: 'selectRole', roleId: r.id }));
    } else if (isMine) {
      div.classList.add('pickable');
      div.onclick = () => ws.send(JSON.stringify({ type: 'selectRole', roleId: null }));
    }
    const header = document.createElement('div');
    header.className = 'role-header';
    header.appendChild(makeIconCanvas(r.id, 32));
    const name = document.createElement('div');
    name.className = 'role-name'; name.textContent = r.name;
    header.appendChild(name);
    div.appendChild(header);
    const blurb = document.createElement('div');
    blurb.className = 'role-blurb'; blurb.textContent = r.blurb;
    div.appendChild(blurb);
    if (isTakenByTeammate) {
      const p = document.createElement('div');
      p.className = 'role-picked-by';
      p.style.color = '#ffffff66';
      p.textContent = `Picked by ${owner.name}`;
      div.appendChild(p);
    } else if (isMine) {
      const p = document.createElement('div');
      p.className = 'role-picked-by';
      p.textContent = 'Your role - click to change';
      div.appendChild(p);
    } else if (enemyOwner) {
      const p = document.createElement('div');
      p.className = 'role-picked-by';
      p.style.color = '#ffffff55';
      p.textContent = `Enemy: ${enemyOwner.name}`;
      div.appendChild(p);
    }
    rolesEl.appendChild(div);
  }

  // Maps
  const mapsEl = document.getElementById('maps');
  mapsEl.innerHTML = '';
  for (const m of L.maps) {
    const div = document.createElement('div');
    div.className = 'map-option';
    if (isHost) div.classList.add('host');
    if (m.id === L.selectedMap) div.classList.add('selected');
    const thumb = buildThumb(m.id);
    const c2 = document.createElement('canvas');
    c2.width = thumb.width; c2.height = thumb.height;
    c2.className = 'map-thumb';
    c2.getContext('2d').drawImage(thumb, 0, 0);
    div.appendChild(c2);
    const n = document.createElement('div');
    n.className = 'map-name'; n.textContent = m.name; div.appendChild(n);
    const d = document.createElement('div');
    d.className = 'map-desc'; d.textContent = m.description; div.appendChild(d);
    if (isHost) div.onclick = () => ws.send(JSON.stringify({ type: 'selectMap', map: m.id }));
    mapsEl.appendChild(div);
  }

  const startBtn = document.getElementById('start-btn');
  const hint = document.getElementById('lobby-hint');
  if (isHost) {
    startBtn.classList.remove('hidden');
    startBtn.disabled = !L.canStart;
    startBtn.onclick = () => ws.send(JSON.stringify({ type: 'startGame' }));
    let msg = 'Ready to start';
    if (L.teamCounts[0] === 0 || L.teamCounts[1] === 0) msg = 'Need one player on each team';
    else if (!L.canStart) msg = 'Waiting for everyone to pick a role';
    hint.textContent = msg;
  } else {
    startBtn.classList.add('hidden');
    hint.textContent = 'Waiting for the host to start';
  }
}

const myUnit = () => S.units.find(u => u.id === S.myUnitId);
const isMyTeam = () => { const me = myUnit(); return me && me.alive && me.team === S.activeTeam; };
const hasSubmitted = () => S.myUnitId && S.submittedUnitIds.has(S.myUnitId);
const canAct = () => S.phase === 'aiming' && isMyTeam() && !hasSubmitted();
const canMove = () => canAct() && S.aim === null;
const setStatus = (t) => { document.getElementById('status').textContent = t; };

function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  const screenX = (e.clientX - r.left) * (canvas.width / r.width);
  const screenY = (e.clientY - r.top) * (canvas.height / r.height);
  return {
    x: (screenX - canvas.width / 2) / camera.zoom + camera.x,
    y: (screenY - canvas.height / 2) / camera.zoom + camera.y,
  };
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 2) {
    camera.dragging = true;
    camera.dragStartX = e.clientX; camera.dragStartY = e.clientY;
    camera.dragStartCamX = camera.x; camera.dragStartCamY = camera.y;
    camera.manualX = camera.x; camera.manualY = camera.y;
    e.preventDefault();
    return;
  }
  if (!canAct() || !M.grounded) return;
  S.aiming = true;
  updateAim(e);
});

canvas.addEventListener('pointermove', (e) => {
  if (camera.dragging) {
    const dx = (e.clientX - camera.dragStartX) / camera.zoom;
    const dy = (e.clientY - camera.dragStartY) / camera.zoom;
    camera.manualX = camera.dragStartCamX - dx;
    camera.manualY = camera.dragStartCamY - dy;
    return;
  }
  if (S.aiming) updateAim(e);
});

canvas.addEventListener('pointerup', (e) => {
  if (e.button === 2 && camera.dragging) {
    camera.dragging = false;
    camera.manualX = null; camera.manualY = null;
    return;
  }
  if (!S.aiming) return;
  S.aiming = false;
  updateAim(e);
  if (S.aim && S.aim.power > 0.15) {
    const me = myUnit();
    ws.send(JSON.stringify({
      type: 'fire',
      angle: S.aim.angle, power: S.aim.power, abilityId: S.abilityId,
      x: me.x, y: me.y, movedDistance: me.movedDistance || 0,
    }));
  }
  S.aim = null;
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
  camera.targetZoom = Math.max(camera.zoomMin, Math.min(camera.zoomMax, camera.targetZoom * factor));
}, { passive: false });

const MOVE_KEYS = new Set(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright']);
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (MOVE_KEYS.has(k)) { e.preventDefault(); M.keys.add(k); return; }
  const me = myUnit();
  const kit = me ? abilitiesForRole(me.roleId) : null;
  if (kit) {
    if (k === '1') { S.abilityId = kit.standard; updateHud(); }
    else if (k === '2') { S.abilityId = kit.special; updateHud(); }
    else if (k === '3') { S.abilityId = kit.ultimate; updateHud(); }
  }
  if (k === ' ' && canAct()) ws.send(JSON.stringify({ type: 'skip' }));
});
window.addEventListener('keyup', (e) => M.keys.delete(e.key.toLowerCase()));

function updateAim(e) {
  const u = myUnit(); if (!u) return;
  const p = toWorld(e);
  const dx = p.x - u.x, dy = p.y - (u.y - UNIT_R);
  S.aim = {
    angle: Math.atan2(dy, dx),
    power: Math.max(0.15, Math.min(1, Math.hypot(dx, dy) / 800)),
  };
}

function tickMove(dt) {
  if (!canMove()) { M.moving = false; return; }
  const me = myUnit(); if (!me || !me.alive) { M.moving = false; return; }

  const wasGrounded = M.grounded;
  const startX = me.x;
  const dx = ((M.keys.has('a') || M.keys.has('arrowleft')) ? -1 : 0) +
             ((M.keys.has('d') || M.keys.has('arrowright')) ? 1 : 0);
  const wantJump = M.keys.has('w') || M.keys.has('arrowup');
  const wantFall = M.keys.has('s') || M.keys.has('arrowdown');

  if (wantJump && !M.jumpHeld) {
    if (M.grounded) { M.vy = JUMP_VY; M.grounded = false; M.jumpsUsed = 1; }
    else if (M.jumpsUsed < 2) { M.vy = JUMP_VY * 0.95; M.jumpsUsed = 2; }
  }
  M.jumpHeld = wantJump;

  const budgetLeft = Math.max(0, MOVE_BUDGET - (me.movedDistance || 0));
  let step = dx * WALK_SPEED * dt;
  if (budgetLeft <= 0) step = 0;
  else if (Math.abs(step) > budgetLeft) step = Math.sign(step) * budgetLeft;

  if (step !== 0) {
    const newX = Math.max(0, Math.min(W - 1, me.x + step));
    if (M.grounded) {
      const feetY = Math.round(me.y);
      let candidateY = -1;
      for (let y = feetY - 14; y <= feetY + 20; y++) {
        if (y < 0 || y >= H) continue;
        if (isSolid(S.terrain, newX, y) && (y === 0 || !isSolid(S.terrain, newX, y - 1))) {
          candidateY = y; break;
        }
      }
      if (candidateY === -1) {
        if (!isSolid(S.terrain, newX, feetY - 14)) {
          me.x = newX; me.movedDistance += Math.abs(step); M.grounded = false;
        }
      } else if (candidateY < feetY - 12) {}
      else if (candidateY > feetY + 16) {
        me.x = newX; me.movedDistance += Math.abs(step); M.grounded = false;
      } else {
        me.x = newX; me.y = candidateY; me.movedDistance += Math.abs(step);
      }
    } else {
      me.x = newX; me.movedDistance += Math.abs(step);
    }
  }

  if (!M.grounded) {
    const g = wantFall ? GRAVITY * 2.5 : GRAVITY;
    M.vy += g * dt;
    const prevY = me.y;
    me.y += M.vy * dt;
    if (M.vy > 0) {
      const startY = Math.max(0, Math.floor(prevY));
      const endY = Math.min(H - 1, Math.ceil(me.y));
      for (let y = startY; y <= endY; y++) {
        if (isSolid(S.terrain, me.x, y)) {
          me.y = y; M.vy = 0; M.grounded = true; M.jumpsUsed = 0; break;
        }
      }
    } else if (M.vy < 0) {
      const headY = Math.floor(me.y) - 56;
      if (headY >= 0 && isSolid(S.terrain, me.x, headY)) M.vy = 0;
    }
  }

  M.moving = Math.abs(me.x - startX) > 0.05;
  if (wasGrounded !== M.grounded) updateHud();

  const now = performance.now();
  if (now - M.lastSentAt > 100) {
    if (Math.abs(me.x - M.lastSentX) > 1 || Math.abs(me.y - M.lastSentY) > 1) {
      ws.send(JSON.stringify({
        type: 'move', x: me.x, y: me.y, movedDistance: me.movedDistance || 0,
      }));
      M.lastSentAt = now; M.lastSentX = me.x; M.lastSentY = me.y;
    }
  }
}

function updateCamera(dt) {
  let autoX = camera.x, autoY = camera.y;

  if (currentAnim && currentAnim.stage === 'fly') {
    const f = currentAnim.frames[currentAnim.i];
    autoX = f.x; autoY = f.y;
  } else if (S.phase === 'aiming') {
    const me = myUnit();
    if (me && me.alive && me.team === S.activeTeam) {
      autoX = me.x; autoY = me.y;
    } else {
      const activeUnits = S.units.filter(u => u.team === S.activeTeam && u.alive && !u.isDecoy);
      if (activeUnits.length > 0) {
        let sx = 0, sy = 0;
        for (const u of activeUnits) { sx += u.x; sy += u.y; }
        autoX = sx / activeUnits.length; autoY = sy / activeUnits.length;
      }
    }
  } else if (S.myUnitId) {
    const me = myUnit();
    if (me) { autoX = me.x; autoY = me.y; }
  }

  const isManual = camera.dragging || camera.manualX !== null;
  const targetX = isManual ? camera.manualX : autoX;
  const targetY = isManual ? camera.manualY : autoY;

  if (isManual) {
    camera.x = targetX; camera.y = targetY;
  } else {
    const rate = currentAnim ? 25 : 10;
    const k = 1 - Math.exp(-rate * dt);
    camera.x += (targetX - camera.x) * k;
    camera.y += (targetY - camera.y) * k;
  }

  const halfW = (canvas.width / 2) / camera.zoom;
  const halfH = (canvas.height / 2) / camera.zoom;
  if (halfW * 2 < W) camera.x = Math.max(halfW, Math.min(W - halfW, camera.x));
  else camera.x = W / 2;
  if (halfH * 2 < H) camera.y = Math.max(halfH, Math.min(H - halfH, camera.y));
  else camera.y = H / 2;

  camera.zoom += (camera.targetZoom - camera.zoom) * (1 - Math.exp(-12 * dt));
}

function updateFlagPositions() {
  for (const flag of S.flags) {
    if (!flag.carrierId) continue;
    const carrier = S.units.find(u => u.id === flag.carrierId);
    if (carrier && carrier.alive) {
      flag.x = carrier.x;
      flag.y = carrier.y - UNIT_R * 2;
    }
  }
}

function updateUnitAnims(dt) {
  for (const u of S.units) {
    if (u.isDecoy) continue;
    const prev = unitAnims.get(u.id) || { state: 'idle', t: 0, lastX: u.x };
    let state = 'idle';
    let t = 0;
    if (!u.alive) { state = 'dead'; t = prev.state === 'dead' ? prev.t + dt : 0; }
    else if (activeHurt.has(u.id)) { state = 'hurt'; t = 0.4 - activeHurt.get(u.id); }
    else if (activeShooters.has(u.id)) { state = 'shoot'; t = 0.35 - activeShooters.get(u.id); }
    else {
      const isMine = u.id === S.myUnitId;
      if (isMine && S.aim && canAct()) state = 'aiming';
      else if (isMine && !M.grounded) state = 'jump';
      else if (isMine && M.moving) state = 'walk';
      else if (!isMine) {
        if (Math.abs(u.x - prev.lastX) > 0.5) state = 'walk';
        else if (!isSolid(S.terrain, u.x, Math.round(u.y))) state = 'jump';
      }
      t = state === prev.state ? prev.t + dt : 0;
    }
    unitAnims.set(u.id, { state, t, lastX: u.x });
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  updateTimer();
  requestAnimationFrame(frame);
}

function update(dt) {
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 2.5);
  updateFloaters(dt);

  for (const [id, fa] of fallAnims) {
    fa.t += dt;
    const u = S.units.find(x => x.id === id);
    if (!u) { fallAnims.delete(id); continue; }
    const progress = Math.min(1, fa.t / fa.duration);
    const eased = progress * progress;
    u.y = fa.startY + (fa.targetY - fa.startY) * eased;
    if (progress >= 1) {
      u.y = fa.targetY;
      if (fa.killAtEnd) u.alive = false;
      fallAnims.delete(id);
    }
  }

  for (const [id, t] of activeShooters) {
    if (t - dt <= 0) activeShooters.delete(id); else activeShooters.set(id, t - dt);
  }
  for (const [id, t] of activeHurt) {
    if (t - dt <= 0) activeHurt.delete(id); else activeHurt.set(id, t - dt);
  }

  tickMove(dt);
  updateUnitAnims(dt);
  updateFlagPositions();
  updateCamera(dt);

  if (currentAnim) {
    if (currentAnim.stage === 'fly') {
      currentAnim.acc += dt * currentAnim.speed;
      while (currentAnim.acc >= 1 && currentAnim.i < currentAnim.frames.length - 1) {
        currentAnim.acc -= 1; currentAnim.i++;
      }
      if (currentAnim.i >= currentAnim.frames.length - 1) explodeCurrent();
    } else {
      currentAnim.boomT += dt;
      if (currentAnim.boomT > currentAnim.boomMs / 1000) currentAnim = null;
    }
  }
  if (!currentAnim && animQueue.length > 0) {
    currentAnim = animQueue.shift();
    activeShooters.set(currentAnim.unitId, 0.35);
  }
  if (!currentAnim && animQueue.length === 0 && S.phase === 'animating'
      && finalUnits && fallAnims.size === 0) {
    S.units = finalUnits; finalUnits = null; resetM();
  }
}

function explodeCurrent() {
  const a = currentAnim;
  a.stage = 'boom'; a.boomT = 0; S.shake = 1;

  if (a.patches) {
    for (const p of a.patches) {
      const cx = Math.round(p.x), cy = Math.round(p.y), r = Math.round(p.r);
      if (p.mode === 'sphere') {
        const innerR = Math.round(p.innerR || 0);
        const innerR2 = innerR * innerR, outerR2 = r * r;
        for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) {
          for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
            const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
            if (d2 >= innerR2 && d2 <= outerR2) S.terrain[y * W + x] = 1;
          }
        }
      } else {
        const r2 = r * r, fill = p.mode === 'fill' ? 1 : 0;
        for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) {
          for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
            const dx = x - cx, dy = y - cy;
            if (dx * dx + dy * dy <= r2) S.terrain[y * W + x] = fill;
          }
        }
      }
      renderTerrainRegion(cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2);
    }
  }

  for (const h of a.hits) {
    const u = S.units.find(x => x.id === h.id); if (!u) continue;
    u.hp = h.hp; u.alive = h.alive;
    if (typeof h.x === 'number') u.x = h.x;
    if (!h.heal) activeHurt.set(h.id, 0.4);
    addFloater(u.x, u.y - UNIT_R * 2,
      h.heal ? `+${h.dmg}` : `-${h.dmg}`,
      h.heal ? '#7dffb0' : (h.alive ? '#ff8899' : '#ffe0e8'));
  }

  for (const f of a.falls) {
    const u = S.units.find(x => x.id === f.id); if (!u) continue;
    const currentY = u.y, targetY = f.y;
    if (targetY > currentY + 2) {
      fallAnims.set(f.id, {
        startY: currentY, targetY, t: 0, duration: 0.4, killAtEnd: !f.alive,
      });
    } else {
      u.y = targetY;
      if (!f.alive) u.alive = false;
    }
  }

  if (a.decoySpawns) {
    for (const d of a.decoySpawns) {
      if (!S.units.find(u => u.id === d.id)) S.units.push(d);
    }
  }
}

function addFloater(x, y, text, color) { floaters.push({ x, y, text, color, t: 0 }); }
function updateFloaters(dt) {
  for (const f of floaters) { f.t += dt; f.y -= 45 * dt; }
  floaters = floaters.filter(f => f.t < 1.2);
}

const STARS = Array.from({ length: 220 }, () => ({
  x: Math.random() * 1600, y: Math.random() * 900,
  r: Math.random() * 1.6 + 0.4, a: Math.random() * 0.6 + 0.3,
}));

function render() {
  ctx.save();
  ctx.fillStyle = '#0b0616';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawSky();
  if (S.shake > 0) {
    const m = S.shake * 10;
    ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
  }
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  drawTerrain();
  drawLava();
  drawFlagBases();
  drawUnits();
  drawFlags();
  drawAim();
  drawAnim();
  drawFloaters();
  ctx.restore();
}

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, '#1b1035'); g.addColorStop(0.55, '#4a2b6b'); g.addColorStop(1, '#8b5aa8');
  ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const s of STARS) {
    ctx.globalAlpha = s.a; ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function renderTerrainRegion(x0, y0, x1, y1) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(W - 1, Math.ceil(x1)); y1 = Math.min(H - 1, Math.ceil(y1));
  if (x1 < x0 || y1 < y0) return;
  const bmp = S.terrain, data = terrainImageData.data;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * W + x, i = idx * 4;
      if (bmp[idx] === 0) { data[i] = 0; data[i+1] = 0; data[i+2] = 0; data[i+3] = 0; continue; }
      const aboveSolid = y > 0 && bmp[idx - W] !== 0;
      if (!aboveSolid) {
        data[i] = 213; data[i+1] = 155; data[i+2] = 255; data[i+3] = 255;
      } else {
        const t = y / H;
        data[i]   = Math.round(122 * (1 - t) + 42 * t);
        data[i+1] = Math.round(73  * (1 - t) + 18 * t);
        data[i+2] = Math.round(184 * (1 - t) + 64 * t);
        data[i+3] = 255;
      }
    }
  }
  terrainCtx.putImageData(terrainImageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

function drawTerrain() {
  if (terrainDirty) { renderTerrainRegion(0, 0, W - 1, H - 1); terrainDirty = false; }
  ctx.drawImage(terrainCanvas, 0, 0);
}

function drawLava() {
  const t = performance.now() / 1000;
  const step = 8;
  const pts = [];
  for (let x = 0; x <= W; x += step) {
    const wave = Math.sin(x * 0.005 + t * 1.5) * 6
               + Math.sin(x * 0.013 - t * 2.2) * 3
               + Math.sin(x * 0.03 + t * 3.0) * 1.5;
    pts.push({ x, y: LAVA_Y + wave });
  }
  const glowH = 140;
  const glow = ctx.createLinearGradient(0, LAVA_Y - glowH, 0, LAVA_Y);
  glow.addColorStop(0, 'rgba(255, 90, 20, 0)');
  glow.addColorStop(0.7, 'rgba(255, 90, 20, 0.10)');
  glow.addColorStop(1, 'rgba(255, 110, 30, 0.35)');
  ctx.fillStyle = glow; ctx.fillRect(0, LAVA_Y - glowH, W, glowH);

  const g = ctx.createLinearGradient(0, LAVA_Y - 10, 0, H + 50);
  g.addColorStop(0, 'rgba(255, 150, 40, 0.95)');
  g.addColorStop(0.12, '#ff4a00');
  g.addColorStop(0.45, '#c81e00');
  g.addColorStop(1, '#4a0600');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, H + 100);
  for (const p of pts) ctx.lineTo(p.x, p.y);
  ctx.lineTo(W, H + 100);
  ctx.closePath(); ctx.fill();

  ctx.strokeStyle = '#ffdd77'; ctx.lineWidth = 2;
  ctx.shadowColor = '#ff6600'; ctx.shadowBlur = 24;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke(); ctx.shadowBlur = 0;

  for (const b of LAVA_BUBBLES) {
    const cycle = (t * b.speed + b.phase) % 3;
    const progress = cycle / 3;
    if (progress > 0.7) continue;
    const y = LAVA_Y + 40 - progress * 90;
    const alpha = (1 - progress / 0.7) * 0.8;
    const r = b.r * (1 + progress * 0.6);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ffcc44';
    ctx.beginPath(); ctx.arc(b.x * W, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawFlagBases() {
  if (S.gameMode !== 'ctf') return;
  const t = performance.now() / 1000;
  for (const flag of S.flags) {
    const color = TEAM_COLORS[flag.team];
    const pulse = 1 + Math.sin(t * 2 + flag.team) * 0.08;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    ctx.lineDashOffset = -t * 20;
    ctx.beginPath();
    ctx.arc(flag.baseX, flag.baseY, 40 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(flag.baseX, flag.baseY, 40 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawFlags() {
  for (const flag of S.flags) {
    const t = performance.now() / 1000;

    if (S.gameMode === 'koth') {
      // zone
      const pulse = 1 + Math.sin(t * 2) * 0.02;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 240, 150, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 10]);
      ctx.lineDashOffset = -t * 20;
      ctx.beginPath();
      ctx.arc(flag.x, flag.y, KOTH_RADIUS * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      const grad = ctx.createRadialGradient(flag.x, flag.y, 20, flag.x, flag.y, KOTH_RADIUS);
      grad.addColorStop(0, 'rgba(255, 240, 150, 0.22)');
      grad.addColorStop(1, 'rgba(255, 240, 150, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(flag.x, flag.y, KOTH_RADIUS * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawFlagPole(flag.x, flag.y, '#ffd54a', t);
      continue;
    }

    const color = TEAM_COLORS[flag.team];
    if (flag.atBase) {
      drawFlagPole(flag.x, flag.y, color, t);
    } else if (flag.carrierId) {
      const carrier = S.units.find(u => u.id === flag.carrierId);
      if (carrier && carrier.alive) {
        ctx.save();
        ctx.globalAlpha = 0.4 + Math.sin(t * 5) * 0.2;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(flag.x, flag.y + 4, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawFlagPole(flag.x, flag.y, color, t);
      }
    } else {
      drawFlagPole(flag.x, flag.y, color, t);
    }
  }
}

function drawFlagPole(x, y, color, t) {
  const poleH = 34;
  const wave = Math.sin(t * 3 + x * 0.01) * 3;

  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#c0c0c0';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - poleH);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - poleH);
  ctx.lineTo(x + 18 + wave, y - poleH + 8);
  ctx.lineTo(x, y - poleH + 16);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // small glow at base
  ctx.save();
  ctx.globalAlpha = 0.55 + Math.sin(t * 4) * 0.15;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function getWandOrigin(u) {
  const facing = u.team === 0 ? 1 : -1;
  const spr = getSpriteFor(u);
  if (spr) {
    const m = spr.meta;
    const anchor = m.anchor || { x: 0.5, y: 0.92 };
    const wand = m.wandOrigin || { x: 0.62, y: 0.55 };
    const dw = m.frameWidth * m.displayScale;
    const dh = m.frameHeight * m.displayScale;
    return {
      x: u.x + facing * (wand.x - anchor.x) * dw,
      y: u.y + (wand.y - anchor.y) * dh,
    };
  }
  return { x: u.x + 4 * facing, y: u.y - 42 };
}

function sampleAimArc(unit, angle, power, abilityId, wind) {
  let ab = ABILITIES[abilityId];
  if (!ab) return [{ x: unit.x, y: unit.y }, { x: unit.x, y: unit.y }];
  if (ab.type === 'volley') ab = ABILITIES[ab.subAbility] || ab;
  if (ab.type === 'clusterBounce') ab = ABILITIES[ab.primaryAbility] || ab;
  const origin = getWandOrigin(unit);
  let x = origin.x + Math.cos(angle) * 22;
  let y = origin.y + Math.sin(angle) * 22;
  const noTerrainCollision = ab.pierce || (ab.bounces > 0);
  const targetLen = 60 + power * 160;
  const v0 = (ab.speed || 16) * power;
  let vx = Math.cos(angle) * v0;
  let vy = Math.sin(angle) * v0;
  const pts = [{ x, y }];
  let len = 0;
  for (let i = 0; i < 240 && len < targetLen; i++) {
    vy += (ab.gravity || 0); vx += wind * 0.008;
    const segLen = Math.hypot(vx, vy);
    const sub = Math.max(1, Math.ceil(segLen / 2));
    let hit = false;
    for (let s = 0; s < sub; s++) {
      x += vx / sub; y += vy / sub;
      if (!noTerrainCollision && isSolid(S.terrain, x, y)) { hit = true; break; }
    }
    len += segLen;
    pts.push({ x, y });
    if (hit) break;
    if (x < -400 || x > W + 400 || y > H + 400) break;
  }
  return pts;
}

function drawAim() {
  if (!S.aim || !canAct() || !M.grounded) return;
  const u = myUnit(); if (!u) return;
  const ab = ABILITIES[S.abilityId] || ABILITIES.star;
  const col = ab.color;
  const pts = sampleAimArc(u, S.aim.angle, S.aim.power, S.abilityId, S.wind);
  if (pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = col; ctx.lineWidth = 4;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.shadowColor = col; ctx.shadowBlur = 14;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  ctx.stroke();
  ctx.restore();
  const n = pts.length, tip = pts[n - 1], prev = pts[Math.max(0, n - 3)];
  const heading = Math.atan2(tip.y - prev.y, tip.x - prev.x);
  const headSize = 10 + S.aim.power * 6, spread = 2.5;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x + Math.cos(heading + spread) * headSize,
             tip.y + Math.sin(heading + spread) * headSize);
  ctx.lineTo(tip.x + Math.cos(heading - spread) * headSize,
             tip.y + Math.sin(heading - spread) * headSize);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(u.x, u.y - UNIT_R, UNIT_R + 12,
          -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * S.aim.power);
  ctx.stroke();
}

function spriteTopY(u) {
  const spr = getSpriteFor(u);
  if (spr) {
    const m = spr.meta;
    const anchor = m.anchor || { x: 0.5, y: 0.92 };
    return u.y - m.frameHeight * m.displayScale * anchor.y;
  }
  return u.y - 60;
}

function drawUnits() {
  for (const u of S.units) {
    if (u.isDecoy) { drawDecoy(u); continue; }
    if (!u.alive && unitAnims.get(u.id)?.state !== 'dead') continue;
    const anim = unitAnims.get(u.id) || { state: 'idle', t: 0 };
    const isActiveTeam = u.team === S.activeTeam && S.phase === 'aiming';
    if (isActiveTeam && u.alive && !S.submittedUnitIds.has(u.id)) {
      const pulse = 1 + Math.sin(performance.now() / 200) * 0.15;
      ctx.beginPath();
      ctx.ellipse(u.x, u.y, UNIT_R * 1.6 * pulse, 5 * pulse, 0, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 2; ctx.stroke();
    }
    drawCharacter(u, anim);
    if (!u.alive) continue;
    const bw = 44, bh = 6, bx = u.x - bw / 2, by = spriteTopY(u) - 20;
    ctx.fillStyle = '#00000088'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = u.hp > 50 ? '#7dffb0' : u.hp > 25 ? '#ffd66e' : '#ff5d7a';
    ctx.fillRect(bx, by, bw * (u.hp / u.maxHp), bh);
    if (isActiveTeam) {
      const mbw = 44, mbh = 3, mbx = u.x - mbw / 2, mby = by - 5;
      const left = Math.max(0, MOVE_BUDGET - (u.movedDistance || 0));
      ctx.fillStyle = '#00000088'; ctx.fillRect(mbx, mby, mbw, mbh);
      ctx.fillStyle = left > 0 ? '#9ad' : '#555';
      ctx.fillRect(mbx, mby, mbw * (left / MOVE_BUDGET), mbh);
    }
    ctx.font = '600 12px system-ui'; ctx.textAlign = 'center';
    const role = u.roleId && ROLES[u.roleId];
    if (role) {
      ctx.fillStyle = '#ffffffdd';
      ctx.fillText(u.name, u.x, by - 8);
      ctx.font = '600 11px system-ui';
      ctx.fillStyle = role.color;
      ctx.fillText(role.name, u.x, by + 18);
    } else {
      ctx.fillStyle = '#ffffffdd';
      ctx.fillText(u.name, u.x, by - 8);
    }
    if (isActiveTeam && S.submittedUnitIds.has(u.id)) {
      ctx.fillStyle = '#7dffb0';
      ctx.font = 'bold 20px system-ui';
      ctx.fillText('✓', u.x + 22, spriteTopY(u) - 38);
    }
  }
}

function drawDecoy(u) {
  if (!u.alive) return;
  const t = performance.now() / 1000;
  const pulse = 1 + Math.sin(t * 4) * 0.12;
  const col = '#b8a3ff';
  const cy = u.y - 20;
  ctx.save();
  ctx.shadowColor = col; ctx.shadowBlur = 22;
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.arc(u.x, cy, 10 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(u.x - 2, cy - 2, 3, 0, Math.PI * 2); ctx.fill();
  const bw = 30, bh = 3, bx = u.x - bw / 2, by = cy - 24;
  ctx.fillStyle = '#00000088'; ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = '#b8a3ff'; ctx.fillRect(bx, by, bw * (u.hp / u.maxHp), bh);
  ctx.strokeStyle = TEAM_COLORS[u.team] + 'aa'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(u.x, cy, 14, 0, Math.PI * 2); ctx.stroke();
}

function drawCharacter(u, anim) {
  const spr = getSpriteFor(u);
  if (spr) { drawSpriteCharacter(u, anim, spr); return; }
  drawProceduralCharacter(u, anim);
}

function drawSpriteCharacter(u, anim, spr) {
  const m = spr.meta;
  const animKey = anim.state === 'aiming' ? 'aim' : anim.state;
  const def = m.animations[animKey] || m.animations.idle;
  const frameIdx = Math.min(def.frames - 1, Math.floor(anim.t * def.fps));
  const anchor = m.anchor || { x: 0.5, y: 0.92 };
  const sx = frameIdx * m.frameWidth;
  const sy = def.row * m.frameHeight;
  const dw = m.frameWidth * m.displayScale;
  const dh = m.frameHeight * m.displayScale;
  const facing = u.team === 0 ? 1 : -1;
  if (u.alive || anim.t < 0.6) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(u.x, u.y + 1, dw * 0.28, 4, 0, 0, Math.PI * 2); ctx.fill();
  }
  const alpha = anim.state === 'dead' ? 1 - Math.min(1, anim.t / 1.2) * 0.5 : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(u.x, u.y);
  ctx.scale(facing, 1);
  ctx.drawImage(spr.img, sx, sy, m.frameWidth, m.frameHeight,
    -dw * anchor.x, -dh * anchor.y, dw, dh);
  ctx.restore();
  if (anim.state === 'hurt' && anim.t < 0.2) {
    const flash = 1 - anim.t / 0.2;
    const cx = u.x, cy = u.y - dh * (anchor.y - 0.4);
    ctx.save();
    ctx.globalAlpha = flash * 0.55;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#ff3355';
    ctx.beginPath(); ctx.ellipse(cx, cy, dw * 0.32, dh * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 0xff) + amt * 255));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt * 255));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amt * 255));
  return `rgb(${r},${g},${b})`;
}

function computePose(state, t, u, facing) {
  const pose = { bob: 0, bodyRot: 0, hairSwing: 0, legPhase: 0,
    blink: 0, flash: 0, alpha: 1, armAngle: 0.3, wandFlash: false };
  if ((state === 'aiming' || state === 'shoot') && S.aim) {
    pose.armAngle = facing === 1 ? S.aim.angle : Math.PI - S.aim.angle;
  }
  switch (state) {
    case 'idle':
      pose.bob = Math.sin(t * 2.2) * 1.5;
      pose.hairSwing = Math.sin(t * 1.8 + 0.5) * 0.15;
      { const c = t % 4.5; pose.blink = c > 4.3 && c < 4.45 ? 1 : 0; }
      break;
    case 'aiming':
      pose.bob = Math.sin(t * 3) * 0.5; pose.bodyRot = 0.05; break;
    case 'shoot': {
      const sp = t / 0.35;
      pose.bob = sp < 0.2 ? -sp * 10 : sp > 0.5 ? (sp - 0.5) * 10 : 0;
      pose.wandFlash = sp > 0.1 && sp < 0.6;
      break;
    }
    case 'walk':
      pose.legPhase = Math.sin(t * 12) * 3;
      pose.bob = Math.abs(Math.sin(t * 12)) * 2;
      pose.hairSwing = Math.sin(t * 12) * 0.2; break;
    case 'jump':
      pose.legPhase = 2; pose.hairSwing = 0.3; pose.bob = -1; break;
    case 'hurt': {
      const hp = Math.min(1, t / 0.4);
      pose.bodyRot = 0.25 * (1 - hp);
      pose.flash = Math.max(0, 1 - hp * 2);
      pose.armAngle = -0.5; break;
    }
    case 'dead': {
      const dp = Math.min(1, t / 1.2);
      pose.bodyRot = -dp * 1.4; pose.alpha = 1 - dp * 0.5;
      pose.bob = dp * 3; break;
    }
  }
  return pose;
}

function drawProceduralCharacter(u, anim) {
  const facing = u.team === 0 ? 1 : -1;
  const color = TEAM_COLORS[u.team];
  const role = u.roleId && ROLES[u.roleId];
  const accent = role ? role.color : color;
  const pose = computePose(anim.state, anim.t, u, facing);
  if (u.alive || anim.t < 0.6) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(u.x, u.y + 1, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.save();
  ctx.globalAlpha = pose.alpha;
  ctx.translate(u.x, u.y + pose.bob);
  ctx.scale(facing, 1);
  ctx.rotate(pose.bodyRot);
  drawHairBack(color, pose.hairSwing);
  drawLegs(pose.legPhase);
  drawSkirt(color); drawBody(color);
  drawHead(); drawFace(pose.blink);
  drawHairFront(color, pose.hairSwing);
  drawBow(color, accent);
  drawWandArm(pose.armAngle, color, pose.wandFlash);
  if (role) {
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(0, -36, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  if (pose.flash > 0) {
    ctx.save();
    ctx.globalAlpha = pose.flash;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#ff3355';
    ctx.beginPath(); ctx.ellipse(u.x, u.y - 26, 16, 30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function drawHairBack(color, swing) {
  const dark = shade(color, -0.4); ctx.fillStyle = dark;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 9 + swing * 4, -48);
    ctx.rotate(-side * 0.3 + swing * 0.5);
    ctx.beginPath(); ctx.ellipse(0, 12, 5, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}
function drawLegs(legPhase) {
  ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#cfa898';
  ctx.beginPath();
  ctx.moveTo(-2, -26); ctx.lineTo(-2 - legPhase, -14); ctx.lineTo(-2 - legPhase * 1.5, 0); ctx.stroke();
  ctx.strokeStyle = '#f4d4c4';
  ctx.beginPath();
  ctx.moveTo(2, -26); ctx.lineTo(2 + legPhase, -14); ctx.lineTo(2 + legPhase * 1.5, 0); ctx.stroke();
}
function drawSkirt(color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-7, -32); ctx.lineTo(7, -32); ctx.lineTo(11, -24);
  ctx.quadraticCurveTo(0, -21, -11, -24); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = shade(color, -0.3); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-11, -24); ctx.quadraticCurveTo(0, -21, 11, -24); ctx.stroke();
}
function drawBody(color) {
  ctx.fillStyle = shade(color, 0.15);
  ctx.beginPath();
  ctx.moveTo(-5, -33); ctx.lineTo(-6, -42);
  ctx.quadraticCurveTo(0, -46, 6, -42); ctx.lineTo(5, -33); ctx.closePath(); ctx.fill();
}
function drawHead() {
  ctx.fillStyle = '#f4d4c4';
  ctx.beginPath(); ctx.arc(0, -50, 8, 0, Math.PI * 2); ctx.fill();
}
function drawFace(blink) {
  const eyeH = blink > 0.5 ? 0.8 : 2.4;
  ctx.fillStyle = '#2a1240';
  ctx.beginPath(); ctx.ellipse(-3, -52, 1.5, eyeH, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(3, -52, 1.5, eyeH, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff9ad588';
  ctx.beginPath(); ctx.arc(-5.5, -49, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(5.5, -49, 1.4, 0, Math.PI * 2); ctx.fill();
  if (blink < 0.5) {
    ctx.strokeStyle = '#2a1240'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(0, -48.5, 1.5, 0.2, Math.PI - 0.2); ctx.stroke();
  }
}
function drawHairFront(color, swing) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, -50, 8.5, Math.PI * 1.02, Math.PI * 1.98, false);
  ctx.lineTo(8, -49); ctx.quadraticCurveTo(4, -44, 2, -44);
  ctx.quadraticCurveTo(0, -42, -2, -44); ctx.quadraticCurveTo(-4, -44, -8, -49);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = shade(color, 0.35);
  ctx.beginPath(); ctx.ellipse(-2 + swing * 2, -54, 3, 1.5, -0.3, 0, Math.PI * 2); ctx.fill();
}
function drawBow(color, accent) {
  ctx.save(); ctx.translate(5, -56);
  const bowColor = accent || shade(color, 0.3);
  ctx.fillStyle = bowColor;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-4, -3, -3, 1); ctx.quadraticCurveTo(-2, 3, 0, 0); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(4, -3, 3, 1); ctx.quadraticCurveTo(2, 3, 0, 0); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawWandArm(armAngle, color, flashing) {
  const sx = 4, sy = -42;
  const hx = sx + Math.cos(armAngle) * 12;
  const hy = sy + Math.sin(armAngle) * 12;
  ctx.strokeStyle = shade(color, 0.1);
  ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
  ctx.fillStyle = '#f4d4c4';
  ctx.beginPath(); ctx.arc(hx, hy, 2, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(hx, hy); ctx.rotate(armAngle);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(12, 0); ctx.stroke();
  if (flashing) { ctx.shadowColor = color; ctx.shadowBlur = 18; }
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const r = i % 2 === 0 ? 4 : 1.6;
    const px = 13 + Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawAnim() {
  if (!currentAnim) return;
  const a = currentAnim;
  if (a.stage === 'fly') {
    const f = a.frames[a.i];
    const col = (ABILITIES[a.abilityId]?.color) || '#fff';
    ctx.globalAlpha = 0.35;
    for (let k = 6; k >= 1; k--) {
      const p = a.frames[Math.max(0, a.i - k * 2)];
      ctx.beginPath(); ctx.arc(p.x, p.y, 8 - k * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(f.x, f.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.shadowColor = col; ctx.shadowBlur = 30; ctx.fill();
    ctx.shadowBlur = 0;
  } else {
    const t = a.boomT / (a.boomMs / 1000);
    const col = (ABILITIES[a.abilityId]?.color) || '#fff';
    const list = a.explosions || [{ x: a.explosion?.x, y: a.explosion?.y, radius: a.radius }];
    ctx.globalAlpha = 1 - t;
    for (const ex of list) {
      if (ex.hollowSphere) {
        const r = (ex.outerRadius || 70) * (0.4 + t * 1.1);
        ctx.strokeStyle = col; ctx.lineWidth = 6;
        ctx.globalAlpha = (1 - t) * 0.75;
        ctx.beginPath(); ctx.arc(ex.x, ex.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1 - t;
      } else if (ex.radius > 0) {
        const r = ex.radius * (0.4 + t * 1.1);
        ctx.beginPath(); ctx.arc(ex.x, ex.y, r, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill();
        ctx.beginPath(); ctx.arc(ex.x, ex.y, r * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

function drawFloaters() {
  for (const f of floaters) {
    ctx.globalAlpha = Math.max(0, 1 - f.t / 1.2);
    ctx.fillStyle = f.color; ctx.font = 'bold 18px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

function updateHud() {
  const me = myUnit();
  const teamEl = document.getElementById('team');
  if (spritesLoading) teamEl.textContent = 'Loading sprites...';
  else if (me && ROLES[me.roleId]) {
    teamEl.textContent = `${TEAM_NAMES[me.team]} - ${me.name} - ${ROLES[me.roleId].name} - ${Math.round(me.hp)} HP`;
  } else {
    teamEl.textContent = me
      ? `${TEAM_NAMES[me.team]} - ${me.name} - ${Math.round(me.hp)} HP`
      : (S.phase === 'lobby' ? '' : 'Spectating');
  }

  const gsEl = document.getElementById('gamestate');
  if (S.phase === 'lobby' || !S.gameMode) gsEl.textContent = '';
  else if (S.gameMode === 'koth') {
    gsEl.textContent = `KOTH ${S.scores[0]}/${KOTH_SCORE_TO_WIN} - ${S.scores[1]}/${KOTH_SCORE_TO_WIN}`;
  } else if (S.gameMode === 'ctf') {
    const stateStr = (f) => f.atBase ? 'home' : f.carrierId ? 'held' : 'dropped';
    const f0 = S.flags.find(f => f.team === 0);
    const f1 = S.flags.find(f => f.team === 1);
    gsEl.textContent = `S:${f0 ? stateStr(f0) : '?'} M:${f1 ? stateStr(f1) : '?'}`;
  } else {
    gsEl.textContent = '';
  }

  document.getElementById('wind').textContent =
    S.phase === 'lobby' ? '' : `Wind ${S.wind > 0 ? '->' : '<-'} ${Math.abs(S.wind).toFixed(1)}`;

  const bar = document.getElementById('abilities');
  bar.innerHTML = '';
  if (S.phase !== 'lobby' && me && ROLES[me.roleId]) {
    const kit = abilitiesForRole(me.roleId);
    const slots = [
      { key: kit.standard, slot: 'standard', hotkey: '1' },
      { key: kit.special, slot: 'special', hotkey: '2' },
      { key: kit.ultimate, slot: 'ultimate', hotkey: '3' },
    ];
    for (const s of slots) {
      const ab = ABILITIES[s.key]; if (!ab) continue;
      const used = me.uses?.[s.key] || 0;
      const left = ab.uses === Infinity ? '\u221e' : ab.uses - used;
      const btn = document.createElement('button');
      btn.className = 'ability ' + s.slot + (S.abilityId === s.key ? ' sel' : '');
      btn.textContent = `${s.hotkey}. ${ab.name} (${left})`;
      btn.disabled = !canAct() || left === 0 || !M.grounded;
      btn.onclick = () => { S.abilityId = s.key; updateHud(); };
      bar.appendChild(btn);
    }
  }
  updateStatusText();
}

function updateStatusText() {
  if (S.phase === 'lobby') { setStatus(''); return; }
  if (S.phase === 'over') {
    setStatus(S.winner == null ? 'Draw!' : `${TEAM_NAMES[S.winner]} wins!`);
    return;
  }
  if (S.phase !== 'aiming') { setStatus(''); return; }
  const me = myUnit();
  if (!me || !me.alive || me.team !== S.activeTeam) {
    setStatus(`${TEAM_NAMES[S.activeTeam]}'s turn`);
    return;
  }
  if (S.submittedUnitIds.has(me.id)) {
    const teammates = S.units.filter(
      u => u.team === me.team && u.alive && u.id !== me.id && u.ownerId && !u.isDecoy
    );
    const ready = teammates.filter(u => S.submittedUnitIds.has(u.id)).length;
    setStatus(teammates.length === 0 ? 'Shot locked in...'
      : `Shot locked in - waiting (${ready}/${teammates.length})...`);
    return;
  }
  setStatus('');
}

function updateTimer() {
  const el = document.getElementById('timer');
  if (S.phase === 'aiming' && S.turnEndsAt) {
    el.textContent = Math.max(0, (S.turnEndsAt - Date.now()) / 1000).toFixed(1) + 's';
  } else el.textContent = '';

  const moveEl = document.getElementById('move');
  const me = myUnit();
  if (me && me.alive && me.team === S.activeTeam && S.phase === 'aiming'
      && !S.submittedUnitIds.has(me.id)) {
    const left = Math.max(0, MOVE_BUDGET - (me.movedDistance || 0));
    moveEl.textContent = `Move ${Math.round(left)}/${MOVE_BUDGET}`;
  } else moveEl.textContent = '';
}

async function boot() {
  initDiscord().catch(err => console.warn('[discord]', err));
  loadSprites().catch(err => console.warn('[sprites]', err));
  loadRoleIcons().catch(err => console.warn('[icons]', err));
  preloadMapImages().catch(err => console.warn('[maps]', err));
  connect();
  requestAnimationFrame(frame);
}

boot();