import { B, I, getItem, toolId } from "./blocks";

export interface Stack {
  id: number;
  count: number;
  dur?: number;
}
export type Slot = Stack | null;

export function makeStack(id: number, count = 1): Stack {
  const it = getItem(id);
  const s: Stack = { id, count };
  if (it.dur) s.dur = it.dur;
  return s;
}

export class Inventory {
  slots: Slot[] = new Array(36).fill(null);

  /** Adds items, returns leftover count. */
  add(id: number, count: number, dur?: number): number {
    const it = getItem(id);
    if (it.stack > 1) {
      for (const s of this.slots) {
        if (s && s.id === id && s.count < it.stack) {
          const m = Math.min(it.stack - s.count, count);
          s.count += m;
          count -= m;
          if (count <= 0) return 0;
        }
      }
    }
    for (let i = 0; i < 36 && count > 0; i++) {
      if (!this.slots[i]) {
        const m = Math.min(it.stack, count);
        const s: Stack = { id, count: m };
        if (it.dur) s.dur = dur ?? it.dur;
        this.slots[i] = s;
        count -= m;
      }
    }
    return count;
  }

  canAdd(id: number, count: number) {
    const it = getItem(id);
    let room = 0;
    for (const s of this.slots) {
      if (!s) room += it.stack;
      else if (s.id === id && it.stack > 1) room += it.stack - s.count;
    }
    return room >= count;
  }
}

/* ------------------------------------------------------------------ */
/* Recipes                                                             */
/* ------------------------------------------------------------------ */
interface Recipe {
  w: number;
  h: number;
  grid: number[];
  out: number;
  count: number;
  shapeless: boolean;
}
const RECIPES: Recipe[] = [];

function shaped(rows: string[], key: Record<string, number>, out: number, count = 1) {
  const h = rows.length,
    w = rows[0].length;
  const grid: number[] = [];
  for (const r of rows) for (const ch of r) grid.push(ch === "." ? 0 : key[ch]);
  RECIPES.push({ w, h, grid, out, count, shapeless: false });
}
function shapeless(ids: number[], out: number, count = 1) {
  RECIPES.push({ w: 0, h: 0, grid: ids, out, count, shapeless: true });
}

shapeless([B.LOG], B.PLANKS, 4);
shaped(["x", "x"], { x: B.PLANKS }, I.STICK, 4);
shaped(["xx", "xx"], { x: B.PLANKS }, B.CRAFTING);
shaped(["xxx", "x.x", "xxx"], { x: B.COBBLE }, B.FURNACE);
shaped(["c", "s"], { c: I.COAL, s: I.STICK }, B.TORCH, 4);
shaped(["xxx", "xtx", "xxx"], { x: B.GLASS, t: B.TORCH }, B.LAMP);
shaped(["xx", "xx"], { x: B.SAND }, B.SANDSTONE);
shaped(["xx", "xx"], { x: B.STONE }, B.BRICK, 4);
shaped(["xxx", "xxx", "xxx"], { x: I.IRON_INGOT }, B.IRON_BLOCK);
shaped(["xxx", "xxx", "xxx"], { x: I.GOLD_INGOT }, B.GOLD_BLOCK);
shaped(["xxx", "xxx", "xxx"], { x: I.DIAMOND }, B.DIAMOND_BLOCK);
shapeless([B.IRON_BLOCK], I.IRON_INGOT, 9);
shapeless([B.GOLD_BLOCK], I.GOLD_INGOT, 9);
shapeless([B.DIAMOND_BLOCK], I.DIAMOND, 9);
const MATS = [B.PLANKS, B.COBBLE, I.IRON_INGOT, I.DIAMOND];
MATS.forEach((m, t) => {
  shaped(["xxx", ".s.", ".s."], { x: m, s: I.STICK }, toolId(0, t));
  shaped(["xx", "xs", ".s"], { x: m, s: I.STICK }, toolId(1, t));
  shaped(["x", "s", "s"], { x: m, s: I.STICK }, toolId(2, t));
  shaped(["x", "x", "s"], { x: m, s: I.STICK }, toolId(3, t));
});

function trim(grid: number[], w: number) {
  let minR = w,
    maxR = -1,
    minC = w,
    maxC = -1;
  for (let r = 0; r < w; r++)
    for (let c = 0; c < w; c++)
      if (grid[r * w + c]) {
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);
      }
  if (maxR < 0) return null;
  const out: number[] = [];
  for (let r = minR; r <= maxR; r++) for (let c = minC; c <= maxC; c++) out.push(grid[r * w + c]);
  return { w: maxC - minC + 1, h: maxR - minR + 1, g: out };
}

export function matchRecipe(grid: number[], w: number): { id: number; count: number } | null {
  const t = trim(grid, w);
  if (!t) return null;
  const items = grid.filter((x) => x).sort((a, b) => a - b);
  for (const r of RECIPES) {
    if (r.shapeless) {
      const need = [...r.grid].sort((a, b) => a - b);
      if (need.length === items.length && need.every((v, i) => v === items[i])) return { id: r.out, count: r.count };
      continue;
    }
    if (r.w !== t.w || r.h !== t.h) continue;
    if (r.grid.every((v, i) => v === t.g[i])) return { id: r.out, count: r.count };
    // mirrored
    let ok = true;
    for (let y = 0; y < r.h && ok; y++)
      for (let x = 0; x < r.w; x++)
        if (r.grid[y * r.w + x] !== t.g[y * r.w + (r.w - 1 - x)]) {
          ok = false;
          break;
        }
    if (ok) return { id: r.out, count: r.count };
  }
  return null;
}

export const SMELT: Record<number, number> = {
  [B.COBBLE]: B.STONE,
  [B.SAND]: B.GLASS,
  [B.IRON_ORE]: I.IRON_INGOT,
  [B.GOLD_ORE]: I.GOLD_INGOT,
  [B.LOG]: I.COAL,
  [I.RAW_MEAT]: I.COOKED_MEAT,
};
export const FUEL: Record<number, number> = {
  [I.COAL]: 80,
  [B.LOG]: 15,
  [B.PLANKS]: 15,
  [I.STICK]: 5,
};

export interface Furnace {
  slots: Slot[]; // input, fuel, output
  burn: number;
  burnMax: number;
  prog: number;
}
export const SMELT_TIME = 5;

export function tickFurnace(f: Furnace, dt: number) {
  const input = f.slots[0],
    fuel = f.slots[1],
    out = f.slots[2];
  const target = input ? SMELT[input.id] : undefined;
  const canSmelt =
    !!target && (!out || (out.id === target && out.count < getItem(target).stack));
  if (f.burn <= 0 && canSmelt && fuel && FUEL[fuel.id]) {
    f.burn = f.burnMax = FUEL[fuel.id];
    fuel.count--;
    if (fuel.count <= 0) f.slots[1] = null;
  }
  if (f.burn > 0) {
    f.burn -= dt;
    if (canSmelt && input && target) {
      f.prog += dt;
      if (f.prog >= SMELT_TIME) {
        f.prog = 0;
        input.count--;
        if (input.count <= 0) f.slots[0] = null;
        if (out) out.count++;
        else f.slots[2] = makeStack(target, 1);
      }
    } else f.prog = Math.max(0, f.prog - dt * 2);
  } else f.prog = Math.max(0, f.prog - dt * 2);
}
