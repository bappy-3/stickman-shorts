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
  return {
    cam, W, H, f, NEAR, to, scr,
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

// ---------- props ----------
// Each prop: draw(pen, x, y, z, s, st) where st = {t: seconds since its current segment began, verb, color, text}
const seg = (pen, a, b, w, color, rim = false) => {
  const A = pen.view.p(...a), B = pen.view.p(...b);
  if (A && B) pen.tube([A, B], w * (A[2] + B[2]) / 2, pen.col(color, (A[3] + B[3]) / 2), rim);
};
const legs = (pen, x, y, z, w, d, h, color) => {
  for (const i of [-1, 1]) for (const k of [-1, 1]) pen.box(x + i * w / 2, y, z + k * d / 2, .1, h, .1, color);
};
function bed(pen, x, y, z, s, st) {
  const c = st.color || '#6f7590';
  legs(pen, x, y, z, 1.9 * s, .9 * s, .25 * s, '#4a3b42');
  pen.box(x, y + .22 * s, z, 2.1 * s, .24 * s, 1.05 * s, '#5b4b55');
  pen.box(x + 1.05 * s, y, z, .14 * s, 1.0 * s, 1.1 * s, '#6a5560');
  pen.box(x, y + .46 * s, z, 1.95 * s, .16 * s, .95 * s, '#d9dbe6');
  pen.box(x + .72 * s, y + .62 * s, z, .42 * s, .13 * s, .75 * s, '#f1f2f7');
  return () => { // blanket, drawn over the sleeper
    pen.box(x - .3 * s, y + .6 * s, z, 1.3 * s, .24 * s, 1.0 * s, c);
    pen.box(x - 1.03 * s, y + .22 * s, z, .13 * s, .62 * s, 1.1 * s, '#6a5560');
  };
}
function bench(pen, x, y, z, s, st) {
  const c = st.color || '#8a5a3a';
  legs(pen, x, y, z, 1.5 * s, .45 * s, .45 * s, '#2d2a30');
  pen.box(x, y + .45 * s, z, 1.8 * s, .1 * s, .55 * s, c);
  pen.box(x, y + .75 * s, z + .3 * s, 1.8 * s, .34 * s, .08 * s, c);
}
function chair(pen, x, y, z, s, st) {
  legs(pen, x, y, z, .5 * s, .5 * s, .45 * s, '#3a2d30');
  pen.box(x, y + .45 * s, z, .65 * s, .1 * s, .65 * s, st.color || '#7a5240');
  pen.box(x - .3 * s, y + .55 * s, z, .08 * s, .75 * s, .65 * s, st.color || '#7a5240');
}
function desk(pen, x, y, z, s, st) {
  legs(pen, x + .7 * s, y, z, .7 * s, .6 * s, .72 * s, '#3a3640');
  pen.box(x + .7 * s, y + .72 * s, z, 1.0 * s, .09 * s, .9 * s, st.color || '#8b6b4f');
  pen.box(x + .85 * s, y + .81 * s, z, .07 * s, .42 * s, .55 * s, '#20222c');
  const p = pen.view.p(x + .8 * s, y + 1.02 * s, z);
  if (p) pen.glow(p[0], p[1], .7 * s * p[2], [130, 190, 255], .3);
  chair(pen, x - .15 * s, y, z, s, {});
}
function sofa(pen, x, y, z, s, st) {
  const c = st.color || '#7a4b78';
  pen.box(x, y + .08 * s, z + .3 * s, 2.0 * s, .95 * s, .25 * s, c);
  pen.box(x, y + .08 * s, z, 2.0 * s, .4 * s, .8 * s, c);
  for (const i of [-1, 1]) pen.box(x + i * 1.05 * s, y + .08 * s, z, .25 * s, .7 * s, .85 * s, c);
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
  seg(pen, [x, y, z], [x, y + 1.7 * k, z], .26 * k, '#6a452c', true);
  const sway = Math.sin(pen.time * 1.3 + x) * .05;
  for (const [dx, dy, r] of [[-.65, 1.9, .65], [.65, 2.0, .62], [0, 2.55, .85], [.05, 1.95, .7]]) {
    const p = pen.view.p(x + (dx + sway) * k, y + dy * k, z);
    if (p) pen.ball(p[0], p[1], r * k * p[2], pen.col(st.color || '#4f9d55', p[3]));
  }
}
function deadtree(pen, x, y, z, s) {
  const b = (a, c, w) => seg(pen, [x + a[0] * s, y + a[1] * s, z], [x + c[0] * s, y + c[1] * s, z], w * s, '#4c3830', true);
  b([0, 0], [0, 1.6], .24); b([0, 1.6], [-.7, 2.5], .13); b([0, 1.3], [.8, 2.2], .12); b([0, 1.6], [.1, 2.9], .11); b([-.45, 2.18], [-.95, 2.3], .07); b([.5, 1.8], [.62, 2.55], .07);
}
function lamp(pen, x, y, z, s) {
  seg(pen, [x, y, z], [x, y + 3.2 * s, z], .1 * s, '#2b2c38');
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
function crate(pen, x, y, z, s, st) { pen.box(x, y, z, .9 * s, .9 * s, .9 * s, st.color || '#b07a43'); }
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
    pen.box(cx, y + .5 * s, z, 5 * s, 2.2 * s, 2 * s, st.color || '#b94a44');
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
export const PROPS = { bed, bench, chair, desk, sofa, bell, tree, deadtree, lamp, door, ladder, clock, crate, rock, candle, fire, sprout, train, flag, bucket, gear };
// height (metres at s1) used by the camera to frame a prop
export const PROP_H = { bell: 3.9, tree: 3.2, deadtree: 3, lamp: 3.3, door: 2.4, ladder: 4, clock: 3.6, train: 2.8, flag: 2.6, desk: 1.4 };

// ---------- backgrounds ----------
function sky(pen) {
  const { g, view, mood } = pen, { W, H } = view, hz = clamp(view.horizon, H * .06, H * .7);
  const gr = g.createLinearGradient(0, 0, 0, hz);
  gr.addColorStop(0, css(mood.top)); gr.addColorStop(.55, css(mood.mid)); gr.addColorStop(1, css(mood.low));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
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
  const { view, g, mood } = pen, { W, H } = view, base = clamp(view.horizon, H * .08, H * .75) + H * .02;
  for (const [layer, k, scale] of [[0, .6, .75], [1, .82, 1]]) {
    const step = W * .085 * scale, shift = view.cam.yaw * W * (.25 + layer * .2) - view.cam.tx * (3 + layer * 4) * pen.u;
    for (let i = -6; i < 24; i++) {
      const x = i * step + shift, h = H * (.035 + .15 * hash(i * 3 + layer * 41)) * scale, w = step * (.72 + .26 * hash(i + layer));
      if (x > W || x + w < 0) continue;
      const c = mix(mood.low, mood.top, k);
      g.fillStyle = css(c); g.fillRect(x, base - h, w, h + H * .02);
      g.fillRect(x + w * .3, base - h - H * .012, w * .3, H * .013);
      for (let row = 0; row < h / (13 * pen.u) - 1; row++) for (let col = 0; col < w / (13 * pen.u) - 1; col++) {
        if (hash(i * 97 + row * 13 + col * 7 + layer) > .16) continue;
        g.fillStyle = css(mood.lit, .35 + .5 * hash(row + col * 5));
        g.fillRect(x + 7 * pen.u + col * 13 * pen.u, base - h + 9 * pen.u + row * 13 * pen.u, 4 * pen.u, 5 * pen.u);
      }
    }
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
  const { g } = pen;
  for (let x = x0 + ((scroll % step) + step) % step; x < x1; x += step) {
    const s = pen.view.poly([[x, .002, z0], [x + .04, .002, z0], [x + .04, .002, z1], [x, .002, z1]]);
    if (s.length > 2) { pen.path(s); g.fillStyle = css(color, .8); g.fill(); }
  }
};
function platform(pen, x0, x1, z0, z1, scroll, color, drop = true) {
  const d = pen.view.cam.dist;
  strip(pen, x0, x1, z0, z1, pen.col(color, d));
  boards(pen, x0, x1, z0, z1, 1.15, scroll, pen.col(mix(color, INK, .42), d));
  // front face and glowing lip
  if (drop) pen.poly([[x0, -1, z0], [x1, -1, z0], [x1, 0, z0], [x0, 0, z0]], pen.col(mix(color, INK, .5), d), 4 * pen.u);
  const a = pen.view.poly([[x0, 0, z1], [x0, 0, z0], [x1, 0, z0]]);
  if (a.length > 1) { pen.path(a, false); pen.g.lineJoin = 'round'; pen.g.lineWidth = 13 * pen.u; pen.g.strokeStyle = css(pen.mood.rim, .25); pen.g.stroke(); pen.g.lineWidth = 4.5 * pen.u; pen.g.strokeStyle = css(pen.mood.rim, .95); pen.g.stroke(); }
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
      for (let i = 0; i < 9; i++) {
        const x = -3 + i * 3.4, z = .2 + (i % 3) * 1.4, p = pen.view.p(x, -3.1 - (i % 2) * 1.3, z);
        const foot = pen.view.p(x, -11, z);
        if (p && foot) { pen.tube([p, foot], .2 * p[2], pen.col('#33232a', p[3]), false); drawGear(pen, p[0], p[1], (1.1 + hash(i) * .5) * p[2], pen.time * (i % 2 ? .7 : -.7) + i, pen.col('#8a5430', p[3])); }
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
      for (let x = -24; x < 40; x += 1.1) strip(pen, x, x + .34, -5.3, -3, pen.col('#5a3c2c'));
      platform(pen, -40, 60, -2.4, 9, 0, pen.mood.floor, false); fade(pen);
    },
    items(add, pen) { for (let x = -16; x <= 28; x += 7) add(x, 0, 6.5, () => lamp(pen, x, 0, 6.5, 1, {})); },
  },
  street: {
    ambient: 'city',
    back(pen) {
      sky(pen); stars(pen); orb(pen); city(pen); ground(pen, '#55525c');
      strip(pen, -60, 90, -2.5, 3.5, pen.col('#33323c'));
      for (let x = -40; x < 60; x += 3) strip(pen, x, x + 1.5, .4, .62, pen.col('#e8d27a'), .01);
      fade(pen);
    },
    items(add, pen) { for (let x = -18; x <= 30; x += 6) add(x, 0, 4.6, () => lamp(pen, x, 0, 4.6, 1, {})); },
  },
  field: {
    ambient: 'crickets',
    back(pen) { sky(pen); stars(pen); orb(pen); hills(pen); ground(pen, '#4d7a3e'); fade(pen); },
    items(add, pen) {
      for (let i = 0; i < 150; i++) {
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
