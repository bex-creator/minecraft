import { useEffect, useRef } from "react";
import type { Game } from "../game/engine";
import { ALL_ITEM_IDS } from "../game/blocks";
import { ItemImg, SlotBox } from "./PixelIcons";
import { SMELT_TIME } from "../game/inventory";

export function Containers({ game }: { game: Game }) {
  const curRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const mv = (e: MouseEvent) => {
      if (curRef.current) curRef.current.style.transform = `translate(${e.clientX - 16}px, ${e.clientY - 16}px)`;
    };
    window.addEventListener("mousemove", mv);
    return () => window.removeEventListener("mousemove", mv);
  }, []);

  const creative = game.mode === "creative";
  const kind = game.ui;
  const cursor = game.cursor;
  const w = game.craftW;
  const click = (area: "inv" | "craft" | "out" | "f", i: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    game.clickSlot(area, i, e.button === 2 ? 2 : 0, e.shiftKey);
  };

  const hotbar = (
    <div className="flex gap-[2px]">
      {Array.from({ length: 9 }, (_, i) => (
        <SlotBox key={i} stack={game.inv.slots[i]} onDown={click("inv", i)} />
      ))}
    </div>
  );
  const main = (
    <div className="grid gap-[2px]" style={{ gridTemplateColumns: "repeat(9, 44px)" }}>
      {Array.from({ length: 27 }, (_, i) => (
        <SlotBox key={i} stack={game.inv.slots[9 + i]} onDown={click("inv", 9 + i)} />
      ))}
    </div>
  );

  const arrow = <div className="px-2 text-3xl text-[#555]">➜</div>;
  const f = game.furnace;

  return (
    <div
      className="fadein absolute inset-0 flex items-center justify-center bg-black/55"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) game.dropCursor();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="mc-panel" style={{ maxHeight: "96vh", overflowY: "auto" }}>
        {kind === "inv" && !creative && (
          <div>
            <div className="mb-2 text-lg">Inventory</div>
            <div className="mb-3 flex items-center justify-center gap-3">
              <div className="grid gap-[2px]" style={{ gridTemplateColumns: "repeat(2, 44px)" }}>
                {Array.from({ length: 4 }, (_, i) => (
                  <SlotBox key={i} stack={game.craft[i]} onDown={click("craft", i)} />
                ))}
              </div>
              {arrow}
              <SlotBox stack={game.craftResult} onDown={click("out", 0)} />
            </div>
            {main}
            <div className="h-3" />
            {hotbar}
          </div>
        )}
        {kind === "inv" && creative && (
          <div>
            <div className="mb-2 text-lg">Creative Items</div>
            <div
              className="scroll-thin grid max-h-[46vh] gap-[2px] overflow-y-auto bg-[#8b8b8b] p-1"
              style={{ gridTemplateColumns: "repeat(9, 44px)" }}
              onMouseDown={() => {
                if (game.cursor) {
                  game.cursor = null;
                  game.emit();
                }
              }}
            >
              {ALL_ITEM_IDS.map((id) => (
                <div
                  key={id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    game.creativePick(id, e.button === 2 ? 2 : 0);
                  }}
                >
                  <SlotBox stack={{ id, count: 1 }} />
                </div>
              ))}
            </div>
            <div className="mt-2 text-xs text-[#555]">Click an item to pick it up, then click a hotbar slot. Click the palette to delete.</div>
            <div className="h-3" />
            {main}
            <div className="h-3" />
            {hotbar}
          </div>
        )}
        {kind === "table" && (
          <div>
            <div className="mb-2 text-lg">Crafting Table</div>
            <div className="mb-3 flex items-center justify-center gap-3">
              <div className="grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${w}, 44px)` }}>
                {Array.from({ length: w * w }, (_, i) => (
                  <SlotBox key={i} stack={game.craft[i]} onDown={click("craft", i)} />
                ))}
              </div>
              {arrow}
              <SlotBox stack={game.craftResult} onDown={click("out", 0)} />
            </div>
            {main}
            <div className="h-3" />
            {hotbar}
          </div>
        )}
        {kind === "furnace" && f && (
          <div>
            <div className="mb-2 text-lg">Furnace</div>
            <div className="mb-3 flex items-center justify-center gap-4">
              <div className="flex flex-col items-center gap-2">
                <SlotBox stack={f.slots[0]} onDown={click("f", 0)} title="Input" />
                <div className="relative h-6 w-6">
                  <div className="absolute inset-0 bg-[#555]" />
                  <div className="absolute bottom-0 left-0 right-0 bg-orange-500" style={{ height: `${f.burn > 0 ? Math.min(100, (f.burn / f.burnMax) * 100) : 0}%` }} />
                  <div className="absolute inset-0 flex items-center justify-center text-xs">🔥</div>
                </div>
                <SlotBox stack={f.slots[1]} onDown={click("f", 1)} title="Fuel" />
              </div>
              <div className="flex flex-col items-center">
                <div className="h-3 w-16 border-2 border-[#333] bg-[#777]">
                  <div className="h-full bg-white" style={{ width: `${Math.min(100, (f.prog / SMELT_TIME) * 100)}%` }} />
                </div>
                {arrow}
              </div>
              <SlotBox stack={f.slots[2]} onDown={click("f", 2)} title="Output" />
            </div>
            <div className="mb-2 text-xs text-[#555]">Fuel: coal, logs, planks, sticks. Smelts ores, sand, cobblestone, logs, raw meat.</div>
            {main}
            <div className="h-3" />
            {hotbar}
          </div>
        )}
        <button className="mc-btn mt-3" onClick={() => game.closeUI()}>
          Done
        </button>
      </div>
      <div ref={curRef} className="pointer-events-none fixed left-0 top-0 z-50" style={{ width: 32, height: 32 }}>
        {cursor && (
          <div className="relative">
            <ItemImg id={cursor.id} size={32} />
            {cursor.count > 1 && (
              <span className="absolute bottom-0 right-0 text-[13px] text-white" style={{ textShadow: "2px 2px 0 #222" }}>
                {cursor.count}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

