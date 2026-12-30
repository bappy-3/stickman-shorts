// Stickman rig: poses, faces, accessories, drawing and pose-matched ground shadows.
import { PI, clamp, lerp, smooth, rgb, mix, css, hash, INK } from './world.js';

// A pose is a flat list of numbers so two poses can be blended.
// lean, nod = torso and head tilt. al/ar = arm swing + elbow bend. as = arm spread.
// ll/lr = leg swing + knee bend. ls = leg spread. y = hip height (null = feet on the floor).
// pitch = whole body tipped over (-PI/2 lies on the back). lift = off the ground.
const BASE = { lean: .02, nod: 0, al: .08, ale: .2, ar: -.08, are: .2, as: .16, ll: .06, lk: .05, rl: -.06, rk: .05, ls: .07, y: -1, pitch: 0, lift: 0 };
const P = o => ({ ...BASE, ...o });
const S = Math.sin, C = Math.cos, abs = Math.abs;

export const STRIDE = { walk: 1.25, run: 2.3, sneak: .9, carry: 1.0, march: 1.2, push: .8 };
export const SPEED = { walk: 1.3, run: 3.6, sneak: .7, carry: .9, march: 1.3, push: .5 };

// t = seconds in this action, c = walk cycle in radians
export const ACT = {
  idle: t => P({ lean: S(t * 1.8) * .012, al: .08 + S(t * 1.8) * .03, ar: -.08 - S(t * 1.8) * .03 }),
  walk: (t, c) => P({ lean: .09, ll: S(c) * .52, rl: -S(c) * .52, lk: .12 + Math.max(0, C(c)) * .85, rk: .12 + Math.max(0, -C(c)) * .85, al: -S(c) * .45, ar: S(c) * .45, ale: .4, are: .4 }),
  run: (t, c) => P({ lean: .34, ll: S(c) * .95 + .12, rl: -S(c) * .95 + .12, lk: .35 + Math.max(0, C(c)) * 1.5, rk: .35 + Math.max(0, -C(c)) * 1.5, al: -S(c) * 1.05, ar: S(c) * 1.05, ale: 1.6, are: 1.6, lift: abs(C(c)) * .09 }),
  sneak: (t, c) => P({ lean: .5, nod: -.3, ll: S(c) * .5 + .45, rl: -S(c) * .5 + .45, lk: .95 + Math.max(0, C(c)) * .6, rk: .95 + Math.max(0, -C(c)) * .6, al: .7, ar: .45, ale: 1.3, are: 1.3 }),
  march: (t, c) => P({ lean: .02, ll: S(c) * .6, rl: -S(c) * .6, lk: Math.max(0, C(c)) * 1.1, rk: Math.max(0, -C(c)) * 1.1, al: -S(c) * .8, ar: S(c) * .8 }),
  push: (t, c) => P({ lean: .65, al: 1.45, ar: 1.35, ale: .2, are: .3, ll: .45 + S(c) * .35, rl: -.35 - S(c) * .35, lk: .8, rk: .2 }),
  carry: (t, c) => P({ lean: -.08, al: .85, ar: .8, ale: 1.0, are: 1.05, ll: S(c) * .38, rl: -S(c) * .38, lk: .15 + Math.max(0, C(c)) * .6, rk: .15 + Math.max(0, -C(c)) * .6 }),
  sit: t => P({ y: .55, lean: .08 + S(t * 1.6) * .015, ll: 1.45, lk: 1.45, rl: 1.6, rk: 1.55, al: .5, ar: .42, ale: .75, are: .8 }),
  phone: t => P({ y: .55, lean: .26, nod: .55, ll: 1.45, lk: 1.45, rl: 1.58, rk: 1.5, al: .75, ar: .7, ale: 1.5, are: 1.55 + S(t * 7) * .04, as: .05 }),
  scroll: t => P({ lean: .14, nod: .55, al: .5, ar: .55, ale: 1.6, are: 1.65 + S(t * 7) * .05, as: .04 }),
  sleep: t => P({ y: .74, pitch: -PI / 2 + .09, nod: .12, al: .15, ar: .1, ll: .02, rl: -.02, lean: S(t * 1.5) * .025 }),
  wake: t => { const k = smooth(t / 1.1); return P({ y: .74, pitch: (-PI / 2 + .09) * (1 - k), ll: 1.55 * k, rl: 1.45 * k, lk: .1, rk: .1, al: -.3, ar: 2.6 * k, are: .9, lean: .1 * k }); },
  lie: () => P({ y: .14, pitch: -PI / 2, al: .5, ar: .2, as: .45, ls: .22 }),
  fall: t => P({ pitch: Math.min(t * 2.2, 1.5) * -1, y: .95, lift: -3.4 * Math.max(0, t - .25) ** 2, al: 2.5 + S(t * 14) * .5, ar: 2.1 + C(t * 13) * .5, ale: .3, are: .3, as: .75, ll: .7 + S(t * 11) * .35, rl: -.2 + C(t * 12) * .35, lk: .6, rk: .9 }),
  trip: t => { const k = smooth(t / .55); return P({ pitch: 1.42 * k, y: lerp(.92, .16, k), al: 2.6 * k, ar: 2.3 * k, ale: .2, are: .3, ll: -.15, rl: -.45, rk: .7 }); },
  getup: t => { const k = smooth(t / 1.2); return P({ y: lerp(.3, .92, k), lean: .9 * (1 - k), ll: lerp(1.4, .06, k), lk: lerp(1.9, .05, k), rl: lerp(-.2, -.06, k), rk: lerp(1.7, .05, k), al: 1.1 * (1 - k), ar: .8 * (1 - k) }); },
  kneel: () => P({ y: .5, lean: .2, nod: .15, ll: 1.45, lk: 1.55, rl: .05, rk: 1.7, al: .6, ar: .45, ale: .5, are: .5 }),
  crouch: () => P({ lean: .55, ll: 1.15, lk: 2.0, rl: 1.0, rk: 1.9, al: .7, ar: .6, ale: .9, are: .9 }),
  reach: t => P({ lean: .42 + S(t * 3) * .02, al: 1.55, ar: 1.35, ale: .05, are: .1, ll: .5, lk: .75, rl: -.45, rk: .2 }),
  pull: t => { const k = (S(t * 4.4) + 1) / 2; return P({ lean: -.14 + k * .42, al: 2.55 - k * .95, ar: 2.3 - k * .95, ale: .35 + k * .5, are: .4 + k * .5, as: .04, ll: .3, lk: .2 + k * .9, rl: -.2, rk: .2 + k * .9 }); },
  climb: t => P({ lean: .05, al: 2.7 + S(t * 6) * .4, ar: 2.7 - S(t * 6) * .4, ale: .4, are: .4, ll: .7 + S(t * 6) * .5, rl: .7 - S(t * 6) * .5, lk: 1.2, rk: 1.2, y: .9 }),
  hang: t => P({ y: .9, al: 3.05, ar: 2.95, ale: .05, are: .1, as: .08, ll: .1 + S(t * 3) * .28, rl: -.1 + S(t * 3 + 1) * .28, lk: .3, rk: .45 }),
  wave: t => P({ ar: 2.5, are: .55 + S(t * 10) * .45, as: .3 }),
  point: () => P({ lean: .08, ar: 1.62, are: 0, al: -.15 }),
  shout: t => P({ lean: .2, nod: -.2, al: 1.9, ale: 1.9, ar: 2.75 + S(t * 9) * .14, are: .15, as: .25 }),
  cheer: t => P({ al: 2.75 + S(t * 9) * .15, ar: 2.75 - S(t * 9) * .15, ale: .15, are: .15, as: .45, lift: abs(S(t * 6)) * .2, lk: .25, rk: .25 }),
  jump: t => { const k = (t % .9) / .9; return P({ lift: S(PI * k) * .9, ll: .65, rl: -.35, lk: 1.3 * S(PI * k), rk: 1.6 * S(PI * k), al: 2.2, ar: 1.8, as: .4 }); },
  cry: t => P({ lean: .3 + S(t * 9) * .025, nod: .45, al: 1.15, ar: 1.15, ale: 2.2, are: 2.2, as: -.03 }),
  sad: t => P({ lean: .24, nod: .5 + S(t * 1.2) * .03, al: .06, ar: .02, ale: .08, are: .08, as: .05 }),
  think: () => P({ nod: -.08, ar: .75, are: 2.1, al: .35, ale: 1.5, as: .02 }),
  shrug: () => P({ al: .45, ar: .45, ale: 1.6, are: 1.6, as: .55, nod: -.08 }),
  scared: t => P({ lean: -.2 + S(t * 34) * .02, al: 1.5, ar: 1.2, ale: 1.6, are: 1.8, ll: .3, rl: -.35, lk: .4, rk: .25 }),
  gasp: t => P({ lean: -.14, nod: -.1, al: .75, ar: .7, ale: 1.3, are: 1.3, as: .5, lift: Math.max(0, S(PI * clamp(t * 3))) * .1 }),
  stretch: t => { const k = smooth(t / .8); return P({ lean: -.12 * k, nod: -.25 * k, al: 2.8 * k, ar: 2.6 * k, ale: .5, are: .5, as: .45 }); },
  hug: () => P({ lean: .2, al: 1.35, ar: 1.15, ale: 1.0, are: 1.2, as: -.1 }),
  water: t => P({ lean: .35, nod: .3, ar: 1.1 + S(t * 2) * .05, are: .35, al: .4, ale: .7 }),
  dig: t => { const k = (S(t * 5) + 1) / 2; return P({ lean: .45 + k * .3, al: .5 + k * .9, ar: .7 + k * .9, ale: .6, are: .5, lk: .5, rk: .4, ll: .35, rl: -.25 }); },
  stand: () => P({}),
};

export const EMO = ['neutral', 'happy', 'grin', 'sleepy', 'closed', 'worried', 'shock', 'angry', 'sad', 'cry', 'determined', 'blank', 'dizzy', 'love'];

export function blendPose(a, b, k) {
  const o = {};
  for (const key in b) {
    // y = -1 means "rest on the floor", resolved in solve()
    o[key] = key === 'y' ? (a.y < 0 && b.y < 0 ? -1 : lerp(a.y < 0 ? .92 : a.y, b.y < 0 ? .92 : b.y, k)) : lerp(a[key], b[key], k);
  }
  return o;
}

// cast line: "hero scarf#ffc93c" / "person cap#4aa3ff skin#cfd3e6 s0.8"
export function parseLook(str, warn, name) {
  const look = { skin: '#f4efe9', items: {}, size: 1, hero: false };
  for (const tok of String(str || 'person').split(/\s+/).filter(Boolean)) {
    const m = tok.match(/^([a-z]+)(#[0-9a-f]{3,6})?$/i);
    if (/^s[\d.]+$/.test(tok)) look.size = parseFloat(tok.slice(1));
    else if (m && m[1] === 'hero') look.hero = true;
    else if (m && m[1] === 'person') continue;
    else if (m && m[1] === 'kid') look.size *= .72;
    else if (m && m[1] === 'giant') look.size *= 1.9;
    else if (m && m[1] === 'skin') look.skin = m[2];
    else if (m && (m[1] === 'shirt' || m[1] === 'pants')) look[m[1]] = m[2] || (m[1] === 'shirt' ? '#3f6fd0' : '#3a3f55');
    else if (/^voice:\w+$/.test(tok)) continue;
    else if (m && ITEMS[m[1]] !== undefined) look.items[m[1]] = m[2] || ITEMS[m[1]];
    else warn(`cast "${name}": unknown word "${tok}" (use hero person kid giant skin#hex s1.2 ${Object.keys(ITEMS).join(' ')})`);
  }
  return look;
}
export const ITEMS = { scarf: '#2fd4c4', cap: '#3f8cff', beanie: '#ff7a3d', nightcap: '#8fd3ff', crown: '#ffd23f', hardhat: '#ffcc22', bow: '#ff5fa2', tie: '#e8414f', cape: '#8c4dff', glasses: '#1b1b22', hair: '#3a2620', ponytail: '#6a3d22', bun: '#6a3d22', bag: '#c2723b' };

// local body coordinates: [forward, up, side]
export function solve(q) {
  const dir = (swing, spread = 0) => [S(swing) * C(spread), -C(swing) * C(spread), S(spread)];
  const add = (a, d, l) => [a[0] + d[0] * l, a[1] + d[1] * l, a[2] + d[2] * l];
  const hip = [0, 0, 0], neck = [S(q.lean) * .56, C(q.lean) * .56, 0], head = add(neck, [S(q.lean + q.nod), C(q.lean + q.nod), 0], .26);
  const J = { hip, neck, head };
  for (const [side, sign] of [['l', 1], ['r', -1]]) {
    const sh = add(neck, [S(q.lean), C(q.lean), 0], -.05);
    J['s' + side] = [sh[0], sh[1], sign * .06];
    J['e' + side] = add(J['s' + side], dir(q['a' + side], sign * q.as), .33);
    J['h' + side] = add(J['e' + side], dir(q['a' + side] + q['a' + side + 'e'], sign * q.as * .5), .31);
    J['p' + side] = [0, 0, sign * .07];
    J['k' + side] = add(J['p' + side], dir(q[side + 'l'], sign * q.ls), .45);
    J['f' + side] = add(J['k' + side], dir(q[side + 'l'] - q[side + 'k'], sign * q.ls * .4), .45);
    J['t' + side] = add(J['f' + side], [C(q[side + 'l'] - q[side + 'k']), S(q[side + 'l'] - q[side + 'k']), 0], .1);
  }
  const low = Math.min(J.fl[1], J.fr[1]);
  const base = q.y < 0 ? -low + .05 : q.y;
  if (q.pitch) {
    const c = C(q.pitch), s = S(q.pitch);
    for (const k in J) { const [f, u, w] = J[k]; J[k] = [f * c + u * s, -f * s + u * c, w]; }
  }
  for (const k in J) J[k] = [J[k][0], J[k][1] + base + q.lift, J[k][2]];
  return J;
}

// J (local) -> world points for an actor standing at pos, turned to angle `face`
export function toWorld(J, pos, face, size) {
  const c = C(face), s = S(face), W = {};
  for (const k in J) {
    const [f, u, w] = J[k];
    W[k] = [pos[0] + (f * c - w * s) * size, pos[1] + u * size, pos[2] + (f * s + w * c) * size];
  }
  return W;
}

export function drawShadow(pen, W, size) {
  const { g, view } = pen;
  const flat = p => view.p(p[0] + Math.max(0, p[1]) * .42, .01, p[2] + Math.max(0, p[1]) * .2);
  g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#000';
  // soft contact patch
  const c = view.p(W.hip[0], .01, W.hip[2]);
  if (!c) return;
  g.beginPath(); g.ellipse(c[0], c[1], .34 * size * c[2], .1 * size * c[2], 0, 0, 7); g.fill();
  for (const chain of [['fl', 'kl', 'pl'], ['fr', 'kr', 'pr'], ['hip', 'neck'], ['sl', 'el', 'hl'], ['sr', 'er', 'hr']]) {
    const pts = chain.map(k => flat(W[k]));
    if (pts.some(p => !p)) continue;
    g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1]));
    g.lineWidth = .075 * size * pts[0][2]; g.stroke();
  }
  const h = flat(W.head);
  if (h) { g.beginPath(); g.ellipse(h[0], h[1], .2 * size * h[2], .09 * size * h[2], 0, 0, 7); g.fill(); }
}

export function drawFigure(pen, W, a) {
  // a = {look, size, face, emo, time, talk, speed, depthGlow}
  const { g, view } = pen, size = a.size, P = {};
  for (const k in W) { P[k] = view.p(...W[k]); if (!P[k]) return; }
  const depth = P.hip[3], px = P.hip[2] * size;
  if (px * 1.9 < 4) return;
  const glow = a.look.hero ? .72 : 0;
  const skin = pen.col(a.look.skin, depth, glow), shade = mix(skin, INK, .12);
  if (px < 16) { // distant crowd: a few strokes
    g.lineCap = 'round'; g.strokeStyle = css(skin); g.lineWidth = Math.max(1, px * .12);
    g.beginPath();
    for (const [x, y] of [['neck', 'hip'], ['hip', 'fl'], ['hip', 'fr']]) { g.moveTo(P[x][0], P[x][1]); g.lineTo(P[y][0], P[y][1]); }
    g.stroke(); g.beginPath(); g.arc(P.head[0], P.head[1], px * .22, 0, 7); g.fillStyle = css(skin); g.fill();
    return;
  }
  if (a.look.hero) pen.glow(P.neck[0], P.neck[1], px * 1.3, pen.mood.rim, .13);
  const limb = (chain, col, w) => pen.tube(chain.map(k => P[k]), w * px, col, !!a.look.hero || px > 60);
  const near = view.depth(...W.sl) < view.depth(...W.sr) ? 'l' : 'r', far = near === 'l' ? 'r' : 'l';
  const faceVec = [C(a.face), S(a.face)];
  const cloth = (hex, side) => { const c = hex ? pen.col(hex, depth, glow) : skin; return side === far ? mix(c, INK, .14) : c; };
  const arm = side => {
    limb(['s' + side, 'e' + side, 'h' + side], cloth(a.look.shirt, side), a.look.shirt ? .11 : side === near ? .1 : .095);
    if (a.look.shirt) pen.ball(P['h' + side][0], P['h' + side][1], .062 * px, side === far ? shade : skin, false);
  };
  const leg = side => limb(['p' + side, 'k' + side, 'f' + side, 't' + side], cloth(a.look.pants, side), a.look.pants ? .13 : side === near ? .115 : .11);
  const items = a.look.items;
  if (items.cape) cape(pen, W, a, depth, glow);
  arm(far);
  leg(far);
  limb(['neck', 'hip'], cloth(a.look.shirt, near), a.look.shirt ? .2 : .125);
  if (items.bag) { const b = [W.neck[0] - faceVec[0] * .2 * size, (W.neck[1] + W.hip[1]) / 2, W.neck[2] - faceVec[1] * .2 * size], q = view.p(...b); if (q) pen.tube([[q[0], q[1] - .08 * px], [q[0], q[1] + .08 * px]], .22 * px, pen.col(items.bag, depth, glow), false); }
  leg(near);
  if (items.tie) pen.tube([P.neck, [lerp(P.neck[0], P.hip[0], .6), lerp(P.neck[1], P.hip[1], .6)]], .055 * px, pen.col(items.tie, depth, glow), false);

  const [hx, hy] = P.head, r = .215 * px;
  const headBehind = view.depth(W.head[0] + faceVec[0] * .2, W.head[1], W.head[2] + faceVec[1] * .2) > view.depth(...W.head) + .12;
  if (items.ponytail) pen.tube([[hx, hy], [hx - (view.p(W.head[0] + faceVec[0], W.head[1], W.head[2] + faceVec[1]) || P.head)[0] * 0 - faceScreen(view, W, a)[0] * r * 1.5, hy + r * .9]], r * .5, pen.col(items.ponytail, depth, glow), false);
  pen.ball(hx, hy, r, skin);
  if (!headBehind) face(pen, W, a, P, r);
  headwear(pen, items, hx, hy, r, depth, glow, faceScreen(view, W, a), a);
  if (items.scarf) scarf(pen, W, a, P, px, pen.col(items.scarf, depth, Math.max(glow, .5)));
  arm(near);
  if (a.phone) {
    const x = (P.hl[0] + P.hr[0]) / 2, y = (P.hl[1] + P.hr[1]) / 2;
    pen.glow(x, y, px * .5, [140, 200, 255], .45);
    g.fillStyle = css(INK); g.fillRect(x - px * .05, y - px * .09, px * .1, px * .17);
    g.fillStyle = '#bfe3ff'; g.fillRect(x - px * .034, y - px * .072, px * .068, px * .13);
  }
}

// screen direction the actor is facing: x in [-1, 1]
function faceScreen(view, W, a) {
  const h = W.head, p = view.p(...h), q = view.p(h[0] + C(a.face) * .2, h[1], h[2] + S(a.face) * .2);
  if (!p || !q) return [1, 0];
  return [clamp((q[0] - p[0]) / (.2 * p[2]), -1, 1), q[3] - p[3]];
}

function face(pen, W, a, P, r) {
  const { g, view } = pen;
  if (r < 5) return;
  const h = W.head, size = a.size, up = [P.head[0] - P.neck[0], P.head[1] - P.neck[1]];
  const tilt = Math.atan2(up[0], -up[1]);
  const at = angle => view.p(h[0] + C(a.face + angle) * .2 * size, h[1], h[2] + S(a.face + angle) * .2 * size);
  const front = at(0), depth = view.depth(...h);
  if (!front) return;
  g.save();
  g.translate(P.head[0], P.head[1]); g.rotate(tilt);
  g.strokeStyle = g.fillStyle = css(INK); g.lineCap = 'round'; g.lineWidth = Math.max(1, r * .11);
  const back = (x, y) => { const c = C(-tilt), s = S(-tilt); return [x * c - y * s, x * s + y * c]; };
  const line = pts => { g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0] * r, p[1] * r)); g.stroke(); };
  const arc = (x, y, rad, a0, a1) => { g.beginPath(); g.arc(x * r, y * r, rad * r, a0, a1); g.stroke(); };
  const e = a.emo, blink = e === 'neutral' && ((a.time + a.seed * 3) % 3.7) < .12;
  const mid = back(front[0] - P.head[0], front[1] - P.head[1]);
  [-.42, .42].forEach((angle, i) => {
    const p = at(angle);
    if (!p || p[3] > depth + .03) return;
    const [ex, ey0] = back(p[0] - P.head[0], p[1] - P.head[1]).map(v => v / r), ey = ey0 - .06, side = ex < mid[0] / r ? -1 : 1;
    if (blink || e === 'closed') line([[ex - .1, ey], [ex + .1, ey]]);
    else if (e === 'sleepy') arc(ex, ey - .06, .11, .25, PI - .25);
    else if (e === 'happy' || e === 'grin' || e === 'love') arc(ex, ey + .07, .11, PI + .3, -.3);
    else if (e === 'shock') { g.beginPath(); g.ellipse(ex * r, ey * r, .12 * r, .17 * r, 0, 0, 7); g.fillStyle = '#fff'; g.fill(); g.stroke(); g.beginPath(); g.arc(ex * r, ey * r, .05 * r, 0, 7); g.fillStyle = css(INK); g.fill(); }
    else if (e === 'dizzy') { line([[ex - .09, ey - .09], [ex + .09, ey + .09]]); line([[ex + .09, ey - .09], [ex - .09, ey + .09]]); }
    else line([[ex, ey - (e === 'blank' ? .06 : .13)], [ex, ey + (e === 'blank' ? .06 : .13)]]);
    if (e === 'angry' || e === 'determined') line([[ex + side * .15, ey - .33], [ex - side * .11, ey - .21]]);
    if (e === 'worried' || e === 'sad' || e === 'cry' || e === 'shock') line([[ex + side * .14, ey - .22], [ex - side * .1, ey - .34]]);
    if (e === 'cry') { const k = (a.time * 1.6 + i * .5) % 1; g.beginPath(); g.arc(ex * r, (ey + .2 + k * .7) * r, r * .08, 0, 7); g.fillStyle = css([130, 205, 255], 1 - k * .7); g.fill(); }
  });
  const m = at(0);
  if (m && m[3] <= depth) {
    const [x, y0] = back(m[0] - P.head[0], m[1] - P.head[1]).map(v => v / r), y = y0 + .42;
    if (a.talk) { g.beginPath(); g.ellipse(x * r, y * r, .13 * r, (.05 + abs(S(a.time * 15)) * .13) * r, 0, 0, 7); g.fillStyle = css([60, 20, 30]); g.fill(); g.stroke(); }
    else if (e === 'shock') { g.beginPath(); g.ellipse(x * r, (y + .05) * r, .1 * r, .15 * r, 0, 0, 7); g.fillStyle = css([60, 20, 30]); g.fill(); }
    else if (e === 'happy' || e === 'love') arc(x, y - .14, .2, .5, PI - .5);
    else if (e === 'grin') { g.beginPath(); g.arc(x * r, (y - .08) * r, .2 * r, 0, PI); g.closePath(); g.fillStyle = css([60, 20, 30]); g.fill(); g.stroke(); }
    else if (e === 'sad' || e === 'cry' || e === 'angry') arc(x, y + .14, .16, PI + .6, -.6);
    else if (e === 'worried') line([[x - .13, y + .03], [x - .04, y - .03], [x + .05, y + .03], [x + .13, y - .02]]);
    else if (e === 'determined') line([[x - .11, y], [x + .11, y]]);
  }
  g.restore();
}

function headwear(pen, items, x, y, r, depth, glow, dir, a) {
  const { g } = pen, fx = dir[0];
  if (r < 3) return;
  const fill = color => { g.fillStyle = css(pen.col(color, depth, glow)); g.fill(); g.lineJoin = 'round'; g.lineWidth = Math.max(1, r * .1); g.strokeStyle = css(INK); g.stroke(); };
  const dome = (lift = 0) => { g.beginPath(); g.arc(x, y - lift * r, r * 1.04, PI * 1.02, PI * 1.98); g.closePath(); };
  if (items.hair) { g.beginPath(); g.arc(x, y, r * 1.08, PI * 1.05, PI * 1.95); g.quadraticCurveTo(x + fx * r * .3, y - r * .35, x - r, y - r * .3); g.closePath(); fill(items.hair); }
  if (items.bun) {
    g.beginPath(); g.arc(x - fx * r * .35, y - r * 1.18, r * .42, 0, 7); fill(items.bun);
    g.beginPath(); g.arc(x, y, r * 1.1, PI * .92, PI * 2.08); g.quadraticCurveTo(x + fx * r * .2, y - r * .5, x - r * 1.06, y + r * .27); g.closePath(); fill(items.bun);
  }
  if (items.cap) { dome(.12); fill(items.cap); g.beginPath(); g.ellipse(x + fx * r * 1.05, y - r * .4, r * .7, r * .16, fx * .1, 0, 7); fill(items.cap); }
  if (items.beanie) { dome(.22); fill(items.beanie); g.beginPath(); g.rect(x - r * 1.05, y - r * .55, r * 2.1, r * .3); fill(items.beanie); g.beginPath(); g.arc(x, y - r * 1.35, r * .24, 0, 7); fill('#ffffff'); }
  if (items.hardhat) { dome(.2); fill(items.hardhat); g.beginPath(); g.rect(x - r * 1.28, y - r * .46, r * 2.56, r * .24); fill(items.hardhat); }
  if (items.nightcap) {
    const sway = S(a.time * 2 + a.seed) * r * .12;
    g.beginPath(); g.moveTo(x - r, y - r * .35); g.quadraticCurveTo(x - fx * r * .5, y - r * 2.1, x - fx * r * 1.7 + sway, y - r * .7); g.quadraticCurveTo(x - fx * r * .5, y - r * 1.1, x + r, y - r * .38); g.quadraticCurveTo(x, y - r * .9, x - r, y - r * .35); fill(items.nightcap);
    g.beginPath(); g.arc(x - fx * r * 1.7 + sway, y - r * .65, r * .22, 0, 7); fill('#ffffff');
  }
  if (items.crown) { g.beginPath(); g.moveTo(x - r * .75, y - r * .72); for (const [dx, dy] of [[-.85, -1.55], [-.4, -1.15], [0, -1.7], [.4, -1.15], [.85, -1.55], [.75, -.72]]) g.lineTo(x + dx * r, y + dy * r); g.closePath(); fill(items.crown); }
  if (items.bow) { for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + s * r * .62, y - r * 1.4); g.lineTo(x + s * r * .62, y - r * .72); g.closePath(); fill(items.bow); } }
  if (items.glasses && dir[1] < .1) {
    g.lineWidth = Math.max(1, r * .09); g.strokeStyle = css(pen.col(items.glasses, depth, glow));
    for (const s of [-.36, .36]) { g.beginPath(); g.arc(x + (fx * .5 + s) * r, y - r * .04, r * .27, 0, 7); g.stroke(); }
  }
}

function scarf(pen, W, a, P, px, color) {
  const { view } = pen, size = a.size;
  pen.tube([[P.neck[0] - px * .09, P.neck[1] + px * .01], [P.neck[0] + px * .09, P.neck[1] + px * .03]], px * .1, color);
  const back = [-C(a.face), -S(a.face)];
  for (const [j, len] of [[0, .62], [1, .47]]) {
    const pts = [P.neck];
    for (let i = 1; i <= 4; i++) {
      const k = i / 4, blow = clamp(.55 + a.speed * .22), wave = S(a.time * (6 + a.speed) - i * 1.3 + j * 2) * .06 * k * blow;
      const p = view.p(W.neck[0] + back[0] * len * k * blow * size, W.neck[1] - (len * k * (1 - blow) * .8 + j * .06 * k - wave) * size, W.neck[2] + back[1] * len * k * blow * size);
      if (p) pts.push(p);
    }
    if (pts.length > 1) pen.tube(pts, px * (.085 - j * .012), color);
  }
}

function cape(pen, W, a, depth, glow) {
  const back = [-C(a.face), -S(a.face)], k = .25 + clamp(a.speed / 3) * .55, wave = S(a.time * 7) * .08, s = a.size;
  const top = [[W.sl[0], W.sl[1], W.sl[2]], [W.sr[0], W.sr[1], W.sr[2]]];
  const bottom = [W.sr, W.sl].map((p, i) => [W.hip[0] + back[0] * (k + wave * i) * s, W.hip[1] - .25 * s + k * .35 * s, W.hip[2] + back[1] * (k + wave * i) * s + (i ? .2 : -.2) * s]);
  pen.poly([...top, ...bottom], pen.col(a.look.items.cape, depth, glow), 3 * pen.u);
}

export const crowdLook = i => {
  const tones = ['#c9ccda', '#bfc3d4', '#d6d3da', '#b4bad0'];
  const extra = hash(i * 7 + 1);
  const items = extra < .1 ? { nightcap: '#8fd3ff' } : extra < .14 ? { cap: '#8a90a8' } : extra < .18 ? { hair: '#3a3646' } : {};
  return { skin: tones[Math.floor(hash(i) * tones.length)], items, size: .9 + hash(i + 3) * .14, hero: false };
};
