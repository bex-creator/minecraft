import * as THREE from "three";
import type { World } from "./world";
import { LIQUID, B } from "./blocks";

export type MobType = "pig" | "cow" | "sheep" | "zombie";

export interface Body {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  onGround: boolean;
  hitX: boolean;
  hitZ: boolean;
}

function intersects(world: World, px: number, py: number, pz: number, w: number, h: number) {
  const hw = w / 2;
  const x0 = Math.floor(px - hw),
    x1 = Math.floor(px + hw - 1e-6);
  const y0 = Math.floor(py),
    y1 = Math.floor(py + h - 1e-6);
  const z0 = Math.floor(pz - hw),
    z1 = Math.floor(pz + hw - 1e-6);
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (world.isSolid(x, y, z)) return true;
  return false;
}

export function moveBody(world: World, b: Body, w: number, h: number, dt: number, edgeSafe = false) {
  const { pos, vel } = b;
  const maxV = Math.max(Math.abs(vel.x), Math.abs(vel.y), Math.abs(vel.z));
  const steps = Math.max(1, Math.ceil((maxV * dt) / 0.4));
  const sdt = dt / steps;
  b.onGround = false;
  b.hitX = b.hitZ = false;
  const hw = w / 2;
  for (let s = 0; s < steps; s++) {
    // Y
    let d = vel.y * sdt;
    if (d !== 0) {
      pos.y += d;
      if (intersects(world, pos.x, pos.y, pos.z, w, h)) {
        if (d < 0) {
          pos.y = Math.floor(pos.y) + 1;
          b.onGround = true;
        } else pos.y = Math.floor(pos.y + h) - h - 1e-4;
        vel.y = 0;
      }
    }
    // X
    d = vel.x * sdt;
    if (d !== 0) {
      const ox = pos.x;
      pos.x += d;
      if (intersects(world, pos.x, pos.y, pos.z, w, h)) {
        pos.x = d > 0 ? Math.floor(pos.x + hw) - hw - 1e-4 : Math.floor(pos.x - hw) + 1 + hw + 1e-4;
        vel.x = 0;
        b.hitX = true;
      } else if (edgeSafe && !intersects(world, pos.x, pos.y - 0.6, pos.z, w, h)) {
        pos.x = ox;
        vel.x = 0;
      }
    }
    // Z
    d = vel.z * sdt;
    if (d !== 0) {
      const oz = pos.z;
      pos.z += d;
      if (intersects(world, pos.x, pos.y, pos.z, w, h)) {
        pos.z = d > 0 ? Math.floor(pos.z + hw) - hw - 1e-4 : Math.floor(pos.z - hw) + 1 + hw + 1e-4;
        vel.z = 0;
        b.hitZ = true;
      } else if (edgeSafe && !intersects(world, pos.x, pos.y - 0.6, pos.z, w, h)) {
        pos.z = oz;
        vel.z = 0;
      }
    }
  }
  return b;
}

export function collides(world: World, x: number, y: number, z: number, w: number, h: number) {
  return intersects(world, x, y, z, w, h);
}

interface Spec {
  w: number;
  h: number;
  hp: number;
  speed: number;
}
const SPECS: Record<MobType, Spec> = {
  pig: { w: 0.8, h: 0.9, hp: 10, speed: 1.2 },
  cow: { w: 0.9, h: 1.4, hp: 10, speed: 1.1 },
  sheep: { w: 0.9, h: 1.3, hp: 8, speed: 1.1 },
  zombie: { w: 0.6, h: 1.8, hp: 20, speed: 2.6 },
};

export interface MobCtx {
  world: World;
  player: THREE.Vector3;
  playerAlive: boolean;
  survival: boolean;
  daylight: number;
  hurtPlayer: (amount: number, from: THREE.Vector3) => void;
  light: (x: number, y: number, z: number) => number;
  sound: (t: MobType) => void;
}

export class Mob {
  type: MobType;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  speed: number;
  body: Body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: false, hitX: false, hitZ: false };
  yaw = Math.random() * Math.PI * 2;
  group = new THREE.Group();
  legs: THREE.Object3D[] = [];
  arms: THREE.Object3D[] = [];
  mats: { m: THREE.MeshBasicMaterial; base: THREE.Color }[] = [];
  hurt = 0;
  flee = 0;
  wanderT = 0;
  wanderAng = 0;
  moving = false;
  attackCd = 0;
  anim = 0;
  burn = 0;
  dead = false;
  soundT = 5 + Math.random() * 20;

  constructor(type: MobType, x: number, y: number, z: number) {
    this.type = type;
    const sp = SPECS[type];
    this.w = sp.w;
    this.h = sp.h;
    this.hp = this.maxHp = sp.hp;
    this.speed = sp.speed;
    this.body.pos.set(x, y, z);
    this.build();
  }

  private part(w: number, h: number, d: number, color: number, x: number, y: number, z: number, parent: THREE.Object3D = this.group) {
    const mat = new THREE.MeshBasicMaterial({ color });
    this.mats.push({ m: mat, base: mat.color.clone() });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  private pivot(x: number, y: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    this.group.add(g);
    return g;
  }

  private build() {
    const t = this.type;
    if (t === "pig") {
      this.part(0.7, 0.55, 1.0, 0xf0a0aa, 0, 0.58, 0);
      this.part(0.52, 0.46, 0.46, 0xf3a9b2, 0, 0.72, 0.62);
      this.part(0.26, 0.2, 0.1, 0xd9808c, 0, 0.66, 0.88);
      this.part(0.06, 0.06, 0.02, 0x222222, 0.14, 0.8, 0.86);
      this.part(0.06, 0.06, 0.02, 0x222222, -0.14, 0.8, 0.86);
      for (const [x, z] of [[0.22, 0.32], [-0.22, 0.32], [0.22, -0.32], [-0.22, -0.32]]) {
        const p = this.pivot(x, 0.32, z);
        this.part(0.2, 0.32, 0.2, 0xe08f9a, 0, -0.16, 0, p);
        this.legs.push(p);
      }
    } else if (t === "cow") {
      this.part(0.8, 0.72, 1.3, 0x4a3224, 0, 0.98, 0);
      this.part(0.4, 0.3, 0.02, 0xf2f0ea, 0.2, 1.1, 0.0);
      this.part(0.3, 0.3, 0.02, 0xf2f0ea, -0.35, 1.2, -0.3);
      this.part(0.52, 0.5, 0.46, 0x3d2a1e, 0, 1.28, 0.84);
      this.part(0.3, 0.2, 0.1, 0xd9bda8, 0, 1.18, 1.1);
      this.part(0.08, 0.2, 0.08, 0xeeeedd, 0.22, 1.6, 0.8);
      this.part(0.08, 0.2, 0.08, 0xeeeedd, -0.22, 1.6, 0.8);
      for (const [x, z] of [[0.26, 0.45], [-0.26, 0.45], [0.26, -0.45], [-0.26, -0.45]]) {
        const p = this.pivot(x, 0.62, z);
        this.part(0.2, 0.62, 0.2, 0x3b281c, 0, -0.31, 0, p);
        this.legs.push(p);
      }
    } else if (t === "sheep") {
      this.part(0.85, 0.75, 1.1, 0xf0eeea, 0, 0.92, 0);
      this.part(0.44, 0.44, 0.44, 0x4a3f38, 0, 1.12, 0.75);
      this.part(0.5, 0.2, 0.3, 0xf0eeea, 0, 1.38, 0.68);
      for (const [x, z] of [[0.24, 0.38], [-0.24, 0.38], [0.24, -0.38], [-0.24, -0.38]]) {
        const p = this.pivot(x, 0.55, z);
        this.part(0.2, 0.55, 0.2, 0x4a3f38, 0, -0.27, 0, p);
        this.legs.push(p);
      }
    } else {
      this.part(0.5, 0.75, 0.26, 0x2f8f8f, 0, 1.12, 0);
      this.part(0.5, 0.5, 0.5, 0x6aa84f, 0, 1.75, 0);
      this.part(0.08, 0.08, 0.02, 0x111111, 0.12, 1.78, 0.26);
      this.part(0.08, 0.08, 0.02, 0x111111, -0.12, 1.78, 0.26);
      for (const x of [0.14, -0.14]) {
        const p = this.pivot(x, 0.75, 0);
        this.part(0.25, 0.75, 0.25, 0x3b3f8a, 0, -0.375, 0, p);
        this.legs.push(p);
      }
      for (const x of [0.37, -0.37]) {
        const p = this.pivot(x, 1.42, 0);
        this.part(0.22, 0.72, 0.22, 0x6aa84f, 0, -0.3, 0, p);
        p.rotation.x = -Math.PI / 2;
        this.arms.push(p);
      }
    }
    this.group.position.copy(this.body.pos);
  }

  damage(amount: number, from: THREE.Vector3) {
    this.hp -= amount;
    this.hurt = 0.4;
    const dx = this.body.pos.x - from.x,
      dz = this.body.pos.z - from.z;
    const l = Math.hypot(dx, dz) || 1;
    this.body.vel.x = (dx / l) * 6;
    this.body.vel.z = (dz / l) * 6;
    this.body.vel.y = 5;
    if (this.type !== "zombie") this.flee = 4;
    if (this.hp <= 0) this.dead = true;
  }

  update(dt: number, ctx: MobCtx) {
    const b = this.body;
    const px = ctx.player.x - b.pos.x,
      pz = ctx.player.z - b.pos.z;
    const dist = Math.hypot(px, pz);
    let wantX = 0,
      wantZ = 0,
      spd = this.speed;
    this.hurt = Math.max(0, this.hurt - dt);
    this.attackCd -= dt;
    this.soundT -= dt;
    if (this.soundT <= 0) {
      this.soundT = 8 + Math.random() * 20;
      if (dist < 16) ctx.sound(this.type);
    }
    if (this.type === "zombie") {
      if (ctx.survival && ctx.playerAlive && dist < 24) {
        wantX = px / (dist || 1);
        wantZ = pz / (dist || 1);
        this.yaw = Math.atan2(px, pz);
        if (dist < 1.1 && Math.abs(ctx.player.y - b.pos.y) < 1.6 && this.attackCd <= 0) {
          this.attackCd = 1;
          ctx.hurtPlayer(3, b.pos);
        }
        if (dist < 0.9) {
          wantX = 0;
          wantZ = 0;
        }
      } else {
        this.wanderT -= dt;
        if (this.wanderT <= 0) {
          this.wanderT = 2 + Math.random() * 4;
          this.wanderAng = Math.random() < 0.4 ? -1 : Math.random() * Math.PI * 2;
        }
        if (this.wanderAng >= 0) {
          wantX = Math.sin(this.wanderAng) * 0.5;
          wantZ = Math.cos(this.wanderAng) * 0.5;
          this.yaw = this.wanderAng;
        }
      }
      // burn in daylight
      const exposed = ctx.world.topY(Math.floor(b.pos.x), Math.floor(b.pos.z)) < b.pos.y;
      if (ctx.daylight > 0.6 && exposed) {
        this.burn += dt;
        if (this.burn > 1) {
          this.burn = 0;
          this.damage(1, new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z));
          b.vel.x = b.vel.z = 0;
        }
      }
    } else {
      if (this.flee > 0) {
        this.flee -= dt;
        wantX = -px / (dist || 1);
        wantZ = -pz / (dist || 1);
        this.yaw = Math.atan2(wantX, wantZ);
        spd = this.speed * 2.2;
      } else {
        this.wanderT -= dt;
        if (this.wanderT <= 0) {
          this.wanderT = 2 + Math.random() * 5;
          this.wanderAng = Math.random() < 0.45 ? -1 : Math.random() * Math.PI * 2;
        }
        if (this.wanderAng >= 0) {
          wantX = Math.sin(this.wanderAng);
          wantZ = Math.cos(this.wanderAng);
          this.yaw = this.wanderAng;
        }
      }
    }
    const k = 1 - Math.exp(-(b.onGround ? 10 : 2) * dt);
    if (this.hurt > 0.25) {
      // knockback in progress
    } else {
      b.vel.x += (wantX * spd - b.vel.x) * k;
      b.vel.z += (wantZ * spd - b.vel.z) * k;
    }
    this.moving = Math.abs(wantX) + Math.abs(wantZ) > 0.01;
    const feet = ctx.world.getBlock(Math.floor(b.pos.x), Math.floor(b.pos.y + 0.3), Math.floor(b.pos.z));
    if (LIQUID[feet]) {
      b.vel.y += (feet === B.LAVA ? 8 : 14) * dt;
      b.vel.y *= Math.exp(-2 * dt);
    } else b.vel.y -= 28 * dt;
    if (b.vel.y < -50) b.vel.y = -50;
    moveBody(ctx.world, b, this.w, this.h, dt);
    if ((b.hitX || b.hitZ) && b.onGround && this.moving) b.vel.y = 8.2;
    if (b.pos.y < -10) this.dead = true;
    // animation
    const hs = Math.hypot(b.vel.x, b.vel.z);
    this.anim += hs * dt * 3.2;
    const sw = Math.sin(this.anim) * Math.min(1, hs) * 0.8;
    this.legs.forEach((l, i) => (l.rotation.x = i % 2 === 0 ? sw : -sw));
    if (this.type === "zombie") this.arms.forEach((a, i) => (a.rotation.x = -Math.PI / 2 + (i % 2 ? 1 : -1) * sw * 0.15));
    // visual
    this.group.position.copy(b.pos);
    this.group.rotation.y = this.yaw;
    const lt = ctx.light(b.pos.x, b.pos.y + 0.5, b.pos.z);
    for (const { m, base } of this.mats) {
      m.color.copy(base).multiplyScalar(lt);
      if (this.hurt > 0) m.color.lerp(new THREE.Color(1, 0.15, 0.15), Math.min(1, this.hurt * 2.5));
    }
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const { m } of this.mats) m.dispose();
  }
}
