import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { PNG } from 'pngjs';
import {
  W, H, UNIT_R, ABILITIES, MOVE_BUDGET, LAVA_Y,
  KOTH_RADIUS, KOTH_SCORE_TO_WIN, FLAG_PICKUP_RADIUS, FLAG_CAPTURE_RADIUS, RESPAWN_DELAY,
  simulateShot, isSolid, encodeTerrain,
} from './shared/physics.js';
import { MAPS, generateTerrain, spawnsFor } from './shared/maps.js';
import { ROLES, isValidRoleAbility } from './shared/roles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const TURN_MS = 45000;
const TEAM_SIZE = 4;
const FLAG_DROP_TIMEOUT_TURNS = 6; // 3 full rounds × 2 team turns

const MODES = {
  tdm:  { id: 'tdm',  name: 'Team Deathmatch', description: 'Last team standing wins.' },
  ctf:  { id: 'ctf',  name: 'Capture the Flag', description: 'Steal the enemy flag, bring it home. Players respawn.' },
  koth: { id: 'koth', name: 'King of the Hill', description: 'Hold the center. First to 10 points wins. Players respawn.' },
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  const rel = urlPath === '/' ? '/public/index.html' : urlPath;
  const file = path.join(__dirname, rel);
  if (!file.startsWith(__dirname)) return res.writeHead(403).end();
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end('not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const mapBitmapCache = new Map();

async function preloadMapBitmaps() {
  for (const [mapId, map] of Object.entries(MAPS)) {
    if (!map.bitmapFile) continue;
    try {
      const filePath = path.join(__dirname, map.bitmapFile);
      const data = await fs.promises.readFile(filePath);
      const png = PNG.sync.read(data);
      const bmp = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {
        const sy = Math.floor(y * png.height / H);
        for (let x = 0; x < W; x++) {
          const sx = Math.floor(x * png.width / W);
          if (png.data[(sy * png.width + sx) * 4 + 3] > 128) bmp[y * W + x] = 1;
        }
      }
      mapBitmapCache.set(mapId, bmp);
      console.log(`[maps] ${mapId} <- ${map.bitmapFile}`);
    } catch (err) {
      console.warn(`[maps] ${mapId} png unavailable (${err.code || err.message})`);
    }
  }
}

function makeTerrain(mapId, seed) {
  const cached = mapBitmapCache.get(mapId);
  if (cached) return new Uint8Array(cached);
  return generateTerrain(mapId, seed);
}

await preloadMapBitmaps();

const game = {
  terrain: makeTerrain('meadow', 0),
  units: [],
  clients: new Map(),
  phase: 'lobby',
  gameMode: 'tdm',
  flags: [],
  scores: [0, 0],
  activeTeam: -1,
  turnNumber: 0,
  wind: 0,
  turnEndsAt: 0,
  timer: null,
  phaseTimer: null,
  queuedShots: [],
  submittedUnitIds: new Set(),
};

const lobby = {
  players: new Map(),
  hostId: null,
  selectedMap: 'meadow',
  selectedMode: 'tdm',
  selectedSeed: 0,
};

let playerCounter = 0;

const unitsPayload = () => game.units.map(u => ({
  id: u.id, team: u.team, name: u.name, x: u.x, y: u.y,
  hp: u.hp, maxHp: u.maxHp, alive: u.alive, uses: u.uses,
  ownerId: u.ownerId, movedDistance: u.movedDistance,
  roleId: u.roleId || null,
  isDecoy: !!u.isDecoy,
  expiresAt: u.expiresAt || 0,
  respawnTurn: u.respawnTurn || 0,
}));

const flagsPayload = () => game.flags.map(f => ({
  id: f.id, team: f.team,
  baseX: f.baseX, baseY: f.baseY,
  x: f.x, y: f.y,
  carrierId: f.carrierId,
  atBase: f.atBase,
}));

const activeTeamUnits = () =>
  game.units.filter(u => u.team === game.activeTeam && u.alive && u.ownerId && !u.isDecoy);
const remainingActors = () =>
  activeTeamUnits().filter(u => !game.submittedUnitIds.has(u.id));
const unitFor = (ws) => {
  const id = game.clients.get(ws);
  return id ? game.units.find(u => u.ownerId === id && !u.isDecoy) : null;
};

function findClosestEnemy(from, myTeam) {
  let best = null, bestD = Infinity;
  for (const u of game.units) {
    if (!u.alive || u.isDecoy) continue;
    if (u.team === myTeam) continue;
    if (!u.ownerId) continue;
    const d = Math.hypot(u.x - from.x, u.y - from.y);
    if (d < bestD) { bestD = d; best = u; }
  }
  return best;
}

function findSpawnY(bitmap, x) {
  for (let y = 0; y < LAVA_Y - 25; y++) {
    if (!isSolid(bitmap, x, y)) continue;
    let solidBelow = 0;
    for (let dy = 0; dy < 20 && y + dy < LAVA_Y; dy++) {
      if (isSolid(bitmap, x, y + dy)) solidBelow++;
    }
    if (solidBelow >= 15) return y;
  }
  return LAVA_Y - 30;
}

function buildUnits(terrain, mapId) {
  const spawns = spawnsFor(mapId);
  const units = [];
  for (let team = 0; team < 2; team++) {
    const members = [...lobby.players.values()].filter(p => p.team === team);
    members.forEach((p, i) => {
      const xi = Math.min(i, spawns[team].length - 1);
      const x = spawns[team][xi];
      const y = Math.min(findSpawnY(terrain, x), LAVA_Y - 20);
      units.push({
        id: `p${team}${i}`, team,
        name: p.name,
        x, y,
        hp: 100, maxHp: 100, alive: true,
        uses: {}, ownerId: p.id, movedDistance: 0,
        roleId: p.roleId,
        isDecoy: false,
        respawnTurn: 0,
      });
    });
  }
  return units;
}

// ---------------------------------------------------------------- flags / bases
function homeBaseFor(team) {
  const spawns = spawnsFor(lobby.selectedMap)[team];
  const cx = spawns.reduce((a, b) => a + b, 0) / spawns.length;
  let cy = LAVA_Y - 40;
  for (let y = 0; y < LAVA_Y; y++) {
    if (isSolid(game.terrain, cx, y)) { cy = y; break; }
  }
  return { x: cx, y: cy };
}

function hillPosition() {
  const cx = W / 2;
  let cy = LAVA_Y - 100;
  for (let y = 0; y < LAVA_Y; y++) {
    if (isSolid(game.terrain, cx, y)) { cy = y - 40; break; }
  }
  return { x: cx, y: cy };
}

function initFlags() {
  game.flags = [];
  if (game.gameMode === 'ctf') {
    for (let team = 0; team < 2; team++) {
      const base = homeBaseFor(team);
      game.flags.push({
        id: `flag${team}`, team,
        baseX: base.x, baseY: base.y,
        x: base.x, y: base.y,
        carrierId: null, atBase: true,
        droppedAtTurn: null,
      });
    }
  } else if (game.gameMode === 'koth') {
    const hill = hillPosition();
    game.flags.push({
      id: 'hill', team: -1,
      baseX: hill.x, baseY: hill.y,
      x: hill.x, y: hill.y,
      carrierId: null, atBase: true,
      droppedAtTurn: null,
    });
  }
}

// ---------------------------------------------------------------- flag logic
function handleUnitDeath(unit) {
  if (!unit.alive) return;
  unit.alive = false;
  if (game.gameMode === 'tdm') return;
  if (!unit.ownerId) return;
  unit.respawnTurn = game.turnNumber + RESPAWN_DELAY;
  for (const flag of game.flags) {
    if (flag.carrierId === unit.id) {
      flag.carrierId = null;
      flag.atBase = false;
      flag.droppedAtTurn = game.turnNumber;
      flag.x = unit.x;
      flag.y = unit.y;
    }
  }
}

function syncFlags() {
  if (game.gameMode !== 'ctf') return false;
  let changed = false;

  for (const flag of game.flags) {
    // Carried flag tracks its carrier
    if (flag.carrierId) {
      const carrier = game.units.find(u => u.id === flag.carrierId);
      if (carrier && carrier.alive) {
        const newX = carrier.x;
        const newY = carrier.y - UNIT_R * 2;
        if (flag.x !== newX || flag.y !== newY) {
          flag.x = newX;
          flag.y = newY;
          changed = true;
        }
      } else {
        // Defensive: handleUnitDeath normally cleared this already
        if (carrier) { flag.x = carrier.x; flag.y = carrier.y; }
        flag.carrierId = null;
        flag.atBase = false;
        if (flag.droppedAtTurn === null) flag.droppedAtTurn = game.turnNumber;
        changed = true;
      }
      continue;
    }

    // Auto-return dropped flags that fell in hazards or have been on the
    // ground too long
    if (!flag.atBase) {
      const inHazard = flag.y >= LAVA_Y || isSolid(game.terrain, flag.x, flag.y);
      const expired = flag.droppedAtTurn !== null
        && game.turnNumber - flag.droppedAtTurn >= FLAG_DROP_TIMEOUT_TURNS;
      if (inHazard || expired) {
        flag.x = flag.baseX;
        flag.y = flag.baseY;
        flag.atBase = true;
        flag.droppedAtTurn = null;
        changed = true;
        continue;
      }
    }

    // Pickup / return
    for (const u of game.units) {
      if (!u.alive || u.isDecoy) continue;
      if (u.team !== flag.team && !u.ownerId) continue;
      const d = Math.hypot(u.x - flag.x, u.y - flag.y);
      if (d > FLAG_PICKUP_RADIUS) continue;

      if (u.team === flag.team) {
        // Own team returns a dropped flag
        if (!flag.atBase) {
          flag.x = flag.baseX;
          flag.y = flag.baseY;
          flag.atBase = true;
          flag.droppedAtTurn = null;
          changed = true;
          break;
        }
      } else {
        // Enemy team picks up
        flag.carrierId = u.id;
        flag.atBase = false;
        flag.droppedAtTurn = null;
        changed = true;
        break;
      }
    }
  }

  return changed;
}

function scoreKoth() {
  if (game.gameMode !== 'koth') return;
  const hill = game.flags.find(f => f.id === 'hill');
  if (!hill) return;
  let count = 0;
  for (const u of game.units) {
    if (!u.alive || u.isDecoy) continue;
    if (u.team !== game.activeTeam) continue;
    if (!u.ownerId) continue;
    const d = Math.hypot(u.x - hill.x, u.y - hill.y);
    if (d <= KOTH_RADIUS) count++;
  }
  game.scores[game.activeTeam] += count;
}

function checkCtfWin() {
  for (let team = 0; team < 2; team++) {
    const ownFlag = game.flags.find(f => f.team === team);
    const enemyFlag = game.flags.find(f => f.team !== team);
    if (!ownFlag || !enemyFlag) continue;
    if (!ownFlag.atBase) continue;
    if (!enemyFlag.carrierId) continue;
    const carrier = game.units.find(u => u.id === enemyFlag.carrierId);
    if (!carrier || !carrier.alive || carrier.team !== team) continue;
    const d = Math.hypot(carrier.x - ownFlag.baseX, carrier.y - ownFlag.baseY);
    if (d <= FLAG_CAPTURE_RADIUS) return team;
  }
  return null;
}

// ---------------------------------------------------------------- lobby state
function buildLobbyState() {
  const teamCounts = [0, 0];
  for (const p of lobby.players.values()) if (p.team !== null) teamCounts[p.team]++;
  const allReady = [...lobby.players.values()]
    .filter(p => p.team !== null)
    .every(p => p.roleId != null);

  return {
    type: 'lobbyState',
    hostId: lobby.hostId,
    selectedMap: lobby.selectedMap,
    selectedMode: lobby.selectedMode,
    maps: Object.values(MAPS).map(m => ({ id: m.id, name: m.name, description: m.description })),
    modes: Object.values(MODES).map(m => ({ id: m.id, name: m.name, description: m.description })),
    roles: Object.values(ROLES).map(r => ({ id: r.id, name: r.name, color: r.color, blurb: r.blurb })),
    players: [...lobby.players.values()].map(p => ({
      id: p.id, name: p.name, team: p.team, roleId: p.roleId,
    })),
    canStart: teamCounts[0] > 0 && teamCounts[1] > 0 && allReady,
    teamCounts,
    teamSize: TEAM_SIZE,
  };
}

// ---------------------------------------------------------------- networking
const wss = new WebSocketServer({ server });
function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const ws of game.clients.keys()) if (ws.readyState === 1) ws.send(data);
}

wss.on('connection', (ws, req) => {
  const id = randomUUID();
  game.clients.set(ws, id);

  const url = new URL(req.url, `http://${req.headers.host}`);
  const rawName = url.searchParams.get('name');
  const name = rawName && rawName.trim().length > 0
    ? rawName.trim().slice(0, 24)
    : `Girl ${++playerCounter}`;

  lobby.players.set(id, { id, name, team: null, roleId: null });
  if (!lobby.hostId) lobby.hostId = id;

  send(ws, { type: 'welcome', youId: id });
  send(ws, {
    type: 'state',
    terrain: encodeTerrain(game.terrain),
    units: unitsPayload(),
    flags: flagsPayload(),
    scores: game.scores,
    gameMode: game.gameMode,
    phase: game.phase,
    activeTeam: game.activeTeam,
    submittedUnitIds: [...game.submittedUnitIds],
    turnEndsAt: game.turnEndsAt,
    wind: game.wind,
  });
  if (game.phase === 'lobby') broadcast(buildLobbyState());

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.type) {
      case 'selectTeam': return handleSelectTeam(ws, msg);
      case 'selectRole': return handleSelectRole(ws, msg);
      case 'selectMap': return handleSelectMap(ws, msg);
      case 'selectMode': return handleSelectMode(ws, msg);
      case 'startGame': return handleStartGame(ws);
      case 'fire': return handleFire(ws, msg);
      case 'skip': return handleSkip(ws);
      case 'move': return handleMove(ws, msg);
    }
  });

  ws.on('close', () => {
    game.clients.delete(ws);
    lobby.players.delete(id);
    if (lobby.hostId === id) {
      lobby.hostId = [...lobby.players.keys()][0] || null;
    }

    if (game.phase === 'lobby') {
      broadcast(buildLobbyState());
      return;
    }

    const u = game.units.find(x => x.ownerId === id && !x.isDecoy);
    if (u) {
      handleUnitDeath(u);
      u.ownerId = null;
      u.respawnTurn = 0;
    }
    broadcast({ type: 'units', units: unitsPayload(), flags: flagsPayload(), scores: game.scores });
    checkGameOver();
    maybeEndTurnEarly();
  });
});

function handleSelectTeam(ws, msg) {
  const id = game.clients.get(ws);
  if (!id || game.phase !== 'lobby') return;
  const player = lobby.players.get(id);
  if (!player) return;
  if (msg.team === null) { player.team = null; player.roleId = null; broadcast(buildLobbyState()); return; }
  const team = msg.team;
  if (team !== 0 && team !== 1) return;
  if (player.team === team) return;
  const count = [...lobby.players.values()].filter(p => p.team === team).length;
  if (count >= TEAM_SIZE) return;
  if (player.team !== team) player.roleId = null;
  player.team = team;
  broadcast(buildLobbyState());
}

function handleSelectRole(ws, msg) {
  const id = game.clients.get(ws);
  if (!id || game.phase !== 'lobby') return;
  const player = lobby.players.get(id);
  if (!player || player.team === null) return;
  if (msg.roleId === null) { player.roleId = null; broadcast(buildLobbyState()); return; }
  if (!ROLES[msg.roleId]) return;
  const taken = [...lobby.players.values()]
    .some(p => p.id !== id && p.team === player.team && p.roleId === msg.roleId);
  if (taken) return;
  player.roleId = msg.roleId;
  broadcast(buildLobbyState());
}

function handleSelectMap(ws, msg) {
  const id = game.clients.get(ws);
  if (id !== lobby.hostId || game.phase !== 'lobby' || !MAPS[msg.map]) return;
  lobby.selectedMap = msg.map;
  lobby.selectedSeed = Math.random() * 10000;
  game.terrain = makeTerrain(msg.map, lobby.selectedSeed);
  broadcast({ type: 'mapPreview', mapId: msg.map, terrain: encodeTerrain(game.terrain) });
  broadcast(buildLobbyState());
}

function handleSelectMode(ws, msg) {
  const id = game.clients.get(ws);
  if (id !== lobby.hostId || game.phase !== 'lobby' || !MODES[msg.mode]) return;
  lobby.selectedMode = msg.mode;
  broadcast(buildLobbyState());
}

function handleStartGame(ws) {
  const id = game.clients.get(ws);
  if (id !== lobby.hostId || game.phase !== 'lobby') return;

  const players = [...lobby.players.values()].filter(p => p.team !== null);
  const teamCounts = [0, 0];
  for (const p of players) teamCounts[p.team]++;
  if (teamCounts[0] === 0 || teamCounts[1] === 0) return;
  if (!players.every(p => p.roleId != null)) return;

  clearTimeout(game.phaseTimer);

  game.terrain = makeTerrain(lobby.selectedMap, lobby.selectedSeed);
  game.gameMode = lobby.selectedMode;
  game.units = buildUnits(game.terrain, lobby.selectedMap);
  initFlags();
  game.scores = [0, 0];

  broadcast({
    type: 'mapPreview',
    mapId: lobby.selectedMap,
    terrain: encodeTerrain(game.terrain),
  });

  game.turnNumber = 0;
  game.activeTeam = Math.random() < 0.5 ? 0 : 1;
  game.queuedShots = [];
  game.submittedUnitIds = new Set();
  game.phase = 'aiming';

  broadcast({ type: 'units', units: unitsPayload(), flags: flagsPayload(), scores: game.scores });
  startTurn();
}

function respawnUnit(u) {
  const spawns = spawnsFor(lobby.selectedMap)[u.team];
  const slot = parseInt(u.id.slice(2), 10) || 0;
  const x = spawns[Math.min(slot, spawns.length - 1)];
  let y = findSpawnY(game.terrain, x);
  if (y >= LAVA_Y) y = LAVA_Y - 40;
  u.x = x; u.y = y;
  u.hp = u.maxHp;
  u.alive = true;
  u.movedDistance = 0;
  u.respawnTurn = 0;
}

function nextTurn() {
  const before = game.units.length;
  game.units = game.units.filter(u => !u.isDecoy || (u.alive && u.expiresAt > game.turnNumber));
  if (game.units.length !== before) {
    broadcast({ type: 'units', units: unitsPayload() });
  }

  if (checkGameOver()) return;
  for (let k = 0; k < 2; k++) {
    game.activeTeam = (game.activeTeam + 1 + 2) % 2;
    if (activeTeamUnits().length > 0 || hasRespawnableUnits(game.activeTeam)) {
      startTurn();
      return;
    }
  }
  declareGameOver(null);
}

function hasRespawnableUnits(team) {
  for (const u of game.units) {
    if (u.isDecoy) continue;
    if (u.team !== team) continue;
    if (!u.ownerId) continue;
    if (u.alive) return true;
    if ((u.respawnTurn || 0) <= game.turnNumber + 1) return true;
  }
  return false;
}

function startTurn() {
  game.turnNumber++;

  // Respawn dead units for active team (CTF/KOTH only)
  if (game.gameMode !== 'tdm') {
    for (const u of game.units) {
      if (u.isDecoy) continue;
      if (u.team !== game.activeTeam) continue;
      if (u.alive) continue;
      if (!u.ownerId) continue;
      if ((u.respawnTurn || 0) > game.turnNumber) continue;
      respawnUnit(u);
    }
  }

  // KOTH scoring at the start of the active team's turn
  if (game.gameMode === 'koth') scoreKoth();

  game.phase = 'aiming';
  game.wind = Math.round((Math.random() * 10 - 5) * 10) / 10;
  game.turnEndsAt = Date.now() + TURN_MS;
  game.queuedShots = [];
  game.submittedUnitIds = new Set();
  for (const u of game.units) if (!u.isDecoy) u.movedDistance = 0;

  // Apply flag state after respawns
  syncFlags();

  broadcast({
    type: 'units',
    units: unitsPayload(),
    flags: flagsPayload(),
    scores: game.scores,
  });
  broadcast({
    type: 'turnStart',
    team: game.activeTeam,
    unitIds: activeTeamUnits().map(u => u.id),
    endsAt: game.turnEndsAt,
    wind: game.wind,
    turnNumber: game.turnNumber,
    moveBudget: MOVE_BUDGET,
    gameMode: game.gameMode,
    flags: flagsPayload(),
    scores: game.scores,
  });

  if (checkGameOver()) return;

  clearTimeout(game.timer);
  game.timer = setTimeout(endTurn, TURN_MS);
}

function maybeEndTurnEarly() {
  if (game.phase === 'aiming' && remainingActors().length === 0) endTurn();
}

function endTurn() {
  if (game.phase !== 'aiming') return;
  clearTimeout(game.timer);
  game.timer = null;
  game.phase = 'animating';

  const events = [];
  const shooterTeam = game.activeTeam;

  for (const q of game.queuedShots) {
    const subShots = q.volley ? q.volley : [q.shot];
    for (const sub of subShots) {
      events.push(applyShot(q.unitId, shooterTeam, sub));
    }
  }

  const activeWisps = game.units.filter(u =>
    u.isDecoy && u.alive && u.team === shooterTeam && u.spawnedAt !== game.turnNumber
  );
  for (const w of activeWisps) {
    const target = findClosestEnemy(w, shooterTeam);
    if (!target) continue;
    const angle = Math.atan2(target.y - w.y + 6, target.x - w.x);
    const shot = simulateShot({
      bitmap: game.terrain, units: game.units, shooterId: w.id,
      angle, power: 1, abilityId: 'wispBeam', wind: 0, ignoreFriendlyFire: true,
    });
    events.push(applyShot(w.id, shooterTeam, shot));
  }

  syncFlags();

  const animMs = Math.max(400, events.reduce((a, e) => a + e.durationMs, 0) + 300);
  broadcast({
    type: 'turnResolve',
    events,
    units: unitsPayload(),
    flags: flagsPayload(),
    scores: game.scores,
  });
  game.queuedShots = [];
  game.submittedUnitIds = new Set();
  game.timer = setTimeout(() => nextTurn(), animMs);
}

function applyShot(shooterId, shooterTeam, sub) {
  const patches = [];
  const hits = [];
  const decoySpawns = [];
  let teleportedShooter = null;
  const shooterUnit = game.units.find(u => u.id === shooterId);

  for (const exp of sub.explosions) {
    if (exp.hollowSphere) {
      const sx = Math.round(exp.x), sy = Math.round(exp.y);
      const innerR = Math.round(exp.innerRadius || 55);
      const outerR = Math.round(exp.outerRadius || 70);
      const innerR2 = innerR * innerR;
      const outerR2 = outerR * outerR;
      for (let y = Math.max(0, sy - outerR); y <= Math.min(H - 1, sy + outerR); y++) {
        for (let x = Math.max(0, sx - outerR); x <= Math.min(W - 1, sx + outerR); x++) {
          const dx = x - sx, dy = y - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= innerR2 && d2 <= outerR2) game.terrain[y * W + x] = 1;
        }
      }
      patches.push({ x: sx, y: sy, r: outerR, mode: 'sphere', innerR });
      continue;
    }

    const cx = Math.round(exp.x), cy = Math.round(exp.y), r = Math.round(exp.radius);
    const r2 = r * r;
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) {
      for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy > r2) continue;
        const idx = y * W + x;
        const desired = exp.build ? 1 : 0;
        if (game.terrain[idx] !== desired) game.terrain[idx] = desired;
      }
    }
    if (r > 0) patches.push({ x: cx, y: cy, r, mode: exp.build ? 'fill' : 'carve' });

    if (exp.heal > 0) {
      for (const u of game.units) {
        if (!u.alive) continue;
        if (u.team !== shooterTeam) continue;
        const d = Math.hypot(u.x - cx, u.y - cy);
        if (d > exp.healRange) continue;
        const before = u.hp;
        u.hp = Math.min(u.maxHp, u.hp + exp.heal);
        hits.push({ id: u.id, hp: u.hp, alive: true, dmg: u.hp - before, heal: true });
      }
      if (!exp.dmg || exp.dmg <= 0) continue;
    }

    let baseDmg = exp.dmg;
    if (exp.closeRangeBonus && shooterUnit) {
      const dist = Math.hypot(exp.x - shooterUnit.x, exp.y - shooterUnit.y);
      if (dist < exp.closeRangeThreshold) baseDmg += exp.closeRangeBonus;
    }

    for (const u of game.units) {
      if (!u.alive) continue;
      if (u.team === shooterTeam) continue;
      const d = Math.hypot(u.x - cx, (u.y - UNIT_R) - cy);
      const falloff = Math.max(0, 1 - d / (exp.radius * 1.5));
      if (falloff <= 0) continue;
      const amount = Math.max(1, Math.round(baseDmg * falloff));
      u.hp = Math.max(0, u.hp - amount);
      if (u.hp === 0) handleUnitDeath(u);

      let nx = u.x;
      if (exp.knockback > 0 && u.alive) {
        const dir = Math.sign(u.x - cx) || (Math.random() < 0.5 ? -1 : 1);
        nx = Math.max(0, Math.min(W - 1, u.x + dir * exp.knockback * falloff));
        u.x = nx;
      }
      hits.push({ id: u.id, hp: u.hp, alive: u.alive, dmg: amount, x: nx });
    }

    if (exp.teleport) {
      const shooter = game.units.find(u => u.id === shooterId);
      if (shooter && shooter.alive) {
        let ty = Math.round(cy);
        for (let sy = Math.round(cy); sy < H; sy++) {
          if (isSolid(game.terrain, cx, sy)) { ty = sy; break; }
        }
        shooter.x = Math.max(0, Math.min(W - 1, cx));
        shooter.y = ty;
        teleportedShooter = { id: shooter.id, x: shooter.x, y: shooter.y };
      }
    }

    if (exp.decoy) {
      for (let i = 0; i < exp.decoy.count; i++) {
        const a = (i / exp.decoy.count) * Math.PI * 2;
        const ox = exp.decoy.count > 1 ? Math.cos(a) * exp.decoy.spread : 0;
        const oy = exp.decoy.count > 1 ? Math.sin(a) * exp.decoy.spread : 0;
        spawnWisp(exp.x + ox, exp.y + oy, exp.decoy.hp, exp.decoy.duration, shooterTeam, decoySpawns);
      }
    }

    if (exp.decoyChance && Math.random() < exp.decoyChance) {
      const hp = ABILITIES[sub.abilityId]?.decoyHp || 12;
      const dur = ABILITIES[sub.abilityId]?.decoyDuration ?? 2;
      spawnWisp(exp.x, exp.y, hp, dur, shooterTeam, decoySpawns);
    }
  }

  const falls = [];
  for (const u of game.units) {
    if (!u.alive) continue;
    if (u.isDecoy) continue;

    let checkY = Math.round(u.y);
    let popped = 0;
    while (checkY > 0 && isSolid(game.terrain, u.x, checkY) && popped < 250) {
      checkY--; popped++;
    }
    if (popped > 2) {
      u.y = checkY + 1;
      if (u.y >= LAVA_Y) {
        handleUnitDeath(u);
        falls.push({ id: u.id, y: u.y, alive: false });
      } else {
        falls.push({ id: u.id, y: u.y, alive: true });
      }
      continue;
    }

    let groundY = null;
    for (let y = Math.max(0, Math.floor(u.y) - 2); y < H; y++) {
      if (isSolid(game.terrain, u.x, y)) { groundY = y; break; }
    }
    if (groundY === null || groundY >= LAVA_Y) {
      handleUnitDeath(u);
      falls.push({ id: u.id, y: u.y, alive: false });
    } else if (groundY !== Math.round(u.y)) {
      u.y = groundY;
      falls.push({ id: u.id, y: u.y, alive: true });
    }
  }

  const flightMs = Math.min(900, sub.frames.length * 6);
  const boomMs = 400;

  return {
    unitId: shooterId,
    abilityId: sub.abilityId,
    frames: sub.frames,
    explosions: sub.explosions.map(e => ({
      x: e.x, y: e.y, radius: e.radius,
      hollowSphere: !!e.hollowSphere,
      outerRadius: e.outerRadius,
      innerRadius: e.innerRadius,
    })),
    patches, hits, falls,
    decoySpawns, teleportedShooter,
    flightMs, boomMs,
    durationMs: flightMs + boomMs,
  };
}

function spawnWisp(x, y, hp, duration, team, intoList) {
  const decoy = {
    id: `d${Date.now()}${Math.random().toString(36).slice(2, 8)}`,
    team, name: 'Wisp',
    x, y,
    hp, maxHp: hp, alive: true,
    isDecoy: true, ownerId: null,
    uses: {}, movedDistance: 0,
    expiresAt: game.turnNumber + duration,
    spawnedAt: game.turnNumber,
  };
  game.units.push(decoy);
  intoList.push(decoy);
}

function checkGameOver() {
  if (game.phase === 'over') return false;

  if (game.gameMode === 'koth') {
    for (let t = 0; t < 2; t++) {
      if (game.scores[t] >= KOTH_SCORE_TO_WIN) { declareGameOver(t); return true; }
    }
  }
  if (game.gameMode === 'ctf') {
    const w = checkCtfWin();
    if (w !== null) { declareGameOver(w); return true; }
  }

  const teamsPresent = new Set();
  for (const u of game.units) if (u.ownerId && !u.isDecoy) teamsPresent.add(u.team);
  if (teamsPresent.size <= 1 && game.turnNumber > 0) {
    declareGameOver(teamsPresent.size ? [...teamsPresent][0] : null);
    return true;
  }

  if (game.gameMode === 'tdm') {
    const teamsAlive = new Set();
    for (const u of game.units) if (u.alive && u.ownerId && !u.isDecoy) teamsAlive.add(u.team);
    if (teamsAlive.size <= 1 && game.turnNumber > 0) {
      declareGameOver(teamsAlive.size ? [...teamsAlive][0] : null);
      return true;
    }
  }

  return false;
}

function declareGameOver(winner) {
  game.phase = 'over';
  clearTimeout(game.timer);
  game.timer = null;
  broadcast({ type: 'gameOver', winner, scores: game.scores, gameMode: game.gameMode });
  clearTimeout(game.phaseTimer);
  game.phaseTimer = setTimeout(returnToLobby, 6000);
}

function returnToLobby() {
  clearTimeout(game.phaseTimer);
  clearTimeout(game.timer);
  game.phase = 'lobby';
  game.units = [];
  game.flags = [];
  game.scores = [0, 0];
  game.queuedShots = [];
  game.submittedUnitIds = new Set();
  game.turnNumber = 0;
  game.activeTeam = -1;
  game.turnEndsAt = 0;

  broadcast({ type: 'returnedToLobby', terrain: encodeTerrain(game.terrain) });
  broadcast(buildLobbyState());
}

function handleMove(ws, msg) {
  const unit = unitFor(ws);
  if (!unit || !unit.alive) return;
  if (game.phase !== 'aiming' || unit.team !== game.activeTeam) return;
  if (game.submittedUnitIds.has(unit.id)) return;

  const requested = Math.max(0, Number(msg.movedDistance) || 0);
  const clamped = Math.min(requested, MOVE_BUDGET);
  if (clamped < unit.movedDistance) return;

  const x = Math.max(0, Math.min(W - 1, Number(msg.x) || unit.x));
  const rawY = Number(msg.y) || unit.y;

  if (rawY >= LAVA_Y) {
    handleUnitDeath(unit);
    broadcast({ type: 'units', units: unitsPayload(), flags: flagsPayload(), scores: game.scores });
    maybeEndTurnEarly();
    checkGameOver();
    return;
  }

  let snappedY = null;
  for (let sy = Math.max(0, Math.floor(rawY) - 2); sy < LAVA_Y; sy++) {
    if (isSolid(game.terrain, x, sy)) { snappedY = sy; break; }
  }

  if (snappedY === null) {
    unit.x = x; unit.y = rawY; unit.movedDistance = clamped;
    broadcast({ type: 'positions', updates: [{ id: unit.id, x, y: rawY, movedDistance: clamped }] });
    if (syncFlags()) {
      broadcast({ type: 'flagUpdate', flags: flagsPayload(), scores: game.scores });
      checkGameOver();
    }
    return;
  }

  unit.x = x; unit.y = snappedY; unit.movedDistance = clamped;
  broadcast({ type: 'positions', updates: [{ id: unit.id, x, y: snappedY, movedDistance: clamped }] });

  if (syncFlags()) {
    broadcast({ type: 'flagUpdate', flags: flagsPayload(), scores: game.scores });
    checkGameOver();
  }
}

function handleSkip(ws) {
  const unit = unitFor(ws);
  if (!unit || !unit.alive) return;
  if (game.phase !== 'aiming' || unit.team !== game.activeTeam) return;
  if (game.submittedUnitIds.has(unit.id)) return;
  game.submittedUnitIds.add(unit.id);
  broadcast({ type: 'unitSkipped', unitId: unit.id });
  maybeEndTurnEarly();
}

function handleFire(ws, msg) {
  const unit = unitFor(ws);
  if (!unit || !unit.alive) return;
  if (game.phase !== 'aiming' || unit.team !== game.activeTeam) return;
  if (game.submittedUnitIds.has(unit.id)) return;
  if (!isValidRoleAbility(unit.roleId, msg.abilityId)) return;
  const ab = ABILITIES[msg.abilityId];
  if (!ab) return;
  const used = unit.uses[msg.abilityId] || 0;
  if (used >= ab.uses) return;

  if (typeof msg.x === 'number' && typeof msg.y === 'number') {
    if (!isSolid(game.terrain, Math.round(msg.x), Math.round(msg.y))) return;
  }

  if (typeof msg.x === 'number' && typeof msg.y === 'number') {
    const nx = Math.max(0, Math.min(W - 1, msg.x));
    let ny = unit.y;
    for (let sy = Math.max(0, Math.floor(msg.y) - 2); sy < H; sy++) {
      if (isSolid(game.terrain, nx, sy)) { ny = sy; break; }
    }
    unit.x = nx; unit.y = ny;
    unit.movedDistance = Math.min(MOVE_BUDGET,
      Math.max(unit.movedDistance, Number(msg.movedDistance) || 0));
  }

  const angle = Number(msg.angle) || 0;
  const power = Math.max(0.15, Math.min(1, Number(msg.power) || 0.5));
  unit.uses[msg.abilityId] = used + 1;

  const shot = simulateShot({
    bitmap: game.terrain, units: game.units, shooterId: unit.id,
    angle, power, abilityId: msg.abilityId, wind: game.wind,
  });

  game.queuedShots.push({ unitId: unit.id, abilityId: msg.abilityId, volley: shot.volley, shot });
  game.submittedUnitIds.add(unit.id);
  broadcast({ type: 'shotQueued', unitId: unit.id, abilityId: msg.abilityId, units: unitsPayload() });
  maybeEndTurnEarly();
}

server.listen(PORT, () => console.log(`Magical Worms on http://localhost:${PORT}`));