import * as THREE from "three";
import { World, WH, SEA, CS, BIOME_NAMES } from "./world";
import {
  B,
  I,
  DEFS,
  SOLID,
  CROSS,
  LIQUID,
  LIGHT,
  getItem,
  getAtlas,
  tileAvg,
  tileUV,
  iconURL,
} from "./blocks";
import { Inventory, makeStack, matchRecipe, tickFurnace, type Slot, type Stack, type Furnace } from "./inventory";
import { Mob, moveBody, collides, type MobType, type MobCtx, type Body } from "./mobs";
import { sfx, setVolume } from "./audio";
import { mulberry32 } from "./noise";

export interface Settings {
  renderDist: number;
  fov: number;
  sens: number;
  volume: number;
}
export const DEFAULT_SETTINGS: Settings = { renderDist: 6, fov: 75, sens: 1, volume: 0.5 };

export type UIKind = "none" | "inv" | "table" | "furnace";
export type Mode = "survival" | "creative";

export interface SaveData {
  v: number;
  seed: number;
  mode: Mode;
  edits: Record<string, number[]>;
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  tod: number;
  health: number;
  food: number;
  inv: Slot[];
  sel: number;
  spawn: [number, number, number];
  furnaces: Record<string, { slots: Slot[]; burn: number; burnMax: number; prog: number }>;
  flying?: boolean;
}

export interface Hud {
  health: number;
  food: number;
  air: number;
  sel: number;
  hotbar: Slot[];
  fps: number;
  pos: [number, number, number];
  mode: Mode;
  flying: boolean;
  underwater: boolean;
  lava: boolean;
  hurt: number;
  ui: UIKind;
  locked: boolean;
  dead: boolean;
  ready: boolean;
  progress: number;
  target: string;
  heldName: string;
  debug: boolean;
  clock: string;
  chunks: number;
  mobs: number;
  biome: string;
  eat: number;
  night: boolean;
  noLock: boolean;
  toast: string;
}

interface ItemEnt {
  id: number;
  count: number;
  dur?: number;
  body: Body;
  obj: THREE.Object3D;
  age: number;
  spin: number;
}
interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

const DAY_LEN = 600;
const PW = 0.6,
  PH = 1.8;

const VERT = `
attribute vec3 aux;
varying vec2 vUv; varying vec3 vAux; varying float vDist;
void main(){
  vUv = uv; vAux = aux;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D map; uniform float uSky; uniform vec3 uFog; uniform vec2 uFogRange; uniform float uAlpha;
varying vec2 vUv; varying vec3 vAux; varying float vDist;
void main(){
  vec4 t = texture2D(map, vUv);
  if (t.a < 0.5) discard;
  float sk = vAux.y * uSky;
  float bl = vAux.z;
  float l = max(sk, bl);
  l = 0.07 + 0.93 * l;
  vec3 col = t.rgb * vAux.x * l;
  float w = clamp(bl - sk, 0.0, 1.0);
  col *= mix(vec3(1.0), vec3(1.0, 0.84, 0.64), w);
  float f = smoothstep(uFogRange.x, uFogRange.y, vDist);
  col = mix(col, uFog, f);
  gl_FragColor = vec4(col, t.a * uAlpha);
}`;

const FACE_SHADE = [0.74, 0.74, 1, 0.5, 0.88, 0.88];
const AXS = [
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

export class Game {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  handScene = new THREE.Scene();
  handCam: THREE.PerspectiveCamera;
  world: World;
  inv = new Inventory();
  sel = 0;
  mode: Mode;
  settings: Settings;

  // player
  body: Body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: false, hitX: false, hitZ: false };
  yaw = 0;
  pitch = 0;
  health = 20;
  food = 20;
  exhaustion = 0;
  air = 10;
  flying = false;
  sprinting = false;
  sneaking = false;
  inWater = false;
  headWater = false;
  inLava = false;
  invuln = 0;
  hurtFlash = 0;
  fallStart = 0;
  dead = false;
  spawn = new THREE.Vector3(0, 40, 0);
  regenT = 0;
  starveT = 0;
  stepDist = 0;
  eyeH = 1.62;
  lastSpace = 0;
  lastW = 0;
  lavaT = 0;

  // world state
  tod = 0.05;
  daylight = 1;
  mobs: Mob[] = [];
  items: ItemEnt[] = [];
  particles: Particle[] = [];
  furnaces = new Map<string, Furnace>();

  // ui
  ui: UIKind = "none";
  craft: Slot[] = new Array(9).fill(null);
  craftResult: Slot = null;
  cursor: Slot = null;
  furnaceKey = "";
  furnace: Furnace | null = null;
  version = 0;
  listeners = new Set<() => void>();
  locked = false;
  virtualLock = false;
  debug = false;
  toast = "";
  toastT = 0;

  // internals
  private keys = new Set<string>();
  private mouseL = false;
  private mouseR = false;
  private breakKey = "";
  private breakProg = 0;
  private breakCd = 0;
  private placeCd = 0;
  private attackCd = 0;
  private eatT = 0;
  private swing = 0;
  private digT = 0;
  private raf = 0;
  private last = 0;
  private fps = 60;
  private fpsAcc = 0;
  private fpsN = 0;
  ready = false;
  private progress = 0;
  private spawnT = 0;
  private saveT = 0;
  private bobT = 0;
  private handId = -1;
  private handObj: THREE.Object3D | null = null;
  private handMat: THREE.Material[] = [];
  private targetHit: ReturnType<World["raycast"]> = null;
  private disposed = false;

  private uniforms: Record<string, { value: unknown }>;
  private fogColor = new THREE.Color();
  private skyGroup = new THREE.Group();
  private sun!: THREE.Mesh;
  private moon!: THREE.Mesh;
  private stars!: THREE.Points;
  private clouds!: THREE.Mesh;
  private cloudTex!: THREE.CanvasTexture;
  private sel3!: THREE.LineSegments;
  private crackMesh!: THREE.Mesh;
  private crackTex: THREE.CanvasTexture[] = [];
  private texB: THREE.CanvasTexture;
  private geoCache = new Map<number, THREE.BufferGeometry>();
  private iconTex = new Map<number, THREE.Texture>();
  private partGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  private matWater: THREE.ShaderMaterial;
  private matOpaque: THREE.ShaderMaterial;

  constructor(
    canvas: HTMLCanvasElement,
    opts: { seed: number; mode: Mode; save: SaveData | null; settings: Settings }
  ) {
    this.canvas = canvas;
    this.mode = opts.mode;
    this.settings = { ...opts.settings };
    setVolume(this.settings.volume);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.autoClear = false;
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 1, 0.05, 1500);
    this.camera.rotation.order = "YXZ";
    this.handCam = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
    this.scene.add(this.camera);

    const atlas = getAtlas();
    const texA = new THREE.CanvasTexture(atlas);
    texA.magFilter = texA.minFilter = THREE.NearestFilter;
    texA.generateMipmaps = false;
    this.texB = new THREE.CanvasTexture(atlas);
    this.texB.magFilter = this.texB.minFilter = THREE.NearestFilter;
    this.texB.generateMipmaps = false;
    this.texB.colorSpace = THREE.SRGBColorSpace;

    this.uniforms = {
      map: { value: texA },
      uSky: { value: 1 },
      uFog: { value: new THREE.Vector3(0.5, 0.7, 1) },
      uFogRange: { value: new THREE.Vector2(60, 90) },
    };
    this.matOpaque = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uAlpha: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.matWater = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uAlpha: { value: 0.72 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.world = new World(opts.seed, this.scene, this.matOpaque, this.matWater);
    this.scene.fog = new THREE.Fog(0x88bbff, 50, 90);

    const save = opts.save;
    if (save) {
      this.world.loadEdits(save.edits);
      this.tod = save.tod;
      this.health = save.health;
      this.food = save.food;
      this.yaw = save.yaw;
      this.pitch = save.pitch;
      save.inv.forEach((s, i) => (this.inv.slots[i] = s ? { ...s } : null));
      this.sel = save.sel;
      this.spawn.set(...save.spawn);
      this.flying = !!save.flying;
      for (const k in save.furnaces) this.furnaces.set(k, JSON.parse(JSON.stringify(save.furnaces[k])));
    }
    this.buildSky();
    this.buildOverlays();
    this.onResize();

    // find spawn if new
    let sx = 0,
      sz = 0;
    if (save) {
      sx = save.pos[0];
      sz = save.pos[2];
    } else {
      outer: for (let r = 0; r < 60; r++) {
        for (let a = 0; a < Math.max(1, r * 4); a++) {
          const ang = (a / Math.max(1, r * 4)) * Math.PI * 2;
          const x = Math.round(Math.cos(ang) * r * 12),
            z = Math.round(Math.sin(ang) * r * 12);
          const t = this.world.terrain(x, z);
          if (t.h >= SEA + 3 && t.h < 40 && t.biome !== 2) {
            sx = x;
            sz = z;
            break outer;
          }
        }
      }
    }
    this.body.pos.set(sx + 0.5, 50, sz + 0.5);
    if (save) this.body.pos.set(save.pos[0], save.pos[1], save.pos[2]);
    this.savedStart = !!save;
    if (this.mode === "creative" && !save) {
      const starter = [B.STONE, B.COBBLE, B.DIRT, B.PLANKS, B.GLASS, B.LOG, B.TORCH, B.LAMP, B.SAND];
      starter.forEach((id, i) => (this.inv.slots[i] = makeStack(id, 64)));
    }

    window.addEventListener("resize", this.onResize);
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("keyup", this.onKeyUp);
    document.addEventListener("mousedown", this.onMouseDown);
    document.addEventListener("mouseup", this.onMouseUp);
    document.addEventListener("mousemove", this.onMouseMove);
    document.addEventListener("wheel", this.onWheel, { passive: true });
    document.addEventListener("contextmenu", this.onCtx);
    document.addEventListener("pointerlockchange", this.onLockChange);
    document.addEventListener("pointerlockerror", this.onLockError);
    window.addEventListener("blur", this.onBlur);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }
  private savedStart = false;

  /* ------------------------------------------------------------ */
  /* setup helpers                                                 */
  /* ------------------------------------------------------------ */
  private buildSky() {
    const mkTex = (draw: (c: CanvasRenderingContext2D) => void) => {
      const c = document.createElement("canvas");
      c.width = c.height = 32;
      const ctx = c.getContext("2d")!;
      draw(ctx);
      const t = new THREE.CanvasTexture(c);
      t.magFilter = t.minFilter = THREE.NearestFilter;
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const sunTex = mkTex((c) => {
      c.fillStyle = "#ffe36a";
      c.fillRect(4, 4, 24, 24);
      c.fillStyle = "#fff6c0";
      c.fillRect(8, 8, 16, 16);
      c.fillStyle = "#ffffff";
      c.fillRect(12, 12, 8, 8);
    });
    const moonTex = mkTex((c) => {
      c.fillStyle = "#d8dde8";
      c.fillRect(6, 6, 20, 20);
      c.fillStyle = "#aab0c0";
      c.fillRect(10, 10, 5, 5);
      c.fillRect(18, 16, 6, 5);
      c.fillRect(12, 20, 4, 3);
    });
    const pm = (t: THREE.Texture) => new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.5, fog: false, side: THREE.DoubleSide });
    this.sun = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), pm(sunTex));
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(55, 55), pm(moonTex));
    const sp: number[] = [];
    const r = mulberry32(99);
    for (let i = 0; i < 900; i++) {
      const u = r() * 2 - 1,
        a = r() * Math.PI * 2,
        s = Math.sqrt(1 - u * u);
      sp.push(Math.cos(a) * s * 600, u * 600, Math.sin(a) * s * 600);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 })
    );
    this.skyGroup.add(this.sun, this.moon, this.stars);
    this.scene.add(this.skyGroup);

    // clouds
    const cc = document.createElement("canvas");
    cc.width = cc.height = 64;
    const cx = cc.getContext("2d")!;
    const rr = mulberry32(5);
    cx.fillStyle = "#fff";
    for (let i = 0; i < 22; i++) {
      const x = Math.floor(rr() * 56),
        y = Math.floor(rr() * 56),
        w = 4 + Math.floor(rr() * 10),
        h = 3 + Math.floor(rr() * 6);
      cx.fillRect(x, y, w, h);
    }
    this.cloudTex = new THREE.CanvasTexture(cc);
    this.cloudTex.wrapS = this.cloudTex.wrapT = THREE.RepeatWrapping;
    this.cloudTex.magFilter = this.cloudTex.minFilter = THREE.NearestFilter;
    this.cloudTex.repeat.set(10, 10);
    this.clouds = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600),
      new THREE.MeshBasicMaterial({ map: this.cloudTex, transparent: true, opacity: 0.8, depthWrite: false, fog: false, side: THREE.DoubleSide })
    );
    this.clouds.rotation.x = -Math.PI / 2;
    this.scene.add(this.clouds);
  }

  private buildOverlays() {
    const eg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004));
    this.sel3 = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x000000 }));
    this.sel3.visible = false;
    this.scene.add(this.sel3);
    const r = mulberry32(321);
    const order: number[] = [];
    for (let i = 0; i < 256; i++) order.push(i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (let s = 0; s < 10; s++) {
      const c = document.createElement("canvas");
      c.width = c.height = 16;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "rgba(0,0,0,0.7)";
      const n = Math.floor(((s + 1) / 10) * 150);
      for (let i = 0; i < n; i++) ctx.fillRect(order[i] % 16, Math.floor(order[i] / 16), 1, 1);
      const t = new THREE.CanvasTexture(c);
      t.magFilter = t.minFilter = THREE.NearestFilter;
      this.crackTex.push(t);
    }
    this.crackMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.006, 1.006, 1.006),
      new THREE.MeshBasicMaterial({ map: this.crackTex[0], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    this.crackMesh.visible = false;
    this.scene.add(this.crackMesh);
  }

  /* ------------------------------------------------------------ */
  /* item meshes                                                   */
  /* ------------------------------------------------------------ */
  private blockGeo(id: number) {
    let g = this.geoCache.get(id);
    if (g) return g;
    const def = DEFS[id];
    const pos: number[] = [],
      uv: number[] = [],
      col: number[] = [],
      idx: number[] = [];
    for (let f = 0; f < 6; f++) {
      const a = f >> 1,
        s = f & 1 ? -1 : 1;
      const b = AXS[a][1],
        c = AXS[a][2];
      const tile = a === 1 ? (s > 0 ? def.top : def.bottom) : def.side;
      const [u0, v0, u1, v1] = tileUV(tile);
      const order = s > 0 ? [0, 1, 2, 3] : [3, 2, 1, 0];
      const n = pos.length / 3;
      for (const o of order) {
        const i = CORN[o][0],
          j = CORN[o][1];
        const p = [0, 0, 0];
        p[a] = s > 0 ? 0.5 : -0.5;
        p[b] = i - 0.5;
        p[c] = j - 0.5;
        pos.push(p[0], p[1], p[2]);
        const u = a === 2 ? i : j,
          v = a === 2 ? j : i;
        uv.push(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
        const sh = FACE_SHADE[f];
        col.push(sh, sh, sh);
      }
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.geoCache.set(id, g);
    return g;
  }

  private iconTexture(id: number) {
    let t = this.iconTex.get(id);
    if (t) return t;
    const img = new Image();
    t = new THREE.Texture(img);
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    const tt = t;
    img.onload = () => (tt.needsUpdate = true);
    img.src = iconURL(id);
    this.iconTex.set(id, t);
    return t;
  }

  /** unit-sized object for an item (cube or flat sprite) */
  private makeItemObj(id: number): { obj: THREE.Object3D; mats: THREE.Material[]; flat: boolean } {
    if (id < 100 && !CROSS[id]) {
      const m = new THREE.MeshBasicMaterial({ map: this.texB, vertexColors: true, alphaTest: 0.5 });
      return { obj: new THREE.Mesh(this.blockGeo(id), m), mats: [m], flat: false };
    }
    const m = new THREE.MeshBasicMaterial({ map: this.iconTexture(id), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
    return { obj: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m), mats: [m], flat: true };
  }

  private updateHand() {
    const s = this.inv.slots[this.sel];
    const id = s ? s.id : 0;
    if (id === this.handId) return;
    this.handId = id;
    if (this.handObj) {
      this.handScene.remove(this.handObj);
      this.handObj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && !this.geoCache.has(id)) m.geometry.dispose?.();
      });
    }
    this.handMat.forEach((m) => m.dispose());
    const g = new THREE.Group();
    if (!id) {
      const m = new THREE.MeshBasicMaterial({ color: 0xc89870 });
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.8), m);
      arm.position.set(0.45, -0.42, -0.65);
      arm.rotation.set(0.5, -0.3, 0);
      g.add(arm);
      this.handMat = [m];
    } else {
      const { obj, mats, flat } = this.makeItemObj(id);
      if (flat) {
        obj.scale.set(0.8, 0.8, 0.8);
        obj.position.set(0.5, -0.32, -0.9);
        obj.rotation.set(0, -0.4, -0.25);
      } else {
        obj.scale.set(0.42, 0.42, 0.42);
        obj.position.set(0.52, -0.42, -0.9);
        obj.rotation.set(0.15, 0.7, 0);
      }
      g.add(obj);
      this.handMat = mats;
    }
    this.handObj = g;
    this.handScene.add(g);
  }

  /* ------------------------------------------------------------ */
  /* events                                                        */
  /* ------------------------------------------------------------ */
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }
  say(msg: string) {
    this.toast = msg;
    this.toastT = 2.5;
  }

  get paused() {
    return this.ready && this.ui === "none" && !this.dead && !this.hasLock();
  }
  hasLock() {
    return document.pointerLockElement === this.canvas || this.virtualLock;
  }
  get canControl() {
    return this.ready && this.ui === "none" && !this.dead && this.hasLock();
  }

  lock() {
    this.virtualLock = false;
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && p.catch) p.catch(() => this.onLockError());
    } catch {
      this.onLockError();
    }
  }
  private onLockError = () => {
    if (this.ready && this.ui === "none" && !this.dead) {
      this.virtualLock = true;
      this.say("Mouse capture unavailable: use arrow keys to look");
      this.emit();
    }
  };
  private onLockChange = () => {
    this.locked = document.pointerLockElement === this.canvas;
    if (!this.locked) {
      this.mouseL = this.mouseR = false;
      this.keys.clear();
    }
    this.emit();
  };
  private onBlur = () => {
    this.keys.clear();
    this.mouseL = this.mouseR = false;
  };
  private onResize = () => {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.handCam.aspect = w / h;
    this.handCam.updateProjectionMatrix();
  };
  private onCtx = (e: Event) => e.preventDefault();

  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement !== this.canvas || !this.canControl) return;
    const s = 0.0022 * this.settings.sens;
    this.yaw -= e.movementX * s;
    this.pitch -= e.movementY * s;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch));
  };
  private onWheel = (e: WheelEvent) => {
    if (!this.canControl) return;
    this.sel = (this.sel + (e.deltaY > 0 ? 1 : 8)) % 9;
    this.emit();
  };
  private onMouseDown = (e: MouseEvent) => {
    if (!this.ready) return;
    if (!this.hasLock() && this.ui === "none" && !this.dead) {
      return; // overlay handles click-to-resume
    }
    if (!this.canControl) return;
    if (e.button === 0) {
      this.mouseL = true;
      this.swing = 0.0001;
      this.tryAttack();
    } else if (e.button === 2) {
      this.mouseR = true;
      this.interact(true);
      this.placeCd = 0.25;
    } else if (e.button === 1) {
      e.preventDefault();
      this.pickBlock();
    }
  };
  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseL = false;
    if (e.button === 2) {
      this.mouseR = false;
      this.eatT = 0;
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.ready) return;
    const code = e.code;
    if (code === "F3") {
      e.preventDefault();
      this.debug = !this.debug;
      return;
    }
    if (this.ui !== "none") {
      if (code === "KeyE" || code === "Escape") {
        e.preventDefault();
        this.closeUI();
      }
      return;
    }
    if (this.dead) return;
    if (!this.hasLock()) {
      if (code === "Escape") return;
      return;
    }
    if (this.virtualLock && code === "Escape") {
      this.virtualLock = false;
      this.keys.clear();
      this.emit();
      return;
    }
    if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(code);
    const now = performance.now();
    if (code === "KeyE") this.openUI("inv");
    else if (code.startsWith("Digit")) {
      const n = parseInt(code.slice(5));
      if (n >= 1 && n <= 9) {
        this.sel = n - 1;
        this.emit();
      }
    } else if (code === "KeyQ") this.dropHeld(e.ctrlKey);
    else if (code === "Space") {
      if (this.mode === "creative" && now - this.lastSpace < 300) {
        this.flying = !this.flying;
        this.body.vel.y = 0;
      }
      this.lastSpace = now;
    } else if (code === "KeyW") {
      if (now - this.lastW < 280 && this.food > 6) this.sprinting = true;
      this.lastW = now;
    }
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private k(c: string) {
    return this.keys.has(c);
  }

  /* ------------------------------------------------------------ */
  /* UI / inventory                                                */
  /* ------------------------------------------------------------ */
  openUI(kind: UIKind, key = "") {
    if (kind === "none") return;
    this.ui = kind;
    this.craft = new Array(9).fill(null);
    this.craftResult = null;
    this.cursor = null;
    this.mouseL = this.mouseR = false;
    this.keys.clear();
    if (kind === "furnace") {
      this.furnaceKey = key;
      let f = this.furnaces.get(key);
      if (!f) {
        f = { slots: [null, null, null], burn: 0, burnMax: 1, prog: 0 };
        this.furnaces.set(key, f);
      }
      this.furnace = f;
    }
    this.virtualLock = false;
    if (document.pointerLockElement) document.exitPointerLock();
    sfx.click();
    this.emit();
  }
  closeUI() {
    if (this.ui === "none") return;
    for (let i = 0; i < 9; i++) {
      const s = this.craft[i];
      if (s) this.giveOrDrop(s);
    }
    this.craft = new Array(9).fill(null);
    if (this.cursor) {
      if (this.mode === "survival") this.giveOrDrop(this.cursor);
      this.cursor = null;
    }
    this.craftResult = null;
    this.ui = "none";
    this.furnace = null;
    this.lock();
    this.emit();
  }
  private giveOrDrop(s: Stack) {
    const left = this.inv.add(s.id, s.count, s.dur);
    if (left > 0) this.spawnItem(this.body.pos.x, this.body.pos.y + 1.2, this.body.pos.z, s.id, left, 0, s.dur);
  }
  get craftW() {
    return this.ui === "table" ? 3 : 2;
  }
  recomputeCraft() {
    const w = this.craftW;
    const ids: number[] = [];
    for (let i = 0; i < w * w; i++) ids.push(this.craft[i]?.id ?? 0);
    const r = matchRecipe(ids, w);
    this.craftResult = r ? makeStack(r.id, r.count) : null;
  }
  private arr(area: string): Slot[] {
    if (area === "craft") return this.craft;
    if (area === "f" && this.furnace) return this.furnace.slots;
    return this.inv.slots;
  }
  clickSlot(area: "inv" | "craft" | "out" | "f", i: number, button: number, shift = false) {
    sfx.click();
    if (area === "out") {
      this.takeCraft(shift);
      this.emit();
      return;
    }
    const arr = this.arr(area);
    const s = arr[i];
    const cur = this.cursor;
    if (area === "f" && i === 2) {
      if (s && (!cur || (cur.id === s.id && cur.count + s.count <= getItem(s.id).stack))) {
        this.cursor = cur ? { ...cur, count: cur.count + s.count } : s;
        arr[i] = null;
      }
      this.emit();
      return;
    }
    if (shift && s) {
      if (area === "inv") {
        // move between hotbar and main
        const range = i < 9 ? [9, 36] : [0, 9];
        let left = s.count;
        const st = getItem(s.id).stack;
        for (let pass = 0; pass < 2 && left > 0; pass++)
          for (let j = range[0]; j < range[1] && left > 0; j++) {
            const t = arr[j];
            if (pass === 0 && t && t.id === s.id && t.count < st) {
              const m = Math.min(st - t.count, left);
              t.count += m;
              left -= m;
            } else if (pass === 1 && !t) {
              arr[j] = { ...s, count: left };
              left = 0;
            }
          }
        if (left <= 0) arr[i] = null;
        else s.count = left;
      } else {
        const left = this.inv.add(s.id, s.count, s.dur);
        if (left <= 0) arr[i] = null;
        else s.count = left;
      }
      this.recomputeCraft();
      this.emit();
      return;
    }
    const stackMax = (x: Stack) => getItem(x.id).stack;
    if (button === 0) {
      if (!cur) {
        this.cursor = s;
        arr[i] = null;
      } else if (!s) {
        arr[i] = cur;
        this.cursor = null;
      } else if (s.id === cur.id && stackMax(s) > 1) {
        const m = Math.min(stackMax(s) - s.count, cur.count);
        s.count += m;
        cur.count -= m;
        if (cur.count <= 0) this.cursor = null;
      } else {
        arr[i] = cur;
        this.cursor = s;
      }
    } else {
      if (!cur) {
        if (s) {
          const half = Math.ceil(s.count / 2);
          this.cursor = { ...s, count: half };
          s.count -= half;
          if (s.count <= 0) arr[i] = null;
        }
      } else if (!s) {
        arr[i] = { id: cur.id, count: 1, dur: cur.dur };
        cur.count--;
        if (cur.count <= 0) this.cursor = null;
      } else if (s.id === cur.id && s.count < stackMax(s)) {
        s.count++;
        cur.count--;
        if (cur.count <= 0) this.cursor = null;
      } else {
        arr[i] = cur;
        this.cursor = s;
      }
    }
    this.recomputeCraft();
    this.emit();
  }
  private takeCraft(shift: boolean) {
    let guard = 0;
    do {
      const res = this.craftResult;
      if (!res) return;
      const cur = this.cursor;
      if (shift) {
        if (!this.inv.canAdd(res.id, res.count)) return;
        this.inv.add(res.id, res.count, res.dur);
      } else {
        if (cur && (cur.id !== res.id || cur.count + res.count > getItem(res.id).stack)) return;
        this.cursor = cur ? { ...cur, count: cur.count + res.count } : { ...res };
      }
      const w = this.craftW;
      for (let i = 0; i < w * w; i++) {
        const s = this.craft[i];
        if (s) {
          s.count--;
          if (s.count <= 0) this.craft[i] = null;
        }
      }
      this.recomputeCraft();
      sfx.pop();
    } while (shift && this.craftResult && ++guard < 64);
  }
  creativePick(id: number, button: number) {
    const it = getItem(id);
    const n = it.stack > 1 ? (button === 2 ? 1 : 64) : 1;
    this.cursor = makeStack(id, n);
    sfx.click();
    this.emit();
  }
  dropCursor() {
    if (!this.cursor) return;
    if (this.mode === "survival") {
      const c = this.cursor;
      this.spawnItem(this.body.pos.x, this.body.pos.y + 1.4, this.body.pos.z, c.id, c.count, 0, c.dur, true);
    }
    this.cursor = null;
    this.emit();
  }

  /* ------------------------------------------------------------ */
  /* damage / death                                                */
  /* ------------------------------------------------------------ */
  hurt(amount: number, from?: THREE.Vector3, ignoreInv = false) {
    if (this.mode === "creative" || this.dead) return;
    if (this.invuln > 0 && !ignoreInv) return;
    this.health -= amount;
    this.invuln = 0.5;
    this.hurtFlash = 0.45;
    sfx.hurt();
    if (from) {
      const dx = this.body.pos.x - from.x,
        dz = this.body.pos.z - from.z;
      const l = Math.hypot(dx, dz) || 1;
      this.body.vel.x += (dx / l) * 6;
      this.body.vel.z += (dz / l) * 6;
      this.body.vel.y = 5;
    }
    if (this.health <= 0) this.die();
  }
  private die() {
    this.health = 0;
    this.dead = true;
    sfx.death();
    for (let i = 0; i < 36; i++) {
      const s = this.inv.slots[i];
      if (s) {
        this.spawnItem(this.body.pos.x, this.body.pos.y + 1, this.body.pos.z, s.id, s.count, 0, s.dur, true);
        this.inv.slots[i] = null;
      }
    }
    this.mouseL = this.mouseR = false;
    this.keys.clear();
    if (document.pointerLockElement) document.exitPointerLock();
    this.virtualLock = false;
    this.emit();
  }
  respawn() {
    this.dead = false;
    this.health = 20;
    this.food = 20;
    this.air = 10;
    this.body.pos.copy(this.spawn);
    this.body.vel.set(0, 0, 0);
    this.fallStart = this.spawn.y;
    this.invuln = 2;
    this.lock();
    this.emit();
  }
  private exhaust(v: number) {
    if (this.mode === "survival") this.exhaustion += v;
  }

  /* ------------------------------------------------------------ */
  /* items / particles                                             */
  /* ------------------------------------------------------------ */
  spawnItem(x: number, y: number, z: number, id: number, count: number, _pad = 0, dur?: number, toss = false) {
    const { obj } = this.makeItemObj(id);
    const flat = id >= 100 || CROSS[id];
    obj.scale.setScalar(flat ? 0.45 : 0.28);
    const g = new THREE.Group();
    g.add(obj);
    const body: Body = { pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), onGround: false, hitX: false, hitZ: false };
    if (toss) {
      const dx = -Math.sin(this.yaw),
        dz = -Math.cos(this.yaw);
      body.vel.set(dx * 4.5, 3, dz * 4.5);
    } else body.vel.set((Math.random() - 0.5) * 3, 3 + Math.random() * 2, (Math.random() - 0.5) * 3);
    g.position.copy(body.pos);
    this.scene.add(g);
    this.items.push({ id, count, dur, body, obj: g, age: toss ? -0.8 : 0, spin: Math.random() * 6 });
  }

  private burst(x: number, y: number, z: number, id: number, n = 14) {
    const d = DEFS[id];
    const avg = tileAvg[d ? d.side : 0] || [128, 128, 128];
    for (let i = 0; i < n; i++) {
      const k = 0.7 + Math.random() * 0.5;
      const m = new THREE.Mesh(
        this.partGeo,
        new THREE.MeshBasicMaterial({ color: new THREE.Color(`rgb(${Math.min(255, avg[0] * k) | 0},${Math.min(255, avg[1] * k) | 0},${Math.min(255, avg[2] * k) | 0})`) })
      );
      m.position.set(x + (Math.random() - 0.5) * 0.8, y + (Math.random() - 0.5) * 0.8, z + (Math.random() - 0.5) * 0.8);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 4, (Math.random() - 0.5) * 4),
        life: 0.5 + Math.random() * 0.5,
      });
    }
  }

  /* ------------------------------------------------------------ */
  /* interaction                                                   */
  /* ------------------------------------------------------------ */
  private eye() {
    return new THREE.Vector3(this.body.pos.x, this.body.pos.y + this.eyeH, this.body.pos.z);
  }
  private dir() {
    const cp = Math.cos(this.pitch);
    return new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
  private rayMob(maxD: number) {
    const e = this.eye(),
      d = this.dir();
    let best: { mob: Mob; t: number } | null = null;
    for (const m of this.mobs) {
      const p = m.body.pos;
      const mn = [p.x - m.w / 2, p.y, p.z - m.w / 2],
        mx = [p.x + m.w / 2, p.y + m.h, p.z + m.w / 2];
      const o = [e.x, e.y, e.z],
        dd = [d.x, d.y, d.z];
      let t0 = 0,
        t1 = maxD,
        ok = true;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(dd[a]) < 1e-8) {
          if (o[a] < mn[a] || o[a] > mx[a]) ok = false;
        } else {
          let ta = (mn[a] - o[a]) / dd[a],
            tb = (mx[a] - o[a]) / dd[a];
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta);
          t1 = Math.min(t1, tb);
          if (t0 > t1) ok = false;
        }
      }
      if (ok && (!best || t0 < best.t)) best = { mob: m, t: t0 };
    }
    return best;
  }

  private heldStack() {
    return this.inv.slots[this.sel];
  }

  private breakTime(id: number): { t: number; harvest: boolean } {
    const d = DEFS[id];
    if (d.hardness < 0) return { t: Infinity, harvest: false };
    if (d.hardness === 0) return { t: 0.04, harvest: true };
    const h = this.heldStack();
    const it = h ? getItem(h.id) : null;
    const matches = !!it && !!d.tool && it.tool === d.tool;
    const harvest = d.tier === 0 || (matches && it!.tier >= d.tier);
    const speed = matches ? [2, 4, 6, 8][it!.tier - 1] : 1;
    return { t: (d.hardness * (harvest ? 1.5 : 5)) / speed, harvest };
  }

  private dropFor(id: number): { id: number; count: number } | null {
    switch (id) {
      case B.GRASS:
        return { id: B.DIRT, count: 1 };
      case B.STONE:
        return { id: B.COBBLE, count: 1 };
      case B.COAL_ORE:
        return { id: I.COAL, count: 1 };
      case B.DIAMOND_ORE:
        return { id: I.DIAMOND, count: 1 };
      case B.LEAVES: {
        const r = Math.random();
        if (r < 0.06) return { id: I.APPLE, count: 1 };
        if (r < 0.2) return { id: I.STICK, count: 1 };
        return null;
      }
      case B.GLASS:
      case B.TALLGRASS:
      case B.WATER:
      case B.LAVA:
      case B.BEDROCK:
        return null;
      default:
        return { id, count: 1 };
    }
  }

  private breakBlock(x: number, y: number, z: number, harvest: boolean) {
    const id = this.world.getBlock(x, y, z);
    if (id === 0 || DEFS[id].hardness < 0 && this.mode !== "creative") return;
    if (id === B.BEDROCK) return;
    this.world.setBlock(x, y, z, 0);
    this.burst(x + 0.5, y + 0.5, z + 0.5, id);
    sfx.dig(DEFS[id].sound);
    if (this.mode === "survival") {
      if (harvest) {
        const dr = this.dropFor(id);
        if (dr) this.spawnItem(x + 0.5, y + 0.4, z + 0.5, dr.id, dr.count);
      }
      this.exhaust(0.005);
      const h = this.heldStack();
      if (h && getItem(h.id).tool && DEFS[id].hardness > 0) this.useTool(1);
    }
    if (id === B.FURNACE) {
      const key = `${x},${y},${z}`;
      const f = this.furnaces.get(key);
      if (f) {
        f.slots.forEach((s) => s && this.spawnItem(x + 0.5, y + 0.5, z + 0.5, s.id, s.count, 0, s.dur));
        this.furnaces.delete(key);
      }
    }
    const above = this.world.getBlock(x, y + 1, z);
    if (CROSS[above]) {
      this.world.setBlock(x, y + 1, z, 0);
      this.burst(x + 0.5, y + 1.5, z + 0.5, above, 6);
      if (this.mode === "survival" && above === B.TORCH) this.spawnItem(x + 0.5, y + 1.4, z + 0.5, above, 1);
      if (this.mode === "survival" && (above === B.ROSE || above === B.DANDELION)) this.spawnItem(x + 0.5, y + 1.4, z + 0.5, above, 1);
    }
    this.world.processDirty(8);
  }

  private useTool(n: number) {
    const h = this.heldStack();
    if (!h || h.dur === undefined) return;
    h.dur -= n;
    if (h.dur <= 0) {
      this.inv.slots[this.sel] = null;
      sfx.dig("glass");
      this.say("Your tool broke!");
    }
  }

  private pickBlock() {
    const t = this.targetHit;
    if (!t) return;
    const id = t.id;
    for (let i = 0; i < 9; i++) {
      if (this.inv.slots[i]?.id === id) {
        this.sel = i;
        this.emit();
        return;
      }
    }
    if (this.mode === "creative") {
      this.inv.slots[this.sel] = makeStack(id, 64);
      this.emit();
    }
  }

  private tryAttack() {
    const bt = this.targetHit;
    const m = this.rayMob(3.6);
    if (m && (!bt || m.t < bt.dist) && this.attackCd <= 0) {
      const h = this.heldStack();
      const it = h ? getItem(h.id) : null;
      const dmg = it && it.tool ? it.dmg : 1;
      this.attackCd = 0.45;
      m.mob.damage(dmg, this.body.pos);
      sfx.hit();
      this.exhaust(0.1);
      if (it && it.tool && this.mode === "survival") this.useTool(it.tool === "sword" ? 1 : 2);
      if (m.mob.dead) this.killMob(m.mob);
    }
  }

  private killMob(m: Mob) {
    const p = m.body.pos;
    const t = m.type;
    this.burstColor(p.x, p.y + m.h / 2, p.z);
    if (this.mode === "survival") {
      if (t === "pig" || t === "cow") this.spawnItem(p.x, p.y + 0.5, p.z, I.RAW_MEAT, 1 + Math.floor(Math.random() * 2));
      if (t === "sheep") {
        this.spawnItem(p.x, p.y + 0.5, p.z, B.WOOL, 1);
        this.spawnItem(p.x, p.y + 0.5, p.z, I.RAW_MEAT, 1);
      }
      if (t === "zombie" && Math.random() < 0.7) this.spawnItem(p.x, p.y + 0.5, p.z, I.ROTTEN, 1 + Math.floor(Math.random() * 2));
      if (t === "zombie" && Math.random() < 0.08) this.spawnItem(p.x, p.y + 0.5, p.z, I.IRON_INGOT, 1);
    }
  }
  private burstColor(x: number, y: number, z: number) {
    this.burst(x, y, z, B.WOOL, 10);
  }

  private interact(first: boolean) {
    const t = this.targetHit;
    const h = this.heldStack();
    const it = h ? getItem(h.id) : null;
    if (t && first && !this.sneaking) {
      if (t.id === B.CRAFTING) {
        this.openUI("table");
        return;
      }
      if (t.id === B.FURNACE) {
        this.openUI("furnace", `${t.x},${t.y},${t.z}`);
        return;
      }
    }
    if (!h || !it) return;
    if (it.food > 0) return; // eating handled by hold
    if (!it.block || !t) return;
    let px = t.x + t.nx,
      py = t.y + t.ny,
      pz = t.z + t.nz;
    if (CROSS[t.id]) {
      px = t.x;
      py = t.y;
      pz = t.z;
    }
    if (py < 0 || py >= WH) return;
    const ex = this.world.getBlock(px, py, pz);
    if (!(ex === 0 || LIQUID[ex] || CROSS[ex])) return;
    const bid = it.block;
    if (SOLID[bid]) {
      const p = this.body.pos;
      if (px + 1 > p.x - PW / 2 && px < p.x + PW / 2 && py + 1 > p.y && py < p.y + PH && pz + 1 > p.z - PW / 2 && pz < p.z + PW / 2) return;
    }
    if (CROSS[bid] && bid !== B.TORCH) {
      const below = this.world.getBlock(px, py - 1, pz);
      if (below !== B.GRASS && below !== B.DIRT && below !== B.SAND && below !== B.SNOW) return;
    }
    this.world.setBlock(px, py, pz, bid);
    this.world.processDirty(8);
    sfx.place(DEFS[bid].sound);
    this.swing = 0.0001;
    if (this.mode === "survival") {
      h.count--;
      if (h.count <= 0) this.inv.slots[this.sel] = null;
    }
  }

  private dropHeld(all: boolean) {
    const h = this.heldStack();
    if (!h) return;
    const n = all ? h.count : 1;
    const e = this.eye();
    this.spawnItem(e.x, e.y - 0.3, e.z, h.id, n, 0, h.dur, true);
    h.count -= n;
    if (h.count <= 0) this.inv.slots[this.sel] = null;
    this.emit();
  }

  /* ------------------------------------------------------------ */
  /* per-frame update                                              */
  /* ------------------------------------------------------------ */
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
    if (!this.ready) this.loadStep();
    else this.tick(dt);
    this.render();
  };

  private loadStep() {
    const R = this.settings.renderDist;
    this.world.update(this.body.pos.x, this.body.pos.z, R, 14);
    const pcx = Math.floor(this.body.pos.x / CS),
      pcz = Math.floor(this.body.pos.z / CS);
    let ok = 0,
      total = 0;
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) {
        total++;
        const c = this.world.chunks.get(((((pcx + dx) & 0xffff) << 16) | ((pcz + dz) & 0xffff)) as number);
        if (c && c.meshed) ok++;
      }
    this.progress = ok / total;
    if (ok === total) {
      const x = Math.floor(this.body.pos.x),
        z = Math.floor(this.body.pos.z);
      if (!this.savedStart) {
        let y = WH - 1;
        while (y > 0 && !SOLID[this.world.getBlock(x, y, z)]) y--;
        this.body.pos.set(x + 0.5, y + 1.01, z + 0.5);
        this.spawn.copy(this.body.pos);
        for (let i = 0; i < 8; i++) this.trySpawnAnimal(6, 30);
      } else {
        // make sure we aren't stuck inside terrain
        let guard = 0;
        while (collides(this.world, this.body.pos.x, this.body.pos.y, this.body.pos.z, PW, PH) && guard++ < 64) this.body.pos.y += 1;
      }
      this.fallStart = this.body.pos.y;
      this.ready = true;
      this.emit();
    }
  }

  private tick(dt: number) {
    const R = this.settings.renderDist;
    this.world.update(this.body.pos.x, this.body.pos.z, R, 5);

    // time
    this.tod = (this.tod + dt / DAY_LEN) % 1;

    if (!this.dead) this.updatePlayer(dt);
    this.updateInteraction(dt);
    this.updateMobs(dt);
    this.updateItems(dt);
    this.updateParticles(dt);
    this.furnaces.forEach((f) => tickFurnace(f, dt));
    if (this.ui === "furnace" && this.version % 1 === 0 && this.furnace) this.emit();

    // timers
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.attackCd -= dt;
    if (this.toastT > 0) this.toastT -= dt;
    if (this.swing > 0) {
      this.swing += dt * 4.5;
      if (this.swing >= 1) this.swing = this.mouseL ? 0.0001 : 0;
    }
    this.saveT += dt;
    if (this.saveT > 45) {
      this.saveT = 0;
      this.save();
    }
  }

  private updatePlayer(dt: number) {
    const b = this.body;
    const ctl = this.canControl;
    const fwd = ctl ? (this.k("KeyW") ? 1 : 0) - (this.k("KeyS") ? 1 : 0) : 0;
    const str = ctl ? (this.k("KeyD") ? 1 : 0) - (this.k("KeyA") ? 1 : 0) : 0;
    if (ctl) {
      if (this.k("ArrowLeft")) this.yaw += 2.2 * dt * this.settings.sens;
      if (this.k("ArrowRight")) this.yaw -= 2.2 * dt * this.settings.sens;
      if (this.k("ArrowUp")) this.pitch = Math.min(1.55, this.pitch + 1.6 * dt);
      if (this.k("ArrowDown")) this.pitch = Math.max(-1.55, this.pitch - 1.6 * dt);
    }
    this.sneaking = ctl && (this.k("ShiftLeft") || this.k("ShiftRight")) && !this.flying;
    if (fwd <= 0) this.sprinting = false;
    if (ctl && (this.k("ControlLeft") || this.k("KeyR")) && fwd > 0 && this.food > 6) this.sprinting = true;
    if (this.sneaking || this.food <= 6 && this.mode === "survival") this.sprinting = false;

    const feet = this.world.getBlock(Math.floor(b.pos.x), Math.floor(b.pos.y + 0.3), Math.floor(b.pos.z));
    const head = this.world.getBlock(Math.floor(b.pos.x), Math.floor(b.pos.y + this.eyeH), Math.floor(b.pos.z));
    const wasWater = this.inWater;
    this.inWater = feet === B.WATER;
    this.inLava = feet === B.LAVA || this.world.getBlock(Math.floor(b.pos.x), Math.floor(b.pos.y + 1), Math.floor(b.pos.z)) === B.LAVA;
    this.headWater = head === B.WATER;
    if (this.inWater && !wasWater && b.vel.y < -3) sfx.splash();

    let speed = 4.3;
    if (this.sprinting) speed = 5.7;
    if (this.sneaking) speed = 1.6;
    if (this.flying) speed = this.sprinting || this.k("ControlLeft") ? 20 : 10.5;
    if (this.inWater || this.inLava) speed *= this.inLava ? 0.3 : 0.55;

    const sy = Math.sin(this.yaw),
      cy = Math.cos(this.yaw);
    let wx = -sy * fwd + cy * str,
      wz = -cy * fwd - sy * str;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) {
      wx /= wl;
      wz /= wl;
    }
    const k = 1 - Math.exp(-(this.flying ? 8 : b.onGround ? 14 : this.inWater ? 6 : 2.6) * dt);
    b.vel.x += (wx * speed - b.vel.x) * k;
    b.vel.z += (wz * speed - b.vel.z) * k;

    const space = ctl && this.k("Space");
    if (this.flying) {
      const up = (space ? 1 : 0) - (ctl && (this.k("ShiftLeft") || this.k("ShiftRight")) ? 1 : 0);
      const target = up * (this.k("ControlLeft") ? 14 : 8);
      b.vel.y += (target - b.vel.y) * (1 - Math.exp(-10 * dt));
      if (b.onGround && up < 0) this.flying = false;
    } else if (this.inWater || this.inLava) {
      b.vel.y -= (this.inLava ? 8 : 12) * dt;
      if (space) b.vel.y += (this.inLava ? 18 : 24) * dt;
      b.vel.y = Math.max(-4, Math.min(this.inLava ? 2.2 : 3.6, b.vel.y));
      b.vel.y *= Math.exp(-1.2 * dt);
    } else {
      b.vel.y -= 28 * dt;
      if (b.vel.y < -55) b.vel.y = -55;
      if (space && b.onGround) {
        b.vel.y = 8.4;
        this.exhaust(this.sprinting ? 0.2 : 0.05);
      }
    }
    const px = b.pos.x,
      pz = b.pos.z;
    moveBody(this.world, b, PW, PH, dt, this.sneaking && b.onGround);
    // eye height smoothing
    const eyeT = this.sneaking ? 1.38 : 1.62;
    this.eyeH += (eyeT - this.eyeH) * (1 - Math.exp(-14 * dt));

    const moved = Math.hypot(b.pos.x - px, b.pos.z - pz);
    if (b.onGround && !this.flying && !this.inWater) {
      this.stepDist += moved;
      if (this.stepDist > (this.sprinting ? 2.4 : 1.9)) {
        this.stepDist = 0;
        const below = this.world.getBlock(Math.floor(b.pos.x), Math.floor(b.pos.y - 0.2), Math.floor(b.pos.z));
        sfx.step(DEFS[below]?.sound ?? "stone");
      }
      if (this.sprinting) this.exhaust(moved * 0.1);
    }
    this.bobT += moved * 6;

    // fall damage
    if (this.flying || this.inWater || this.inLava) this.fallStart = b.pos.y;
    else if (!b.onGround) {
      if (b.pos.y > this.fallStart) this.fallStart = b.pos.y;
    } else {
      const fall = this.fallStart - b.pos.y;
      if (fall > 3.2) this.hurt(Math.floor(fall - 3), undefined, true);
      this.fallStart = b.pos.y;
    }
    if (b.pos.y < -20) {
      this.hurt(100, undefined, true);
    }

    // air
    if (this.headWater && this.mode === "survival") {
      this.air -= dt;
      if (this.air < -0.01) {
        this.air = 0;
        this.starveT += dt;
        if (this.starveT > 1) {
          this.starveT = 0;
          this.hurt(2, undefined, true);
        }
      }
    } else this.air = Math.min(10, this.air + dt * 5);
    if (this.inLava) {
      this.lavaT += dt;
      if (this.lavaT > 0.5) {
        this.lavaT = 0;
        this.hurt(4, undefined, true);
      }
    }

    // hunger
    if (this.mode === "survival") {
      this.exhaust(dt * 0.02);
      if (this.exhaustion >= 4) {
        this.exhaustion -= 4;
        this.food = Math.max(0, this.food - 1);
      }
      if (this.food >= 18 && this.health < 20) {
        this.regenT += dt;
        if (this.regenT > 3) {
          this.regenT = 0;
          this.health = Math.min(20, this.health + 1);
          this.exhaust(1.5);
        }
      } else if (this.food <= 0) {
        this.regenT += dt;
        if (this.regenT > 4) {
          this.regenT = 0;
          if (this.health > 1) this.hurt(1, undefined, true);
        }
      } else this.regenT = 0;
    } else {
      this.health = 20;
      this.food = 20;
    }
  }

  private updateInteraction(dt: number) {
    const e = this.eye(),
      d = this.dir();
    const reach = this.mode === "creative" ? 6 : 5;
    const t = this.dead || this.ui !== "none" ? null : this.world.raycast(e.x, e.y, e.z, d.x, d.y, d.z, reach);
    this.targetHit = t;
    if (t) {
      this.sel3.visible = true;
      this.sel3.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
    } else this.sel3.visible = false;

    const ctl = this.canControl;
    const mobHit = ctl ? this.rayMob(3.6) : null;
    const mobFirst = !!mobHit && (!t || mobHit.t < t.dist);

    if (ctl && this.mouseL && t && !mobFirst) {
      const key = `${t.x},${t.y},${t.z}`;
      if (key !== this.breakKey) {
        this.breakKey = key;
        this.breakProg = 0;
        this.breakCd = 0;
      }
      if (this.mode === "creative") {
        this.breakCd -= dt;
        if (this.breakCd <= 0) {
          this.breakCd = 0.22;
          this.breakBlock(t.x, t.y, t.z, false);
          this.breakKey = "";
        }
      } else {
        const bt = this.breakTime(t.id);
        if (isFinite(bt.t)) {
          this.breakProg += dt / bt.t;
          this.digT -= dt;
          if (this.digT <= 0) {
            this.digT = 0.22;
            sfx.step(DEFS[t.id].sound);
            this.burst(t.x + 0.5 + t.nx * 0.5, t.y + 0.5 + t.ny * 0.5, t.z + 0.5 + t.nz * 0.5, t.id, 2);
          }
          if (this.breakProg >= 1) {
            this.breakBlock(t.x, t.y, t.z, bt.harvest);
            this.breakProg = 0;
            this.breakKey = "";
          }
        }
      }
      if (this.swing === 0) this.swing = 0.0001;
    } else {
      this.breakProg = 0;
      this.breakKey = "";
    }
    if (ctl && this.mouseL && mobFirst && this.attackCd <= 0) this.tryAttack();

    if (this.breakProg > 0.02 && t) {
      this.crackMesh.visible = true;
      this.crackMesh.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
      (this.crackMesh.material as THREE.MeshBasicMaterial).map = this.crackTex[Math.min(9, Math.floor(this.breakProg * 10))];
    } else this.crackMesh.visible = false;

    // place repeat / eat
    const h = this.heldStack();
    const it = h ? getItem(h.id) : null;
    if (ctl && this.mouseR) {
      if (it && it.food > 0 && (this.food < 20 || this.mode === "creative")) {
        this.eatT += dt;
        if (this.eatT % 0.3 < dt) sfx.eat();
        if (this.eatT >= 1.4) {
          this.eatT = 0;
          this.food = Math.min(20, this.food + it.food);
          if (this.mode === "survival") {
            h!.count--;
            if (h!.count <= 0) this.inv.slots[this.sel] = null;
          }
          sfx.pop();
        }
      } else {
        this.eatT = 0;
        this.placeCd -= dt;
        if (this.placeCd <= 0) {
          this.placeCd = 0.22;
          this.interact(false);
        }
      }
    }
  }

  private mobLight(x: number, y: number, z: number) {
    const exposed = y >= this.world.topY(Math.floor(x), Math.floor(z));
    return 0.3 + 0.7 * (exposed ? 0.1 + 0.9 * this.daylight : 0.3);
  }

  private trySpawnAnimal(minR: number, maxR: number) {
    const ang = Math.random() * Math.PI * 2,
      r = minR + Math.random() * (maxR - minR);
    const x = Math.floor(this.body.pos.x + Math.cos(ang) * r),
      z = Math.floor(this.body.pos.z + Math.sin(ang) * r);
    if (!this.world.isLoaded(x, z)) return;
    const top = this.world.topY(x, z);
    if (top < SEA) return;
    if (this.world.getBlock(x, top, z) !== B.GRASS) return;
    if (this.world.getBlock(x, top + 1, z) !== 0 && !CROSS[this.world.getBlock(x, top + 1, z)]) return;
    if (this.world.getBlock(x, top + 2, z) !== 0) return;
    const types: MobType[] = ["pig", "cow", "sheep", "sheep", "pig", "cow"];
    this.addMob(types[Math.floor(Math.random() * types.length)], x + 0.5, top + 1.01, z + 0.5);
  }
  private trySpawnZombie() {
    const ang = Math.random() * Math.PI * 2,
      r = 16 + Math.random() * 16;
    const x = Math.floor(this.body.pos.x + Math.cos(ang) * r),
      z = Math.floor(this.body.pos.z + Math.sin(ang) * r);
    if (!this.world.isLoaded(x, z)) return;
    const top = this.world.topY(x, z);
    if (top < SEA - 1) return;
    if (!SOLID[this.world.getBlock(x, top, z)]) return;
    if (this.world.getBlock(x, top + 1, z) !== 0 || this.world.getBlock(x, top + 2, z) !== 0) return;
    this.addMob("zombie", x + 0.5, top + 1.01, z + 0.5);
  }
  private addMob(t: MobType, x: number, y: number, z: number) {
    const m = new Mob(t, x, y, z);
    this.scene.add(m.group);
    this.mobs.push(m);
  }

  private updateMobs(dt: number) {
    const sunH = Math.sin(this.tod * Math.PI * 2);
    this.daylight = Math.max(0, Math.min(1, (sunH + 0.12) / 0.34));
    this.spawnT += dt;
    if (this.spawnT > 1.5) {
      this.spawnT = 0;
      const passive = this.mobs.filter((m) => m.type !== "zombie").length;
      const zombies = this.mobs.length - passive;
      if (passive < 12) for (let i = 0; i < 3; i++) this.trySpawnAnimal(18, 40);
      if (this.mode === "survival" && this.daylight < 0.4 && zombies < 8) this.trySpawnZombie();
    }
    const ctx: MobCtx = {
      world: this.world,
      player: this.body.pos,
      playerAlive: !this.dead,
      survival: this.mode === "survival",
      daylight: this.daylight,
      hurtPlayer: (a, from) => this.hurt(a, from),
      light: (x, y, z) => this.mobLight(x, y, z),
      sound: (t) => (t === "pig" ? sfx.oink() : t === "zombie" ? sfx.groan() : sfx.moo()),
    };
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      const dx = m.body.pos.x - this.body.pos.x,
        dz = m.body.pos.z - this.body.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 90 || (m.type === "zombie" && dist > 64)) {
        m.dead = true;
        m.hp = 1;
        this.removeMob(i);
        continue;
      }
      if (!this.world.isLoaded(Math.floor(m.body.pos.x), Math.floor(m.body.pos.z))) continue;
      m.update(dt, ctx);
      if (m.dead) {
        if (m.hp <= 0) this.killMob(m);
        this.removeMob(i);
      }
    }
  }
  private removeMob(i: number) {
    const m = this.mobs[i];
    this.scene.remove(m.group);
    m.dispose();
    this.mobs.splice(i, 1);
  }

  private updateItems(dt: number) {
    const p = this.body.pos;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const b = it.body;
      const bl = this.world.getBlock(Math.floor(b.pos.x), Math.floor(b.pos.y + 0.1), Math.floor(b.pos.z));
      if (LIQUID[bl]) {
        b.vel.y += 20 * dt;
        b.vel.y *= Math.exp(-3 * dt);
        b.vel.x *= Math.exp(-2 * dt);
        b.vel.z *= Math.exp(-2 * dt);
      } else b.vel.y -= 24 * dt;
      moveBody(this.world, b, 0.25, 0.25, dt);
      if (b.onGround) {
        b.vel.x *= Math.exp(-8 * dt);
        b.vel.z *= Math.exp(-8 * dt);
      }
      it.spin += dt * 2;
      it.obj.position.set(b.pos.x, b.pos.y + 0.22 + Math.sin(it.spin * 1.5) * 0.04, b.pos.z);
      it.obj.rotation.y = it.spin;
      if (it.age > 300 || b.pos.y < -10) {
        this.removeItem(i);
        continue;
      }
      if (!this.dead && this.mode === "survival" && it.age > 0.5) {
        const dx = p.x - b.pos.x,
          dy = p.y + 0.9 - b.pos.y,
          dz = p.z - b.pos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 2.2 * 2.2 && this.inv.canAdd(it.id, 1)) {
          const l = Math.sqrt(d2) || 1;
          b.vel.x += (dx / l) * 30 * dt;
          b.vel.z += (dz / l) * 30 * dt;
          b.vel.y += (dy / l) * 30 * dt + 20 * dt;
        }
        if (d2 < 1.2 * 1.2) {
          const left = this.inv.add(it.id, it.count, it.dur);
          if (left < it.count) {
            sfx.pop();
            this.emit();
          }
          if (left <= 0) this.removeItem(i);
          else it.count = left;
        }
      }
    }
  }
  private removeItem(i: number) {
    const it = this.items[i];
    this.scene.remove(it.obj);
    this.items.splice(i, 1);
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  /* ------------------------------------------------------------ */
  /* render                                                        */
  /* ------------------------------------------------------------ */
  private render() {
    const cam = this.camera;
    const b = this.body;
    cam.position.set(b.pos.x, b.pos.y + this.eyeH, b.pos.z);
    cam.rotation.set(this.pitch, this.yaw, 0);
    const targetFov = this.settings.fov * (this.sprinting ? 1.12 : 1) * (this.flying && b.vel.length() > 12 ? 1.1 : 1);
    cam.fov += (targetFov - cam.fov) * 0.15;
    cam.updateProjectionMatrix();

    // sky
    const ang = this.tod * Math.PI * 2;
    const sunH = Math.sin(ang);
    const day = Math.max(0, Math.min(1, (sunH + 0.12) / 0.34));
    const lerp = (a: number, c: number, t: number) => a + (c - a) * t;
    const nightC = [0.025, 0.035, 0.1],
      dayC = [0.5, 0.74, 0.98],
      setC = [0.95, 0.55, 0.38];
    const sf = Math.max(0, 1 - Math.abs(sunH) / 0.28) * 0.65;
    let c = [0, 1, 2].map((i) => lerp(lerp(nightC[i], dayC[i], day), setC[i], sf));
    let fogNear = Math.max(16, this.settings.renderDist * CS * 0.55),
      fogFar = Math.max(32, this.settings.renderDist * CS - 6);
    const headId = this.world.getBlock(Math.floor(cam.position.x), Math.floor(cam.position.y), Math.floor(cam.position.z));
    const uw = headId === B.WATER,
      lv = headId === B.LAVA;
    if (uw) {
      c = [0.08 * (0.3 + day), 0.22 * (0.3 + day * 0.9), 0.42 * (0.3 + day * 0.8)];
      fogNear = 0;
      fogFar = 22;
    } else if (lv) {
      c = [0.75, 0.25, 0.04];
      fogNear = 0;
      fogFar = 3.5;
    }
    this.fogColor.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
    this.renderer.setClearColor(this.fogColor);
    (this.scene.fog as THREE.Fog).color.copy(this.fogColor);
    (this.scene.fog as THREE.Fog).near = fogNear;
    (this.scene.fog as THREE.Fog).far = fogFar;
    (this.uniforms.uFog.value as THREE.Vector3).set(c[0], c[1], c[2]);
    (this.uniforms.uFogRange.value as THREE.Vector2).set(fogNear, fogFar);
    const sky = 0.16 + 0.84 * day;
    this.uniforms.uSky.value = sky;

    this.skyGroup.position.copy(cam.position);
    this.skyGroup.rotation.z = 0;
    this.sun.position.set(Math.cos(ang) * 450, Math.sin(ang) * 450, 60);
    this.moon.position.set(-Math.cos(ang) * 450, -Math.sin(ang) * 450, -60);
    this.sun.lookAt(cam.position);
    this.moon.lookAt(cam.position);
    this.stars.rotation.z = ang;
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - day * 1.6);
    this.stars.visible = !uw;
    this.sun.visible = this.moon.visible = !uw;
    this.clouds.position.set(cam.position.x, 78, cam.position.z);
    this.cloudTex.offset.set(cam.position.x / 160 + performance.now() * 0.000004, -cam.position.z / 160);
    (this.clouds.material as THREE.MeshBasicMaterial).color.setScalar(0.35 + 0.65 * day);
    this.clouds.visible = !uw;

    // hand
    this.updateHand();
    const hs = this.heldStack();
    const hl = this.hasLight(hs ? hs.id : 0) ? 1 : this.mobLight(b.pos.x, b.pos.y + 1, b.pos.z);
    this.handMat.forEach((m) => (m as THREE.MeshBasicMaterial).color?.setScalar(Math.min(1, hl)));
    if (this.handObj) {
      const bob = Math.hypot(b.vel.x, b.vel.z) > 0.5 && b.onGround ? 1 : 0;
      const sw = this.swing > 0 ? Math.sin(this.swing * Math.PI) : 0;
      this.handObj.position.set(Math.sin(this.bobT) * 0.012 * bob - sw * 0.15, Math.abs(Math.cos(this.bobT)) * -0.016 * bob - sw * 0.1, sw * -0.2);
      this.handObj.rotation.set(-sw * 0.9, sw * 0.3, 0);
      this.handObj.visible = this.ui === "none" && !this.dead;
    }

    this.renderer.clear();
    this.renderer.render(this.scene, cam);
    this.renderer.clearDepth();
    this.renderer.render(this.handScene, this.handCam);
  }
  private hasLight(id: number) {
    return id > 0 && id < 100 && LIGHT[id] > 0;
  }

  /* ------------------------------------------------------------ */
  /* export                                                        */
  /* ------------------------------------------------------------ */
  getHud(): Hud {
    const t = this.targetHit;
    const hs = this.heldStack();
    const hrs = Math.floor(((this.tod * 24 + 6) % 24));
    const mins = Math.floor((((this.tod * 24 + 6) % 24) - hrs) * 60);
    const bx = Math.floor(this.body.pos.x),
      bz = Math.floor(this.body.pos.z);
    return {
      health: this.health,
      food: this.food,
      air: this.air,
      sel: this.sel,
      hotbar: this.inv.slots.slice(0, 9).map((s) => (s ? { ...s } : null)),
      fps: Math.round(this.fps),
      pos: [this.body.pos.x, this.body.pos.y, this.body.pos.z],
      mode: this.mode,
      flying: this.flying,
      underwater: this.headWater && this.camera.position.y < 200,
      lava: this.world.getBlock(Math.floor(this.camera.position.x), Math.floor(this.camera.position.y), Math.floor(this.camera.position.z)) === B.LAVA,
      hurt: this.hurtFlash,
      ui: this.ui,
      locked: this.hasLock(),
      dead: this.dead,
      ready: this.ready,
      progress: this.progress,
      target: t ? DEFS[t.id].name + ` (${t.x}, ${t.y}, ${t.z})` : "",
      heldName: hs ? getItem(hs.id).name : "",
      debug: this.debug,
      clock: `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}`,
      chunks: this.world.chunks.size,
      mobs: this.mobs.length,
      biome: BIOME_NAMES[this.world.terrain(bx, bz).biome],
      eat: this.eatT / 1.4,
      night: this.daylight < 0.3,
      noLock: this.virtualLock,
      toast: this.toastT > 0 ? this.toast : "",
    };
  }

  serialize(): SaveData {
    const fur: SaveData["furnaces"] = {};
    this.furnaces.forEach((f, k) => (fur[k] = JSON.parse(JSON.stringify(f))));
    return {
      v: 1,
      seed: this.world.seed,
      mode: this.mode,
      edits: this.world.serializeEdits(),
      pos: [this.body.pos.x, this.body.pos.y, this.body.pos.z],
      yaw: this.yaw,
      pitch: this.pitch,
      tod: this.tod,
      health: this.dead ? 20 : this.health,
      food: this.food,
      inv: this.inv.slots.map((s) => (s ? { ...s } : null)),
      sel: this.sel,
      spawn: [this.spawn.x, this.spawn.y, this.spawn.z],
      furnaces: fur,
      flying: this.flying,
    };
  }

  save() {
    if (!this.ready) return false;
    try {
      localStorage.setItem("blockcraft_world_v1", JSON.stringify(this.serialize()));
      this.say("World saved");
      return true;
    } catch {
      this.say("Could not save (storage full)");
      return false;
    }
  }

  setSettings(s: Settings) {
    this.settings = { ...s };
    setVolume(s.volume);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("keyup", this.onKeyUp);
    document.removeEventListener("mousedown", this.onMouseDown);
    document.removeEventListener("mouseup", this.onMouseUp);
    document.removeEventListener("mousemove", this.onMouseMove);
    document.removeEventListener("wheel", this.onWheel);
    document.removeEventListener("contextmenu", this.onCtx);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    document.removeEventListener("pointerlockerror", this.onLockError);
    window.removeEventListener("blur", this.onBlur);
    if (document.pointerLockElement) document.exitPointerLock();
    this.mobs.forEach((m) => m.dispose());
    this.world.dispose();
    this.renderer.dispose();
  }
}
