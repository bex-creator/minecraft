let ctx: AudioContext | null = null;
let master = 0.5;
export function setVolume(v: number) {
  master = v;
}
function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new C();
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function noise(dur: number, freq: number, vol: number, type: BiquadFilterType = "lowpass", q = 1) {
  if (master <= 0) return;
  const c = ac();
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.value = vol * master;
  src.connect(f).connect(g).connect(c.destination);
  src.start();
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number) {
  if (master <= 0) return;
  const c = ac();
  const o = c.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol * master, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + dur);
}

export type SoundKind = "stone" | "wood" | "dirt" | "sand" | "glass" | "cloth" | "none";

function material(kind: SoundKind, vol: number, long: number) {
  switch (kind) {
    case "stone":
      noise(0.14 * long, 1800, vol * 0.9, "lowpass");
      tone(110, 0.08 * long, "square", vol * 0.12, 70);
      break;
    case "wood":
      noise(0.1 * long, 900, vol * 0.7, "bandpass", 2);
      tone(190, 0.1 * long, "triangle", vol * 0.35, 120);
      break;
    case "dirt":
      noise(0.14 * long, 520, vol, "lowpass");
      break;
    case "sand":
      noise(0.16 * long, 3200, vol * 0.5, "highpass");
      break;
    case "glass":
      tone(2200, 0.12 * long, "triangle", vol * 0.25, 1500);
      noise(0.08 * long, 5000, vol * 0.4, "highpass");
      break;
    case "cloth":
      noise(0.1 * long, 400, vol * 0.6, "lowpass");
      break;
  }
}

export const sfx = {
  dig: (k: SoundKind) => material(k, 0.5, 1.6),
  place: (k: SoundKind) => material(k, 0.55, 1),
  step: (k: SoundKind) => material(k, 0.16, 0.6),
  hurt: () => {
    tone(260, 0.22, "sawtooth", 0.3, 120);
    noise(0.1, 800, 0.3);
  },
  hit: () => {
    noise(0.07, 1200, 0.5, "bandpass", 1.5);
    tone(150, 0.07, "square", 0.15, 80);
  },
  eat: () => {
    noise(0.08, 700, 0.5, "bandpass", 3);
    setTimeout(() => noise(0.08, 600, 0.5, "bandpass", 3), 110);
  },
  pop: () => tone(520, 0.09, "sine", 0.25, 900),
  click: () => tone(700, 0.04, "square", 0.12, 500),
  death: () => tone(300, 0.9, "sawtooth", 0.35, 40),
  splash: () => noise(0.35, 900, 0.5, "lowpass"),
  moo: () => tone(120, 0.5, "sawtooth", 0.15, 90),
  oink: () => tone(320, 0.18, "square", 0.12, 200),
  groan: () => tone(95, 0.7, "sawtooth", 0.2, 60),
};
