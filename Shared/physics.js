export const W = 3200;
export const H = 1800;
export const UNIT_R = 16;

export const MOVE_BUDGET = 1000;
export const WALK_SPEED  = 280;
export const JUMP_VY     = -550;
export const GRAVITY     = 900;
export const DEATH_Y     = H + 60;
export const LAVA_Y      = Math.floor(H * 0.9);

export const KOTH_RADIUS = 100;
export const KOTH_SCORE_TO_WIN = 10;
export const FLAG_PICKUP_RADIUS = 45;
export const FLAG_CAPTURE_RADIUS = 60;
export const RESPAWN_DELAY = 1;

import { STANDARD_ABILITY } from './roles.js';

export const ABILITIES = {
  star: {
    id: 'star', name: 'Star Shot', slot: 'standard',
    speed: 16, gravity: 0.35, radius: 40, dmg: 30, uses: Infinity,
    color: '#ff9ad5', knockback: 20,
  },
  starSniper: {
    id: 'starSniper', name: 'Comet Star', slot: 'standard',
    speed: 18, gravity: 0.22, radius: 30, dmg: 30, uses: Infinity,
    color: '#a9d8ff', knockback: 20,
  },
  starBomber: {
    id: 'starBomber', name: 'Heavy Star', slot: 'standard',
    speed: 15, gravity: 0.42, radius: 55, dmg: 26, uses: Infinity,
    color: '#ffb069', knockback: 25,
  },
  starSupport: {
    id: 'starSupport', name: 'Blessing Star', slot: 'standard',
    speed: 20, gravity: 0.30, radius: 45, dmg: 15, uses: Infinity,
    color: '#7dffb0',
    heal: 12, healRange: 100,
    knockback: 0,
  },
  starBrawler: {
    id: 'starBrawler', name: 'Punch Star', slot: 'standard',
    speed: 16, gravity: 0.35, radius: 35, dmg: 25, uses: Infinity,
    color: '#ff6b6b',
    closeRangeBonus: 30, closeRangeThreshold: 300,
    knockback: 30,
  },
  starTrickster: {
    id: 'starTrickster', name: 'Whisper Star', slot: 'standard',
    speed: 17, gravity: 0.20, radius: 32, dmg: 24, uses: Infinity,
    color: '#ffd66e',
    homing: 0.10, homingRange: 250,
    knockback: 15,
  },
  starArchitect: {
    id: 'starArchitect', name: 'Stone Star', slot: 'standard',
    speed: 22, gravity: 0.30, radius: 35, dmg: 0, uses: Infinity,
    color: '#d59bff', build: true, knockback: 0,
  },
  starChaotic: {
    id: 'starChaotic', name: 'Bouncy Star', slot: 'standard',
    speed: 18, gravity: 0.20, radius: 26, dmg: 22, uses: Infinity,
    color: '#ff9ad5',
    bounces: 1, bounceHoming: 0.30,
    knockback: 15,
  },
  starSummoner: {
    id: 'starSummoner', name: 'Summon Star', slot: 'standard',
    speed: 18, gravity: 0.30, radius: 32, dmg: 24, uses: Infinity,
    color: '#b8a3ff',
    decoyChance: 0.25, decoyHp: 12, decoyDuration: 2, decoyCount: 1,
    knockback: 15,
  },
  moonbeam: {
    id: 'moonbeam', name: 'Moonbeam', slot: 'special',
    speed: 34, gravity: 0, radius: 26, dmg: 24, uses: 3,
    color: '#a9d8ff', pierce: true, knockback: 0,
  },
  sunstrike: {
    id: 'sunstrike', name: 'Sunstrike', slot: 'ultimate',
    speed: 42, gravity: 0, radius: 55, dmg: 60, uses: 1,
    color: '#fff2a8', pierce: true, knockback: 30,
  },
  cluster: {
    id: 'cluster', name: 'Cluster Bomb', slot: 'special',
    speed: 15, gravity: 0.4, radius: 28, dmg: 24, uses: 3,
    color: '#ffb069',
    clusterCount: 3, clusterRadius: 32, clusterOffset: 40,
    knockback: 15,
  },
  cataclysm: {
    id: 'cataclysm', name: 'Cataclysm', slot: 'ultimate',
    speed: 15, gravity: 0.4, radius: 42, dmg: 45, uses: 1,
    color: '#ff7a3a',
    clusterCount: 5, clusterRadius: 40, clusterOffset: 55,
    knockback: 30,
  },
  blessing: {
    id: 'blessing', name: 'Blessing', slot: 'special',
    speed: 22, gravity: 0.2, radius: 60, dmg: 0, uses: 2,
    color: '#7dffb0', heal: 20, healRange: 200, knockback: 0,
  },
  miracle: {
    id: 'miracle', name: 'Miracle', slot: 'ultimate',
    speed: 26, gravity: 0, radius: 200, dmg: 0, uses: 1,
    color: '#7dffb0', heal: 40, healRange: 9999, knockback: 0,
  },
  shove: {
    id: 'shove', name: 'Shove', slot: 'special',
    speed: 24, gravity: 0.05, radius: 22, dmg: 12, uses: 3,
    color: '#ff6b6b', knockback: 120,
  },
  comet: {
    id: 'comet', name: 'Comet Slam', slot: 'ultimate',
    speed: 16, gravity: 0.5, radius: 65, dmg: 60, uses: 1,
    color: '#ff3355', knockback: 180,
  },
  homing: {
    id: 'homing', name: 'Whisper', slot: 'special',
    speed: 14, gravity: 0.15, radius: 32, dmg: 26, uses: 3,
    color: '#ffd66e', homing: 0.18, homingRange: 420, knockback: 20,
  },
  blink: {
    id: 'blink', name: 'Blink', slot: 'ultimate',
    speed: 24, gravity: 0.1, radius: 46, dmg: 30, uses: 1,
    color: '#ffd66e', teleport: true, knockback: 0,
  },
  mound: {
    id: 'mound', name: 'Mound', slot: 'special',
    speed: 22, gravity: 0.3, radius: 70, dmg: 0, uses: 3,
    color: '#d59bff',
    build: true, knockback: 140,
  },
  fortress: {
    id: 'fortress', name: 'Fortress', slot: 'ultimate',
    speed: 22, gravity: 0.3, radius: 20, dmg: 0, uses: 1,
    color: '#d59bff',
    hollowSphere: true,
    sphereInner: 55,
    sphereOuter: 70,
    captureRadius: 100,
    knockback: 0,
  },
  ricochet: {
    id: 'ricochet', name: 'Ricochet', slot: 'special',
    type: 'volley', uses: 2, count: 3,
    spreadWidth: 30, angleJitter: 0.15,
    powerRange: [0.55, 0.85],
    subAbility: 'ricochetShot',
    color: '#ff9ad5',
  },
  ricochetShot: {
    id: 'ricochetShot', name: 'Ricochet', slot: 'auto',
    speed: 18, gravity: 0.2, radius: 24, dmg: 14, uses: Infinity,
    color: '#ff9ad5',
    bounces: 1, bounceHoming: 0.30,
    knockback: 15,
  },
  chaos: {
    id: 'chaos', name: 'Chaos', slot: 'ultimate',
    type: 'clusterBounce', uses: 1, count: 6,
    primaryAbility: 'chaosPrimary',
    subAbility: 'chaosBounce',
    color: '#ff9ad5',
  },
  chaosPrimary: {
    id: 'chaosPrimary', name: 'Chaos', slot: 'auto',
    speed: 18, gravity: 0.3, radius: 20, dmg: 10, uses: Infinity,
    color: '#ff9ad5', knockback: 10,
  },
  chaosBounce: {
    id: 'chaosBounce', name: 'Chaos Fragment', slot: 'auto',
    speed: 18, gravity: 0.2, radius: 22, dmg: 14, uses: Infinity,
    color: '#ff9ad5',
    bounces: 1, bounceHoming: 0.5,
    knockback: 15,
  },
  wisp: {
    id: 'wisp', name: 'Wisp', slot: 'special',
    speed: 20, gravity: 0.25, radius: 30, dmg: 0, uses: 2,
    color: '#b8a3ff',
    decoyHp: 30, decoyDuration: 2, decoyCount: 1,
    knockback: 0,
  },
  convergence: {
    id: 'convergence', name: 'Convergence', slot: 'ultimate',
    speed: 22, gravity: 0.25, radius: 45, dmg: 0, uses: 1,
    color: '#b8a3ff',
    decoyHp: 25, decoyDuration: 4, decoyCount: 3, decoySpread: 60,
    knockback: 0,
  },
  wispBeam: {
    id: 'wispBeam', name: 'Wisp Beam', slot: 'auto',
    speed: 34, gravity: 0, radius: 20, dmg: 18, uses: Infinity,
    color: '#b8a3ff', pierce: true, knockback: 0,
  },
};

export function isSolid(bitmap, x, y) {
  const px = Math.round(x), py = Math.round(y);
  if (px < 0 || px >= W || py < 0 || py >= H) return false;
  return bitmap[py * W + px] !== 0;
}

export function groundYBelow(bitmap, x, fromY) {
  const px = Math.round(x);
  if (px < 0 || px >= W) return H + 100;
  for (let y = Math.max(0, Math.round(fromY)); y < H; y++) {
    if (bitmap[y * W + px] !== 0) return y;
  }
  return H + 100;
}

export function simulateShot({
  bitmap, units, shooterId, angle, power, abilityId, wind = 0, ignoreFriendlyFire = false,
}) {
  const ab = ABILITIES[abilityId] || ABILITIES[STANDARD_ABILITY];

  if (ab.type === 'volley') {
    const shots = [];
    const subAb = { ...ABILITIES[ab.subAbility], ...(ab.subOverrides || {}) };
    const spreadRad = ((ab.spreadWidth ?? 216) * Math.PI) / 180;
    const [pMin, pMax] = ab.powerRange || [0.35, 0.9];
    const jitter = ab.angleJitter ?? 0.3;

    for (let i = 0; i < ab.count; i++) {
      const a = angle
        + (i / Math.max(1, ab.count - 1) - 0.5) * spreadRad
        + (Math.random() - 0.5) * jitter;
      const p = pMin + Math.random() * (pMax - pMin);
      shots.push(simulateOne(
        bitmap, units, shooterId, a, p, ab.subAbility, wind, ignoreFriendlyFire, subAb
      ));
    }
    return { volley: shots, abilityId: ab.id };
  }

  if (ab.type === 'clusterBounce') {
    const primary = simulateOne(
      bitmap, units, shooterId, angle, power, ab.primaryAbility, wind, ignoreFriendlyFire
    );
    const impact = primary.explosions[0];

    const tmpBitmap = new Uint8Array(bitmap);
    const pr = Math.round(impact.radius);
    const pr2 = pr * pr;
    const icx = Math.round(impact.x), icy = Math.round(impact.y);
    for (let y = Math.max(0, icy - pr); y <= Math.min(H - 1, icy + pr); y++) {
      for (let x = Math.max(0, icx - pr); x <= Math.min(W - 1, icx + pr); x++) {
        const dx = x - icx, dy = y - icy;
        if (dx * dx + dy * dy <= pr2) tmpBitmap[y * W + x] = 0;
      }
    }

    const shots = [primary];
    const subAb = ABILITIES[ab.subAbility];
    for (let i = 0; i < ab.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const p = 0.4 + Math.random() * 0.5;
      shots.push(simulateOne(
        tmpBitmap, units, shooterId, a, p, ab.subAbility, wind, ignoreFriendlyFire, subAb,
        { x: impact.x, y: impact.y }
      ));
    }
    return { volley: shots, abilityId: ab.id };
  }

  return simulateOne(
    bitmap, units, shooterId, angle, power, abilityId, wind, ignoreFriendlyFire
  );
}

function simulateOne(
  bitmap, units, shooterId, angle, power, abilityId, wind,
  ignoreFriendlyFire = false, abilityOverride = null, startPos = null
) {
  const ab = abilityOverride || ABILITIES[abilityId] || ABILITIES[STANDARD_ABILITY];
  const shooter = units.find(u => u.id === shooterId);
  const frames = [];

  let x = startPos ? startPos.x : shooter.x;
  let y = startPos ? startPos.y : shooter.y - UNIT_R - 6;
  const v0 = ab.speed * power;
  let vx = Math.cos(angle) * v0;
  let vy = Math.sin(angle) * v0;

  let explosion = null;
  let bouncesLeft = ab.bounces || 0;
  const pierce = !!ab.pierce;

  for (let step = 0; step < 3000 && !explosion; step++) {
    vy += ab.gravity;
    vx += wind * 0.008;

    if (ab.homing) {
      let nearest = null;
      for (const u of units) {
        if (!u.alive || u.id === shooterId) continue;
        if (u.team === shooter.team) continue;
        if (u.isDecoy) continue;
        const d = Math.hypot(u.x - x, (u.y - UNIT_R) - y);
        if (d < (ab.homingRange || 400) && (!nearest || d < nearest.d)) nearest = { u, d };
      }
      if (nearest && nearest.d > 40) {
        const tA = Math.atan2((nearest.u.y - UNIT_R) - y, nearest.u.x - x);
        const cA = Math.atan2(vy, vx);
        const spd = Math.hypot(vx, vy);
        let da = tA - cA;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        const nA = cA + da * ab.homing;
        vx = Math.cos(nA) * spd;
        vy = Math.sin(nA) * spd;
      }
    }

    const segLen = Math.hypot(vx, vy);
    const sub = Math.max(1, Math.ceil(segLen / 2));

    for (let s = 0; s < sub; s++) {
      const prevX = x, prevY = y;
      x += vx / sub;
      y += vy / sub;

      for (const u of units) {
        if (!u.alive || u.id === shooterId) continue;
        if (ignoreFriendlyFire && u.team === shooter.team) continue;
        const dx = u.x - x;
        const dy = (u.y - UNIT_R) - y;
        if (dx * dx + dy * dy < (UNIT_R + 6) ** 2) { explosion = { x, y }; break; }
      }
      if (explosion) break;

      if (isSolid(bitmap, x, y)) {
        if (pierce) continue;
        if (bouncesLeft > 0) {
          const solidX = isSolid(bitmap, x + vx / sub, y);
          const solidY = isSolid(bitmap, x, y + vy / sub);
          if (solidX && !solidY) vx = -vx;
          else if (solidY && !solidX) vy = -vy;
          else { vx = -vx; vy = -vy; }

          if (ab.bounceHoming) {
            let nearest = null;
            let bestD = Infinity;
            for (const u of units) {
              if (!u.alive || u.id === shooterId) continue;
              if (u.team === shooter.team) continue;
              if (u.isDecoy) continue;
              const d = Math.hypot(u.x - x, (u.y - UNIT_R) - y);
              if (d < bestD) { bestD = d; nearest = u; }
            }
            if (nearest) {
              const tA = Math.atan2((nearest.y - UNIT_R) - y, nearest.x - x);
              const cA = Math.atan2(vy, vx);
              const spd = Math.hypot(vx, vy);
              let da = tA - cA;
              while (da > Math.PI) da -= Math.PI * 2;
              while (da < -Math.PI) da += Math.PI * 2;
              let rot = da * ab.bounceHoming;
              rot = Math.max(-0.8, Math.min(0.8, rot));
              const nA = cA + rot;
              vx = Math.cos(nA) * spd;
              vy = Math.sin(nA) * spd;
            }
          }

          bouncesLeft--;
          x = prevX + vx / sub;
          y = prevY + vy / sub;
        } else {
          explosion = { x, y };
          break;
        }
      }
    }

    frames.push({ x, y });
    if (x < -400 || x > W + 400 || y > H + 400) break;
  }

  if (!explosion) explosion = { x, y };

  const explosions = [];

  if (ab.hollowSphere) {
    let target = null;
    let bestD = Infinity;
    for (const u of units) {
      if (!u.alive) continue;
      const d = Math.hypot(u.x - explosion.x, (u.y - UNIT_R) - explosion.y);
      if (d < (ab.captureRadius || 120) && d < bestD) { bestD = d; target = u; }
    }
    if (target) {
      explosions.push({
        x: target.x,
        y: target.y - UNIT_R,
        hollowSphere: true,
        outerRadius: ab.sphereOuter || 70,
        innerRadius: ab.sphereInner || 55,
        radius: 0, dmg: 0, knockback: 0,
        build: false, heal: 0, healRange: 0, teleport: false, decoy: null,
        closeRangeBonus: 0, closeRangeThreshold: 0, decoyChance: 0,
      });
    }
  } else if (ab.clusterCount && ab.clusterCount > 1) {
    for (let i = 0; i < ab.clusterCount; i++) {
      const a = (i / ab.clusterCount) * Math.PI * 2;
      explosions.push({
        x: explosion.x + Math.cos(a) * (ab.clusterOffset || 40),
        y: explosion.y + Math.sin(a) * (ab.clusterOffset || 40),
        radius: ab.clusterRadius || 30,
        dmg: ab.dmg,
        knockback: (ab.knockback || 0) * 0.6,
        build: false, heal: 0, healRange: 0, teleport: false, decoy: null,
        closeRangeBonus: 0, closeRangeThreshold: 0, decoyChance: 0,
      });
    }
  } else {
    explosions.push({
      x: explosion.x, y: explosion.y,
      radius: ab.radius, dmg: ab.dmg,
      knockback: ab.knockback || 0,
      build: !!ab.build,
      heal: ab.heal || 0,
      healRange: ab.healRange || 0,
      teleport: !!ab.teleport,
      decoy: (ab.decoyHp && ab.decoyDuration !== undefined && !ab.decoyChance) ? {
        hp: ab.decoyHp,
        duration: ab.decoyDuration || 2,
        count: ab.decoyCount || 1,
        spread: ab.decoySpread || 0,
      } : null,
      closeRangeBonus: ab.closeRangeBonus || 0,
      closeRangeThreshold: ab.closeRangeThreshold || 0,
      decoyChance: ab.decoyChance || 0,
    });
  }

  return { frames, explosions, abilityId: ab.id };
}

export function encodeTerrain(bitmap) {
  const runs = [];
  let prev = bitmap[0], count = 1;
  for (let i = 1; i < bitmap.length; i++) {
    if (bitmap[i] === prev) { count++; }
    else { runs.push(prev, count); prev = bitmap[i]; count = 1; }
  }
  runs.push(prev, count);

  const u32 = new Uint32Array(runs);
  const bytes = new Uint8Array(u32.buffer);
  let binary = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function decodeTerrain(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const u32 = new Uint32Array(bytes.buffer);

  const bmp = new Uint8Array(W * H);
  let pos = 0;
  for (let i = 0; i < u32.length; i += 2) {
    const v = u32[i], c = u32[i + 1];
    bmp.fill(v, pos, pos + c);
    pos += c;
  }
  return bmp;
}