// Timeline, camera, effects, on-screen text and frame loop. Every frame is a pure function of time.
import { PI, clamp, lerp, smooth, hash, css, mix, rgb, INK, MOODS, blendMood, makeView, makePen, PROPS, PROP_H, SETS, drawFoot } from './world.js';
import { ACT, EMO, STRIDE, SPEED, parseLook, crowdLook, solve, toWorld, blendPose, drawFigure, drawShadow } from './actors.js';
import { renderAudio, SFX } from './audio.js';

const Q = new URLSearchParams(location.search), post = (u, b) => fetch(u, { method: 'POST', body: b });
const warned = new Set(), warn = m => { if (!warned.has(m)) { warned.add(m); post('/warn', m); } };
addEventListener('error', e => post('/fail', `${e.message} ${e.filename}:${e.lineno}`));
addEventListener('unhandledrejection', e => post('/fail', String(e.reason && e.reason.stack || e.reason)));

const film = await (await fetch('/film.json')).json();
const { story, W, H, fps } = film, shots = story.shots, cast = story.cast || {};
await document.fonts.load('900 60px Montserrat').catch(() => { });

// ---------- parse ----------
const SIZES = { xclose: 1.25, close: .74, mid: .46, full: .3, wide: .17, epic: .07 };
const ANGLES = { iso: [-.4, .28], front: [0, .16], side: [-.95, .2], low: [-.42, .05], high: [-.55, .52], top: [-.3, .98], behind: [.55, .24] };
const MOVES = ['push', 'pull', 'orbit', 'crane', 'static', 'shake'];
const FX = ['flash', 'fadein', 'fadeout', 'black', 'red', 'shake', 'speed', 'rain', 'snow', 'embers', 'dust', 'leaves', 'confetti', 'hearts', 'lightning', 'circle', 'slowmo', 'blur', 'thread'];
const VERBS = ['ring', 'swing', 'open', 'grow', 'spin', 'gone'];
const CUE = /^@(.+)$/;
const norm = w => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
// "@1.5" = seconds into the shot, "@word" = the moment that word is spoken
function cue(shot, v) {
  if (/^[\d.]+$/.test(v)) return +v;
  for (const l of shot.lines || []) {
    const w = l.words.find(w => norm(w[0]) === norm(v));
    if (w) return Math.max(0, l.start + w[1] - .05);
  }
  warn(`shot ${shot.n}: cue @${v} is not a number or a word spoken in that shot`);
  return shot.d * .5;
}

// "a | @1.5 b" -> [{at: 0, tk: ['a']}, {at: 1.5, tk: ['b']}]
function segments(shot, str, what) {
  return String(str).split('|').map((s, i) => {
    const tk = s.trim().split(/\s+/).filter(Boolean);
    let at = 0;
    const m = (tk[0] || '').match(CUE);
    if (m) { at = cue(shot, m[1]); tk.shift(); }
    else if (i) warn(`shot ${shot.n}: ${what} segment ${i + 1} needs a time like "@1.5" at the start`);
    if (at >= shot.d) warn(`shot ${shot.n}: ${what} cue @${at} is after the shot ends (${shot.d}s)`);
    return { at: clamp(at, 0, shot.d), tk };
  });
}
// "name@1.2" lists
const cued = (shot, str) => String(str || '').split(/[\s,]+/).filter(Boolean).map(s => {
  const [name, at] = s.split('@');
  return { name, at: clamp(at ? cue(shot, at) : 0, 0, shot.d) };
});

let T = 0;
shots.forEach((s, i) => { s.n = i + 1; s.d = Math.max(.8, +s.t || 3); s.t0 = T; T += s.d; });
const total = T;

let set = story.set || 'field', mood = story.mood || 'day', who = [], music = story.music || 'calm';
for (const s of shots) {
  const prevSet = set;
  set = s.set || set; music = s.music || music;
  if (!SETS[set]) { warn(`shot ${s.n}: unknown set "${set}" (use ${Object.keys(SETS).join(' ')})`); set = 'void'; }
  const [a, b] = String(s.mood || mood).split('>');
  for (const m of [a, b]) if (m && !MOODS[m]) warn(`shot ${s.n}: unknown mood "${m}" (use ${Object.keys(MOODS).join(' ')})`);
  s.moodA = MOODS[a] || MOODS.day; s.moodB = MOODS[b] || s.moodA; mood = b || a;
  s.set = set; s.music = music;
  s.cut = s.cut ?? (s.n === 1 || set !== prevSet);
  who = s.who ? Object.keys(s.who) : who;
  s.present = who;
}

// ---------- entity timelines ----------
const kindOf = name => name.startsWith('crowd') ? 'crowd' : cast[name] !== undefined ? 'actor' : PROPS[name.split('#')[0]] ? 'prop' : null;
const looks = {};
for (const n in cast) { looks[n] = parseLook(cast[n], warn, n); looks[n].seed = hash(Object.keys(looks).length); }

const vec = str => { const a = str.split(',').map(Number); return a.length > 2 ? a : [a[0], 0, a[1]]; };
const hasPose = tokens => tokens.some(t => ACT[t] && !EMO.includes(t));
const isPos = t => /^-?[\d.]+(,-?[\d.]+){1,2}(>-?[\d.]+(,-?[\d.]+){1,2})?$/.test(t);
const DIRS = { right: 0, left: PI, back: PI / 2, front: -PI / 2 };
const state = {}; // name -> keys
const fresh = () => ({ from: [0, 0, 0], to: [0, 0, 0], action: 'stand', emo: 'neutral', face: 'right', size: 1, verb: '', color: null, phone: false, gone: false });

for (const s of shots) {
  for (const name of s.present) {
    const kind = kindOf(name);
    if (!kind) { warn(`shot ${s.n}: "${name}" is not in cast, not a prop and does not start with "crowd"`); continue; }
    if (kind === 'crowd') continue;
    const keys = state[name] || (state[name] = []), last = keys[keys.length - 1];
    const segs = segments(s, s.who?.[name] ?? '', name);
    let prev = last ? { ...last, from: last.to, verb: last.verb === 'gone' ? '' : last.verb } : fresh();
    segs.forEach((seg, i) => {
      const t0 = s.t0 + seg.at, t1 = s.t0 + (segs[i + 1]?.at ?? s.d);
      const k = { ...prev, t0, t1, from: prev.to, to: prev.to, shot: s };
      let moved = false;
      for (const tok of seg.tk) {
        if (isPos(tok)) { const [a, b] = tok.split('>'); k.from = vec(a); k.to = vec(b || a); moved = !!b; }
        else if (tok.startsWith('face:') && DIRS[tok.slice(5)] !== undefined) k.face = tok.slice(5);
        else if (tok.startsWith('look:')) k.face = tok;
        else if (/^s[\d.]+$/.test(tok)) k.size = parseFloat(tok.slice(1));
        else if (/^#[0-9a-f]{3,6}$/i.test(tok)) k.color = tok;
        else if (tok === 'gone') k.gone = true;
        else if (tok === '+phone') k.phone = true;
        else if (tok === '-') k.phone = false;
        else if (kind === 'actor' && EMO.includes(tok)) {
          k.emo = tok;
          // "sad", "cry" and "scared" are also poses: only when no other action is given
          if (ACT[tok] && !hasPose(seg.tk)) k.action = tok;
        } else if (kind === 'actor' && ACT[tok]) k.action = tok;
        else if (kind === 'prop' && VERBS.includes(tok)) k.verb = tok;
        else warn(`shot ${s.n}: ${name}: unknown word "${tok}"`);
      }
      // a standing still segment after a move stays at the destination
      if (moved && kind === 'actor' && !seg.tk.some(t => t.startsWith('face:') || t.startsWith('look:'))) k.face = 'move';
      else if (!moved && k.face === 'move') k.face = Math.atan2(prev.to[2] - prev.from[2], prev.to[0] - prev.from[0]);
      // keep the start time of an unchanged action so it does not restart
      const same = last && !(s.cut && i === 0) && prev.action === k.action && prev.verb === k.verb && prev.t1 >= t0 - .001;
      k.since = same ? prev.since : t0;
      keys.push(k); prev = k;
    });
  }
}

// ---------- crowds ----------
const crowds = [];
{
  const open = {};
  for (const s of shots) {
    for (const name in open) if (!s.present.includes(name)) delete open[name];
    for (const name of s.present.filter(n => kindOf(n) === 'crowd')) {
      const segs = segments(s, s.who?.[name] ?? '', name);
      segs.forEach((seg, i) => {
        let c = open[name];
        const t0 = s.t0 + seg.at;
        const spec = seg.tk.find(t => /^\d+x\d+$/.test(t));
        if (!c || (spec && s.who?.[name] !== undefined && i === 0)) {
          if (!spec) { if (!c) warn(`shot ${s.n}: ${name} needs a size like "3x20"`); if (!c) return; }
          else {
            const [cols, rows] = spec.split('x').map(Number);
            c = open[name] = { name, cols, rows, at: [-3, 3], gap: [2.6, 2.2], seat: null, keys: [], shots: new Set() };
            crowds.push(c);
          }
        }
        const prev = c.keys[c.keys.length - 1];
        const k = { t0, action: prev?.action || 'stand', emo: prev?.emo || 'neutral', face: prev?.face ?? 'right', vel: prev?.vel || [0, 0], wave: 0, phone: prev?.phone || false, offset: prev ? [...prev.offset] : [0, 0] };
        if (prev) { k.offset[0] += prev.vel[0] * (t0 - prev.t0); k.offset[1] += prev.vel[1] * (t0 - prev.t0); k.vel = [0, 0]; }
        for (const tok of seg.tk) {
          if (/^\d+x\d+$/.test(tok)) continue;
          else if (tok.startsWith('at=')) c.at = tok.slice(3).split(',').map(Number);
          else if (tok.startsWith('gap=')) c.gap = tok.slice(4).split(',').map(Number);
          else if (tok.startsWith('move=')) k.vel = tok.slice(5).split(',').map(Number);
          else if (tok.startsWith('wave=')) k.wave = +tok.slice(5);
          else if (tok.startsWith('face:') && DIRS[tok.slice(5)] !== undefined) k.face = tok.slice(5);
          else if (PROPS[tok]) c.seat = tok;
          else if (EMO.includes(tok)) { k.emo = tok; if (ACT[tok] && !hasPose(seg.tk)) k.action = tok; }
          else if (ACT[tok]) k.action = tok;
          else if (tok === '+phone') k.phone = true;
          else if (tok === '-') k.phone = false;
          else warn(`shot ${s.n}: ${name}: unknown word "${tok}"`);
        }
        if (!prev || k.action !== prev.action || seg.tk.length) c.keys.push(k);
      });
      if (open[name]) open[name].shots.add(s.n);
    }
  }
}

// ---------- state at time t ----------
const keyAt = (keys, t) => { let i = 0; while (i + 1 < keys.length && keys[i + 1].t0 <= t) i++; return i; };
const posAt = (k, t) => { const u = clamp((t - k.t0) / Math.max(.01, k.t1 - k.t0)); return [lerp(k.from[0], k.to[0], u), lerp(k.from[1], k.to[1], u), lerp(k.from[2], k.to[2], u)]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
function faceAngle(k, pos, t) {
  if (typeof k.face === 'number') return k.face;
  if (k.face === 'move') return Math.atan2(k.to[2] - k.from[2], k.to[0] - k.from[0]);
  if (k.face.startsWith('look:')) {
    const other = state[k.face.slice(5)];
    if (!other) return 0;
    const q = posAt(other[keyAt(other, t)], t);
    return Math.atan2(q[2] - pos[2], q[0] - pos[0]);
  }
  return DIRS[k.face];
}
const seated = a => ['sit', 'phone', 'sleep', 'wake'].includes(a);
function actorAt(name, t) {
  const keys = state[name];
  if (!keys) return null;
  const i = keyAt(keys, t), k = keys[i], pos = posAt(k, t), age = t - k.since;
  const speed = dist(k.from, k.to) / Math.max(.01, k.t1 - k.t0);
  // the walk cycle follows the distance covered so feet do not slide
  let cycle = 0, rate = 0;
  if (STRIDE[k.action]) {
    rate = speed > .05 ? speed : SPEED[k.action];
    cycle = age * rate / STRIDE[k.action] * PI * 2;
  }
  let pose = ACT[k.action](age, cycle), angle = faceAngle(k, pos, t);
  if (k.action === 'sleep' || k.action === 'wake') angle = 0; // head on the pillow
  const prev = keys[i - 1], blend = (t - k.since) / .28;
  if (prev && blend < 1 && !(k.shot.cut && k.t0 === k.shot.t0) && dist(prev.to, k.from) < .5 && prev.action !== k.action) {
    pose = blendPose(ACT[prev.action](k.t0 - prev.since, 0), pose, smooth(blend));
  }
  if (prev && dist(prev.to, k.from) < .5) {
    const turn = (t - k.t0) / .22;
    if (turn < 1) { const a0 = faceAngle(prev, prev.to, k.t0); angle = a0 + Math.atan2(Math.sin(angle - a0), Math.cos(angle - a0)) * smooth(turn); }
  }
  return { k, pos, pose, angle, age, speed: rate };
}

// ---------- auto sound ----------
const events = [], bubbles = [], voices = [];
const bubbleList = [], captions = [];
// narrator words appear a phrase at a time; characters speak in bubbles
function addCaptions(line, t0) {
  let chunk = [];
  const flush = () => { if (chunk.length) captions.push({ words: chunk, t0: chunk[0].t, t1: chunk[chunk.length - 1].end + .25 }); chunk = []; };
  for (const [w, a, b, hot] of line.words) {
    chunk.push({ text: w, t: t0 + a, end: t0 + b, hot });
    if (/[.!?,;:]$/.test(w) || chunk.length >= 4 || chunk.map(c => c.text).join(' ').length > 18) flush();
  }
  flush();
}
shots.forEach(s => {
  for (const line of s.lines || []) {
    const t = s.t0 + line.start, name = line.who;
    if (line.file) voices.push({ file: line.file, t, d: line.d });
    if (name === 'narrator') { addCaptions(line, t); continue; }
    const text = line.text.replace(/\*/g, '');
    bubbleList.push({ t0: t, t1: Math.min(t + line.d + .5, s.t0 + s.d), talk: line.d, name, text: text.toUpperCase() });
    if (text.length > 34) warn(`shot ${s.n}: bubble "${text}" is too long, keep it under 34 characters`);
    if (line.file) events.push({ t: t - .05, sfx: 'pop' });
    else bubbles.push({ t, text, pitch: name.startsWith('crowd') ? 115 : 150 + hash(Object.keys(cast).indexOf(name) + 2) * 190 });
  }
  captions.forEach((c, i) => { if (captions[i + 1]) c.t1 = Math.min(c.t1, captions[i + 1].t0); });
  for (const c of cued(s, s.sfx)) { if (!SFX[c.name]) warn(`shot ${s.n}: unknown sfx "${c.name}" (use ${Object.keys(SFX).join(' ')})`); else events.push({ t: s.t0 + c.at, sfx: c.name }); }
  s.fxList = cued(s, s.fx);
  for (const f of s.fxList) {
    if (!FX.includes(f.name.split(':')[0])) warn(`shot ${s.n}: unknown fx "${f.name}" (use ${FX.join(' ')})`);
    const auto = { flash: 'hit', lightning: 'thunder', shake: 'rumble', confetti: 'cheer' }[f.name];
    if (auto) events.push({ t: s.t0 + f.at, sfx: auto });
  }
  if (s.card) events.push({ t: s.t0 + .02, sfx: 'boom' });
  if (s.sign) events.push({ t: s.t0 + .05, sfx: 'click' });
  if (s.end) events.push({ t: s.t0 + .1, sfx: 'chime' });
  if (s.n > 1 && s.cut) events.push({ t: s.t0, sfx: 'whoosh' });
});
for (const name in state) for (const k of state[name]) {
  if (STRIDE[k.action] && !k.gone) {
    const speed = dist(k.from, k.to) / Math.max(.01, k.t1 - k.t0), half = STRIDE[k.action] / 2 / (speed > .05 ? speed : SPEED[k.action]);
    for (let t = k.t0 + half * .5; t < k.t1; t += half) events.push({ t, sfx: 'step' });
  }
  if (k.since === k.t0) {
    if (k.action === 'jump') for (let t = k.t0; t < k.t1; t += .9) events.push({ t, sfx: 'jump' }, { t: t + .9, sfx: 'land' });
    if (k.action === 'trip') events.push({ t: k.t0 + .45, sfx: 'thud' });
    if (k.verb === 'ring') events.push({ t: k.t0 + .2, sfx: 'bell' });
    if (k.verb === 'open') events.push({ t: k.t0, sfx: 'creak' });
    if (k.verb === 'grow') events.push({ t: k.t0, sfx: 'magic' });
  }
}
// group consecutive shots into music and ambience spans
const spans = (key, value) => shots.reduce((out, s) => {
  const v = value(s), last = out[out.length - 1];
  if (last && last[key] === v) last.t1 = s.t0 + s.d; else out.push({ [key]: v, t0: s.t0, t1: s.t0 + s.d });
  return out;
}, []);
const audioPlan = { total, events, bubbles, voices, music: spans('name', s => s.music), ambient: spans('kind', s => SETS[s.set].ambient) };

// ---------- camera ----------
const cams = [];
for (const s of shots) {
  const segs = segments(s, s.cam || 'full', 'cam');
  segs.forEach((seg, i) => {
    const k = { t0: s.t0 + seg.at, t1: s.t0 + (segs[i + 1]?.at ?? s.d), size: 'full', ang: 'iso', move: 'push', targets: [], cut: i === 0 && s.cut, shot: s };
    for (const tok of seg.tk) {
      if (SIZES[tok]) k.size = tok;
      else if (ANGLES[tok]) k.ang = tok;
      else if (MOVES.includes(tok)) k.move = tok;
      else if (tok === 'cut') k.cut = true;
      else if (kindOf(tok) && kindOf(tok) !== 'crowd') k.targets.push(tok);
      else if (isPos(tok)) k.point = vec(tok);
      else warn(`shot ${s.n}: unknown camera word "${tok}"`);
    }
    if (!k.targets.length && !k.point) { const first = s.present.find(n => kindOf(n) === 'actor'); if (first) k.targets = [first]; }
    cams.push(k);
  });
}
function camParams(c, t) {
  const u = smooth((t - c.t0) / Math.max(.5, c.t1 - c.t0));
  const pts = c.targets.map(n => {
    const keys = state[n];
    if (!keys) return null;
    const k = keys[keyAt(keys, t)], p = posAt(k, t), h = kindOf(n) === 'actor' ? 1.8 * looks[n].size : PROP_H[n.split('#')[0]] || 1;
    const low = seated(k.action) || ['lie', 'kneel', 'crouch', 'trip'].includes(k.action);
    return { p, h: h * k.size * (low ? .7 : 1) };
  }).filter(Boolean);
  if (c.point) pts.push({ p: c.point, h: 1.8 });
  if (!pts.length) pts.push({ p: [0, 0, 0], h: 1.8 });
  const mean = i => pts.reduce((a, q) => a + q.p[i], 0) / pts.length;
  const h = Math.max(...pts.map(q => q.h)), spread = Math.max(...pts.map(q => Math.hypot(q.p[0] - mean(0), q.p[2] - mean(2))));
  let [yaw, pitch] = ANGLES[c.ang];
  const tall = H > W, f = H * (tall ? 1.25 : 1.75);
  let d = f * h / (SIZES[c.size] * H * (tall ? 1 : 1.35));
  if (spread > .1) d = Math.max(d, (spread + h * .4) * 2.1 * f / W);
  if (!tall) pitch *= c.ang === 'top' ? 1 : .68;
  let lift = h * .55;
  if (c.move === 'push') d *= lerp(1.08, .9, u);
  if (c.move === 'pull') d *= lerp(.75, 1.25, u);
  if (c.move === 'orbit') yaw += lerp(-.22, .22, u);
  if (c.move === 'crane') { pitch += lerp(-.1, .2, u); d *= lerp(.92, 1.15, u); }
  if (c.size === 'mid') lift = h * .62;
  if (c.size === 'close' || c.size === 'xclose') lift = h * .8;
  if (c.ang === 'low') lift += h * .2;
  if (c.size === 'wide' || c.size === 'epic') lift += h * (c.size === 'epic' ? 1.2 : .4);
  return { tx: mean(0), ty: mean(1) + lift, tz: mean(2), yaw, pitch, dist: d, cy: c.size === 'close' || c.size === 'xclose' ? .5 : .56 };
}
function cameraAt(t) {
  const i = keyAt(cams, t), c = cams[i], now = camParams(c, t), k = (t - c.t0) / .9;
  if (i && !c.cut && k < 1) {
    const before = camParams(cams[i - 1], t), e = smooth(k);
    for (const key in now) now[key] = key === 'dist' ? before.dist * (now.dist / before.dist) ** e : lerp(before[key], now[key], e);
  }
  if (c.move === 'shake') { now.tx += Math.sin(t * 47) * .035; now.ty += Math.cos(t * 39) * .035; }
  return now;
}

// ---------- particles ----------
function particles(pen, kind, t) {
  const { g, view } = pen, u = pen.u, wrap = (v, m) => ((v % m) + m) % m;
  const n = { rain: 190, snow: 130, embers: 60, dust: 45, leaves: 26, confetti: 110, hearts: 22, speed: 36 }[kind];
  for (let i = 0; i < n; i++) {
    const a = hash(i + 1), b = hash(i + 101), c = hash(i + 201);
    if (kind === 'rain') { const x = wrap(a * W - t * 260 * u, W), y = wrap(b * H + t * (1500 + c * 500) * u, H); g.beginPath(); g.moveTo(x, y); g.lineTo(x - 7 * u, y + 44 * u); g.lineWidth = 2 * u; g.strokeStyle = 'rgba(190,215,255,.38)'; g.stroke(); }
    else if (kind === 'snow') { g.beginPath(); g.arc(wrap(a * W + Math.sin(t + i) * 30 * u, W), wrap(b * H + t * (90 + c * 120) * u, H), (2 + c * 4) * u, 0, 7); g.fillStyle = 'rgba(255,255,255,.75)'; g.fill(); }
    else if (kind === 'embers' || kind === 'dust') { const up = kind === 'embers' ? 110 : 14, x = wrap(a * W + Math.sin(t * 1.3 + i) * 40 * u, W), y = wrap(b * H - t * (up + c * up) * u, H), r = (1.5 + c * 3) * u; if (kind === 'embers') pen.glow(x, y, r * 4, [255, 130, 40], .35); g.fillStyle = kind === 'embers' ? 'rgba(255,190,110,.9)' : css(pen.mood.rim, .28); g.fillRect(x, y, r, r); }
    else if (kind === 'leaves' || kind === 'confetti') { g.save(); g.translate(wrap(a * W + Math.sin(t * 2 + i) * 70 * u, W), wrap(b * H + t * (150 + c * 190) * u, H)); g.rotate(t * (2 + c * 3) + i); g.fillStyle = kind === 'leaves' ? ['#d9822b', '#b5542a', '#e3b341'][i % 3] : ['#ff4d6d', '#ffd23f', '#3ddc97', '#4aa3ff'][i % 4]; g.fillRect(-9 * u, -5 * u, 18 * u, 10 * u * Math.abs(Math.sin(t * 5 + i)) + 2 * u); g.restore(); }
    else if (kind === 'hearts') { const x = a * W, y = wrap(b * H - t * (90 + c * 90) * u, H), r = (9 + c * 12) * u; g.beginPath(); g.moveTo(x, y + r); g.bezierCurveTo(x - r * 2, y - r * .3, x - r * .7, y - r * 1.5, x, y - r * .4); g.bezierCurveTo(x + r * .7, y - r * 1.5, x + r * 2, y - r * .3, x, y + r); g.fillStyle = 'rgba(255,90,130,.8)'; g.fill(); }
    else if (kind === 'speed') { const ang = a * PI * 2, r0 = (.34 + .25 * hash(i + Math.floor(t * 14))) * H, x = W / 2, y = H / 2; g.beginPath(); g.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0); g.lineTo(x + Math.cos(ang) * H, y + Math.sin(ang) * H); g.lineWidth = (1 + c * 5) * u; g.strokeStyle = 'rgba(255,255,255,.28)'; g.stroke(); }
  }
}

// ---------- text ----------
const font = (g, px) => { g.font = `900 ${px}px Montserrat, "Arial Black", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; };
function wrapText(g, text, max) {
  const lines = [''];
  for (const w of text.split(' ')) {
    const tryLine = (lines[lines.length - 1] + ' ' + w).trim();
    if (g.measureText(tryLine).width > max && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = tryLine;
  }
  return lines;
}
const pop = k => k >= 1 ? 1 : 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;

function outlined(g, text, x, y, px, color, max) {
  font(g, px);
  const w = g.measureText(text).width;
  if (w > max) { px *= max / w; font(g, px); }
  g.lineJoin = 'round'; g.lineWidth = px * .2; g.strokeStyle = '#0b0810';
  g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = px * .3; g.shadowOffsetY = px * .08;
  g.strokeText(text, x, y);
  g.shadowColor = 'transparent';
  g.fillStyle = color; g.fillText(text, x, y);
}
function card(pen, shot, t) {
  const { g } = pen, u = pen.u, age = t - shot.t0, hold = Math.min(shot.d, 2.6);
  if (age > hold) return;
  const lines = String(shot.card).toUpperCase().split('/'), px = 86 * u;
  g.save();
  g.globalAlpha = clamp((hold - age) / .3);
  g.translate(W / 2, H * (H > W ? .14 : .16)); const k = pop(age / .3 + (shot.n === 1 ? 1 : 0)); g.scale(k, k);
  lines.forEach((l, i) => outlined(g, l, 0, (i - (lines.length - 1) / 2) * px * 1.14, px, i === lines.length - 1 && lines.length > 1 ? story.accent || '#ff9a3d' : '#fff', W * .92));
  g.restore();
}
function sign(pen, shot, t) {
  const { g } = pen, u = pen.u, age = t - shot.t0, lines = String(shot.sign).toUpperCase().split('/'), px = 56 * u;
  font(g, px);
  const w = Math.min(W * .8, Math.max(...lines.map(l => g.measureText(l).width)) + 76 * u), h = lines.length * px * 1.15 + 46 * u;
  const y = H * (shot.card ? (H > W ? .25 : .34) : (H > W ? .15 : .17)) - (1 - pop(age / .45)) * 260 * u, sway = Math.sin(t * 1.7) * .012;
  g.save(); g.translate(W / 2, y - h / 2 - 500 * u); g.rotate(sway); g.translate(0, 500 * u + h / 2);
  for (const x of [-w * .36, w * .36]) { g.beginPath(); g.moveTo(x, -h / 2); g.lineTo(x, -h / 2 - 600 * u); g.lineWidth = 5 * u; g.strokeStyle = 'rgba(20,12,16,.7)'; g.stroke(); }
  g.shadowColor = css(pen.mood.rim, .85); g.shadowBlur = 40 * u;
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 18 * u); g.fillStyle = '#2a1418'; g.fill();
  g.shadowColor = 'transparent'; g.lineWidth = 8 * u; g.strokeStyle = '#140a0c'; g.stroke();
  g.beginPath(); g.roundRect(-w / 2 + 10 * u, -h / 2 + 10 * u, w - 20 * u, h - 20 * u, 11 * u); g.lineWidth = 4 * u; g.strokeStyle = css(mix(pen.mood.rim, [255, 255, 255], .3)); g.stroke();
  g.fillStyle = '#ffeede';
  lines.forEach((l, i) => { font(g, px); const tw = g.measureText(l).width; if (tw > w - 40 * u) font(g, px * (w - 40 * u) / tw); g.fillText(l, 0, (i - (lines.length - 1) / 2) * px * 1.15); });
  g.restore();
}
function bubble(pen, b, t, head, top) {
  const { g } = pen, u = pen.u, px = 58 * u, age = t - b.t0;
  font(g, px);
  const lines = wrapText(g, b.text, W * (H > W ? .5 : .3));
  const w = Math.max(...lines.map(l => g.measureText(l).width)) + 74 * u, h = lines.length * px * 1.16 + 50 * u;
  const tip = head ? [head[0], head[1] - head[2] * .34] : [W / 2, H * .5];
  const x = clamp(tip[0], w / 2 + 24 * u, W - w / 2 - 24 * u), y = clamp(tip[1] - h / 2 - 40 * u, H * top + h / 2, H * .82);
  const tx = clamp(tip[0], x - w / 2 + 50 * u, x + w / 2 - 50 * u), ty = Math.max(y + h / 2 + 22 * u, Math.min(tip[1], y + h / 2 + 62 * u));
  g.save(); g.translate(tx, ty); const k = pop(age / .22); g.scale(k, k); g.translate(-tx, -ty);
  g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 20 * u; g.shadowOffsetY = 8 * u;
  g.lineJoin = 'round';
  g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 30 * u); g.fillStyle = '#fff'; g.fill();
  g.shadowColor = 'transparent'; g.lineWidth = 7 * u; g.strokeStyle = '#0d0a10'; g.stroke();
  g.beginPath(); g.moveTo(tx - 26 * u, y + h / 2 - 2 * u); g.lineTo(tx, ty); g.lineTo(tx + 26 * u, y + h / 2 - 2 * u); g.fill(); g.stroke();
  g.fillRect(tx - 22 * u, y + h / 2 - 9 * u, 44 * u, 10 * u);
  g.fillStyle = '#0d0a10';
  lines.forEach((l, i) => g.fillText(l, x, y + (i - (lines.length - 1) / 2) * px * 1.16 + 3 * u));
  g.restore();
}
function caption(pen, c, t, low) {
  const { g } = pen, u = pen.u, tall = H > W, px = (tall ? 74 : 62) * u, max = W * (tall ? .84 : .7);
  font(g, px);
  const gap = px * .3, rows = [[]];
  let wide = 0;
  for (const w of c.words) {
    const size = g.measureText(w.text.toUpperCase()).width;
    if (wide + size > max && rows[rows.length - 1].length) { rows.push([]); wide = 0; }
    rows[rows.length - 1].push({ ...w, size }); wide += size + gap;
  }
  // up top, unless a title, sign or end card is there
  const y0 = H * (low === 'end' ? (tall ? .66 : .72) : low ? (tall ? .74 : .84) : (tall ? .17 : .14)) - (rows.length - 1) * px * .6;
  rows.forEach((row, i) => {
    let x = W / 2 - (row.reduce((a, w) => a + w.size, 0) + gap * (row.length - 1)) / 2;
    for (const w of row) {
      const age = t - w.t;
      if (age >= -.03) {
        g.save(); g.translate(x + w.size / 2, y0 + i * px * 1.2); const k = .7 + .3 * pop((age + .03) / .16); g.scale(k, k);
        outlined(g, w.text.toUpperCase(), 0, 0, px, w.hot ? '#ffd23f' : '#fff', max);
        g.restore();
      }
      x += w.size + gap;
    }
  });
}
function endCard(pen, shot, t) {
  const { g } = pen, u = pen.u, age = t - shot.t0;
  g.save();
  g.translate(W / 2, H * (H > W ? .15 : .18)); const k = pop(age / .35); g.scale(k, k);
  String(shot.end).toUpperCase().split('/').forEach((l, i) => outlined(g, l, 0, i * 126 * u, 108 * u, '#fff', W * .9));
  g.restore();
  if (age > .8 && shot.button !== false) {
    const label = String(shot.button || 'FOLLOW').toUpperCase();
    g.save(); g.translate(W / 2, H * (H > W ? .78 : .87)); const s = pop((age - .8) / .35) * (1 + Math.sin(age * 5) * .025); g.scale(s, s);
    font(g, 52 * u); const w = g.measureText(label).width + 90 * u;
    g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 24 * u;
    g.beginPath(); g.roundRect(-w / 2, -52 * u, w, 104 * u, 24 * u); g.fillStyle = '#e3263a'; g.fill();
    g.shadowColor = 'transparent'; g.fillStyle = '#fff'; g.fillText(label, 0, 3 * u);
    g.restore();
  }
}

// ---------- frame ----------
const canvas = document.createElement('canvas'), shadowCanvas = document.createElement('canvas'), bloom = document.createElement('canvas');
canvas.width = shadowCanvas.width = W; canvas.height = shadowCanvas.height = H;
bloom.width = W >> 3; bloom.height = H >> 3;
document.body.append(canvas);
const ctx = canvas.getContext('2d', { alpha: false }), sctx = shadowCanvas.getContext('2d'), bctx = bloom.getContext('2d');
const vignette = document.createElement('canvas');
{
  vignette.width = W; vignette.height = H;
  const v = vignette.getContext('2d'), gr = v.createRadialGradient(W / 2, H * .52, Math.min(W, H) * .35, W / 2, H * .52, Math.max(W, H) * .68);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.55)');
  v.fillStyle = gr; v.fillRect(0, 0, W, H);
}

function render(t) {
  t = clamp(t, 0, total - .001);
  const shot = shots[keyAt(shots, t)];
  const has = name => shot.fxList.find(f => f.name === name && t - shot.t0 >= f.at);
  const slow = has('slowmo');
  const at = slow ? shot.t0 + slow.at + (t - shot.t0 - slow.at) * .35 : t; // slow motion slows the acting
  const cam = cameraAt(t);
  const quake = has('shake');
  if (quake) { const k = Math.max(0, 1 - (t - shot.t0 - quake.at) / 1.2) * .12; cam.tx += Math.sin(t * 63) * k; cam.ty += Math.sin(t * 51) * k; }
  const mk = smooth((t - shot.t0) / shot.d);
  const m = shot.moodA === shot.moodB ? shot.moodA : blendMood(shot.moodA, shot.moodB, smooth(clamp(mk * 1.6 - .3)));
  const view = makeView(cam, W, H), pen = makePen(ctx, view, m, at), spen = makePen(sctx, view, m, at), set = SETS[shot.set];

  ctx.save();
  set.back(pen);
  if (has('blur')) { // soft focus on the far scenery
    bctx.drawImage(canvas, 0, 0, bloom.width, bloom.height);
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bloom, 0, 0, W, H);
  }
  sctx.clearRect(0, 0, W, H);
  const items = [], heads = {};
  const onScreen = (x, y, z, r) => { const p = view.p(x, y, z); return p && p[0] > -r * p[2] && p[0] < W + r * p[2] && p[1] > -r * p[2] && p[1] < H + r * 2 * p[2]; };
  const add = (x, y, z, draw, bias = 0) => { const d = view.depth(x, y + .8, z); if (d > view.NEAR + .6 && d < cam.dist + 75 && onScreen(x, y, z, 7)) items.push({ d: d + bias, draw }); };
  set.items?.(add, pen);
  const shadow = (W3, size, depth) => { if (depth < cam.dist + 25) drawShadow(spen, W3, size); };

  const person = (pos, pose, angle, look, extra, bias = 0) => {
    const J = solve(pose), W3 = toWorld(J, pos, angle, look.size * (extra.scale || 1));
    const size = look.size * (extra.scale || 1), d = view.depth(pos[0], pos[1] + .8, pos[2]);
    if (d < view.NEAR + .6 || d > cam.dist + 75 || !onScreen(pos[0], pos[1], pos[2], 4)) return null;
    if (!extra.noShadow && pos[1] < .1 && W3.hip[1] > -.1) shadow(W3, size, d);
    items.push({ d: d + bias, draw: () => drawFigure(pen, W3, { look, size, face: angle, time: at, seed: look.seed || 0, ...extra }) });
    return W3;
  };

  // named actors and props
  const usedSeat = {};
  for (const name of shot.present) {
    const kind = kindOf(name);
    if (kind === 'actor') {
      const a = actorAt(name, at);
      if (!a || a.k.gone) continue;
      const talk = bubbleList.some(b => b.name === name && t >= b.t0 && t < b.t0 + b.talk);
      const W3 = person(a.pos, a.pose, a.angle, looks[name], { emo: a.k.emo, talk, speed: a.speed, phone: a.k.phone || a.k.action === 'phone' || a.k.action === 'scroll', scale: a.k.size }, -.35);
      if (W3) heads[name] = view.p(...W3.head);
    } else if (kind === 'prop') {
      const keys = state[name], k = keys?.[keyAt(keys, at)];
      if (!k || k.gone || k.verb === 'gone') continue;
      const pos = posAt(k, at), type = name.split('#')[0];
      const st = { t: at - k.since, verb: k.verb, color: k.color };
      let over;
      if (pos[1] < .1 && view.depth(...pos) < cam.dist + 30) drawFoot(spen, type, pos[0], pos[2], k.size);
      add(pos[0], pos[1], pos[2], () => { over = PROPS[type](pen, pos[0], pos[1], pos[2], k.size, st); });
      // blankets cover whoever lies in the bed
      if (type === 'bed') add(pos[0], pos[1], pos[2], () => over?.(), -.5);
    }
  }

  // crowds
  for (const c of crowds) {
    if (!c.shots.has(shot.n)) continue;
    let index = 0;
    for (let col = 0; col < c.cols; col++) for (let row = 0; row < c.rows; row++) {
      const id = (index++) + crowds.indexOf(c) * 1000;
      const jitter = c.seat ? 0 : .45;
      const hx = c.at[0] + col * c.gap[0] + (hash(id + 5) - .5) * jitter, hz = c.at[1] + row * c.gap[1] + (hash(id + 9) - .5) * jitter;
      // people switch to the next action one after another when wave= is set
      let i = 0;
      const delay = k => k.wave * (Math.abs(hz - c.at[1]) + Math.abs(hx - c.at[0])) + (k.wave ? hash(id) * .35 : 0);
      while (i + 1 < c.keys.length && c.keys[i + 1].t0 + delay(c.keys[i + 1]) <= at) i++;
      const k = c.keys[i], prev = c.keys[i - 1], start = k.t0 + delay(k), age = Math.max(0, at - start);
      const mv = Math.max(0, at - start), x = hx + k.offset[0] + k.vel[0] * mv, z = hz + k.offset[1] + k.vel[1] * mv;
      if (c.seat) {
        let over;
        if (view.depth(hx, 0, hz) > 1 && view.depth(hx, 0, hz) < cam.dist + 30) drawFoot(spen, c.seat, hx, hz, 1);
        add(hx, 0, hz, () => { over = PROPS[c.seat](pen, hx, 0, hz, 1, { t: at, verb: '', color: null }); });
        if (c.seat === 'bed') add(hx, 0, hz, () => over?.(), -.5);
      }
      const vel = Math.hypot(...k.vel);
      let pose = ACT[k.action](age + hash(id + 2) * (age > 1.5 ? 3 : 0), STRIDE[k.action] ? (age * (vel || SPEED[k.action]) / STRIDE[k.action] + hash(id + 4)) * PI * 2 : 0);
      if (prev && at - start < .3) pose = blendPose(ACT[prev.action](start - prev.t0, 0), pose, smooth((at - start) / .3));
      const inSeat = c.seat && seated(k.action), angle = inSeat && (k.action === 'sleep' || k.action === 'wake') ? 0 : vel > .05 ? Math.atan2(k.vel[1], k.vel[0]) : DIRS[k.face];
      const look = crowdLook(id);
      const px = inSeat ? (k.action === 'sit' || k.action === 'phone' ? x - .15 : x) : x, pz = inSeat ? z : c.seat ? z - .85 : z;
      person([px, 0, pz], pose, angle, look, { emo: k.emo, speed: vel, phone: k.phone, noShadow: inSeat }, -.25);
      const head = view.p(px, 1.7, pz);
      if (head && head[0] > W * .15 && head[0] < W * .85 && (!heads[c.name] || head[3] < heads[c.name][3])) heads[c.name] = head;
    }
  }

  ctx.globalAlpha = .34; ctx.drawImage(shadowCanvas, 0, 0); ctx.globalAlpha = 1;
  items.sort((a, b) => b.d - a.d);
  for (const item of items) item.draw();

  const auto = { conveyor: 'dust', rooftop: 'dust', field: 'dust', ice: 'snow', void: 'dust', station: 'dust' }[shot.set];
  if (auto) particles(pen, shot.set === 'conveyor' && m.low[0] > m.low[2] ? 'embers' : auto, at);
  for (const k of ['rain', 'snow', 'embers', 'leaves', 'confetti', 'hearts', 'speed', 'dust']) if (has(k) && k !== auto) particles(pen, k, at);

  // glowing thread between two people
  for (const fx of shot.fxList) {
    const [kind, a, b] = fx.name.split(':');
    if (kind !== 'thread' || !heads[a] || !heads[b] || t - shot.t0 < fx.at) continue;
    const from = heads[a], to = heads[b], k = smooth((t - shot.t0 - fx.at) / .9), pts = [];
    for (let i = 0; i <= 30 * k; i++) {
      const q = i / 30;
      pts.push([lerp(from[0], to[0], q), lerp(from[1] + from[2] * .6, to[1] + to[2] * .6, q) + Math.sin(q * PI) * from[2] * .3 + Math.sin(q * 9 + at * 3) * 7 * pen.u]);
    }
    if (pts.length < 2) continue;
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const [w, alpha] of [[18, .12], [8, .3], [3, .95]]) { pen.path(pts, false); ctx.lineWidth = w * pen.u; ctx.strokeStyle = `rgba(255,205,110,${alpha})`; ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over';
    const end = pts[pts.length - 1]; pen.glow(end[0], end[1], 36 * pen.u, [255, 230, 160], .8);
  }

  // bloom: a blurred copy added back on top
  bctx.filter = 'brightness(.62) contrast(2.2) blur(3px)'; bctx.drawImage(canvas, 0, 0, bloom.width, bloom.height); bctx.filter = 'none';
  ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = .3; ctx.drawImage(bloom, 0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.drawImage(vignette, 0, 0);

  const circle = shot.fxList.find(f => f.name.startsWith('circle:') && t - shot.t0 >= f.at);
  if (circle && heads[circle.name.slice(7)]) {
    const h = heads[circle.name.slice(7)], k = pop((t - shot.t0 - circle.at) / .35);
    ctx.beginPath(); ctx.ellipse(h[0], h[1], h[2] * .5 * k, h[2] * .44 * k, -.15, 0, PI * 2 * clamp((t - shot.t0 - circle.at) / .35)); ctx.lineWidth = 12 * pen.u; ctx.strokeStyle = '#ff2d3f'; ctx.stroke();
  }
  if (shot.sign) sign(pen, shot, t);
  // bubbles stay below the sign and title
  const top = shot.sign ? (H > W ? .2 : .24) : .08;
  for (const b of bubbleList) if (t >= b.t0 && t < b.t1) bubble(pen, b, t, heads[b.name], top);
  if (shot.card) card(pen, shot, t);
  if (shot.end) endCard(pen, shot, t);
  const words = captions.find(c => t >= c.t0 - .03 && t < c.t1);
  if (words) caption(pen, words, t, shot.end ? 'end' : shot.card || shot.sign);

  const fill = (color, a) => { if (a > 0) { ctx.globalAlpha = clamp(a); ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; } };
  for (const f of shot.fxList) {
    const age = t - shot.t0 - f.at;
    if (age < 0) continue;
    if (f.name === 'flash') fill('#fff', 1 - age / .35);
    if (f.name === 'lightning') fill('#dfe8ff', age < .08 || (age > .16 && age < .22) ? .85 : 0);
    if (f.name === 'fadein') fill('#000', 1 - age / .7);
    if (f.name === 'fadeout') fill('#000', age / Math.max(.3, shot.d - f.at));
    if (f.name === 'black') fill('#000', 1);
    if (f.name === 'red') fill('#c00818', .22 + Math.sin(age * 8) * .08);
  }
  ctx.restore();
}

// ---------- modes ----------
const jpg = (c, q = .93) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
const mode = Q.get('mode') || 'play';
if (mode === 'audio') {
  await post('/audio', await renderAudio(audioPlan));
  await post('/done', '');
} else if (mode === 'render') {
  const id = Q.get('w'), todo = await (await fetch('/todo?' + id)).json();
  for (const i of todo) { render(i / fps); await post('/frame?' + i, await jpg(canvas)); }
  await post('/done?' + id, '');
} else if (mode === 'sheet' || mode === 'stills') {
  // one tile per camera segment (or per requested second), labelled with its time
  const times = mode === 'stills' ? Q.get('t').split(',').map(Number) : cams.map((c, i) => c.t0 + Math.min((c.t1 - c.t0) * .72, c.t1 - c.t0 - .05));
  if (mode === 'sheet') await renderAudio(audioPlan);
  const cols = Math.min(times.length, H > W ? 5 : 3), tw = H > W ? 324 : 512, th = Math.round(tw * H / W);
  const sheet = document.createElement('canvas'), g = sheet.getContext('2d');
  sheet.width = cols * tw; sheet.height = Math.ceil(times.length / cols) * th;
  for (const [i, t] of times.entries()) {
    render(t);
    if (mode === 'stills') { await post('/still?' + t, await jpg(canvas)); continue; }
    const x = i % cols * tw, y = Math.floor(i / cols) * th;
    g.drawImage(canvas, x, y, tw, th);
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(x, y + th - 26, 130, 26);
    g.fillStyle = '#fff'; g.font = '900 15px Montserrat, sans-serif'; g.fillText(`${shots[keyAt(shots, t)].n} · ${t.toFixed(1)}s`, x + 8, y + th - 8);
    g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeRect(x, y, tw, th);
  }
  if (mode === 'sheet') await post('/sheet', await jpg(sheet, .88));
  await post('/done?' + mode, '');
} else { // live playback for people hacking on the engine
  canvas.style.height = '100vh';
  const start = performance.now();
  const loop = now => { render((now - start) / 1000 % total); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
