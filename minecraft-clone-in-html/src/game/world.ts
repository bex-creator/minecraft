import * as THREE from "three";
import { Perlin, hash2, hash3 } from "./noise";
import { B, DEFS, SOLID, OPAQUE, TRANSP, LIQUID, CROSS, LIGHT, blocksSky, tileUV } from "./blocks";

export const CS = 16;
export const WH = 64;
export const SEA = 20;

export class Chunk {
  data = new Uint8Array(CS * WH * CS);
  heights = new Int16Array(CS * CS).fill(-1);
  lightSrc = new Set<number>();
  maxY = 0;
  meshes: THREE.Mesh[] = [];
  meshed = false;
  dirty = false;
  constructor(
    public cx: number,
    public cz: number
  ) {}
}

const ckey = (cx: number, cz: number) => ((cx & 0xffff) << 16) | (cz & 0xffff);

export interface Hit {
  x: number;
  y: number;
  z: number;
  id: number;
  nx: number;
  ny: number;
  nz: number;
  dist: number;
}

class Buf {
  pos: number[] = [];
  uv: number[] = [];
  aux: number[] = [];
  idx: number[] = [];
  n = 0;
}

const FACE_SHADE = [0.74, 0.74, 1, 0.5, 0.88, 0.88];
const AO_CURVE = [0.5, 0.7, 0.85, 1];
const AX = [
  [0, 1, 2],
  [1, 2, 0],
  [2, 0, 1],
];
const CORN = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const LW = 48;

export const BIOME_NAMES = ["Plains", "Desert", "Snowy Peaks", "Forest"];

export class World {
  chunks = new Map<number, Chunk>();
  edits = new Map<string, Map<number, number>>();
  pTerrain: Perlin;
  pHills: Perlin;
  pMount: Perlin;
  pTemp: Perlin;
  pMoist: Perlin;
  pCave1: Perlin;
  pCave2: Perlin;
  pCave3: Perlin;
  pOre: Perlin;
  dirty = new Set<Chunk>();
  matOpaque: THREE.Material;
  matWater: THREE.Material;
  lightBuf = new Uint8Array(LW * LW * WH);
  private lastKey = 0x7fffffff;
  private lastChunk: Chunk | undefined;
  private rings: { dx: number; dz: number; d: number }[] = [];
  private ringR = -1;
  private frame = 0;

  constructor(
    public seed: number,
    public scene: THREE.Scene,
    matOpaque: THREE.Material,
    matWater: THREE.Material
  ) {
    this.pTerrain = new Perlin(seed + 1);
    this.pHills = new Perlin(seed + 2);
    this.pMount = new Perlin(seed + 3);
    this.pTemp = new Perlin(seed + 4);
    this.pMoist = new Perlin(seed + 5);
    this.pCave1 = new Perlin(seed + 6);
    this.pCave2 = new Perlin(seed + 7);
    this.pCave3 = new Perlin(seed + 8);
    this.pOre = new Perlin(seed + 9);
    this.matOpaque = matOpaque;
    this.matWater = matWater;
  }

  /* ---------------- terrain function ---------------- */
  terrain(x: number, z: number): { h: number; biome: number } {
    const c = this.pTerrain.fbm2(x / 200, z / 200, 3);
    const hills = this.pHills.fbm2(x / 55, z / 55, 4);
    const m = Math.max(0, this.pMount.fbm2(x / 150 + 100, z / 150, 3) - 0.04);
    let h = 23.5 + c * 22 + hills * 9 + m * 85;
    h = Math.max(4, Math.min(WH - 6, h));
    h = Math.floor(h);
    const temp = this.pTemp.fbm2(x / 260, z / 260, 2);
    const moist = this.pMoist.fbm2(x / 130, z / 130, 2);
    let biome = 0;
    if (h >= 46 || temp < -0.22) biome = 2;
    else if (temp > 0.2) biome = 1;
    else if (moist > 0.08) biome = 3;
    return { h, biome };
  }

  /* ---------------- chunk access ---------------- */
  getChunk(cx: number, cz: number): Chunk | undefined {
    const k = ckey(cx, cz);
    if (k === this.lastKey) return this.lastChunk;
    const c = this.chunks.get(k);
    this.lastKey = k;
    this.lastChunk = c;
    return c;
  }

  getBlock(x: number, y: number, z: number): number {
    if (y < 0) return B.BEDROCK;
    if (y >= WH) return 0;
    const c = this.getChunk(x >> 4, z >> 4);
    if (!c) return B.STONE;
    return c.data[(y * CS + (z & 15)) * CS + (x & 15)];
  }

  isLoaded(x: number, z: number) {
    return !!this.getChunk(x >> 4, z >> 4);
  }

  isSolid(x: number, y: number, z: number) {
    return SOLID[this.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))] === 1;
  }

  topY(x: number, z: number): number {
    const c = this.getChunk(x >> 4, z >> 4);
    if (!c) return -1;
    return c.heights[(z & 15) * CS + (x & 15)];
  }

  setBlock(x: number, y: number, z: number, id: number, record = true) {
    if (y < 0 || y >= WH) return;
    const cx = x >> 4,
      cz = z >> 4;
    const c = this.getChunk(cx, cz);
    if (!c) return;
    const lx = x & 15,
      lz = z & 15;
    const idx = (y * CS + lz) * CS + lx;
    const old = c.data[idx];
    if (old === id) return;
    c.data[idx] = id;
    if (id !== 0 && y > c.maxY) c.maxY = y;
    // heights
    const hi = lz * CS + lx;
    if (blocksSky(id)) {
      if (y > c.heights[hi]) c.heights[hi] = y;
    } else if (y === c.heights[hi]) {
      let yy = y - 1;
      while (yy >= 0 && !blocksSky(c.data[(yy * CS + lz) * CS + lx])) yy--;
      c.heights[hi] = yy;
    }
    if (LIGHT[id] > 0) c.lightSrc.add(idx);
    else c.lightSrc.delete(idx);
    if (record) {
      const k = cx + "," + cz;
      let m = this.edits.get(k);
      if (!m) this.edits.set(k, (m = new Map()));
      m.set(idx, id);
    }
    c.dirty = true;
    this.dirty.add(c);
    const light = LIGHT[id] > 0 || LIGHT[old] > 0;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const edge = (dx === -1 && lx === 0) || (dx === 1 && lx === 15) || (dz === -1 && lz === 0) || (dz === 1 && lz === 15);
        const diag = dx !== 0 && dz !== 0;
        if (light || (edge && (!diag || ((dx === -1 ? lx === 0 : lx === 15) && (dz === -1 ? lz === 0 : lz === 15))))) {
          const n = this.getChunk(cx + dx, cz + dz);
          if (n) {
            n.dirty = true;
            this.dirty.add(n);
          }
        }
      }
  }

  /* ---------------- generation ---------------- */
  generate(cx: number, cz: number): Chunk {
    const chunk = new Chunk(cx, cz);
    const d = chunk.data;
    const x0 = cx * CS,
      z0 = cz * CS;
    const M = 24;
    const hm = new Int16Array(M * M);
    const bm = new Uint8Array(M * M);
    for (let lz = 0; lz < M; lz++)
      for (let lx = 0; lx < M; lx++) {
        const t = this.terrain(x0 - 4 + lx, z0 - 4 + lz);
        hm[lz * M + lx] = t.h;
        bm[lz * M + lx] = t.biome;
      }
    const seed = this.seed;
    for (let lz = 0; lz < CS; lz++)
      for (let lx = 0; lx < CS; lx++) {
        const wx = x0 + lx,
          wz = z0 + lz;
        const mi = (lz + 4) * M + lx + 4;
        const h = hm[mi],
          biome = bm[mi];
        const beach = h <= SEA + 1;
        const cmax = beach ? h - 5 : h;
        for (let y = 0; y <= h; y++) {
          const idx = (y * CS + lz) * CS + lx;
          const depth = h - y;
          let id: number = B.STONE;
          if (y === 0) id = B.BEDROCK;
          else if (y === 1 && hash3(wx, y, wz, seed) < 0.5) id = B.BEDROCK;
          else if (beach && depth < 3) id = h < SEA - 5 && depth < 2 ? B.GRAVEL : B.SAND;
          else if (biome === 1) id = depth < 4 ? B.SAND : depth < 7 ? B.SANDSTONE : B.STONE;
          else if (biome === 2) id = depth === 0 ? B.SNOW : depth < 4 ? B.DIRT : B.STONE;
          else if (h >= 44) id = depth < 1 ? B.STONE : B.STONE;
          else if (depth === 0) id = B.GRASS;
          else if (depth < 4) id = B.DIRT;
          if (id === B.STONE && y > 2) {
            // caves
            if (y <= cmax) {
              const nearSurf = y > h - 4;
              const thr = nearSurf ? 0.06 : 0.085;
              const n1 = this.pCave1.noise3(wx * 0.035, y * 0.06, wz * 0.035);
              let carve = false;
              if (Math.abs(n1) < thr) {
                const n2 = this.pCave2.noise3(wx * 0.035 + 50, y * 0.06, wz * 0.035 + 50);
                if (Math.abs(n2) < thr) carve = true;
              }
              if (!carve && y > 8 && y < h - 8) {
                if (this.pCave3.noise3(wx * 0.022, y * 0.045, wz * 0.022) > 0.5) carve = true;
              }
              if (carve) {
                if (y <= 6) {
                  d[idx] = B.LAVA;
                  if (y + 1 < WH && d[idx + CS * CS] === 0) chunk.lightSrc.add(idx);
                } else d[idx] = 0;
                continue;
              }
            }
            // ores
            if (depth > 1) {
              const o = this.pOre.noise3(wx * 0.45, y * 0.45, wz * 0.45);
              if (o > 0.5) {
                const r = hash3(wx >> 2, y >> 2, wz >> 2, seed + 11);
                if (y < 12 && r < 0.14) id = B.DIAMOND_ORE;
                else if (y < 20 && r < 0.3) id = B.GOLD_ORE;
                else if (y < 42 && r < 0.6) id = B.IRON_ORE;
                else if (r < 0.9) id = B.COAL_ORE;
              }
            }
          }
          d[idx] = id;
        }
        for (let y = h + 1; y <= SEA; y++) d[(y * CS + lz) * CS + lx] = B.WATER;
        // plants
        if (h > SEA && (biome === 0 || biome === 3) && d[(h * CS + lz) * CS + lx] === B.GRASS) {
          const r = hash2(wx, wz, seed + 21);
          const idx = ((h + 1) * CS + lz) * CS + lx;
          if (r < 0.12) d[idx] = B.TALLGRASS;
          else if (r < 0.132) d[idx] = B.ROSE;
          else if (r < 0.15) d[idx] = B.DANDELION;
        }
      }
    // trees
    for (let tz = 2; tz < M - 2; tz++)
      for (let tx = 2; tx < M - 2; tx++) {
        const mi = tz * M + tx;
        const h = hm[mi],
          biome = bm[mi];
        if (h <= SEA + 1 || h >= 44 || biome === 1) continue;
        const wx = x0 - 4 + tx,
          wz = z0 - 4 + tz;
        const prob = biome === 3 ? 0.03 : biome === 2 ? 0.004 : 0.006;
        if (hash2(wx, wz, seed + 33) >= prob) continue;
        const th = 4 + Math.floor(hash2(wx, wz, seed + 34) * 3);
        const lx = wx - x0,
          lz = wz - z0;
        const top = h + th;
        for (let ly = top - 2; ly <= top + 1; ly++) {
          const rad = ly >= top ? 1 : 2;
          for (let dz = -rad; dz <= rad; dz++)
            for (let dx = -rad; dx <= rad; dx++) {
              const ax = lx + dx,
                az = lz + dz;
              if (ax < 0 || ax >= CS || az < 0 || az >= CS || ly >= WH) continue;
              if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2 && hash3(wx + dx, ly, wz + dz, seed) < 0.55) continue;
              if (rad === 1 && ly === top + 1 && Math.abs(dx) + Math.abs(dz) > 1) continue;
              const idx = (ly * CS + az) * CS + ax;
              if (d[idx] === 0 || CROSS[d[idx]]) d[idx] = B.LEAVES;
            }
        }
        if (lx >= 0 && lx < CS && lz >= 0 && lz < CS) for (let y = h + 1; y <= top; y++) d[(y * CS + lz) * CS + lx] = B.LOG;
      }
    // edits
    const ed = this.edits.get(cx + "," + cz);
    if (ed) ed.forEach((id, idx) => (d[idx] = id));
    // heights, lights
    chunk.lightSrc.clear();
    let maxY = 0;
    for (let lz = 0; lz < CS; lz++)
      for (let lx = 0; lx < CS; lx++) {
        let top = -1,
          found = false;
        for (let y = WH - 1; y >= 0; y--) {
          const id = d[(y * CS + lz) * CS + lx];
          if (id !== 0 && y > maxY) maxY = y;
          if (!found && blocksSky(id)) {
            top = y;
            found = true;
          }
          if (found && y < top - 0) {
            // keep scanning only for light sources below? handled in second pass
            break;
          }
        }
        chunk.heights[lz * CS + lx] = top;
      }
    for (let y = 0; y <= maxY; y++)
      for (let i = 0; i < CS * CS; i++) {
        const idx = y * CS * CS + i;
        const id = d[idx];
        if (LIGHT[id] > 0) {
          if (id === B.LAVA && !(y + 1 < WH && d[idx + CS * CS] === 0)) continue;
          chunk.lightSrc.add(idx);
        }
      }
    chunk.maxY = Math.min(WH - 1, maxY);
    this.chunks.set(ckey(cx, cz), chunk);
    this.lastKey = 0x7fffffff;
    return chunk;
  }

  /* ---------------- lighting ---------------- */
  private computeLight(chunk: Chunk, nb: (Chunk | undefined)[]) {
    const L = this.lightBuf;
    L.fill(0);
    const queue: number[] = [];
    for (let dz = 0; dz < 3; dz++)
      for (let dx = 0; dx < 3; dx++) {
        const c = nb[dz * 3 + dx];
        if (!c) continue;
        c.lightSrc.forEach((idx) => {
          const x = idx & 15,
            z = (idx >> 4) & 15,
            y = idx >> 8;
          const lv = LIGHT[c.data[idx]];
          const bi = (y * LW + dz * 16 + z) * LW + dx * 16 + x;
          if (lv > L[bi]) {
            L[bi] = lv;
            queue.push(bi);
          }
        });
      }
    let head = 0;
    const dirs = [1, -1, LW, -LW, LW * LW, -LW * LW];
    while (head < queue.length) {
      const bi = queue[head++];
      const lv = L[bi];
      if (lv <= 1) continue;
      const x = bi % LW,
        z = Math.floor(bi / LW) % LW,
        y = Math.floor(bi / (LW * LW));
      for (let k = 0; k < 6; k++) {
        if (k === 0 && x === LW - 1) continue;
        if (k === 1 && x === 0) continue;
        if (k === 2 && z === LW - 1) continue;
        if (k === 3 && z === 0) continue;
        if (k === 4 && y === WH - 1) continue;
        if (k === 5 && y === 0) continue;
        const ni = bi + dirs[k];
        if (L[ni] >= lv - 1) continue;
        const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x;
        const nz = k === 2 ? z + 1 : k === 3 ? z - 1 : z;
        const ny = k === 4 ? y + 1 : k === 5 ? y - 1 : y;
        const c = nb[(nz >> 4) * 3 + (nx >> 4)];
        if (!c) continue;
        if (OPAQUE[c.data[(ny * CS + (nz & 15)) * CS + (nx & 15)]]) continue;
        L[ni] = lv - 1;
        queue.push(ni);
      }
    }
    void chunk;
  }

  /* ---------------- meshing ---------------- */
  buildMesh(chunk: Chunk) {
    const { cx, cz } = chunk;
    const nb: (Chunk | undefined)[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) nb.push(this.chunks.get(ckey(cx + dx, cz + dz)));
    this.computeLight(chunk, nb);
    const L = this.lightBuf;

    const get = (x: number, y: number, z: number) => {
      if (y < 0) return B.BEDROCK;
      if (y >= WH) return 0;
      const c = nb[(z < 0 ? 0 : z > 15 ? 2 : 1) * 3 + (x < 0 ? 0 : x > 15 ? 2 : 1)];
      if (!c) return B.STONE;
      return c.data[(y * CS + (z & 15)) * CS + (x & 15)];
    };
    const sky = (x: number, y: number, z: number) => {
      if (y >= WH) return 1;
      if (y < 0) return 0;
      const c = nb[(z < 0 ? 0 : z > 15 ? 2 : 1) * 3 + (x < 0 ? 0 : x > 15 ? 2 : 1)];
      if (!c) return 1;
      return y > c.heights[(z & 15) * CS + (x & 15)] ? 1 : 0;
    };
    const blk = (x: number, y: number, z: number) => {
      if (y < 0 || y >= WH) return 0;
      return L[(y * LW + z + 16) * LW + x + 16] / 15;
    };

    const bo = new Buf(),
      bw = new Buf();
    const po = new Uint8Array(9);
    const ps = new Float32Array(9);
    const pb = new Float32Array(9);
    const cp = [0, 0, 0];
    const data = chunk.data;
    const quadV = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const quadUV = [0, 0, 0, 0, 0, 0, 0, 0];
    const quadAux = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

    const emit = (buf: Buf, flip: boolean) => {
      for (let k = 0; k < 4; k++) {
        buf.pos.push(quadV[k][0], quadV[k][1], quadV[k][2]);
        buf.uv.push(quadUV[k * 2], quadUV[k * 2 + 1]);
        buf.aux.push(quadAux[k * 3], quadAux[k * 3 + 1], quadAux[k * 3 + 2]);
      }
      const n = buf.n;
      if (!flip) buf.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
      else buf.idx.push(n + 1, n + 2, n + 3, n + 1, n + 3, n);
      buf.n += 4;
    };

    for (let y = 0; y <= chunk.maxY; y++)
      for (let z = 0; z < CS; z++)
        for (let x = 0; x < CS; x++) {
          const id = data[(y * CS + z) * CS + x];
          if (id === 0) continue;
          const def = DEFS[id];
          if (def.cross) {
            const s = sky(x, y, z),
              b = blk(x, y, z);
            const [u0, v0, u1, v1] = tileUV(def.side);
            for (let pl = 0; pl < 2; pl++) {
              const A = pl === 0 ? [x, z, x + 1, z + 1] : [x + 1, z, x, z + 1];
              for (let side = 0; side < 2; side++) {
                const order = side === 0 ? [0, 1, 2, 3] : [3, 2, 1, 0];
                const base = [
                  [A[0], y, A[1], u0, v0],
                  [A[2], y, A[3], u1, v0],
                  [A[2], y + 1, A[3], u1, v1],
                  [A[0], y + 1, A[1], u0, v1],
                ];
                for (let k = 0; k < 4; k++) {
                  const q = base[order[k]];
                  quadV[k][0] = q[0];
                  quadV[k][1] = q[1];
                  quadV[k][2] = q[2];
                  quadUV[k * 2] = q[3];
                  quadUV[k * 2 + 1] = q[4];
                  quadAux[k * 3] = 0.95;
                  quadAux[k * 3 + 1] = s;
                  quadAux[k * 3 + 2] = b;
                }
                emit(bo, false);
              }
            }
            continue;
          }
          const isWater = id === B.WATER;
          const waterTop = isWater && get(x, y + 1, z) !== B.WATER;
          for (let f = 0; f < 6; f++) {
            const a = f >> 1,
              s = f & 1 ? -1 : 1;
            const n3 = [0, 0, 0];
            n3[a] = s;
            const nid = get(x + n3[0], y + n3[1], z + n3[2]);
            let vis: boolean;
            if (def.liquid) vis = nid === 0 || CROSS[nid] === 1 || (TRANSP[nid] === 1 && !LIQUID[nid]);
            else vis = !OPAQUE[nid] && !(nid === id && def.transp);
            if (!vis) continue;
            const b = AX[a][1],
              c = AX[a][2];
            // patch
            for (let db = -1; db <= 1; db++)
              for (let dc = -1; dc <= 1; dc++) {
                cp[0] = x + n3[0];
                cp[1] = y + n3[1];
                cp[2] = z + n3[2];
                cp[b] += db;
                cp[c] += dc;
                const g = get(cp[0], cp[1], cp[2]);
                const pi = (db + 1) * 3 + dc + 1;
                po[pi] = OPAQUE[g];
                ps[pi] = sky(cp[0], cp[1], cp[2]);
                pb[pi] = blk(cp[0], cp[1], cp[2]);
              }
            const tile = a === 1 ? (s > 0 ? def.top : def.bottom) : def.side;
            const [u0, v0, u1, v1] = tileUV(tile);
            const shade = FACE_SHADE[f];
            const order = s > 0 ? [0, 1, 2, 3] : [3, 2, 1, 0];
            const aos = [0, 0, 0, 0];
            for (let k = 0; k < 4; k++) {
              const i = CORN[order[k]][0],
                j = CORN[order[k]][1];
              const db = i ? 1 : -1,
                dc = j ? 1 : -1;
              const s1 = (db + 1) * 3 + 1,
                s2 = 3 + dc + 1,
                cc = (db + 1) * 3 + dc + 1;
              const o1 = po[s1],
                o2 = po[s2],
                oc = po[cc];
              const ao = o1 && o2 ? 0 : 3 - (o1 + o2 + oc);
              aos[k] = ao;
              let cnt = 1,
                sk = ps[4],
                bl = pb[4];
              if (!o1) {
                cnt++;
                sk += ps[s1];
                bl += pb[s1];
              }
              if (!o2) {
                cnt++;
                sk += ps[s2];
                bl += pb[s2];
              }
              if (!oc && !(o1 && o2)) {
                cnt++;
                sk += ps[cc];
                bl += pb[cc];
              }
              const p = [x, y, z];
              p[a] += s > 0 ? 1 : 0;
              p[b] += i;
              p[c] += j;
              if (waterTop && p[1] === y + 1) p[1] -= 0.12;
              quadV[k][0] = p[0];
              quadV[k][1] = p[1];
              quadV[k][2] = p[2];
              let u: number, v: number;
              if (a === 2) {
                u = i;
                v = j;
              } else {
                u = j;
                v = i;
              }
              quadUV[k * 2] = u0 + (u1 - u0) * u;
              quadUV[k * 2 + 1] = v0 + (v1 - v0) * v;
              quadAux[k * 3] = shade * AO_CURVE[ao];
              quadAux[k * 3 + 1] = sk / cnt;
              quadAux[k * 3 + 2] = bl / cnt;
            }
            emit(isWater ? bw : bo, aos[0] + aos[2] < aos[1] + aos[3]);
          }
        }

    for (const m of chunk.meshes) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    chunk.meshes = [];
    const mk = (buf: Buf, mat: THREE.Material, order: number) => {
      if (!buf.idx.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(buf.pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(buf.uv, 2));
      g.setAttribute("aux", new THREE.Float32BufferAttribute(buf.aux, 3));
      g.setIndex(buf.idx);
      g.computeBoundingSphere();
      g.computeBoundingBox();
      const m = new THREE.Mesh(g, mat);
      m.position.set(cx * CS, 0, cz * CS);
      m.renderOrder = order;
      this.scene.add(m);
      chunk.meshes.push(m);
    };
    mk(bo, this.matOpaque, 0);
    mk(bw, this.matWater, 2);
    chunk.meshed = true;
    chunk.dirty = false;
    this.dirty.delete(chunk);
  }

  processDirty(max: number) {
    let n = 0;
    for (const c of this.dirty) {
      if (n >= max) break;
      this.buildMesh(c);
      n++;
    }
  }

  /* ---------------- streaming ---------------- */
  private buildRings(R: number) {
    this.rings = [];
    for (let dz = -R - 1; dz <= R + 1; dz++)
      for (let dx = -R - 1; dx <= R + 1; dx++) {
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d <= R + 1.2) this.rings.push({ dx, dz, d });
      }
    this.rings.sort((a, b) => a.d - b.d);
    this.ringR = R;
  }

  /** returns number of chunks still needing work inside radius */
  update(px: number, pz: number, R: number, budgetMs: number): number {
    if (R !== this.ringR) this.buildRings(R);
    const pcx = Math.floor(px / CS),
      pcz = Math.floor(pz / CS);
    const t0 = performance.now();
    let pending = 0;
    // urgent dirty first
    for (const c of this.dirty) {
      if (c.meshed) {
        this.buildMesh(c);
        if (performance.now() - t0 > budgetMs) break;
      }
    }
    for (const r of this.rings) {
      const cx = pcx + r.dx,
        cz = pcz + r.dz;
      let c = this.chunks.get(ckey(cx, cz));
      if (!c) {
        pending++;
        if (performance.now() - t0 < budgetMs) c = this.generate(cx, cz);
        else continue;
      }
      if (r.d <= R && !c.meshed) {
        pending++;
        if (performance.now() - t0 >= budgetMs) continue;
        let ok = true;
        for (let dz = -1; dz <= 1 && ok; dz++) for (let dx = -1; dx <= 1; dx++) if (!this.chunks.has(ckey(cx + dx, cz + dz))) ok = false;
        if (ok) this.buildMesh(c);
      }
    }
    if (++this.frame % 40 === 0) {
      for (const [k, c] of this.chunks) {
        if (Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)) > R + 3) {
          for (const m of c.meshes) {
            this.scene.remove(m);
            m.geometry.dispose();
          }
          this.dirty.delete(c);
          this.chunks.delete(k);
          this.lastKey = 0x7fffffff;
        }
      }
    }
    return pending;
  }

  /* ---------------- raycast ---------------- */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxD: number): Hit | null {
    let x = Math.floor(ox),
      y = Math.floor(oy),
      z = Math.floor(oz);
    const sx = dx > 0 ? 1 : -1,
      sy = dy > 0 ? 1 : -1,
      sz = dz > 0 ? 1 : -1;
    const tdx = dx === 0 ? Infinity : Math.abs(1 / dx),
      tdy = dy === 0 ? Infinity : Math.abs(1 / dy),
      tdz = dz === 0 ? Infinity : Math.abs(1 / dz);
    let tmx = dx === 0 ? Infinity : (dx > 0 ? x + 1 - ox : ox - x) * tdx;
    let tmy = dy === 0 ? Infinity : (dy > 0 ? y + 1 - oy : oy - y) * tdy;
    let tmz = dz === 0 ? Infinity : (dz > 0 ? z + 1 - oz : oz - z) * tdz;
    let nx = 0,
      ny = 0,
      nz = 0,
      t = 0;
    for (let i = 0; i < 200; i++) {
      const id = this.getBlock(x, y, z);
      if (id !== 0 && !LIQUID[id]) return { x, y, z, id, nx, ny, nz, dist: t };
      if (tmx < tmy && tmx < tmz) {
        t = tmx;
        if (t > maxD) return null;
        x += sx;
        tmx += tdx;
        nx = -sx;
        ny = 0;
        nz = 0;
      } else if (tmy < tmz) {
        t = tmy;
        if (t > maxD) return null;
        y += sy;
        tmy += tdy;
        nx = 0;
        ny = -sy;
        nz = 0;
      } else {
        t = tmz;
        if (t > maxD) return null;
        z += sz;
        tmz += tdz;
        nx = 0;
        ny = 0;
        nz = -sz;
      }
    }
    return null;
  }

  /* ---------------- persistence ---------------- */
  serializeEdits(): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    this.edits.forEach((m, k) => {
      const arr: number[] = [];
      m.forEach((id, idx) => arr.push(idx, id));
      out[k] = arr;
    });
    return out;
  }
  loadEdits(o: Record<string, number[]>) {
    for (const k in o) {
      const m = new Map<number, number>();
      const a = o[k];
      for (let i = 0; i < a.length; i += 2) m.set(a[i], a[i + 1]);
      this.edits.set(k, m);
    }
  }

  dispose() {
    for (const c of this.chunks.values()) for (const m of c.meshes) m.geometry.dispose();
    this.chunks.clear();
  }
}
