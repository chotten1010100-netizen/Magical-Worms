import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { W, H } from '../shared/physics.js';
import { MAPS, generateTerrain } from '../shared/maps.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'public', 'maps');

async function bake() {
  await fs.promises.mkdir(OUT, { recursive: true });

  for (const [mapId, map] of Object.entries(MAPS)) {
    if (!map.generate) continue;
    const bmp = generateTerrain(mapId, 0);
    const png = new PNG({ width: W, height: H });

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (bmp[y * W + x]) {
          png.data[i] = 122; png.data[i+1] = 73; png.data[i+2] = 184; png.data[i+3] = 255;
        } else {
          png.data[i] = 0; png.data[i+1] = 0; png.data[i+2] = 0; png.data[i+3] = 0;
        }
      }
    }
    const buf = PNG.sync.write(png);
    const outPath = path.join(OUT, `${mapId}.png`);
    await fs.promises.writeFile(outPath, buf);
    console.log(`${mapId.padEnd(8)} → ${path.relative(process.cwd(), outPath)}  (${(buf.length / 1024).toFixed(1)} KB)`);
  }
}

bake().catch(err => { console.error(err); process.exit(1); });