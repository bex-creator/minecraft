import { mulberry32 } from "./noise";

export const B = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  COBBLE: 4,
  SAND: 5,
  GRAVEL: 6,
  LOG: 7,
  PLANKS: 8,
  LEAVES: 9,
  GLASS: 10,
  BRICK: 11,
  COAL_ORE: 12,
  IRON_ORE: 13,
  GOLD_ORE: 14,
  DIAMOND_ORE: 15,
  BEDROCK: 16,
  SNOW: 17,
  WATER: 18,
  LAVA: 19,
  SANDSTONE: 20,
  CRAFTING: 21,
  FURNACE: 22,
  LAMP: 23,
  IRON_BLOCK: 24,
  GOLD_BLOCK: 25,
  DIAMOND_BLOCK: 26,
  TALLGRASS: 27,
  ROSE: 28,
  DANDELION: 29,
  TORCH: 30,
  WOOL: 31,
} as const;

export const I = {
  STICK: 100,
  COAL: 101,
  IRON_INGOT: 102,
  GOLD_INGOT: 103,
  DIAMOND: 104,
  APPLE: 105,
  RAW_MEAT: 106,
  COOKED_MEAT: 107,
  ROTTEN: 108,
} as const;

export const toolId = (kind: number, tier: number) => 110 + kind * 4 + tier;

/* ------------------------------------------------------------------ */
/* Texture atlas                                                       */
/* ------------------------------------------------------------------ */
export const AT_COLS = 16;
export const AT_ROWS = 8;
export const TS = 16;

type RGB = [number, number, number];
type RGBA = [number, number, number, number];
type PF = (x: number, y: number, r: () => number) => RGBA;

const noisy =
  (c: RGB, v: number): PF =>
  (_x, _y, r) => {
    const k = 1 + (r() - 0.5) * v;
    return [c[0] * k, c[1] * k, c[2] * k, 255];
  };

const STONE_PF = noisy([125, 125, 125], 0.24);
const GREEN: RGB = [92, 150, 58];
const DIRT: RGB = [134, 96, 67];
const JAG = [0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0];

function oreTile(color: RGB): PF {
  const r0 = mulberry32(color[0] * 7 + color[1] * 3 + color[2]);
  const spots = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const cx = 1 + Math.floor(r0() * 13),
      cy = 1 + Math.floor(r0() * 13);
    spots.add(cx + "," + cy);
    spots.add(cx + 1 + "," + cy);
    if (r0() < 0.7) spots.add(cx + "," + (cy + 1));
    if (r0() < 0.4) spots.add(cx + 1 + "," + (cy + 1));
  }
  return (x, y, r) => {
    if (spots.has(x + "," + y)) {
      const k = 0.85 + r() * 0.3;
      return [color[0] * k, color[1] * k, color[2] * k, 255];
    }
    return STONE_PF(x, y, r);
  };
}

function bevel(c: RGB, edge = 1): PF {
  return (x, y, r) => {
    const k = 1 + (r() - 0.5) * 0.06;
    let m = 1;
    const e = Math.min(x, y, 15 - x, 15 - y);
    if (e < edge) m = x + y < 15 ? 1.15 : 0.8;
    if (e >= edge && e < edge + 1 && x + y > 15) m = 0.93;
    return [c[0] * k * m, c[1] * k * m, c[2] * k * m, 255];
  };
}

const planksPF: PF = (x, y, r) => {
  const k = 1 + (r() - 0.5) * 0.12;
  let m = 1;
  if (y % 4 === 3) m = 0.78;
  const row = Math.floor(y / 4);
  if ((x + row * 5) % 12 === 0 && y % 4 !== 3) m = 0.88;
  return [160 * k * m, 126 * k * m, 76 * k * m, 255];
};

const plant =
  (cols: number[], heights: number[], c1: RGB, c2: RGB): PF =>
  (x, y, r) => {
    const i = cols.indexOf(x);
    if (i < 0) return [0, 0, 0, 0];
    if (y >= 16 - heights[i]) {
      const c = r() < 0.5 ? c1 : c2;
      return [c[0], c[1], c[2], 255];
    }
    return [0, 0, 0, 0];
  };

const flower =
  (petal: RGB): PF =>
  (x, y) => {
    if ((x === 7 || x === 8) && y >= 8) return [60, 130, 45, 255];
    if (x === 9 && (y === 11 || y === 12)) return [70, 150, 50, 255];
    if (x >= 5 && x <= 10 && y >= 3 && y <= 7) {
      if ((x === 7 || x === 8) && (y === 5 || y === 4)) return [250, 210, 60, 255];
      if ((x === 5 || x === 10) && (y === 3 || y === 7)) return [0, 0, 0, 0];
      return [petal[0], petal[1], petal[2], 255];
    }
    return [0, 0, 0, 0];
  };

const TILE_LIST: [string, PF][] = [
  ["grass_top", noisy(GREEN, 0.28)],
  ["dirt", noisy(DIRT, 0.3)],
  [
    "grass_side",
    (x, y, r) => (y < 3 + JAG[x] ? noisy(GREEN, 0.28)(x, y, r) : noisy(DIRT, 0.3)(x, y, r)),
  ],
  ["stone", STONE_PF],
  [
    "cobble",
    (x, y, r) => {
      const row = Math.floor(y / 5);
      const xo = (x + (row % 2) * 3) % 8;
      if (y % 5 === 4 || xo === 7) return [70, 70, 70, 255];
      const bi = row * 7 + Math.floor((x + (row % 2) * 3) / 8);
      const k = 0.8 + ((bi * 37) % 10) / 25;
      const n = 1 + (r() - 0.5) * 0.12;
      return [128 * k * n, 128 * k * n, 128 * k * n, 255];
    },
  ],
  ["sand", noisy([219, 207, 142], 0.12)],
  ["gravel", noisy([136, 130, 128], 0.45)],
  [
    "log_side",
    (x, _y, r) => {
      const k = [1, 0.85, 1.05, 0.8, 0.95, 1, 0.82, 1][x % 8] * (1 + (r() - 0.5) * 0.1);
      return [102 * k, 80 * k, 50 * k, 255];
    },
  ],
  [
    "log_top",
    (x, y, r) => {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      const k = 1 + (r() - 0.5) * 0.1;
      if (d > 6.9) return [102 * k, 80 * k, 50 * k, 255];
      const ring = Math.floor(d) % 2;
      return ring ? [150 * k, 116 * k, 66 * k, 255] : [178 * k, 142 * k, 88 * k, 255];
    },
  ],
  ["planks", planksPF],
  ["leaves", (_x, _y, r) => (r() < 0.14 ? [0, 0, 0, 0] : noisy([56, 122, 40], 0.5)(0, 0, r))],
  [
    "glass",
    (x, y) => {
      const e = Math.min(x, y, 15 - x, 15 - y);
      if (e === 0) return [200, 230, 240, 230];
      if ((x === 3 && y === 3) || (x === 4 && y === 4) || (x === 3 && y === 4) || (x === 10 && y === 11) || (x === 11 && y === 12))
        return [255, 255, 255, 200];
      return [0, 0, 0, 0];
    },
  ],
  [
    "brick",
    (x, y, r) => {
      const row = Math.floor(y / 4);
      const xo = (x + (row % 2) * 4) % 8;
      if (y % 4 === 3 || xo === 7) return [190, 184, 172, 255];
      const k = 1 + (r() - 0.5) * 0.2;
      return [152 * k, 72 * k, 56 * k, 255];
    },
  ],
  ["coal_ore", oreTile([30, 30, 32])],
  ["iron_ore", oreTile([214, 170, 135])],
  ["gold_ore", oreTile([250, 220, 60])],
  ["diamond_ore", oreTile([80, 235, 230])],
  ["bedrock", noisy([62, 62, 66], 0.9)],
  ["snow", noisy([245, 248, 252], 0.06)],
  [
    "snow_side",
    (x, y, r) => (y < 4 + (JAG[x] ? 0 : 1) ? noisy([245, 248, 252], 0.06)(x, y, r) : noisy(DIRT, 0.3)(x, y, r)),
  ],
  [
    "water",
    (x, y, r) => {
      const k = 1 + (r() - 0.5) * 0.1 + (((x * 3 + y * 5) % 7) / 7 - 0.5) * 0.08;
      return [48 * k, 100 * k, 210 * k, 255];
    },
  ],
  [
    "lava",
    (x, y, r) => {
      const v = Math.sin(x * 0.9 + Math.cos(y * 0.7) * 2) + Math.cos(y * 0.8 + Math.sin(x * 0.5) * 2);
      if (v > 1.1) return [255, 210 + r() * 30, 70, 255];
      if (v < -0.9) return [190, 60, 10, 255];
      return [235, 105 + r() * 25, 20, 255];
    },
  ],
  [
    "sandstone_side",
    (_x, y, r) => {
      const k = 1 + (r() - 0.5) * 0.08;
      if (y === 4 || y === 11) return [190 * k, 175 * k, 115 * k, 255];
      return [216 * k, 202 * k, 142 * k, 255];
    },
  ],
  ["sandstone_top", noisy([218, 205, 145], 0.05)],
  [
    "crafting_top",
    (x, y, r) => {
      if (x === 0 || y === 0 || x === 15 || y === 15) return [100, 70, 35, 255];
      if (x % 5 === 0 || y % 5 === 0) return [86, 58, 30, 255];
      return planksPF(x, y, r);
    },
  ],
  [
    "crafting_side",
    (x, y, r) => {
      if (y < 2) return [90, 62, 32, 255];
      if (y >= 5 && y <= 10 && x >= 2 && x <= 6) return [60, 60, 70, 255];
      if (y >= 4 && y <= 9 && x >= 9 && x <= 12) return [150, 90, 50, 255];
      return planksPF(x, y, r);
    },
  ],
  [
    "furnace_front",
    (x, y, r) => {
      if (x >= 4 && x <= 11 && y >= 6 && y <= 12) {
        if (y >= 10) return [255, 150 + r() * 60, 30, 255];
        return [28, 26, 26, 255];
      }
      if (x >= 3 && x <= 12 && y >= 2 && y <= 4) return [40, 40, 44, 255];
      return noisy([118, 118, 120], 0.25)(x, y, r);
    },
  ],
  ["furnace_top", noisy([96, 96, 100], 0.2)],
  [
    "lamp",
    (x, y, r) => {
      const e = Math.min(x, y, 15 - x, 15 - y);
      if (e === 0) return [140, 100, 50, 255];
      if (e === 1 || x === 7 || x === 8 || y === 7 || y === 8) return [235, 190, 100, 255];
      return [255, 240 - r() * 20, 170, 255];
    },
  ],
  ["iron_block", bevel([222, 222, 228])],
  ["gold_block", bevel([250, 214, 62])],
  ["diamond_block", bevel([98, 232, 226])],
  [
    "tallgrass",
    plant([1, 3, 4, 6, 8, 9, 11, 13, 14], [8, 12, 6, 13, 9, 7, 12, 10, 6], [86, 148, 52], [64, 118, 40]),
  ],
  ["rose", flower([205, 40, 50])],
  ["dandelion", flower([245, 215, 50])],
  [
    "torch",
    (x, y, r) => {
      if ((x === 7 || x === 8) && y >= 6) return [120, 84, 44, 255];
      if ((x === 7 || x === 8) && y >= 3 && y < 6) return y === 3 ? [255, 230, 90, 255] : [255, 150 + r() * 50, 30, 255];
      if ((x === 6 || x === 9) && y >= 4 && y <= 5) return [255, 130, 20, 255];
      return [0, 0, 0, 0];
    },
  ],
  [
    "wool",
    (x, y, r) => {
      const k = 1 + (r() - 0.5) * 0.1 - (((x + y) % 4 === 0) ? 0.05 : 0);
      return [236 * k, 236 * k, 232 * k, 255];
    },
  ],
];

export const TILES: Record<string, number> = {};
TILE_LIST.forEach(([n], i) => (TILES[n] = i));
export const tileAvg: RGB[] = [];

let atlasCanvas: HTMLCanvasElement | null = null;
export function getAtlas(): HTMLCanvasElement {
  if (atlasCanvas) return atlasCanvas;
  const c = document.createElement("canvas");
  c.width = AT_COLS * TS;
  c.height = AT_ROWS * TS;
  const ctx = c.getContext("2d")!;
  TILE_LIST.forEach(([, fn], i) => {
    const r = mulberry32(i * 977 + 13);
    const img = ctx.createImageData(TS, TS);
    let sr = 0,
      sg = 0,
      sb = 0,
      n = 0;
    for (let y = 0; y < TS; y++)
      for (let x = 0; x < TS; x++) {
        const p = fn(x, y, r);
        const o = (y * TS + x) * 4;
        img.data[o] = p[0];
        img.data[o + 1] = p[1];
        img.data[o + 2] = p[2];
        img.data[o + 3] = p[3];
        if (p[3] > 0) {
          sr += p[0];
          sg += p[1];
          sb += p[2];
          n++;
        }
      }
    tileAvg[i] = [sr / Math.max(1, n), sg / Math.max(1, n), sb / Math.max(1, n)];
    ctx.putImageData(img, (i % AT_COLS) * TS, Math.floor(i / AT_COLS) * TS);
  });
  atlasCanvas = c;
  return c;
}

export function tileUV(tile: number): [number, number, number, number] {
  const col = tile % AT_COLS,
    row = Math.floor(tile / AT_COLS);
  const e = 0.0003;
  return [col / AT_COLS + e, 1 - (row + 1) / AT_ROWS + e, (col + 1) / AT_COLS - e, 1 - row / AT_ROWS - e];
}

/* ------------------------------------------------------------------ */
/* Block definitions                                                   */
/* ------------------------------------------------------------------ */
export interface BlockDef {
  name: string;
  top: number;
  bottom: number;
  side: number;
  solid: boolean;
  transp: boolean;
  liquid: boolean;
  cross: boolean;
  hardness: number;
  tool: "" | "pick" | "axe" | "shovel";
  tier: number;
  light: number;
  sound: "stone" | "wood" | "dirt" | "sand" | "glass" | "cloth" | "none";
}

export const DEFS: BlockDef[] = [];
function def(id: number, name: string, tiles: string | [string, string, string], o: Partial<BlockDef> = {}) {
  const [t, b, s] = typeof tiles === "string" ? [tiles, tiles, tiles] : tiles;
  DEFS[id] = {
    name,
    top: TILES[t],
    bottom: TILES[b],
    side: TILES[s],
    solid: true,
    transp: false,
    liquid: false,
    cross: false,
    hardness: 1,
    tool: "",
    tier: 0,
    light: 0,
    sound: "stone",
    ...o,
  };
}
DEFS[0] = {
  name: "Air",
  top: 0,
  bottom: 0,
  side: 0,
  solid: false,
  transp: true,
  liquid: false,
  cross: false,
  hardness: 0,
  tool: "",
  tier: 0,
  light: 0,
  sound: "none",
};
def(B.GRASS, "Grass Block", ["grass_top", "dirt", "grass_side"], { hardness: 0.6, tool: "shovel", sound: "dirt" });
def(B.DIRT, "Dirt", "dirt", { hardness: 0.5, tool: "shovel", sound: "dirt" });
def(B.STONE, "Stone", "stone", { hardness: 1.5, tool: "pick", tier: 1 });
def(B.COBBLE, "Cobblestone", "cobble", { hardness: 2, tool: "pick", tier: 1 });
def(B.SAND, "Sand", "sand", { hardness: 0.5, tool: "shovel", sound: "sand" });
def(B.GRAVEL, "Gravel", "gravel", { hardness: 0.6, tool: "shovel", sound: "sand" });
def(B.LOG, "Log", ["log_top", "log_top", "log_side"], { hardness: 2, tool: "axe", sound: "wood" });
def(B.PLANKS, "Planks", "planks", { hardness: 2, tool: "axe", sound: "wood" });
def(B.LEAVES, "Leaves", "leaves", { hardness: 0.2, transp: true, sound: "dirt" });
def(B.GLASS, "Glass", "glass", { hardness: 0.3, transp: true, sound: "glass" });
def(B.BRICK, "Bricks", "brick", { hardness: 2, tool: "pick", tier: 1 });
def(B.COAL_ORE, "Coal Ore", "coal_ore", { hardness: 3, tool: "pick", tier: 1 });
def(B.IRON_ORE, "Iron Ore", "iron_ore", { hardness: 3, tool: "pick", tier: 2 });
def(B.GOLD_ORE, "Gold Ore", "gold_ore", { hardness: 3, tool: "pick", tier: 3 });
def(B.DIAMOND_ORE, "Diamond Ore", "diamond_ore", { hardness: 3, tool: "pick", tier: 3 });
def(B.BEDROCK, "Bedrock", "bedrock", { hardness: -1 });
def(B.SNOW, "Snow Block", ["snow", "dirt", "snow_side"], { hardness: 0.2, tool: "shovel", sound: "cloth" });
def(B.WATER, "Water", "water", { solid: false, transp: true, liquid: true, hardness: -1, sound: "none" });
def(B.LAVA, "Lava", "lava", { solid: false, liquid: true, hardness: -1, light: 13, sound: "none" });
def(B.SANDSTONE, "Sandstone", ["sandstone_top", "sandstone_top", "sandstone_side"], { hardness: 0.8, tool: "pick", tier: 1 });
def(B.CRAFTING, "Crafting Table", ["crafting_top", "planks", "crafting_side"], { hardness: 2.5, tool: "axe", sound: "wood" });
def(B.FURNACE, "Furnace", ["furnace_top", "furnace_top", "furnace_front"], { hardness: 3.5, tool: "pick", tier: 1 });
def(B.LAMP, "Lamp", "lamp", { hardness: 0.3, light: 14, sound: "glass" });
def(B.IRON_BLOCK, "Iron Block", "iron_block", { hardness: 5, tool: "pick", tier: 2 });
def(B.GOLD_BLOCK, "Gold Block", "gold_block", { hardness: 3, tool: "pick", tier: 3 });
def(B.DIAMOND_BLOCK, "Diamond Block", "diamond_block", { hardness: 5, tool: "pick", tier: 3 });
def(B.TALLGRASS, "Tall Grass", "tallgrass", { solid: false, transp: true, cross: true, hardness: 0, sound: "dirt" });
def(B.ROSE, "Rose", "rose", { solid: false, transp: true, cross: true, hardness: 0, sound: "dirt" });
def(B.DANDELION, "Dandelion", "dandelion", { solid: false, transp: true, cross: true, hardness: 0, sound: "dirt" });
def(B.TORCH, "Torch", "torch", { solid: false, transp: true, cross: true, hardness: 0, light: 13, sound: "wood" });
def(B.WOOL, "Wool", "wool", { hardness: 0.8, sound: "cloth" });

export const NBLOCKS = 32;
export const SOLID = new Uint8Array(256);
export const OPAQUE = new Uint8Array(256);
export const TRANSP = new Uint8Array(256);
export const LIQUID = new Uint8Array(256);
export const CROSS = new Uint8Array(256);
export const LIGHT = new Uint8Array(256);
for (let i = 0; i < NBLOCKS; i++) {
  const d = DEFS[i];
  SOLID[i] = d.solid ? 1 : 0;
  OPAQUE[i] = d.solid && !d.transp ? 1 : 0;
  TRANSP[i] = d.transp ? 1 : 0;
  LIQUID[i] = d.liquid ? 1 : 0;
  CROSS[i] = d.cross ? 1 : 0;
  LIGHT[i] = d.light;
}
export const blocksSky = (id: number) => id !== 0 && !CROSS[id] && !LIQUID[id] && id !== B.GLASS && id !== B.LEAVES;

/* ------------------------------------------------------------------ */
/* Items                                                               */
/* ------------------------------------------------------------------ */
export interface ItemDef {
  id: number;
  name: string;
  stack: number;
  block: number;
  tool: "" | "pick" | "axe" | "shovel" | "sword";
  tier: number; // 1..4
  food: number;
  dur: number;
  dmg: number;
}
const ITEMS: Record<number, ItemDef> = {};
const base = (id: number, name: string, o: Partial<ItemDef> = {}) => {
  ITEMS[id] = { id, name, stack: 64, block: 0, tool: "", tier: 0, food: 0, dur: 0, dmg: 1, ...o };
};
base(I.STICK, "Stick");
base(I.COAL, "Coal");
base(I.IRON_INGOT, "Iron Ingot");
base(I.GOLD_INGOT, "Gold Ingot");
base(I.DIAMOND, "Diamond");
base(I.APPLE, "Apple", { food: 4 });
base(I.RAW_MEAT, "Raw Meat", { food: 2 });
base(I.COOKED_MEAT, "Cooked Meat", { food: 8 });
base(I.ROTTEN, "Rotten Flesh", { food: 2 });
export const TIER_NAMES = ["Wooden", "Stone", "Iron", "Diamond"];
export const KIND_NAMES = ["Pickaxe", "Axe", "Shovel", "Sword"];
const KIND_TOOL: ("pick" | "axe" | "shovel" | "sword")[] = ["pick", "axe", "shovel", "sword"];
const DURS = [59, 131, 250, 1561];
const DMG = [
  [2, 3, 4, 5],
  [3, 4, 5, 6],
  [1.5, 2.5, 3.5, 4.5],
  [4, 5, 6, 7],
];
for (let k = 0; k < 4; k++)
  for (let t = 0; t < 4; t++)
    base(toolId(k, t), `${TIER_NAMES[t]} ${KIND_NAMES[k]}`, {
      stack: 1,
      tool: KIND_TOOL[k],
      tier: t + 1,
      dur: DURS[t],
      dmg: DMG[k][t],
    });

export function getItem(id: number): ItemDef {
  let it = ITEMS[id];
  if (!it) {
    const d = DEFS[id];
    it = ITEMS[id] = { id, name: d ? d.name : "Unknown", stack: 64, block: id, tool: "", tier: 0, food: 0, dur: 0, dmg: 1 };
  }
  return it;
}
export const ALL_ITEM_IDS: number[] = [];
for (let i = 1; i < NBLOCKS; i++) if (i !== B.BEDROCK) ALL_ITEM_IDS.push(i);
ALL_ITEM_IDS.push(I.STICK, I.COAL, I.IRON_INGOT, I.GOLD_INGOT, I.DIAMOND, I.APPLE, I.RAW_MEAT, I.COOKED_MEAT);
for (let t = 0; t < 4; t++) for (let k = 0; k < 4; k++) ALL_ITEM_IDS.push(toolId(k, t));

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */
const iconCache = new Map<number, string>();
const TIER_COL = ["#a57d49", "#8d8d8d", "#e6e6ea", "#5ae6e0"];

function px(ctx: CanvasRenderingContext2D, pts: [number, number][], color: string) {
  ctx.fillStyle = color;
  for (const [x, y] of pts) ctx.fillRect(x, y, 1, 1);
}
function blob(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const dx = (x + 0.5 - cx) / rx,
        dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) ctx.fillRect(x, y, 1, 1);
    }
}

function drawItem(ctx: CanvasRenderingContext2D, id: number) {
  if (id >= 110) {
    const k = Math.floor((id - 110) / 4),
      t = (id - 110) % 4;
    const col = TIER_COL[t];
    const stick = "#6b4a25";
    const handle: [number, number][] = [];
    if (k === 3) {
      for (let i = 0; i < 3; i++) handle.push([2 + i, 13 - i]);
      px(ctx, handle, stick);
      const blade: [number, number][] = [];
      for (let i = 0; i < 8; i++) blade.push([6 + i, 9 - i], [7 + i, 9 - i]);
      blade.push([6, 10], [5, 9]);
      px(ctx, blade, col);
      px(ctx, [[3, 8], [4, 9], [5, 10], [6, 11], [7, 12], [4, 8], [6, 12]], "#4a3418");
      return;
    }
    for (let i = 0; i < 10; i++) handle.push([2 + i, 13 - i]);
    px(ctx, handle, stick);
    if (k === 0)
      px(ctx, [[6, 3], [7, 2], [8, 2], [9, 2], [10, 2], [11, 3], [12, 4], [13, 5], [13, 6], [8, 3], [9, 3], [10, 3], [11, 4], [12, 5]], col);
    if (k === 1)
      px(ctx, [[7, 3], [8, 2], [9, 2], [10, 2], [8, 3], [9, 3], [10, 3], [11, 3], [9, 4], [10, 4], [11, 4], [12, 4], [10, 5], [11, 5]], col);
    if (k === 2) px(ctx, [[11, 2], [12, 2], [10, 3], [11, 3], [12, 3], [13, 3], [10, 4], [11, 4], [12, 4], [13, 4], [11, 5], [12, 5]], col);
    return;
  }
  switch (id) {
    case I.STICK: {
      const p: [number, number][] = [];
      for (let i = 0; i < 9; i++) p.push([3 + i, 12 - i]);
      px(ctx, p, "#7a5528");
      break;
    }
    case I.COAL:
      blob(ctx, 8, 8.5, 5, 4.5, "#2a2a2e");
      px(ctx, [[6, 6], [7, 6], [6, 7], [10, 9]], "#55555c");
      break;
    case I.IRON_INGOT:
    case I.GOLD_INGOT: {
      const c = id === I.IRON_INGOT ? ["#dedee4", "#b4b4bc", "#8c8c94"] : ["#fbe063", "#e0b030", "#a87a18"];
      ctx.fillStyle = c[1];
      ctx.fillRect(3, 6, 10, 5);
      ctx.fillStyle = c[0];
      ctx.fillRect(4, 5, 9, 2);
      ctx.fillStyle = c[2];
      ctx.fillRect(3, 10, 10, 1);
      break;
    }
    case I.DIAMOND: {
      for (let y = 4; y <= 13; y++) {
        const half = y <= 6 ? 2 + (y - 4) * 1.5 : Math.max(0, 6.5 - (y - 6.5) * 0.95);
        ctx.fillStyle = y < 7 ? "#7af0ea" : "#35c4c0";
        ctx.fillRect(Math.round(8 - half), y, Math.max(1, Math.round(half * 2)), 1);
      }
      px(ctx, [[6, 5], [5, 6], [7, 5]], "#e8ffff");
      break;
    }
    case I.APPLE:
      blob(ctx, 8, 9.5, 4.8, 4.5, "#d02a2a");
      px(ctx, [[6, 7], [6, 8]], "#ff8080");
      px(ctx, [[8, 4], [8, 5]], "#5a3a1a");
      px(ctx, [[9, 4], [10, 4]], "#3f9a3a");
      break;
    case I.RAW_MEAT:
      blob(ctx, 8, 8.5, 5.5, 4, "#d9707a");
      px(ctx, [[5, 7], [6, 7], [10, 10]], "#f3a8ac");
      break;
    case I.COOKED_MEAT:
      blob(ctx, 8, 8.5, 5.5, 4, "#8b4a28");
      px(ctx, [[5, 7], [6, 7], [10, 10]], "#b8743f");
      break;
    case I.ROTTEN:
      blob(ctx, 8, 8.5, 5.5, 4, "#6f8a3a");
      px(ctx, [[5, 7], [6, 7], [10, 10]], "#8aa84a");
      break;
  }
}

export function iconURL(id: number): string {
  let u = iconCache.get(id);
  if (u) return u;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const d = DEFS[id];
  if (id < 100 && d) {
    c.width = c.height = 32;
    const atlas = getAtlas();
    const tile = (t: number) => [(t % AT_COLS) * TS, Math.floor(t / AT_COLS) * TS] as const;
    if (d.cross) {
      const [sx, sy] = tile(d.side);
      ctx.drawImage(atlas, sx, sy, TS, TS, 2, 2, 28, 28);
    } else {
      const faces: [number, number[], number][] = [
        [d.top, [1, 0.5, -1, 0.5, 16, 0], 0],
        [d.side, [1, 0.5, 0, 1, 0, 8], 0.25],
        [d.side, [1, -0.5, 0, 1, 16, 16], 0.42],
      ];
      for (const [t, m, shade] of faces) {
        const [sx, sy] = tile(t);
        ctx.save();
        ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.drawImage(atlas, sx, sy, TS, TS, 0, 0, 16, 16);
        if (shade > 0) {
          ctx.fillStyle = `rgba(0,0,0,${shade})`;
          ctx.fillRect(0, 0, 16, 16);
        }
        ctx.restore();
      }
    }
  } else {
    c.width = c.height = 16;
    drawItem(ctx, id);
  }
  u = c.toDataURL();
  iconCache.set(id, u);
  return u;
}

