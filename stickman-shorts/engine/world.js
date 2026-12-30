// Camera projection, colours, moods, drawing primitives, props and sets.
export const PI = Math.PI;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = k => { k = clamp(k); return k * k * (3 - 2 * k); };
export const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// ---------- colour ----------
export const rgb = h => {
  h = h.replace('#', '');
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
};
export const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// ---------- moods ----------
const M = (top, mid, low, amb, k, fog, rim, floor, orb, lit) => ({
  top: rgb(top), mid: rgb(mid), low: rgb(low), amb: rgb(amb), k, fog: rgb(fog), rim: rgb(rim), floor: rgb(floor), orb: rgb(orb), lit: rgb(lit),
});
export const MOODS = {
  //        sky top    sky mid    horizon    tint       amt  fog        rim        floor      sun/moon   windows
  dusk:  M('#0c0a18', '#3a1620', '#c4521a', '#7a3524', .34, '#8a3b1d', '#ff9a4d', '#8a4630', '#ffc27a', '#ffd9a0'),
  night: M('#050914', '#101c36', '#27395f', '#1c2c52', .46, '#22345a', '#9fc4ff', '#3b4560', '#eef3ff', '#cfe0ff'),
  dawn:  M('#27335a', '#8a6a86', '#ffc58a', '#8a5a66', .22, '#c9978c', '#ffd9a8', '#8d6a66', '#fff0c8', '#ffe2b0'),
  day:   M('#4f9be8', '#8cc4f4', '#dcf1ff', '#7f9cc0', .07, '#cfe6f8', '#ffffff', '#a99c8a', '#fff7c4', '#7f93ab'),
  dark:  M('#020203', '#08080d', '#14141f', '#10101c', .62, '#0c0c14', '#8890b8', '#252530', '#9aa0c0', '#8088a8'),
  red:   M('#0d0204', '#3b060c', '#a3141c', '#6a0c16', .46, '#5c0b12', '#ff5a4d', '#5a1c1e', '#ff6a55', '#ff9a80'),
};
export const blendMood = (a, b, k) => {
  const o = {};
  for (const key in a) o[key] = key === 'k' ? lerp(a.k, b.k, k) : mix(a[key], b[key], k);
  return o;
};

// ---------- camera ----------
export function makeView(cam, W, H) {
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const f = H * (H > W ? 1.25 : 1.75), mx = W / 2, my = H * cam.cy, NEAR = .4;
  const to = (x, y, z) => {
    const dx = x - cam.tx, dy = y - cam.ty, dz = z - cam.tz;
    const x1 = dx * cy - dz * sy, z1 = dx * sy + dz * cy;
    return [x1, dy * cp + z1 * sp, cam.dist + z1 * cp - dy * sp];
  };
  const scr = c => [mx + f * c[0] / c[2], my - f * c[1] / c[2], f / c[2], c[2]];
  const eye = [cam.tx - sy * cp * cam.dist, cam.ty + sp * cam.dist, cam.tz - cy * cp * cam.dist];
  return {
    cam, W, H, f, NEAR, to, scr, eye,
    p: (x, y, z) => { const c = to(x, y, z); return c[2] < NEAR ? null : scr(c); },
    depth: (x, y, z) => to(x, y, z)[2],
    horizon: my - f * Math.tan(cam.pitch),
    // world polygon -> screen points, clipped at the near plane
    poly(pts) {
      const c = pts.map(p => to(...p)), out = [];
      for (let i = 0; i < c.length; i++) {
        const a = c[i], b = c[(i + 1) % c.length], ia = a[2] >= NEAR, ib = b[2] >= NEAR;
        if (ia) out.push(scr(a));
        if (ia !== ib) { const k = (NEAR - a[2]) / (b[2] - a[2]); out.push(scr([lerp(a[0], b[0], k), lerp(a[1], b[1], k), NEAR])); }
      }
      return out;
    },
  };
}

// ---------- drawing context ----------
export const INK = [14, 10, 16];
export function makePen(g, view, mood, time) {
  const pen = {
    g, view, mood, time, u: view.H / (view.H > view.W ? 1920 : 1080),
    // base colour -> lit colour: mood tint plus distance fog. `glow` keeps heroes readable.
    col(base, depth = view.cam.dist, glow = 0) {
      const c = typeof base === 'string' ? rgb(base) : base;
      const tinted = mix(c, mood.amb, mood.k * (1 - glow));
      return mix(tinted, mood.fog, clamp((depth - view.cam.dist - 10) / 70, 0, .82) * (1 - glow * .5));
    },
    line: s => clamp(.022 * s, .6, 5.5 * pen.u),
    path(pts, close = true) {
      g.beginPath();
      pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
      if (close) g.closePath();
    },
    poly(world, color, outline = 0, alpha = 1) {
      const s = view.poly(world);
      if (s.length < 3) return;
      pen.path(s);
      g.fillStyle = typeof color === 'string' ? color : css(color, alpha); g.fill();
      if (outline) { g.lineJoin = 'round'; g.lineWidth = outline; g.strokeStyle = css(INK, .92); g.stroke(); }
    },
    // convex solid between two matching loops A and B: cel-shaded faces, lit edges, ink silhouette
    prism(A, B, base, opt = {}) {
      const n = A.length, all = [...A, ...B], mid = [0, 1, 2].map(i => all.reduce((s, p) => s + p[i], 0) / all.length);
      const depth = view.depth(...mid), pts = all.map(p => view.p(...p));
      if (depth < view.NEAR + 1 || pts.some(p => !p)) return;
      const c = pen.col(base, depth, opt.glow), px = view.f / depth, caps = [];
      const faces = [A.map((p, i) => i), B.map((p, i) => n + i), ...A.map((p, i) => [i, (i + 1) % n, n + (i + 1) % n, n + i])];
      faces.forEach((face, index) => {
        const q = face.map(i => all[i]), centre = [0, 1, 2].map(i => q.reduce((s, p) => s + p[i], 0) / q.length);
        let nx = 0, ny = 0, nz = 0;
        for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
        const len = Math.hypot(nx, ny, nz) || 1;
        const out = (nx * (centre[0] - mid[0]) + ny * (centre[1] - mid[1]) + nz * (centre[2] - mid[2])) < 0 ? -1 / len : 1 / len;
        nx *= out; ny *= out; nz *= out;
        if (nx * (view.eye[0] - centre[0]) + ny * (view.eye[1] - centre[1]) + nz * (view.eye[2] - centre[2]) <= 0) return;
        const light = -.45 * nx + .82 * ny - .36 * nz, tone = light > .55 ? 1.16 : light > .12 ? .94 : .7;
        let col = c.map(v => Math.min(255, v * tone));
        if (nx < -.55) col = mix(col, mood.rim, .3); else if (ny > .8) col = mix(col, mood.rim, .1);
        const s = face.map(i => pts[i]);
        pen.path(s);
        let style = css(col);
        if (index < 2 && px > 45 * pen.u) {
          const ys = s.map(p => p[1]), gr = g.createLinearGradient(0, Math.min(...ys), 0, Math.max(...ys));
          gr.addColorStop(0, css(mix(col, [255, 255, 255], .1))); gr.addColorStop(1, css(mix(col, INK, .24)));
          style = gr;
          caps.push(s);
        }
        g.fillStyle = style; g.fill(); g.lineWidth = 1; g.strokeStyle = style; g.stroke();
      });
      g.lineJoin = 'round';
      const lw = pen.line(px);
      for (const s of caps) { pen.path(s); g.lineWidth = lw * .55; g.strokeStyle = css(INK, .6); g.stroke(); }
      pen.path(hull(pts)); g.lineWidth = lw; g.strokeStyle = css(INK, .95); g.stroke();
    },
    // rounded slabs. slabZ: side profile in x-y, slabX: profile in z-y, slabY: seen from above
    slabZ(x, y, z, w, h, d, r, base, opt) { const p = rounded(w, h, r, pen.seg(x, y, z)); pen.prism(p.map(([u, v]) => [x + u, y + v, z - d / 2]), p.map(([u, v]) => [x + u, y + v, z + d / 2]), base, opt); },
    slabX(x, y, z, w, h, d, r, base, opt) { const p = rounded(d, h, r, pen.seg(x, y, z)); pen.prism(p.map(([u, v]) => [x - w / 2, y + v, z + u]), p.map(([u, v]) => [x + w / 2, y + v, z + u]), base, opt); },
    slabY(x, y, z, w, h, d, r, base, opt) { const p = rounded(w, d, r, pen.seg(x, y, z)); pen.prism(p.map(([u, v]) => [x + u, y, z - d / 2 + v]), p.map(([u, v]) => [x + u, y + h, z - d / 2 + v]), base, opt); },
    seg: (x, y, z) => { const px = view.f / Math.max(1, view.depth(x, y, z)) / pen.u; return px > 180 ? 4 : px > 80 ? 2 : 1; },
    near: (x, y, z) => view.f / Math.max(1, view.depth(x, y, z)) > 55 * pen.u,
    // box standing on y; only faces turned to the camera are drawn
    box(x, y, z, w, h, d, base, opt = {}) {
      const depth = view.depth(x, y + h / 2, z);
      if (depth < view.NEAR + 1) return;
      const c = pen.col(base, depth, opt.glow), X = [x - w / 2, x + w / 2], Y = [y, y + h], Z = [z - d / 2, z + d / 2];
      const v = (i, j, k) => [X[i], Y[j], Z[k]];
      const faces = [
        [[v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)], 1.14],
        [[v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)], .93],
        [[v(1, 0, 1), v(0, 0, 1), v(0, 1, 1), v(1, 1, 1)], .9],
        [[v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), v(0, 1, 1)], .68],
        [[v(1, 0, 0), v(1, 0, 1), v(1, 1, 1), v(1, 1, 0)], .72],
      ];
      const lw = opt.flat ? 0 : pen.line(view.f / depth);
      for (const [quad, shade] of faces) {
        const s = view.poly(quad);
        if (s.length < 3) continue;
        let area = 0;
        for (let i = 0; i < s.length; i++) { const a = s[i], b = s[(i + 1) % s.length]; area += a[0] * b[1] - b[0] * a[1]; }
        if (area >= 0) continue;
        pen.path(s);
        g.fillStyle = css([c[0] * shade, c[1] * shade, c[2] * shade].map(n => Math.min(255, n))); g.fill();
        if (lw) { g.lineJoin = 'round'; g.lineWidth = lw; g.strokeStyle = css(INK, .9); g.stroke(); }
      }
    },
    // rounded tube through screen points: outline, fill, shadow side, rim light
    tube(pts, width, color, rim = true) {
      const lw = pen.line(width * 8), stroke = (w, style, dx = 0, dy = 0) => {
        g.beginPath();
        pts.forEach((p, i) => i ? g.lineTo(p[0] + dx, p[1] + dy) : g.moveTo(p[0] + dx, p[1] + dy));
        g.lineWidth = Math.max(.5, w); g.strokeStyle = style; g.stroke();
      };
      g.lineCap = 'round'; g.lineJoin = 'round';
      if (width < 2.2) return stroke(width, css(color));
      stroke(width + lw * 2, css(INK));
      stroke(width, css(color));
      if (width > 6) {
        stroke(width * .42, css(mix(color, INK, .2), .85), width * .24, width * .1);
        if (rim) stroke(width * .13, css(mix(color, mood.rim, .75), .9), -width * .33, -width * .12);
      }
    },
    ball(x, y, r, color, rim = true) {
      const lw = pen.line(r * 9);
      const gr = g.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r * 1.1);
      gr.addColorStop(0, css(mix(color, [255, 255, 255], .28))); gr.addColorStop(.6, css(color)); gr.addColorStop(1, css(mix(color, INK, .28)));
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = r > 4 ? gr : css(color); g.fill();
      if (r > 3) { g.lineWidth = lw; g.strokeStyle = css(INK); g.stroke(); }
      if (rim && r > 8) { g.beginPath(); g.arc(x, y, r - lw, PI * .75, PI * 1.45); g.lineWidth = r * .08; g.strokeStyle = css(mix(color, mood.rim, .8), .9); g.stroke(); }
    },
    glow(x, y, r, color, a = .5) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, css(color, a)); gr.addColorStop(1, css(color, 0));
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    },
  };
  return pen;
}

// rounded rectangle loop, u centred, v from 0 up. r = radius or [bottom, top]
function rounded(w, h, r, n) {
  const [rb, rt] = [].concat(r, r).slice(0, 2).map(v => Math.max(.005, Math.min(v, w / 2, h / 2)));
  const out = [];
  for (const [cu, cv, rad, a0] of [[w / 2 - rb, rb, rb, -PI / 2], [w / 2 - rt, h - rt, rt, 0], [-w / 2 + rt, h - rt, rt, PI / 2], [-w / 2 + rb, rb, rb, PI]]) {
    for (let i = 0; i <= n; i++) { const a = a0 + i / n * PI / 2; out.push([cu + Math.cos(a) * rad, cv + Math.sin(a) * rad]); }
  }
  return out;
}
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => { const s = []; for (const q of list) { while (s.length > 1 && cross(s[s.length - 2], s[s.length - 1], q) <= 0) s.pop(); s.push(q); } s.pop(); return s; };
  return [...half(p), ...half([...p].reverse())];
}

// ---------- props ----------
// Each prop: draw(pen, x, y, z, s, st) where st = {t: seconds since its current segment began, verb, color, text}
const seg = (pen, a, b, w, color, rim = false) => {
  const A = pen.view.p(...a), B = pen.view.p(...b);
  if (A && B) pen.tube([A, B], w * (A[2] + B[2]) / 2, pen.col(color, (A[3] + B[3]) / 2), rim);
};
const post = (pen, x, y, z, h, w, color, knob = true) => {
  seg(pen, [x, y, z], [x, y + h, z], w, color, true);
  const p = pen.view.p(x, y + h, z);
  if (p && knob && pen.near(x, y, z)) pen.ball(p[0], p[1], w * .85 * p[2], pen.col(mix(rgb(color), [255, 255, 255], .12), p[3]), false);
};
const legs = (pen, x, y, z, w, d, h, color, t = .1) => {
  const at = [];
  for (const i of [-1, 1]) for (const k of [-1, 1]) at.push([x + i * w / 2, z + k * d / 2]);
  at.sort((a, b) => pen.view.depth(b[0], y, b[1]) - pen.view.depth(a[0], y, a[1]));
  for (const [a, b] of at) post(pen, a, y, b, h, t, color, false);
};
const line = (pen, a, b, width, color, alpha = .8) => {
  const s = [pen.view.p(...a), pen.view.p(...b)];
  if (!s[0] || !s[1]) return;
  pen.path(s, false); pen.g.lineCap = 'round'; pen.g.lineWidth = width * s[0][2]; pen.g.strokeStyle = css(pen.col(color, s[0][3]), alpha); pen.g.stroke();
};
function bed(pen, x, y, z, s, st) {
  const blanket = st.color || '#6f82b4', wood = '#6d5260', headNear = pen.view.eye[0] < x, fine = pen.near(x, y, z);
  const board = (side, h) => {
    const bx = x - side * 1.08 * s;
    for (const k of [-1, 1]) if (pen.view.eye[2] < z ? k > 0 : k < 0) post(pen, bx, y, z + k * .55 * s, (h + .1) * s, .13 * s, wood);
    pen.slabX(bx, y + .3 * s, z, .1 * s, (h - .3) * s, 1.04 * s, [.04 * s, .28 * s], '#7d6070');
    for (const k of [-1, 1]) if (pen.view.eye[2] < z ? k < 0 : k > 0) post(pen, bx, y, z + k * .55 * s, (h + .1) * s, .13 * s, wood);
  };
  const head = () => board(1, .98), foot = () => board(-1, .72);
  (headNear ? foot : head)();
  pen.slabZ(x, y + .24 * s, z, 2.12 * s, .2 * s, 1.08 * s, .05 * s, wood);
  pen.slabZ(x, y + .42 * s, z, 2.04 * s, .22 * s, 1.0 * s, .09 * s, '#e3e4ee');
  pen.slabZ(x - .72 * s, y + .6 * s, z, .54 * s, .14 * s, .78 * s, .06 * s, '#f6f6fb');
  return () => { // blanket and near end, drawn over the sleeper
    const side = [[-1.0, 0], [.34, 0], [.42, .14], [.34, .28], [-.1, .36], [-.55, .34], [-1.0, .22]];
    const at = k => side.map(([u, v]) => [x - u * s, y + (.52 + v) * s, z + k * .54 * s]);
    pen.prism(at(-1), at(1), blanket);
    pen.slabZ(x - .34 * s, y + .62 * s, z, .2 * s, .2 * s, 1.1 * s, .09 * s, '#e8e9f2');
    if (fine) {
      const front = pen.view.eye[2] < z ? -1 : 1, fz = z + front * .545 * s;
      for (const [u, top] of [[-.72, .26], [-.38, .34], [-.04, .33]]) line(pen, [x - u * s, y + .55 * s, fz], [x - (u + .09) * s, y + (.52 + top) * s, fz], .018 * s, mix(rgb(blanket), INK, .45));
    }
    (headNear ? head : foot)();
  };
}
function bench(pen, x, y, z, s, st) {
  const c = st.color || '#96603c', iron = '#34303c', behind = pen.view.eye[2] > z;
  const back = () => {
    for (const i of [-1, 1]) post(pen, x + i * .8 * s, y + .4 * s, z + .3 * s, .72 * s, .08 * s, iron);
    for (const h of [.72, .94]) pen.slabZ(x, y + h * s, z + .28 * s, 1.84 * s, .15 * s, .06 * s, .05 * s, c);
  };
  if (!behind) back();
  legs(pen, x, y, z, 1.6 * s, .42 * s, .44 * s, iron, .08 * s);
  for (const k of [-.15, .13]) pen.slabY(x, y + .42 * s, z + k * s, 1.84 * s, .09 * s, .25 * s, .05 * s, c);
  for (const i of [-1, 1]) { const bx = x + i * .86 * s; post(pen, bx, y + .45 * s, z - .24 * s, .24 * s, .07 * s, iron, false); seg(pen, [bx, y + .7 * s, z - .26 * s], [bx, y + .72 * s, z + .28 * s], .08 * s, iron, true); }
  if (behind) back();
}
function chair(pen, x, y, z, s, st) {
  const c = st.color || '#86583f';
  legs(pen, x, y, z, .52 * s, .52 * s, .44 * s, '#4a3338', .08 * s);
  const back = () => {
    for (const k of [-1, 1]) post(pen, x - .3 * s, y + .45 * s, z + k * .27 * s, .82 * s, .08 * s, '#5a3d40');
    pen.slabX(x - .3 * s, y + .82 * s, z, .08 * s, .42 * s, .6 * s, [.06 * s, .2 * s], c);
  };
  const near = pen.view.eye[0] < x;
  if (!near) back();
  pen.slabY(x, y + .43 * s, z, .68 * s, .11 * s, .68 * s, .16 * s, c);
  if (near) back();
}
function desk(pen, x, y, z, s, st) {
  const c = st.color || '#9a7455';
  chair(pen, x - .15 * s, y, z, s, {});
  legs(pen, x + .72 * s, y, z, .76 * s, .7 * s, .7 * s, '#453f4c', .08 * s);
  pen.slabY(x + .72 * s, y + .7 * s, z, 1.02 * s, .1 * s, .96 * s, .14 * s, c);
  pen.slabX(x + .92 * s, y + .8 * s, z, .05 * s, .07 * s, .26 * s, .02 * s, '#2a2c38');
  post(pen, x + .93 * s, y + .82 * s, z, .14 * s, .06 * s, '#2a2c38', false);
  pen.slabX(x + .9 * s, y + .92 * s, z, .06 * s, .4 * s, .62 * s, .05 * s, '#262935');
  const p = pen.view.p(x + .84 * s, y + 1.1 * s, z);
  if (p) pen.glow(p[0], p[1], .8 * s * p[2], [130, 190, 255], .32);
  if (pen.near(x, y, z)) pen.slabY(x + .5 * s, y + .8 * s, z - .24 * s, .13 * s, .15 * s, .13 * s, .05 * s, '#d95c5c');
}
function sofa(pen, x, y, z, s, st) {
  const c = st.color || '#86507f', dark = mix(rgb(c), INK, .18), behind = pen.view.eye[2] > z;
  const back = () => {
    pen.slabZ(x, y + .14 * s, z + .36 * s, 2.0 * s, .82 * s, .24 * s, [.05 * s, .22 * s], dark);
    for (const i of [-1, 1]) pen.slabZ(x + i * .46 * s, y + .5 * s, z + .2 * s, .9 * s, .52 * s, .2 * s, [.1 * s, .2 * s], c);
  };
  legs(pen, x, y, z, 1.9 * s, .7 * s, .14 * s, '#5a3a30', .09 * s);
  if (!behind) back();
  const sides = [-1, 1].sort((a, b) => pen.view.depth(x + b * s, y, z) - pen.view.depth(x + a * s, y, z));
  const arm = i => pen.slabZ(x + i * 1.04 * s, y + .12 * s, z, .3 * s, .62 * s, .92 * s, [.05 * s, .15 * s], c);
  arm(sides[0]);
  pen.slabZ(x, y + .12 * s, z, 1.82 * s, .22 * s, .84 * s, .06 * s, dark);
  for (const i of [-1, 1]) pen.slabZ(x + i * .45 * s, y + .3 * s, z - .04 * s, .89 * s, .2 * s, .82 * s, .09 * s, c);
  arm(sides[1]);
  if (behind) back();
}
function bell(pen, x, y, z, s, st) {
  const swing = st.verb === 'ring' || st.verb === 'swing' ? Math.sin(st.t * 4.4) * .42 * Math.min(1, st.t * 2) : 0;
  for (const i of [-1, 1]) seg(pen, [x + i * 1.6 * s, y, z], [x + i * 1.6 * s, y + 3.9 * s, z], .17 * s, '#6d4226');
  seg(pen, [x - 1.9 * s, y + 3.8 * s, z], [x + 1.9 * s, y + 3.8 * s, z], .2 * s, '#7d4c2c');
  const P = (dx, dy) => pen.view.p(x + (dx * Math.cos(swing) - dy * Math.sin(swing)) * s, y + (3.75 + dx * Math.sin(swing) + dy * Math.cos(swing)) * s, z);
  const shape = [[-.18, -.2], [.18, -.2], [.45, -.4], [.55, -.9], [.62, -1.4], [.95, -1.72], [-.95, -1.72], [-.62, -1.4], [-.55, -.9], [-.45, -.4]].map(q => P(...q));
  if (shape.some(q => !q)) return;
  const g = pen.g, d = shape[0][3], c = pen.col('#e2a63a', d, .25);
  const clap = P(Math.sin(st.t * 4.4 - .9) * (swing ? .45 : 0), -1.82);
  pen.ball(clap[0], clap[1], .2 * s * clap[2], pen.col('#8a6a34', d), false);
  pen.path(shape);
  const gr = g.createLinearGradient(shape[6][0], 0, shape[5][0], 0);
  gr.addColorStop(0, css(mix(c, INK, .4))); gr.addColorStop(.35, css(mix(c, [255, 240, 190], .35))); gr.addColorStop(1, css(mix(c, INK, .25)));
  g.fillStyle = gr; g.fill(); g.lineJoin = 'round'; g.lineWidth = pen.line(shape[0][2] * 1.6); g.strokeStyle = css(INK); g.stroke();
  for (const k of [-1.55, -.55]) { const a = P(k < -1 ? -.74 : -.49, k), b = P(k < -1 ? .74 : .49, k); pen.path([a, b], false); g.lineWidth = 2 * pen.u; g.stroke(); }
  seg(pen, [x - .5 * s, y + 3.75 * s, z - .05], [x - 1.0 * s + swing * s, y + .9 * s, z - .2 * s], .05 * s, '#c9a45c');
  if (swing) {
    const m = P(0, -1.0);
    for (let i = 0; i < 3; i++) { const k = (st.t * .9 + i / 3) % 1; g.beginPath(); g.arc(m[0], m[1], (1 + k * 5) * s * m[2], 0, 7); g.lineWidth = 5 * pen.u * (1 - k); g.strokeStyle = css([255, 225, 160], .55 * (1 - k)); g.stroke(); }
  }
}
function tree(pen, x, y, z, s, st) {
  const grow = st.verb === 'grow' ? .12 + .88 * smooth(st.t / 2.5) : 1, k = s * grow;
  seg(pen, [x, y, z], [x, y + 1.0 * k, z], .32 * k, '#6a452c', true);
  seg(pen, [x, y + .9 * k, z], [x, y + 1.9 * k, z], .2 * k, '#6a452c', true);
  for (const i of [-1, 1]) seg(pen, [x, y + 1.25 * k, z], [x + i * .55 * k, y + 1.85 * k, z], .11 * k, '#6a452c', true);
  const sway = Math.sin(pen.time * 1.3 + x) * .05, base = rgb(st.color || '#4f9d55');
  for (const [dx, dy, r, shade] of [[-.75, 1.85, .6, .3], [.75, 1.95, .6, .3], [0, 2.6, .8, .06], [-.42, 2.2, .66, .12], [.45, 2.3, .66, 0], [.02, 1.92, .68, .18]]) {
    const p = pen.view.p(x + (dx + sway) * k, y + dy * k, z);
    if (p) pen.ball(p[0], p[1], r * k * p[2], pen.col(mix(base, INK, shade), p[3]), false);
  }
}
function deadtree(pen, x, y, z, s) {
  const b = (a, c, w) => seg(pen, [x + a[0] * s, y + a[1] * s, z], [x + c[0] * s, y + c[1] * s, z], w * s, '#4c3830', true);
  b([0, 0], [0, 1.6], .24); b([0, 1.6], [-.7, 2.5], .13); b([0, 1.3], [.8, 2.2], .12); b([0, 1.6], [.1, 2.9], .11); b([-.45, 2.18], [-.95, 2.3], .07); b([.5, 1.8], [.62, 2.55], .07);
}
function lamp(pen, x, y, z, s) {
  pen.slabY(x, y, z, .34 * s, .16 * s, .34 * s, .1 * s, '#34354a');
  seg(pen, [x, y, z], [x, y + 3.2 * s, z], .12 * s, '#3a3b52', true);
  seg(pen, [x, y + 3.2 * s, z], [x + .55 * s, y + 3.2 * s, z], .09 * s, '#2b2c38');
  const p = pen.view.p(x + .6 * s, y + 3.05 * s, z);
  if (!p) return;
  pen.glow(p[0], p[1], 1.6 * s * p[2], [255, 214, 130], .42);
  pen.ball(p[0], p[1], .17 * s * p[2], [255, 236, 180], false);
  const q = pen.view.p(x + .6 * s, y, z);
  if (q) { pen.g.save(); pen.g.translate(q[0], q[1]); pen.g.scale(1, .3); pen.glow(0, 0, 1.7 * s * q[2], [255, 206, 120], .28); pen.g.restore(); }
}
function door(pen, x, y, z, s, st) {
  const open = st.verb === 'open' ? smooth(st.t / .9) : 0;
  if (open) {
    pen.poly([[x - .55 * s, y, z], [x + .55 * s, y, z], [x + .55 * s, y + 2.3 * s, z], [x - .55 * s, y + 2.3 * s, z]], [255, 238, 190]);
    const p = pen.view.p(x, y + 1.2 * s, z);
    if (p) pen.glow(p[0], p[1], 2.6 * s * p[2], [255, 224, 150], .55 * open);
  }
  const a = open * 1.9, hx = x - .55 * s, ex = hx + Math.cos(a) * 1.1 * s, ez = z - Math.sin(a) * 1.1 * s;
  pen.poly([[hx, y, z], [ex, y, ez], [ex, y + 2.3 * s, ez], [hx, y + 2.3 * s, z]], pen.col(st.color || '#8a4a34', pen.view.depth(x, y, z)), 3 * pen.u);
  const k = pen.view.p(lerp(hx, ex, .85), y + 1.1 * s, lerp(z, ez, .85));
  if (k) pen.ball(k[0], k[1], .07 * s * k[2], [255, 205, 90], false);
  for (const i of [-1, 1]) pen.box(x + i * .63 * s, y, z, .14 * s, 2.45 * s, .2 * s, '#4a3440');
  pen.box(x, y + 2.3 * s, z, 1.4 * s, .15 * s, .2 * s, '#4a3440');
}
function ladder(pen, x, y, z, s) {
  for (const i of [-1, 1]) seg(pen, [x + i * .4 * s, y, z], [x + i * .4 * s, y + 4 * s, z], .09 * s, '#a9743f');
  for (let j = 1; j < 10; j++) seg(pen, [x - .4 * s, y + j * .4 * s, z], [x + .4 * s, y + j * .4 * s, z], .07 * s, '#c48d52');
}
function clock(pen, x, y, z, s, st) {
  seg(pen, [x, y, z], [x, y + 2.2 * s, z], .14 * s, '#2e2a38');
  const p = pen.view.p(x, y + 2.9 * s, z);
  if (!p) return;
  const [px, py, k] = p, r = .75 * s * k, g = pen.g, spin = st.verb === 'spin' ? st.t * 5 : st.t * .1;
  pen.ball(px, py, r, pen.col('#f2ead8', p[3], .3));
  for (const [a, l] of [[spin * 8, .72], [spin - 1.2, .48]]) { pen.path([[px, py], [px + Math.sin(a) * r * l, py - Math.cos(a) * r * l]], false); g.lineWidth = r * .08; g.strokeStyle = css(INK); g.stroke(); }
}
function crate(pen, x, y, z, s, st) {
  const c = st.color || '#b88049', face = pen.view.eye[2] < z ? -.47 : .47;
  pen.slabY(x, y, z, .9 * s, .9 * s, .9 * s, .06 * s, c);
  if (!pen.near(x, y, z)) return;
  const F = (u, v) => [x + u * s, y + v * s, z + face * s], wood = mix(rgb(c), INK, .42);
  for (const [a, b] of [[[-.34, .12], [.34, .78]], [[-.34, .12], [.34, .12]], [[-.34, .78], [.34, .78]], [[-.34, .12], [-.34, .78]], [[.34, .12], [.34, .78]]]) line(pen, F(...a), F(...b), .07 * s, wood, .9);
}
function rock(pen, x, y, z, s, st) {
  const shape = [[-.62, 0], [-.5, .34], [-.16, .56], [.24, .48], [.56, .24], [.66, 0]].map(([a, b]) => [x + a * s, y + b * s, z]);
  const d = pen.view.depth(x, y, z), c = pen.col(st.color || '#7b7884', d);
  pen.poly(shape, c, 2.5 * pen.u);
  pen.poly([shape[2], shape[3], shape[4], [x + .12 * s, y + .16 * s, z]], mix(c, INK, .22));
}
function candle(pen, x, y, z, s) {
  pen.box(x, y, z, .14 * s, .45 * s, .14 * s, '#f0e6d0', { glow: .5 });
  const p = pen.view.p(x, y + .6 * s, z);
  if (!p) return;
  const f = 1 + Math.sin(pen.time * 17) * .08;
  pen.glow(p[0], p[1], 1.3 * s * p[2] * f, [255, 170, 60], .5);
  pen.ball(p[0], p[1], .09 * s * p[2] * f, [255, 222, 120], false);
}
function fire(pen, x, y, z, s) {
  const p = pen.view.p(x, y, z);
  if (!p) return;
  const [px, py, k] = p, g = pen.g;
  pen.glow(px, py - .6 * s * k, 2.8 * s * k, [255, 140, 40], .45);
  for (const [w, h, c] of [[.55, 1.5, '#ff5a1f'], [.38, 1.05, '#ffa51f'], [.2, .65, '#ffe27a']]) {
    const t = Math.sin(pen.time * 11 + h * 7) * .12;
    g.beginPath(); g.moveTo(px - w * s * k, py);
    g.quadraticCurveTo(px - w * s * k, py - h * s * k * .5, px + t * s * k, py - h * s * k);
    g.quadraticCurveTo(px + w * s * k, py - h * s * k * .5, px + w * s * k, py);
    g.closePath(); g.fillStyle = c; g.fill();
  }
  seg(pen, [x - .6 * s, y + .08, z], [x + .6 * s, y + .08, z + .2], .16 * s, '#5a3826');
}
function sprout(pen, x, y, z, s, st) {
  const k = s * (st.verb === 'grow' ? smooth(st.t / 2) : 1);
  seg(pen, [x, y, z], [x, y + .5 * k, z], .06 * k, '#3f8f45');
  for (const i of [-1, 1]) seg(pen, [x, y + .42 * k, z], [x + i * .25 * k, y + .62 * k, z], .11 * k, '#5cc265', true);
  const p = pen.view.p(x, y + .4, z);
  if (p) pen.glow(p[0], p[1], 1.1 * k * p[2], [140, 255, 150], .25);
}
function train(pen, x, y, z, s, st) {
  for (let i = 0; i < 3; i++) {
    const cx = x + i * 5.3 * s;
    pen.slabZ(cx, y + .5 * s, z, 5 * s, 2.2 * s, 2 * s, [.12 * s, .6 * s], st.color || '#b94a44');
    pen.slabZ(cx, y + 1.0 * s, z - 1.01 * s, 4.8 * s, .18 * s, .03, .04, '#f2e2c0', { flat: true });
    for (let j = -2; j <= 2; j++) pen.box(cx + j * .9 * s, y + 1.55 * s, z - 1.02 * s, .6 * s, .7 * s, .04, '#ffe9ab', { glow: 1, flat: true });
    for (const j of [-1.6, 1.6]) { const p = pen.view.p(cx + j * s, y + .42 * s, z - 1.05 * s); if (p) pen.ball(p[0], p[1], .42 * s * p[2], pen.col('#2a2a33', p[3]), false); }
  }
  const h = pen.view.p(x - 2.55 * s, y + 1.1 * s, z - .6 * s);
  if (h) pen.glow(h[0], h[1], 2.2 * s * h[2], [255, 240, 190], .6);
}
function flag(pen, x, y, z, s, st) {
  seg(pen, [x, y, z], [x, y + 2.6 * s, z], .07 * s, '#d8d2c8');
  const top = [], bottom = [];
  for (let i = 0; i <= 6; i++) { const w = Math.sin(pen.time * 6 - i) * .07 * i / 6; top.push([x + i * .2 * s, y + (2.6 + w) * s, z]); bottom.unshift([x + i * .2 * s, y + (1.9 + w) * s, z]); }
  pen.poly([...top, ...bottom], pen.col(st.color || '#ff4d5e', pen.view.depth(x, y + 2, z), .3), 3 * pen.u);
}
function bucket(pen, x, y, z, s, st) {
  pen.box(x, y, z, .45 * s, .45 * s, .45 * s, st.color || '#8e9bb0');
  seg(pen, [x - .22 * s, y + .45 * s, z], [x, y + .68 * s, z], .03 * s, '#c8d0dc'); seg(pen, [x, y + .68 * s, z], [x + .22 * s, y + .45 * s, z], .03 * s, '#c8d0dc');
}
function gear(pen, x, y, z, s, st) {
  const p = pen.view.p(x, y, z);
  if (p) drawGear(pen, p[0], p[1], s * p[2], pen.time * .6, pen.col(st.color || '#8a5a34', p[3]));
}
export function drawGear(pen, px, py, r, a, color) {
  const g = pen.g, n = 12;
  g.beginPath();
  for (let i = 0; i < n * 4; i++) { const q = a + i / (n * 4) * PI * 2, rr = r * (i % 4 < 2 ? 1 : .82); g[i ? 'lineTo' : 'moveTo'](px + Math.cos(q) * rr, py + Math.sin(q) * rr); }
  g.closePath();
  for (let i = 0; i < 5; i++) { const q = a + i / 5 * PI * 2; g.moveTo(px + Math.cos(q) * r * .6, py + Math.sin(q) * r * .6); g.arc(px, py, r * .6, q, q + 1); g.lineTo(px + Math.cos(q + 1) * r * .26, py + Math.sin(q + 1) * r * .26); g.arc(px, py, r * .26, q + 1, q, true); g.closePath(); }
  g.fillStyle = css(color); g.fill('evenodd'); g.lineWidth = 3 * pen.u; g.strokeStyle = css(INK, .85); g.stroke();
}
// ground footprint [x offset, width, depth] for the soft shadow under furniture
export const FOOT = { bed: [0, 2.35, 1.2], bench: [0, 1.95, .65], chair: [0, .75, .75], desk: [.4, 1.8, 1.05], sofa: [0, 2.4, 1.0], crate: [0, 1.0, 1.0], bucket: [0, .55, .55], door: [0, 1.4, .3], rock: [0, 1.2, .7], tree: [0, 1.6, 1.0], lamp: [0, .45, .45], train: [5.3, 15.6, 2.3] };
export function drawFoot(pen, type, x, z, s) {
  const f = FOOT[type];
  if (!f) return;
  const [dx, w, d] = f, cx = x + (dx + .16) * s, cz = z + .08 * s;
  const s2 = pen.view.poly(rounded(w * s, d * s, Math.min(w, d) * s * .3, 2).map(([u, v]) => [cx + u, .01, cz - d * s / 2 + v]));
  if (s2.length > 2) { pen.path(s2); pen.g.fillStyle = '#000'; pen.g.fill(); }
}
export const PROPS = { bed, bench, chair, desk, sofa, bell, tree, deadtree, lamp, door, ladder, clock, crate, rock, candle, fire, sprout, train, flag, bucket, gear };
// height (metres at s1) used by the camera to frame a prop
export const PROP_H = { bell: 3.9, tree: 3.2, deadtree: 3, lamp: 3.3, door: 2.4, ladder: 4, clock: 3.6, train: 2.8, flag: 2.6, desk: 1.4 };

// ---------- backgrounds ----------
function sky(pen) {
  const { g, view, mood } = pen, { W, H } = view, hz = clamp(view.horizon, H * .06, H * .7);
  const gr = g.createLinearGradient(0, 0, 0, hz);
  gr.addColorStop(0, css(mood.top)); gr.addColorStop(.55, css(mood.mid)); gr.addColorStop(1, css(mood.low));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // glow along the horizon and a few drifting clouds
  g.save(); g.translate(W * .28 + view.cam.yaw * W * .2, hz); g.scale(1, .38); pen.glow(0, 0, W * .85, mix(mood.low, mood.rim, .45), .55); g.restore();
  for (let i = 0; i < 7; i++) {
    const x = ((hash(i + 60) * 1.4 * W + pen.time * (5 + i) * pen.u + view.cam.yaw * W * .15) % (W * 1.4)) - W * .2, y = hz * (.3 + .55 * hash(i + 71));
    g.save(); g.translate(x, y); g.scale(1, .13 + .05 * hash(i)); pen.glow(0, 0, W * (.16 + .16 * hash(i + 80)), mix(mood.mid, mood.rim, .3), .42); g.restore();
  }
}
function orb(pen) {
  const { view, mood, g } = pen, x = view.W * .78 + view.cam.yaw * view.W * .35, y = clamp(view.horizon, view.H * .1, view.H * .7) - view.H * .16, r = view.H * .045;
  pen.glow(x, y, r * 3.6, mood.orb, .28);
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = css(mood.orb); g.fill();
  for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(x + (hash(i) - .5) * r * 1.3, y + (hash(i + 9) - .5) * r * 1.3, r * (.06 + hash(i + 3) * .16), 0, 7); g.fillStyle = css(mix(mood.orb, mood.mid, .25), .45); g.fill(); }
}
function stars(pen) {
  const { view, g, time } = pen;
  for (let i = 0; i < 90; i++) {
    const y = hash(i + 50) * Math.max(20, view.horizon - view.H * .08);
    g.fillStyle = css([255, 255, 255], .12 + .4 * hash(i + 7) * (.6 + .4 * Math.sin(time * 2 + i)));
    g.fillRect(hash(i) * view.W, y, 2.2 * pen.u, 2.2 * pen.u);
  }
}
function city(pen) {
  const { view, g, mood } = pen, { W, H } = view, u = pen.u, base = clamp(view.horizon, H * .08, H * .75) + H * .02;
  for (const [layer, k, scale, tall] of [[0, .3, .62, .19], [1, .62, .85, .17], [2, .86, 1, .12]]) {
    const step = W * .09 * scale, shift = view.cam.yaw * W * (.18 + layer * .14) - view.cam.tx * (2 + layer * 3) * u;
    const c = mix(mood.low, mood.top, k), edge = css(mix(c, mood.rim, .28));
    for (let i = -8; i < 32; i++) {
      const seed = i * 7 + layer * 131, x = i * step + shift, w = step * (.7 + .34 * hash(seed + 1)), h = H * (.03 + tall * hash(seed)) * scale;
      if (x > W || x + w < 0) continue;
      const kind = Math.floor(hash(seed + 2) * 4), top = base - h;
      g.fillStyle = css(c); g.fillRect(x, top, w, h + H * .02);
      if (kind === 0) { g.fillRect(x + w * .18, top - H * .016, w * .64, H * .017); g.fillRect(x + w * .34, top - H * .028, w * .32, H * .013); }
      if (kind === 1) { g.fillRect(x + w * .48, top - H * .04, 3 * u, H * .041); g.fillStyle = css([255, 90, 80], .4 + .5 * (Math.sin(pen.time * 3 + i) > .4)); g.fillRect(x + w * .48 - u, top - H * .042, 5 * u, 5 * u); }
      if (kind === 2) { g.beginPath(); g.moveTo(x, top + 1); g.lineTo(x + w / 2, top - H * .03); g.lineTo(x + w, top + 1); g.fill(); }
      if (kind === 3) { g.fillRect(x + w * .55, top - H * .014, w * .24, H * .015); g.fillRect(x + w * .53, top - H * .018, w * .28, H * .005); }
      g.fillStyle = edge; g.fillRect(x, top, 2.5 * u, h); g.fillRect(x, top, w, 2 * u);
      const cell = (14 - layer) * u;
      for (let row = 0; row < h / cell - 1; row++) for (let col = 0; col < w / cell - 1; col++) {
        if (hash(seed * 13 + row * 17 + col * 29) > .15 + .06 * layer) continue;
        g.fillStyle = css(mood.lit, (.25 + .55 * hash(row + col * 5 + seed)) * (.55 + .2 * layer));
        g.fillRect(x + cell * .55 + col * cell, top + cell * .7 + row * cell, 4 * u, 5.5 * u);
      }
    }
    const haze = g.createLinearGradient(0, base - H * .09, 0, base + H * .02);
    haze.addColorStop(0, css(mood.fog, 0)); haze.addColorStop(1, css(mood.fog, .34));
    g.fillStyle = haze; g.fillRect(0, base - H * .09, W, H * .11);
  }
}
function hills(pen, peaks) {
  const { view, g, mood } = pen, { W, H } = view, base = clamp(view.horizon, H * .1, H * .75) + H * .015;
  for (const [layer, amp, k] of peaks ? [[0, .17, .4], [1, .09, .66]] : [[0, .1, .4], [1, .06, .66]]) {
    g.beginPath(); g.moveTo(0, base + H * .03);
    for (let i = 0; i <= 60; i++) {
      const x = i / 60 * W, q = x / W * (peaks ? 3.2 : 4) + view.cam.yaw * (2 + layer) + layer * 3.7;
      const n = peaks ? Math.abs((q % 1 + 1) % 1 - .5) * 2 * (.5 + hash(Math.floor(q) + layer)) : (Math.sin(q * 1.9) + Math.sin(q * 3.3 + 1) * .5 + 1.5) / 3;
      g.lineTo(x, base - n * H * amp);
    }
    g.lineTo(W, base + H * .03); g.closePath();
    g.fillStyle = css(mix(mood.low, mood.top, k)); g.fill();
  }
}
const fade = pen => {
  const { view, g, mood } = pen, hz = clamp(view.horizon, view.H * .06, view.H * .75), h = view.H * .11;
  const gr = g.createLinearGradient(0, hz - h * .5, 0, hz + h);
  gr.addColorStop(0, css(mood.fog, 0)); gr.addColorStop(.45, css(mood.fog, .7)); gr.addColorStop(1, css(mood.fog, 0));
  g.fillStyle = gr; g.fillRect(0, hz - h * .5, view.W, h * 1.5);
};

// ---------- sets ----------
// back(pen): far scenery and floor. items(add): depth-sorted scenery. drop: true = platform edge at x0.
const strip = (pen, x0, x1, z0, z1, color, y = 0) => pen.poly([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], color);
const boards = (pen, x0, x1, z0, z1, step, scroll, color) => {
  const { g } = pen, shift = ((scroll % step) + step) % step, first = Math.floor(scroll / step);
  const zMax = Math.min(z1, pen.view.cam.tz + 70);
  let i = 0;
  for (let x = x0 + shift; x < x1; x += step, i++) {
    const id = i - first, a = Math.max(x0, x - step), tone = hash(id * 3.1);
    const fill = (pts, style) => { const s = pen.view.poly(pts); if (s.length > 2) { pen.path(s); g.fillStyle = style; g.fill(); } };
    fill([[a, .001, z0], [x, .001, z0], [x, .001, zMax], [a, .001, zMax]], css(tone > .5 ? [255, 214, 180] : INK, Math.abs(tone - .5) * .2));
    fill([[x, .002, z0], [x + .05, .002, z0], [x + .05, .002, zMax], [x, .002, zMax]], css(color, .85));
    fill([[x + .05, .002, z0], [x + .085, .002, z0], [x + .085, .002, zMax], [x + .05, .002, zMax]], css(pen.mood.rim, .2));
    for (let n = 0; n < 4; n++) {
      const z = z0 + .35 + hash(id * 7 + n) * 3 + n * 4.5, p = pen.view.p(x - step * .18, .003, z);
      if (p && p[3] < pen.view.cam.dist + 9) { g.beginPath(); g.ellipse(p[0], p[1], .03 * p[2], .014 * p[2], 0, 0, 7); g.fillStyle = css(color); g.fill(); }
    }
  }
};
function platform(pen, x0, x1, z0, z1, scroll, color, drop = true) {
  const d = pen.view.cam.dist, { g, view } = pen;
  strip(pen, x0, x1, z0, z1, pen.col(color, d));
  boards(pen, x0, x1, z0, z1, 1.15, scroll, pen.col(mix(color, INK, .45), d));
  const p = view.p(view.cam.tx, 0, view.cam.tz);
  if (p) { g.save(); g.translate(p[0], p[1]); g.scale(1, .42); pen.glow(0, 0, 4.5 * p[2], pen.mood.rim, .13); g.restore(); }
  // front face, rivets and glowing lip
  if (drop) {
    pen.poly([[x0, -1, z0], [x1, -1, z0], [x1, 0, z0], [x0, 0, z0]], pen.col(mix(color, INK, .52), d), 4 * pen.u);
    pen.poly([[x0, -.2, z0 - .01], [x1, -.2, z0 - .01], [x1, -.04, z0 - .01], [x0, -.04, z0 - .01]], pen.col(mix(color, INK, .25), d), 2 * pen.u);
    for (let x = x0 + .4; x < x1; x += .9) { const q = view.p(x, -.12, z0 - .02); if (q) pen.ball(q[0], q[1], .035 * q[2], pen.col(mix(color, INK, .6), q[3]), false); }
  }
  const a = view.poly([[x0, 0, z1], [x0, 0, z0], [x1, 0, z0]]);
  if (a.length > 1) { pen.path(a, false); g.lineJoin = 'round'; g.lineWidth = 16 * pen.u; g.strokeStyle = css(pen.mood.rim, .22); g.stroke(); g.lineWidth = 4.5 * pen.u; g.strokeStyle = css(pen.mood.rim, .95); g.stroke(); }
}
function abyss(pen) {
  const { view, g, mood } = pen, top = clamp(view.horizon, 0, view.H);
  const gr = g.createLinearGradient(0, top, 0, view.H);
  gr.addColorStop(0, css(mood.fog)); gr.addColorStop(.35, css(mix(mood.low, mood.top, .25))); gr.addColorStop(1, css(mood.top));
  g.fillStyle = gr; g.fillRect(0, top, view.W, view.H - top);
}
const ground = (pen, color) => {
  const { view, g, mood } = pen, top = clamp(view.horizon, 0, view.H);
  const c = mix(rgb(color), mood.amb, mood.k);
  const gr = g.createLinearGradient(0, top, 0, view.H);
  gr.addColorStop(0, css(mood.fog)); gr.addColorStop(.16, css(mix(c, mood.fog, .35))); gr.addColorStop(1, css(mix(c, INK, .2)));
  g.fillStyle = gr; g.fillRect(0, top, view.W, view.H - top);
};

export const SETS = {
  conveyor: {
    ambient: 'gears',
    back(pen) {
      sky(pen); stars(pen); city(pen); abyss(pen);
      const glow = pen.view.p(-9, -5, 4);
      if (glow) pen.glow(glow[0], glow[1], 9 * glow[2], mix(pen.mood.low, pen.mood.rim, .4), .75);
      for (let x = -4; x < 30; x += 3.4) {
        for (const [a, b, w] of [[[x, -1, .9], [x, -14, .9], .26], [[x, -1.4, .9], [x + 3.4, -4.2, .9], .1], [[x + 3.4, -1.4, .9], [x, -4.2, .9], .1], [[x, -4.4, .9], [x + 3.4, -4.4, .9], .14]]) seg(pen, a, b, w, '#3a2831');
      }
      for (let i = 0; i < 9; i++) {
        const x = -3 + i * 3.4, z = .2 + (i % 3) * 1.4, p = pen.view.p(x, -3.1 - (i % 2) * 1.3, z);
        const foot = pen.view.p(x, -11, z);
        if (p && foot) { pen.tube([p, foot], .2 * p[2], pen.col('#33232a', p[3]), false); drawGear(pen, p[0], p[1], (1.1 + hash(i) * .5) * p[2], pen.time * (i % 2 ? .7 : -.7) + i, pen.col('#8a5430', p[3])); pen.ball(p[0], p[1], .17 * p[2], pen.col('#b9804a', p[3]), false); }
      }
      platform(pen, -5, 14, -2.4, 110, -pen.time * .7, pen.mood.floor);
      for (let x = -4.3; x < 14; x += 1.45) {
        const p = pen.view.p(x, -.5, -2.42);
        if (!p) continue;
        const r = .34 * p[2], { g } = pen;
        pen.ball(p[0], p[1], r, pen.col('#3d2c30', p[3]), false);
        for (let k = 0; k < 3; k++) { const a = -pen.time * 2.2 + k * PI * 2 / 3; pen.path([[p[0], p[1]], [p[0] + Math.cos(a) * r * .7, p[1] + Math.sin(a) * r * .7]], false); g.lineWidth = r * .14; g.strokeStyle = css(INK); g.stroke(); }
      }
      fade(pen);
    },
  },
  rooftop: {
    ambient: 'wind',
    back(pen) { sky(pen); stars(pen); orb(pen); city(pen); abyss(pen); platform(pen, -6, 12, -3, 40, 0, pen.mood.floor); fade(pen); },
    items(add, pen) {
      for (const [x, z] of [[9, 8], [-3.5, 16], [8, 24]]) add(x, 0, z, () => { pen.box(x, 0, z, 2.4, 1.3, 2, '#5b5666'); pen.box(x, 1.3, z, 2.6, .18, 2.2, '#6c6779'); });
    },
  },
  station: {
    ambient: 'wind',
    back(pen) {
      sky(pen); stars(pen); orb(pen); city(pen); ground(pen, '#3a3138');
      for (const z of [-4.9, -3.6]) pen.poly([[-60, .02, z], [90, .02, z], [90, .02, z + .14], [-60, .02, z + .14]], pen.col('#b9b4c4'), 2 * pen.u);
      for (let i = 0; i < 260; i++) { const p = pen.view.p(-22 + hash(i) * 50, .01, -5.5 + hash(i + 400) * 2.9); if (p && p[3] < pen.view.cam.dist + 22) { const r = (.03 + .04 * hash(i + 9)) * p[2], { g } = pen; g.beginPath(); g.ellipse(p[0], p[1], r, r * .45, 0, 0, 7); g.fillStyle = css(pen.col(hash(i + 3) > .5 ? '#6c606a' : '#3e343c', p[3])); g.fill(); } }
      for (let x = -24; x < 40; x += 1.1) { strip(pen, x, x + .34, -5.3, -3, pen.col('#6a4632'), .03); strip(pen, x, x + .34, -5.36, -5.3, pen.col('#3a2620'), .03); }
      platform(pen, -40, 60, -2.4, 9, 0, pen.mood.floor, false); fade(pen);
    },
    items(add, pen) {
      for (let x = -16; x <= 28; x += 7) add(x, 0, 6.5, () => lamp(pen, x, 0, 6.5, 1, {}));
      for (let x = -19; x <= 34; x += 2.4) add(x, 0, 9, () => { post(pen, x, 0, 9, 1.0, .1, '#4a3a44'); for (const h of [.55, .85]) seg(pen, [x, h, 9], [x + 2.4, h, 9], .06, '#5c4652', true); });
    },
  },
  street: {
    ambient: 'city',
    back(pen) {
      sky(pen); stars(pen); orb(pen); city(pen); ground(pen, '#55525c');
      strip(pen, -60, 90, -2.5, 3.5, pen.col('#33323c'));
      for (let x = -40; x < 60; x += 3) strip(pen, x, x + 1.5, .4, .62, pen.col('#e8d27a'), .01);
      fade(pen);
    },
    items(add, pen) {
      for (let x = -18; x <= 30; x += 6) add(x, 0, 4.6, () => lamp(pen, x, 0, 4.6, 1, {}));
      for (let i = 0; i < 12; i++) {
        const x = -22 + i * 4.6, h = 2.6 + hash(i + 4) * 2.6, c = ['#8a5a62', '#5d6488', '#94704e', '#4f7a78'][i % 4];
        add(x, 0, 9, () => {
          pen.slabZ(x, 0, 9, 4, h, 2, [.02, .12], c);
          pen.slabZ(x, h, 9, 4.3, .24, 2.2, .06, '#3c3444');
          for (let row = 0; row < Math.floor(h / 1.2); row++) for (const dx of [-1, .4]) pen.poly([[x + dx, .7 + row * 1.15, 7.98], [x + dx + .65, .7 + row * 1.15, 7.98], [x + dx + .65, 1.4 + row * 1.15, 7.98], [x + dx, 1.4 + row * 1.15, 7.98]], hash(i * 9 + row + dx) > .5 ? css(pen.mood.lit, .9) : css(pen.mood.top, .9), 2.5 * pen.u);
        }, .5);
      }
    },
  },
  field: {
    ambient: 'crickets',
    back(pen) {
      sky(pen); stars(pen); orb(pen); hills(pen); ground(pen, '#4d7a3e');
      for (let i = 0; i < 70; i++) { // far tree line
        const p = pen.view.p(-50 + i * 1.7 + hash(i) * 2, 0, 36 + hash(i + 7) * 8);
        if (!p) continue;
        const h = (1.6 + 2.2 * hash(i + 2)) * p[2], half = h * .34, { g } = pen;
        g.beginPath(); g.moveTo(p[0] - half, p[1]); g.quadraticCurveTo(p[0] - half, p[1] - h * .6, p[0], p[1] - h); g.quadraticCurveTo(p[0] + half, p[1] - h * .6, p[0] + half, p[1]); g.closePath();
        g.fillStyle = css(mix(rgb('#35603a'), pen.mood.fog, .45 + .2 * hash(i))); g.fill();
      }
      fade(pen);
    },
    items(add, pen) {
      for (let i = 0; i < 40; i++) {
        const x = -12 + hash(i + 700) * 26, z = -3 + hash(i + 800) * 22;
        add(x, 0, z, () => { seg(pen, [x, 0, z], [x, .2, z], .02, '#5f9a44'); const p = pen.view.p(x, .22, z); if (p) pen.ball(p[0], p[1], .05 * p[2], pen.col(['#ffe36e', '#ff8fb3', '#f2f4ff'][i % 3], p[3], .2), false); });
      }
      for (let i = 0; i < 260; i++) {
        const x = -16 + hash(i) * 34, z = -4 + hash(i + 300) * 34;
        add(x, 0, z, () => { for (const d of [-.09, 0, .09]) seg(pen, [x, 0, z], [x + d + Math.sin(pen.time * 2 + i) * .03, .18 + hash(i + 5) * .14, z], .025, '#6da84e'); });
      }
    },
  },
  mountain: {
    ambient: 'wind',
    back(pen) { sky(pen); stars(pen); orb(pen); hills(pen, true); ground(pen, '#7a6f68'); fade(pen); },
    items(add, pen) { for (let i = 0; i < 40; i++) { const x = -14 + hash(i) * 30, z = 2.5 + hash(i + 80) * 30; add(x, 0, z, () => rock(pen, x, -.15, z, .25 + hash(i + 11) * .7, {})); } },
  },
  room: {
    ambient: 'room',
    back(pen) {
      const { view, mood } = pen;
      sky(pen); ground(pen, '#8a6448');
      const Z = 6, wall = mix(rgb('#6d6a8a'), mood.amb, mood.k);
      pen.poly([[-30, 0, Z], [30, 0, Z], [30, 22, Z], [-30, 22, Z]], wall);
      pen.poly([[-30, 0, Z - .02], [30, 0, Z - .02], [30, .3, Z - .02], [-30, .3, Z - .02]], mix(wall, INK, .4));
      for (let x = -30; x < 30; x += 1.3) boards(pen, x, x + .2, -12, Z, 1.3, 0, mix(rgb('#5a3d2c'), mood.amb, mood.k));
      pen.poly([[1.4, 1.5, Z - .03], [3.8, 1.5, Z - .03], [3.8, 3.9, Z - .03], [1.4, 3.9, Z - .03]], mood.low, 9 * pen.u);
      pen.poly([[-2.4, .01, -1.6], [2.4, .01, -1.6], [2.4, .01, 1.8], [-2.4, .01, 1.8]], pen.col('#8c4a5c'), 3 * pen.u);
      pen.poly([[-2.05, .02, -1.3], [2.05, .02, -1.3], [2.05, .02, 1.5], [-2.05, .02, 1.5]], pen.col('#b06a6e'), 2 * pen.u);
      for (const [fx, fy, fw, fh, c] of [[-3.4, 2.4, 1.2, .9, '#4f7a78'], [-1.7, 2.8, .8, 1.1, '#94704e']]) { pen.slabZ(fx, fy, Z - .08, fw, fh, .08, .05, '#3c3040'); pen.poly([[fx - fw / 2 + .12, fy + .12, Z - .13], [fx + fw / 2 - .12, fy + .12, Z - .13], [fx + fw / 2 - .12, fy + fh - .12, Z - .13], [fx - fw / 2 + .12, fy + fh - .12, Z - .13]], pen.col(c), 2 * pen.u); }
      const p = view.p(3.2, 3.3, Z - .04);
      if (p) pen.ball(p[0], p[1], .3 * p[2], mood.orb, false);
      for (const [a, b] of [[[2.6, 1.5], [2.6, 3.9]], [[1.4, 2.7], [3.8, 2.7]]]) seg(pen, [a[0], a[1], Z - .06], [b[0], b[1], Z - .06], .07, '#c9c3d6');
    },
  },
  bridge: {
    ambient: 'water',
    back(pen) {
      sky(pen); stars(pen); orb(pen); hills(pen); ground(pen, '#2d5d8a');
      water(pen);
      for (let x = -15; x <= 25; x += 3.2) for (const z of [-1.4, 1.4]) seg(pen, [x, -3, z], [x, -.2, z], .3, '#4a3428', true);
      platform(pen, -30, 40, -1.6, 1.6, 0, mix(pen.mood.floor, rgb('#a0683a'), .5)); fade(pen);
    },
    items(add, pen) {
      for (let x = -15; x <= 25; x += 2.5) add(x, 0, 1.6, () => { seg(pen, [x, 0, 1.6], [x, 1.1, 1.6], .11, '#7a5236'); seg(pen, [x, 1.05, 1.6], [x + 2.5, 1.05, 1.6], .05, '#c9a45c'); });
    },
  },
  ice: {
    ambient: 'wind',
    back(pen) {
      sky(pen); stars(pen); orb(pen); hills(pen, true); ground(pen, '#1f4a70'); water(pen);
      const rim = [[-6, -3], [-1, -3.6], [6, -2.8], [11, 1], [12, 9], [7, 15], [-2, 17], [-7, 9]];
      pen.poly(rim.map(([x, z]) => [x, -.35, z - .15]), pen.col('#7fb4d8'), 4 * pen.u);
      pen.poly(rim.map(([x, z]) => [x, 0, z]), pen.col('#e4f4ff'), 4 * pen.u);
      for (let i = 0; i < 16; i++) {
        let x = -5 + hash(i + 20) * 15, z = -2 + hash(i + 40) * 16;
        for (let k = 0; k < 4; k++) { const nx = x + (hash(i * 5 + k) - .5) * 1.6, nz = z + (hash(i * 5 + k + 90) - .3) * 1.2; line(pen, [x, .01, z], [nx, .01, nz], .025, '#8cc3e4', .8); x = nx; z = nz; }
      }
      for (let i = 0; i < 9; i++) {
        const x = (i % 2 ? 14 : -13) + hash(i) * 6, z = i * 3 - 2, r = .6 + hash(i + 3) * 1.2;
        pen.poly([[x - r, .02, z], [x - r * .2, .02, z - r * .7], [x + r, .02, z - r * .1], [x + r * .4, .02, z + r * .6]], pen.col('#cfeaff'), 3 * pen.u);
      }
    },
  },
  void: {
    ambient: 'room',
    back(pen) {
      const { view, g, mood } = pen;
      g.fillStyle = css(mood.top); g.fillRect(0, 0, view.W, view.H);
      const p = view.p(0, 0, 0);
      if (p) { g.save(); g.translate(p[0], p[1]); g.scale(1, .34); pen.glow(0, 0, 6 * p[2], mood.low, .75); g.restore(); }
    },
  },
};
function water(pen) {
  const { g, view, time } = pen, top = clamp(view.horizon, 0, view.H);
  for (let i = 0; i < 90; i++) {
    const y = top + (view.H - top) * Math.pow(hash(i), 1.4), x = ((hash(i + 1) * view.W + time * 26 * (i % 2 ? 1 : -1) * pen.u) % view.W + view.W) % view.W, w = (14 + (y - top) * .09) * pen.u;
    g.fillStyle = css(pen.mood.rim, .09 + .1 * Math.sin(time * 2 + i) ** 2); g.fillRect(x, y, w, 2.5 * pen.u);
  }
}
