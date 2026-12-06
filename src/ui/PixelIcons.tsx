import type { Slot } from "../game/inventory";
import { getItem, iconURL } from "../game/blocks";

interface GridProps {
  rows: string[];
  colors: Record<string, string>;
  size?: number;
  /** characters in the x range [0, split) use `colors`, the rest use `emptyColors` */
  split?: number;
  empty?: Record<string, string>;
}

export function PixelGrid({ rows, colors, size = 3, split, empty }: GridProps) {
  const w = rows[0].length,
    h = rows.length;
  const cells: { x: number; y: number; c: string }[] = [];
  rows.forEach((r, y) =>
    [...r].forEach((ch, x) => {
      if (ch === ".") return;
      const cols = split !== undefined && x >= split && empty ? empty : colors;
      cells.push({ x, y, c: cols[ch] ?? "#f0f" });
    })
  );
  return (
    <svg width={(w + 2) * size} height={(h + 2) * size} viewBox={`-1 -1 ${w + 2} ${h + 2}`} shapeRendering="crispEdges">
      {cells.map((c) => (
        <rect key={`o${c.x},${c.y}`} x={c.x - 0.6} y={c.y - 0.6} width={2.2} height={2.2} fill="#000" />
      ))}
      {cells.map((c) => (
        <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.c} />
      ))}
    </svg>
  );
}

const HEART = [".XX...XX.", "XHXX.XXXX", "XXXXXXXXX", "XXXXXXXXX", ".XXXXXXX.", "..XXXXX..", "...XXX...", "....X...."];
const DRUM = [".....mmm.", "...mHmmmm", "..mmmmmmm", "..mmmmmmm", "..mmmmmm.", ".bmmmm...", "bb.mm....", "b........"];

export function Heart({ fill, flash }: { fill: 0 | 1 | 2; flash?: boolean }) {
  const full = { X: flash ? "#ff6a6a" : "#e0242c", H: "#ff9a9a" };
  const empty = { X: "#3a1014", H: "#3a1014" };
  if (fill === 2) return <PixelGrid rows={HEART} colors={full} size={2.2} />;
  if (fill === 0) return <PixelGrid rows={HEART} colors={empty} size={2.2} />;
  return <PixelGrid rows={HEART} colors={full} split={5} empty={empty} size={2.2} />;
}

export function Drumstick({ fill }: { fill: 0 | 1 | 2 }) {
  const full = { m: "#c0702a", H: "#e8a050", b: "#efe6cf" };
  const empty = { m: "#3a2410", H: "#3a2410", b: "#4a4538" };
  if (fill === 2) return <PixelGrid rows={DRUM} colors={full} size={2.2} />;
  if (fill === 0) return <PixelGrid rows={DRUM} colors={empty} size={2.2} />;
  return <PixelGrid rows={DRUM} colors={full} split={5} empty={empty} size={2.2} />;
}

export function Bubble({ full }: { full: boolean }) {
  return (
    <div
      style={{
        width: 14,
        height: 14,
        borderRadius: "50%",
        border: "2px solid #0a2a5a",
        background: full ? "radial-gradient(circle at 35% 35%, #fff 0 15%, #7cc4ff 35%, #3a8be0)" : "transparent",
        opacity: full ? 1 : 0.15,
      }}
    />
  );
}

export function ItemImg({ id, size = 32 }: { id: number; size?: number }) {
  return <img className="px" src={iconURL(id)} width={size} height={size} draggable={false} alt="" />;
}

export function durColor(frac: number) {
  const r = Math.round(255 * Math.min(1, (1 - frac) * 2));
  const g = Math.round(255 * Math.min(1, frac * 2));
  return `rgb(${r},${g},0)`;
}

export function SlotBox({
  stack,
  onDown,
  active,
  title,
}: {
  stack: Slot;
  onDown?: (e: React.MouseEvent) => void;
  active?: boolean;
  title?: string;
}) {
  const it = stack ? getItem(stack.id) : null;
  return (
    <div
      className="mc-slot"
      onMouseDown={onDown}
      onContextMenu={(e) => e.preventDefault()}
      title={stack ? it!.name : title}
      style={active ? { outline: "2px solid #fff" } : undefined}
    >
      {stack && <ItemImg id={stack.id} />}
      {stack && stack.count > 1 && <span className="cnt">{stack.count}</span>}
      {stack && it!.dur > 0 && stack.dur !== undefined && stack.dur < it!.dur && (
        <div className="dur">
          <div style={{ width: `${(stack.dur / it!.dur) * 100}%`, height: "100%", background: durColor(stack.dur / it!.dur) }} />
        </div>
      )}
    </div>
  );
}
