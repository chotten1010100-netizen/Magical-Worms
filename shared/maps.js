import { W, H, isSolid } from './physics.js';

const SX = W / 1600;
const SY = H / 900;

const DEFAULT_SPAWNS = {
  0: [130 * SX, 240 * SX, 350 * SX, 460 * SX],
  1: [W - 130 * SX, W - 240 * SX, W - 350 * SX, W - 460 * SX],
};

export const MAPS = {
  meadow: {
    id: 'meadow',
    name: 'Moonlit Meadow',
    description: 'Hills, caves, floating platforms',
    bitmapFile: '/public/maps/meadow.png',
    spawns: DEFAULT_SPAWNS,
    generate: genMeadow,
  },
  spires: {
    id: 'spires',
    name: 'Crystal Spires',
    description: 'Arches and suspended crystals',
    bitmapFile: '/public/maps/spires.png',
    spawns: DEFAULT_SPAWNS,
    generate: genSpires,
  },
  chasm: {
    id: 'chasm',
    name: 'Crescent Chasm',
    description: 'A stone bridge over the void',
    bitmapFile: '/public/maps/chasm.png',
    spawns: DEFAULT_SPAWNS,
    generate: genChasm,
  },
};

export function generateTerrain(mapId, seed) {
  const m = MAPS[mapId] || MAPS.meadow;
  const bmp = new Uint8Array(W * H);
  if (m.generate) m.generate(bmp, seed);
  else fillFlatGround(bmp);
  flattenSpawns(bmp);
  return bmp;
}

export function spawnsFor(mapId) {
  return (MAPS[mapId] || MAPS.meadow).spawns || DEFAULT_SPAWNS;
}

// ---------------------------------------------------------------- helpers
function fillFlatGround(bmp) {
  const top = Math.round(600 * SY);
  for (let y = top; y < H; y++)
    for (let x = 0; x < W; x++) bmp[y * W + x] = 1;
}

function fillRect(bmp, x0, y0, x1, y1, v = 1) {
  for (let y = Math.max(0, Math.round(y0)); y <= Math.min(H - 1, Math.round(y1)); y++)
    for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x++)
      bmp[y * W + x] = v;
}

function fillCircle(bmp, cx, cy, r, v = 1) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
  const r2 = r * r;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r2) bmp[y * W + x] = v;
    }
  }
}

function carveLine(bmp, x0, y0, x1, y1, r, v = 0) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(bmp, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, v);
  }
}

function rasterizeHeightmap(bmp, fn) {
  for (let x = 0; x < W; x++) {
    const top = fn(x);
    for (let y = Math.max(0, top); y < H; y++) bmp[y * W + x] = 1;
  }
}

function surfaceY(bmp, x) {
  for (let y = 0; y < H - 25; y++) {
    if (!isSolid(bmp, x, y)) continue;
    let solidBelow = 0;
    for (let dy = 0; dy < 20 && y + dy < H; dy++) {
      if (isSolid(bmp, x, y + dy)) solidBelow++;
    }
    if (solidBelow >= 15) return y;
  }
  return H - 30;
}

function flattenSpawns(bmp) {
  for (let team = 0; team < 2; team++) {
    for (const cx of DEFAULT_SPAWNS[team]) {
      const sy = surfaceY(bmp, cx);
      if (sy < 40) continue;
      fillRect(bmp, cx - 40 * SX, sy - 22 * SY, cx + 40 * SX, sy - 1, 0);
      fillRect(bmp, cx - 40 * SX, sy, cx + 40 * SX, sy + 10 * SY, 1);
    }
  }
}

// ---------------------------------------------------------------- generators
function genMeadow(bmp, seed) {
  rasterizeHeightmap(bmp, x => Math.round(SY * (
    600 +
    Math.sin((x / SX + seed) * 0.0055) * 62 +
    Math.sin((x / SX + seed) * 0.014) * 26 +
    Math.sin((x / SX + seed) * 0.037) * 11
  )));

  const mid = W / 2 + Math.sin(seed) * 120 * SX;

  carveLine(bmp, mid - 320 * SX, 620 * SY, mid + 320 * SX, 620 * SY, 26 * SX);

  fillRect(bmp, 240 * SX, 380 * SY, 460 * SX, 402 * SY, 1);
  fillRect(bmp, 300 * SX, 402 * SY, 322 * SX, 540 * SY, 1);
  fillRect(bmp, W - 460 * SX, 380 * SY, W - 240 * SX, 402 * SY, 1);
  fillRect(bmp, W - 322 * SX, 402 * SY, W - 300 * SX, 540 * SY, 1);

  carveLine(bmp, 180 * SX, 720 * SY, 480 * SX, 700 * SY, 30 * SX);
  fillRect(bmp, mid - 90 * SX, 545 * SY, mid + 90 * SX, 562 * SY, 1);
}

function genSpires(bmp, seed) {
  rasterizeHeightmap(bmp, x => {
    const xs = x / SX;
    const p1 = Math.pow(Math.abs(Math.sin((xs + seed) * 0.0065)), 0.7);
    const p2 = Math.pow(Math.abs(Math.sin((xs + seed) * 0.018)), 0.5);
    return Math.round(SY * (620 - p1 * 200 - p2 * 80 + Math.sin((xs + seed) * 0.004) * 30));
  });

  for (const cxRaw of [420, 800, 1180]) {
    const cx = cxRaw * SX;
    const py = surfaceY(bmp, cx);
    if (py < 120 * SY || py > 600 * SY) continue;
    const archY = py + 70 * SY;
    fillCircle(bmp, cx - 70 * SX, archY, 52 * SX, 0);
    fillCircle(bmp, cx + 70 * SX, archY, 52 * SX, 0);
    carveLine(bmp, cx - 70 * SX, archY, cx + 70 * SX, archY, 30 * SX, 0);
  }

  fillCircle(bmp, 280 * SX, 320 * SY, 22 * SX, 1);
  fillCircle(bmp, W - 280 * SX, 340 * SY, 20 * SX, 1);
  fillRect(bmp, 700 * SX, 290 * SY, 900 * SX, 305 * SY, 1);
  fillRect(bmp, W - 900 * SX, 290 * SY, W - 700 * SX, 305 * SY, 1);
  fillRect(bmp, W / 2 - 40 * SX, 260 * SY, W / 2 + 40 * SX, 275 * SY, 1);
}

function genChasm(bmp, seed) {
  const centerX = W / 2 + Math.sin(seed * 0.001) * 80 * SX;

  rasterizeHeightmap(bmp, x => {
    const dist = Math.abs(x - centerX);
    const factor = Math.min(1, dist / (320 * SX));
    const depth = 250 * (1 - factor);
    const wobble = Math.sin((x / SX + seed) * 0.02) * 12 + Math.sin((x / SX + seed) * 0.05) * 5;
    return Math.round(SY * (600 + depth + wobble));
  });

  const archY = 520 * SY;
  fillRect(bmp, centerX - 210 * SX, archY, centerX + 210 * SX, archY + 22 * SY, 1);
  fillRect(bmp, centerX - 210 * SX, archY + 22 * SY, centerX - 186 * SX, archY + 130 * SY, 1);
  fillRect(bmp, centerX + 186 * SX, archY + 22 * SY, centerX + 210 * SX, archY + 130 * SY, 1);

  carveLine(bmp, 200 * SX, 660 * SY, 520 * SX, 630 * SY, 28 * SX);
  carveLine(bmp, W - 380 * SX, 480 * SY, W - 400 * SX, 810 * SY, 22 * SX);
}