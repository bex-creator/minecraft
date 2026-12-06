import { useEffect, useRef, useState } from "react";
import { DEFAULT_SETTINGS, Game, type Hud, type Mode, type SaveData, type Settings } from "./game/engine";
import { HudView } from "./ui/Hud";
import { Containers } from "./ui/Containers";
import { Backdrop, ControlsPanel, MainMenu, SettingsPanel } from "./ui/Menu";

const SAVE_KEY = "blockcraft_world_v1";
const SET_KEY = "blockcraft_settings_v1";

function loadSettings(): Settings {
  try {
    const s = localStorage.getItem(SET_KEY);
    if (s) return { ...DEFAULT_SETTINGS, ...JSON.parse(s) };
  } catch {
    /* ignore */
  }
  return DEFAULT_SETTINGS;
}

interface Config {
  seed: number;
  mode: Mode;
  save: SaveData | null;
}

function GameView({ config, settings, onSettings, onQuit }: { config: Config; settings: Settings; onSettings: (s: Settings) => void; onQuit: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [, setV] = useState(0);
  const [panel, setPanel] = useState<"pause" | "settings" | "controls">("pause");
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    host.current!.appendChild(canvas);
    const g = new Game(canvas, { seed: config.seed, mode: config.mode, save: config.save, settings: settingsRef.current });
    setGame(g);
    const iv = setInterval(() => setHud(g.getHud()), 100);
    const unsub = g.subscribe(() => {
      setV((v) => v + 1);
      setHud(g.getHud());
    });
    (window as unknown as { __game?: Game }).__game = g;
    return () => {
      clearInterval(iv);
      unsub();
      g.dispose();
      canvas.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    game?.setSettings(settings);
  }, [settings, game]);

  const paused = !!hud && hud.ready && !hud.locked && hud.ui === "none" && !hud.dead;
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    if (paused) setPanel("pause");
  }, [paused]);
  useEffect(() => {
    if (hud && hud.locked) setPlayed(true);
  }, [hud]);

  // autosave when leaving the page
  useEffect(() => {
    const f = () => game?.save();
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [game]);

  return (
    <div className="absolute inset-0 bg-black">
      <div ref={host} className="absolute inset-0" />
      {game && hud && hud.ready && <HudView hud={hud} />}
      {game && hud && hud.ready && hud.ui !== "none" && <Containers game={game} />}

      {(!hud || !hud.ready) && (
        <Backdrop dim={0.6}>
          <div className="mc-text mb-4 text-2xl">Generating terrain…</div>
          <div className="h-5 w-72 border-4 border-black bg-[#333]">
            <div className="h-full bg-green-500 transition-all" style={{ width: `${Math.round((hud?.progress ?? 0) * 100)}%` }} />
          </div>
        </Backdrop>
      )}

      {game && paused && (
        <div
          className="fadein absolute inset-0 flex items-center justify-center bg-black/60"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && panel === "pause") game.lock();
          }}
        >
          <div className="mc-dark w-full max-w-sm space-y-3">
            {panel === "pause" && (
              <>
                <div className="mc-text text-center text-2xl">{played ? "Game Paused" : "World Ready!"}</div>
                <button className="mc-btn green" onClick={() => game.lock()}>
                  {played ? "Resume" : "Click to Play"}
                </button>
                {!played && <div className="text-center text-xs text-white/70">WASD to move • Mouse to look • E for inventory • Esc to pause</div>}
                <button
                  className="mc-btn"
                  onClick={() => {
                    game.save();
                  }}
                >
                  Save World
                </button>
                <div className="grid grid-cols-2 gap-3">
                  <button className="mc-btn" onClick={() => setPanel("settings")}>
                    Settings
                  </button>
                  <button className="mc-btn" onClick={() => setPanel("controls")}>
                    Controls
                  </button>
                </div>
                <button
                  className="mc-btn red"
                  onClick={() => {
                    game.save();
                    onQuit();
                  }}
                >
                  Save &amp; Quit to Title
                </button>
                {hud?.toast && <div className="text-center text-xs text-green-300">{hud.toast}</div>}
                <div className="text-center text-[11px] text-white/50">Click anywhere outside to resume</div>
              </>
            )}
            {panel === "settings" && (
              <>
                <div className="text-lg">Settings</div>
                <SettingsPanel settings={settings} onChange={onSettings} />
                <button className="mc-btn" onClick={() => setPanel("pause")}>
                  Done
                </button>
              </>
            )}
            {panel === "controls" && (
              <>
                <div className="text-lg">Controls</div>
                <ControlsPanel />
                <button className="mc-btn" onClick={() => setPanel("pause")}>
                  Done
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {game && hud && hud.dead && (
        <div className="fadein absolute inset-0 flex flex-col items-center justify-center gap-4 bg-red-900/60">
          <div className="mc-text text-5xl">You Died!</div>
          <div className="mc-text text-lg opacity-80">Your items were dropped where you fell.</div>
          <div className="w-64 space-y-3">
            <button className="mc-btn green" onClick={() => game.respawn()}>
              Respawn
            </button>
            <button
              className="mc-btn"
              onClick={() => {
                game.respawn();
                game.save();
                onQuit();
              }}
            >
              Title Screen
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [config, setConfig] = useState<Config | null>(null);
  const [hasSave, setHasSave] = useState(() => !!localStorage.getItem(SAVE_KEY));

  const updateSettings = (s: Settings) => {
    setSettings(s);
    try {
      localStorage.setItem(SET_KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  };

  if (config)
    return (
      <GameView
        key={config.seed + config.mode}
        config={config}
        settings={settings}
        onSettings={updateSettings}
        onQuit={() => {
          setHasSave(!!localStorage.getItem(SAVE_KEY));
          setConfig(null);
        }}
      />
    );

  return (
    <MainMenu
      hasSave={hasSave}
      settings={settings}
      onSettings={updateSettings}
      onStart={({ seed, mode, load }) => {
        if (load) {
          try {
            const save = JSON.parse(localStorage.getItem(SAVE_KEY)!) as SaveData;
            setConfig({ seed: save.seed, mode: save.mode, save });
            return;
          } catch {
            /* fallthrough to new world */
          }
        }
        setConfig({ seed, mode, save: null });
      }}
    />
  );
}
