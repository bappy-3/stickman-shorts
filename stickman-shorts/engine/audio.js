// Everything audible is synthesised here: sound effects, ambience, score and mix. No samples, no downloads.
const SR = 44100, mtof = m => 440 * 2 ** ((m - 69) / 12);
let C, sfxBus, musBus, ambBus, noiseBuf, brownBuf;
const gain = (v, to) => { const g = C.createGain(); g.gain.value = v; g.connect(to); return g; };
const env = (p, t, a, peak, d) => { p.setValueAtTime(.0001, t); p.linearRampToValueAtTime(peak, t + a); p.exponentialRampToValueAtTime(.0001, t + a + d); };
const filt = (type, f, q, to) => { const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };

function tone(t, f, d, { type = 'sine', v = .3, a = .004, to = sfxBus, f2, bend = d, lp, vib, det = 0 } = {}) {
  t = Math.max(0, t);
  const o = C.createOscillator(), g = gain(0, to);
  o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = det;
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t + bend);
  env(g.gain, t, a, v, d);
  if (vib) { const l = C.createOscillator(), lg = C.createGain(); l.frequency.value = vib[0]; lg.gain.value = vib[1]; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + a + d + .05); }
  o.connect(lp ? filt('lowpass', lp, .7, g) : g);
  o.start(t); o.stop(t + a + d + .05);
}
function noise(t, d, { v = .3, a = .004, type = 'lowpass', f = 1000, f2, q = 1, to = sfxBus, brown } = {}) {
  t = Math.max(0, t);
  const s = C.createBufferSource(), g = gain(0, to), b = filt(type, f, q, g);
  s.buffer = brown ? brownBuf : noiseBuf; s.loop = true;
  if (f2) { b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(f2, t + a + d); }
  env(g.gain, t, a, v, d); s.connect(b); s.start(t, (t * 7.3) % 3); s.stop(t + a + d + .05);
}

const bellHit = (t, v) => { for (const [m, k, d] of [[1, 1, 2.6], [2.0, .6, 2.0], [2.4, .45, 1.6], [3.0, .25, 1.1], [4.2, .2, .7], [.5, .5, 3]]) tone(t, 294 * m, d, { v: v * k, vib: [3 + m, 1.5] }); noise(t, .07, { type: 'highpass', f: 3000, v: v * .7 }); };
const voice = (t, f, d, v, f2, vowel = 900) => { tone(t, f, d, { type: 'sawtooth', v, f2, lp: vowel, a: .03, vib: [6, f * .025] }); tone(t, f * 1.005, d, { type: 'square', v: v * .3, f2, lp: vowel * .7, a: .04 }); };

export const SFX = {
  whoosh: t => noise(t - .12, .3, { type: 'bandpass', f: 350, f2: 3600, a: .18, q: 1.3, v: .42 }),
  boom: t => { tone(t, 118, 1.6, { f2: 28, bend: .55, v: .9 }); noise(t, .9, { f: 800, f2: 60, v: .55 }); },
  hit: t => { tone(t, 90, .6, { f2: 34, bend: .3, v: .75 }); noise(t, .22, { f: 2400, f2: 200, v: .35 }); },
  riser: t => { noise(t, .25, { type: 'bandpass', f: 300, f2: 6500, a: 1.7, v: .36 }); tone(t, 110, .2, { f2: 880, bend: 1.8, a: 1.7, type: 'sawtooth', v: .1, lp: 2600 }); },
  bell: t => { for (let i = 0; i < 4; i++) bellHit(t + i * .72, .24 - i * .02); },
  ding: t => { tone(t, 1568, .9, { v: .24 }); tone(t, 2349, .7, { v: .13 }); tone(t, 3136, .4, { v: .06 }); },
  chime: t => { [72, 76, 79, 84].forEach((m, i) => tone(t + i * .09, mtof(m), .8, { v: .15, type: 'triangle' })); },
  magic: t => { [0, 4, 7, 11, 12, 16, 19, 23, 24, 28].forEach((n, i) => tone(t + i * .055, mtof(76 + n), .5, { v: .085 })); },
  pop: t => tone(t, 380, .1, { f2: 1050, v: .4 }),
  click: t => noise(t, .025, { type: 'bandpass', f: 2600, q: 4, v: .6 }),
  step: t => { noise(t, .07, { f: 620, v: .25 }); tone(t, 112, .07, { f2: 55, v: .22 }); },
  jump: t => tone(t, 240, .16, { f2: 620, v: .22, type: 'triangle' }),
  land: t => { tone(t, 96, .24, { f2: 45, v: .6 }); noise(t, .14, { f: 800, v: .35 }); },
  thud: t => { tone(t, 80, .35, { f2: 36, v: .75 }); noise(t, .12, { f: 450, v: .5 }); },
  crash: t => { noise(t, 1.1, { f: 5200, f2: 300, v: .6 }); tone(t, 150, .7, { f2: 40, v: .5 }); for (let i = 0; i < 6; i++) noise(t + .08 + i * .09, .09, { type: 'bandpass', f: 500 + i * 340, q: 3, v: .35 }); },
  crack: t => { for (let i = 0; i < 7; i++) noise(t + i * .055 + (i % 3) * .02, .04, { type: 'highpass', f: 1800 + i * 300, v: .55 - i * .04 }); tone(t, 70, .5, { f2: 40, v: .5 }); },
  creak: t => { for (let i = 0; i < 26; i++) tone(t + i * .038 + Math.sin(i * 3) * .008, 300 + Math.sin(i * .4) * 120 + i * 5, .035, { type: 'sawtooth', v: .1, lp: 1700 }); },
  knock: t => { for (let i = 0; i < 3; i++) { tone(t + i * .24, 190, .1, { f2: 90, v: .65 }); noise(t + i * .24, .05, { f: 1500, v: .4 }); } },
  splash: t => { noise(t, .7, { type: 'bandpass', f: 1800, f2: 350, v: .55, a: .02 }); for (let i = 0; i < 7; i++) tone(t + .1 + i * .06, 500 + (i * 271) % 700, .07, { f2: 1400, v: .09 }); },
  thunder: t => { noise(t, 2.3, { f: 1600, f2: 70, v: .9, a: .01, brown: 1 }); noise(t + .22, 1.7, { f: 240, v: .65, brown: 1 }); },
  rumble: t => { noise(t, 2.2, { f: 170, v: 1, a: .5, brown: 1 }); tone(t, 44, 2, { a: .5, v: .4, vib: [9, 5] }); },
  heartbeat: t => { for (let i = 0; i < 3; i++) for (const d of [0, .2]) tone(t + i * .8 + d, 66, .17, { f2: 38, v: d ? .5 : .75 }); },
  tick: t => { for (let i = 0; i < 6; i++) noise(t + i * .4, .022, { type: 'bandpass', f: i % 2 ? 2300 : 3200, q: 7, v: .8 }); },
  alarm: t => { for (let i = 0; i < 8; i++) tone(t + i * .13, i % 2 ? 1180 : 1480, .09, { type: 'square', v: .09, lp: 4000 }); },
  snore: t => { noise(t, .8, { type: 'bandpass', f: 260, q: 3, a: .6, v: .4 }); tone(t, 82, .7, { type: 'sawtooth', v: .1, a: .5, lp: 300, vib: [22, 8] }); noise(t + 1.5, .9, { type: 'bandpass', f: 900, f2: 300, a: .2, v: .16 }); },
  yawn: t => voice(t, 250, 1.0, .11, 130, 1000),
  gasp: t => { noise(t, .3, { type: 'bandpass', f: 900, f2: 2600, a: .22, q: 2, v: .4 }); voice(t + .05, 300, .18, .07, 470, 1500); },
  grunt: t => voice(t, 150, .2, .14, 95, 700),
  cry: t => { for (let i = 0; i < 4; i++) voice(t + i * .34, 390 - i * 18, .22, .08, 300, 1200); },
  cheer: t => { noise(t, 1.8, { type: 'bandpass', f: 1100, q: .8, a: .35, v: .3 }); for (let i = 0; i < 9; i++) voice(t + i * .07, 260 + (i * 97) % 300, .9, .028, 360 + (i * 61) % 300, 1600); },
  murmur: t => { for (let i = 0; i < 22; i++) voice(t + i * .11, 110 + (i * 53) % 120, .2, .032, 100 + (i * 31) % 90, 600); },
  wind: t => noise(t, 1.6, { type: 'bandpass', f: 350, f2: 1100, a: 1.1, q: 1.6, v: .3 }),
  glitch: t => { for (let i = 0; i < 11; i++) tone(t + i * .034, 90 + ((i * 7919) % 1900), .028, { type: 'square', v: .13 }); },
  fail: t => { [52, 51, 50, 47].forEach((m, i) => tone(t + i * .24, mtof(m), i === 3 ? .8 : .22, { type: 'sawtooth', v: .14, lp: 900, vib: [6, 4] })); },
  silence: () => { },
};
// speech bubble: a pop, then a short babble at the character's pitch
export const babble = (t, text, pitch) => {
  SFX.pop(t);
  const n = Math.min(14, Math.ceil(text.length / 3));
  for (let i = 0; i < n; i++) voice(t + .1 + i * .085, pitch * (1 + Math.sin(i * 12.9 + text.length) * .16), .06, .085, pitch * (1 + Math.cos(i * 7.7) * .14), 750 + (i * 331) % 900);
};

// ---------- ambience per set ----------
function ambience(kind, t0, t1) {
  const len = t1 - t0;
  const bed = (opt, v) => {
    const s = C.createBufferSource(), g = gain(0, ambBus), f = filt(opt.type || 'lowpass', opt.f, opt.q || .7, g);
    s.buffer = opt.brown ? brownBuf : noiseBuf; s.loop = true;
    g.gain.setValueAtTime(.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + .5); g.gain.setValueAtTime(v, Math.max(t0 + .5, t1 - .5)); g.gain.linearRampToValueAtTime(.0001, t1);
    s.connect(f); s.start(t0); s.stop(t1 + .1);
    if (opt.lfo) { const l = C.createOscillator(), lg = C.createGain(); l.frequency.value = opt.lfo; lg.gain.value = opt.f * .5; l.connect(lg).connect(f.frequency); l.start(t0); l.stop(t1); }
  };
  if (kind === 'gears') { bed({ f: 120, brown: 1 }, .6); for (let t = t0; t < t1; t += .62) { noise(t, .04, { type: 'bandpass', f: 900, q: 5, v: .12, to: ambBus }); tone(t + .31, 150, .05, { f2: 90, v: .07, to: ambBus }); } }
  if (kind === 'wind') bed({ type: 'bandpass', f: 420, q: 1.4, lfo: .13 }, .16);
  if (kind === 'water') { bed({ f: 500, lfo: .3, brown: 1 }, .35); bed({ type: 'bandpass', f: 1500, q: 1, lfo: .5 }, .04); }
  if (kind === 'city') bed({ f: 300, brown: 1 }, .3);
  if (kind === 'room') bed({ f: 200, brown: 1 }, .12);
  if (kind === 'crickets') { bed({ f: 250, brown: 1 }, .15); for (let t = t0 + .2; t < t0 + len; t += 1.1) for (let i = 0; i < 4; i++) tone(t + i * .06, 4300, .03, { v: .03, to: ambBus }); }
}

// ---------- score ----------
const SCORES = {
  //         bpm  root  chords (semitones from root)                              melody step pattern
  calm:    { bpm: 76, root: 60, chords: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]], arp: [0, 2, 1, 3, 2, 1, 3, 2], beat: 0 },
  hopeful: { bpm: 96, root: 62, chords: [[0, 4, 7, 12], [7, 11, 14, 19], [9, 12, 16, 21], [5, 9, 12, 17]], arp: [0, 1, 2, 3, 2, 3, 1, 2], beat: .5 },
  tense:   { bpm: 108, root: 57, chords: [[0, 3, 7, 12], [0, 3, 8, 12], [-2, 2, 5, 10], [-4, 0, 3, 8]], arp: [0, 2, 0, 2, 1, 2, 0, 3], beat: .7 },
  dark:    { bpm: 68, root: 50, chords: [[0, 3, 7, 12], [1, 5, 8, 13], [0, 3, 6, 12], [-4, 0, 3, 8]], arp: [0, -1, 2, -1, 1, -1, 3, -1], beat: .25 },
  sad:     { bpm: 66, root: 57, chords: [[0, 3, 7, 12], [-4, 0, 3, 8], [3, 7, 10, 15], [-2, 2, 5, 10]], arp: [0, 1, 2, 3, -1, 2, 1, -1], beat: 0 },
  epic:    { bpm: 124, root: 55, chords: [[0, 3, 7, 12], [-4, 0, 3, 8], [3, 7, 10, 15], [-2, 2, 5, 10]], arp: [0, 1, 2, 3, 0, 1, 2, 3], beat: 1 },
};
function score(name, t0, t1) {
  const s = SCORES[name];
  if (!s) return;
  const beat = 60 / s.bpm, step = beat / 2;
  for (let i = 0, t = t0; t < t1 - .05; i++, t += step) {
    const chord = s.chords[Math.floor(i / 8) % s.chords.length], n = s.arp[i % 8];
    if (i % 8 === 0) {
      const d = Math.min(step * 8, t1 - t);
      for (const m of chord.slice(0, 3)) for (const det of [-6, 6]) tone(t, mtof(s.root + m - 12), d, { type: 'sawtooth', v: .022, a: Math.min(.5, d / 3), lp: name === 'epic' ? 1500 : 850, det, to: musBus });
      tone(t, mtof(s.root + chord[0] - 24), d, { type: 'triangle', v: .2, a: .03, to: musBus });
    }
    if (n >= 0) { const f = mtof(s.root + chord[n] + 12); tone(t, f, step * 2.6, { type: 'triangle', v: .085, to: musBus }); tone(t, f * 2, step * 1.4, { v: .018, to: musBus }); }
    if (s.beat && i % 2 === 0) { tone(t, 88, .22, { f2: 40, v: .34 * s.beat, to: musBus }); }
    if (s.beat >= .7) { noise(t + step / 2, .035, { type: 'highpass', f: 7000, v: .07, to: musBus }); if (i % 8 === 4) noise(t, .13, { type: 'bandpass', f: 1800, q: .8, v: .24, to: musBus }); }
  }
}

function toWav(buf) {
  const n = buf.length, ch = buf.numberOfChannels, out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true); out.setUint32(28, buf.sampleRate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) out.setInt16(44 + (i * ch + c) * 2, Math.max(-1, Math.min(1, data[c][i])) * 32767, true);
  return new Blob([out], { type: 'audio/wav' });
}

// plan = {voices: [{file, t, d}], total, music: [{name,t0,t1}], ambient: [{kind,t0,t1}], events: [{t, sfx}], bubbles: [{t, text, pitch}]}
export async function renderAudio(plan) {
  C = new OfflineAudioContext(2, Math.ceil(plan.total * SR), SR);
  noiseBuf = C.createBuffer(1, SR * 4, SR); brownBuf = C.createBuffer(1, SR * 4, SR);
  let seed = 9, last = 0;
  const w = noiseBuf.getChannelData(0), b = brownBuf.getChannelData(0);
  for (let i = 0; i < w.length; i++) { seed = (seed * 16807) % 2147483647; w[i] = seed / 1073741823 - 1; last = (last + .02 * w[i]) / 1.02; b[i] = last * 3.5; }
  const limit = C.createDynamicsCompressor();
  limit.threshold.value = -10; limit.ratio.value = 8; limit.attack.value = .004; limit.release.value = .2; limit.connect(C.destination);
  const master = gain(.9, limit);
  // small synthetic room
  const verb = C.createConvolver(), ir = C.createBuffer(2, SR * 1.4, SR);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = w[(i + c * 9973) % w.length] * (1 - i / d.length) ** 3; }
  verb.buffer = ir; verb.connect(gain(.22, master));
  sfxBus = gain(.85, master); sfxBus.connect(gain(.45, verb));
  musBus = gain(.62, master); musBus.connect(gain(.6, verb));
  ambBus = gain(.55, master);
  // duck the score under effects and speech
  const spoken = t => (plan.voices || []).some(v => t > v.t - .8 && t < v.t + v.d + .3);
  for (const e of [...plan.events.filter(e => !['step', 'click'].includes(e.sfx)), ...plan.bubbles].filter(e => !spoken(e.t))) {
    const t = Math.max(0, e.t);
    musBus.gain.setTargetAtTime(.34, t, .04); musBus.gain.setTargetAtTime(.62, t + .7, .25);
  }
  const voxBus = gain(1.25, master); voxBus.connect(gain(.08, verb));
  for (const v of plan.voices || []) {
    const data = await (await fetch('/' + v.file)).arrayBuffer(), s = C.createBufferSource();
    s.buffer = await C.decodeAudioData(data); s.connect(voxBus); s.start(v.t);
    musBus.gain.setTargetAtTime(.22, Math.max(0, v.t - .1), .08); musBus.gain.setTargetAtTime(.62, v.t + v.d + .15, .3);
  }
  for (const m of plan.music) score(m.name, m.t0, m.t1);
  for (const a of plan.ambient) ambience(a.kind, a.t0, a.t1);
  for (const e of plan.events) SFX[e.sfx]?.(e.t);
  for (const s of plan.bubbles) babble(s.t, s.text, s.pitch);
  master.gain.setValueAtTime(.9, Math.max(0, plan.total - .5)); master.gain.linearRampToValueAtTime(.0001, plan.total);
  return toWav(await C.startRendering());
}
