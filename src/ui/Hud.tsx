import type { Hud as HudT } from "../game/engine";
import { Bubble, Drumstick, Heart, ItemImg, durColor } from "./PixelIcons";
import { getItem } from "../game/blocks";

export function HudView({ hud }: { hud: HudT }) {
  const hearts = [];
  for (let i = 0; i < 10; i++) {
    const v = hud.health - i * 2;
    hearts.push(<Heart key={i} fill={v >= 2 ? 2 : v >= 1 ? 1 : 0} flash={hud.hurt > 0} />);
  }
  const food = [];
  for (let i = 9; i >= 0; i--) {
    const v = hud.food - i * 2;
    food.push(<Drumstick key={i} fill={v >= 2 ? 2 : v >= 1 ? 1 : 0} />);
  }
  const survival = hud.mode === "survival";
  const showAir = hud.underwater || hud.air < 9.9;
  return (
    <div className="pointer-events-none absolute inset-0">
      {/* overlays */}
      {hud.underwater && <div className="absolute inset-0" style={{ background: "rgba(20,70,160,0.35)" }} />}
      {hud.lava && <div className="absolute inset-0" style={{ background: "rgba(220,70,10,0.55)" }} />}
      {hud.hurt > 0 && <div className="absolute inset-0" style={{ background: `radial-gradient(transparent 35%, rgba(220,0,0,${Math.min(0.7, hud.hurt * 1.5)}))` }} />}

      {/* crosshair */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ mixBlendMode: "difference" }}>
        <div style={{ width: 20, height: 3, background: "#fff", position: "absolute", left: -10, top: -1 }} />
        <div style={{ width: 3, height: 20, background: "#fff", position: "absolute", left: -1, top: -10 }} />
      </div>

      {/* eat progress */}
      {hud.eat > 0.02 && (
        <div className="absolute left-1/2 top-[56%] h-2 w-24 -translate-x-1/2 border-2 border-black bg-black/60">
          <div className="h-full bg-amber-400" style={{ width: `${Math.min(100, hud.eat * 100)}%` }} />
        </div>
      )}

      {/* top-left info */}
      {hud.debug && (
        <div className="absolute left-2 top-2 space-y-0.5 bg-black/55 p-2 text-[13px] leading-tight text-white">
          <div>BlockCraft • {hud.fps} fps</div>
          <div>
            XYZ: {hud.pos[0].toFixed(2)} / {hud.pos[1].toFixed(2)} / {hud.pos[2].toFixed(2)}
          </div>
          <div>Biome: {hud.biome}</div>
          <div>
            Chunks: {hud.chunks} • Mobs: {hud.mobs}
          </div>
          <div>Time: {hud.clock}</div>
          {hud.target && <div>Looking at: {hud.target}</div>}
        </div>
      )}
      {!hud.debug && (
        <div className="absolute left-2 top-2 text-[13px] text-white mc-text opacity-80">
          {hud.mode === "creative" ? "Creative" : "Survival"} • {hud.clock}
          {hud.flying ? " • Flying" : ""}
        </div>
      )}

      {hud.toast && (
        <div className="absolute left-1/2 top-16 -translate-x-1/2 border-2 border-black bg-black/65 px-4 py-1 text-sm text-white fadein">{hud.toast}</div>
      )}

      {/* bottom */}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {hud.heldName && <div className="mc-text mb-1 text-sm">{hud.heldName}</div>}
        {survival && (
          <div className="flex w-full items-end justify-between px-0.5">
            <div className="flex gap-[1px]">{hearts}</div>
            <div className="flex gap-[1px]">{food}</div>
          </div>
        )}
        {survival && (
          <div className="flex h-4 w-full justify-end gap-[2px] px-1">
            {showAir && Array.from({ length: 10 }, (_, i) => <Bubble key={i} full={hud.air > i} />)}
          </div>
        )}
        {!survival && showAir && <div className="flex gap-[2px]">{Array.from({ length: 10 }, (_, i) => <Bubble key={i} full={hud.air > i} />)}</div>}
        <div className="flex gap-0.5 border-4 border-black bg-black/40 p-0.5">
          {hud.hotbar.map((s, i) => (
            <div key={i} className={"hot-slot " + (i === hud.sel ? "active" : "")}>
              {s && <ItemImg id={s.id} size={34} />}
              {s && s.count > 1 && (
                <span className="absolute bottom-[-1px] right-[2px] text-[13px] text-white" style={{ textShadow: "2px 2px 0 #222" }}>
                  {s.count}
                </span>
              )}
              {s && getItem(s.id).dur > 0 && s.dur !== undefined && s.dur < getItem(s.id).dur && (
                <div className="absolute bottom-[3px] left-[4px] right-[4px] h-[3px] bg-black">
                  <div style={{ width: `${(s.dur / getItem(s.id).dur) * 100}%`, height: "100%", background: durColor(s.dur / getItem(s.id).dur) }} />
                </div>
              )}
              <span className="absolute left-[2px] top-[-1px] text-[10px] text-white/50">{i + 1}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
