import { useMemo, useState } from "react";
import { TILES, getAtlas, TS, AT_COLS } from "../game/blocks";
import type { Mode, Settings } from "../game/engine";

export const CONTROLS: [string, string][] = [
  ["W A S D", "Move"],
  ["Mouse", "Look around"],
  ["Space", "Jump / swim up (double-tap to fly in Creative)"],
  ["Shift", "Sneak (hold) / fly down"],
  ["Ctrl or double-tap W", "Sprint"],
  ["Left click", "Break blocks (hold) / attack"],
  ["Right click", "Place block / use table, furnace / eat (hold)"],
  ["Middle click", "Pick block"],
  ["1-9 / Scroll", "Select hotbar slot"],
  ["E", "Inventory / crafting"],
  ["Q", "Drop item (Ctrl = whole stack)"],
  ["Arrow keys", "Look (if mouse capture is unavailable)"],
  ["F3", "Debug info"],
  ["Esc", "Pause"],
];

function tileURL(name: string) {
  const atlas = getAtlas();
  const t = TILES[name];
  const c = document.createElement("canvas");
  c.width = c.height = TS;
  c.getContext("2d")!.drawImage(atlas, (t % AT_COLS) * TS, Math.floor(t / AT_COLS) * TS, TS, TS, 0, 0, TS, TS);
  return c.toDataURL();
}

export function Backdrop({ children, dim = 0.45 }: { children: React.ReactNode; dim?: number }) {
  const bg = useMemo(() => tileURL("dirt"), []);
  return (
    <div className="absolute inset-0 overflow-auto" style={{ backgroundImage: `url(${bg})`, backgroundSize: "96px", imageRendering: "pixelated" }}>
      <div className="absolute inset-0" style={{ background: `linear-gradient(rgba(0,0,0,${dim}), rgba(0,0,0,${dim + 0.2}))` }} />
      <div className="relative flex min-h-full flex-col items-center justify-center p-6">{children}</div>
    </div>
  );
}

export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const row = (label: string, value: string, el: React.ReactNode) => (
    <div className="mb-3">
      <div className="mc-text mb-1 flex justify-between text-sm">
        <span>{label}</span>
        <span>{value}</span>
      </div>
      {el}
    </div>
  );
  return (
    <div className="w-full">
      {row(
        "Render Distance",
        `${settings.renderDist} chunks`,
        <input type="range" min={3} max={10} step={1} value={settings.renderDist} onChange={(e) => onChange({ ...settings, renderDist: +e.target.value })} />
      )}
      {row("Field of View", `${settings.fov}°`, <input type="range" min={50} max={110} step={1} value={settings.fov} onChange={(e) => onChange({ ...settings, fov: +e.target.value })} />)}
      {row(
        "Mouse Sensitivity",
        `${Math.round(settings.sens * 100)}%`,
        <input type="range" min={0.2} max={2.5} step={0.05} value={settings.sens} onChange={(e) => onChange({ ...settings, sens: +e.target.value })} />
      )}
      {row("Volume", `${Math.round(settings.volume * 100)}%`, <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => onChange({ ...settings, volume: +e.target.value })} />)}
    </div>
  );
}

export function ControlsPanel() {
  return (
    <div className="w-full space-y-1 text-sm">
      {CONTROLS.map(([k, v]) => (
        <div key={k} className="flex gap-3">
          <span className="w-44 shrink-0 text-amber-300">{k}</span>
          <span className="text-white/90">{v}</span>
        </div>
      ))}
    </div>
  );
}

export function MainMenu({
  hasSave,
  settings,
  onSettings,
  onStart,
}: {
  hasSave: boolean;
  settings: Settings;
  onSettings: (s: Settings) => void;
  onStart: (o: { seed: number; mode: Mode; load: boolean }) => void;
}) {
  const [screen, setScreen] = useState<"main" | "new" | "settings" | "controls" | "about">("main");
  const [seed, setSeed] = useState("");
  const [mode, setMode] = useState<Mode>("survival");

  const start = () => {
    let s: number;
    if (!seed.trim()) s = Math.floor(Math.random() * 1e9);
    else if (/^-?\d+$/.test(seed.trim())) s = parseInt(seed.trim()) | 0;
    else {
      s = 0;
      for (const ch of seed) s = (Math.imul(s, 31) + ch.charCodeAt(0)) | 0;
    }
    onStart({ seed: s, mode, load: false });
  };

  return (
    <Backdrop>
      <div className="floaty mb-10 text-center">
        <div className="title-logo">BLOCKCRAFT</div>
        <div className="mc-text mt-3 text-sm text-yellow-300 sm:text-base">An endless voxel sandbox — mine, craft, build, survive!</div>
      </div>
      <div className="w-full max-w-md space-y-3">
        {screen === "main" && (
          <>
            {hasSave && (
              <button className="mc-btn green" onClick={() => onStart({ seed: 0, mode: "survival", load: true })}>
                Continue Saved World
              </button>
            )}
            <button className={"mc-btn " + (hasSave ? "" : "green")} onClick={() => setScreen("new")}>
              New World
            </button>
            <div className="grid grid-cols-2 gap-3">
              <button className="mc-btn" onClick={() => setScreen("settings")}>
                Settings
              </button>
              <button className="mc-btn" onClick={() => setScreen("controls")}>
                Controls
              </button>
            </div>
            <button className="mc-btn" onClick={() => setScreen("about")}>
              About
            </button>
          </>
        )}
        {screen === "new" && (
          <div className="mc-dark fadein space-y-3">
            <div className="text-lg">Create New World</div>
            <div className="grid grid-cols-2 gap-3">
              <button className={"mc-btn " + (mode === "survival" ? "sel" : "")} onClick={() => setMode("survival")}>
                Survival
              </button>
              <button className={"mc-btn " + (mode === "creative" ? "sel" : "")} onClick={() => setMode("creative")}>
                Creative
              </button>
            </div>
            <div className="text-xs text-white/70">
              {mode === "survival"
                ? "Gather resources, craft tools, manage health and hunger, and survive the night."
                : "Unlimited blocks, instant building and flying. No danger."}
            </div>
            <div>
              <div className="mb-1 text-sm text-white/80">Seed (optional)</div>
              <input
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                placeholder="Leave blank for random"
                className="w-full border-2 border-black bg-[#222] px-3 py-2 text-white outline-none focus:border-white"
                style={{ userSelect: "text" }}
              />
            </div>
            <button className="mc-btn green" onClick={start}>
              Create World
            </button>
            <button className="mc-btn" onClick={() => setScreen("main")}>
              Back
            </button>
          </div>
        )}
        {screen === "settings" && (
          <div className="mc-dark fadein">
            <div className="mb-3 text-lg">Settings</div>
            <SettingsPanel settings={settings} onChange={onSettings} />
            <button className="mc-btn mt-2" onClick={() => setScreen("main")}>
              Done
            </button>
          </div>
        )}
        {screen === "controls" && (
          <div className="mc-dark fadein">
            <div className="mb-3 text-lg">Controls</div>
            <ControlsPanel />
            <button className="mc-btn mt-4" onClick={() => setScreen("main")}>
              Done
            </button>
          </div>
        )}
        {screen === "about" && (
          <div className="mc-dark fadein space-y-2 text-sm leading-relaxed">
            <div className="text-lg">About BlockCraft</div>
            <p>An original voxel sandbox with infinite procedurally generated terrain: plains, forests, deserts, snowy peaks, oceans, caves, ores and lava.</p>
            <p>
              Features: mining with tool tiers, crafting table &amp; recipes, furnace smelting, health/hunger, drowning, fall &amp; lava damage, day/night cycle, friendly animals, hostile night
              creatures, ambient occlusion lighting, torches &amp; lamps, creative flight and auto-saving worlds.
            </p>
            <button className="mc-btn mt-2" onClick={() => setScreen("main")}>
              Back
            </button>
          </div>
        )}
      </div>
      <div className="mc-text mt-8 text-xs opacity-70">Tip: press F3 in game for debug info</div>
    </Backdrop>
  );
}
