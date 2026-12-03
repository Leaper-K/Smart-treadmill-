/* Smart Treadmill explainer – deterministic canvas animation.
   window.setup(timeline) then window.renderAt(seconds). 1920x1080. */
(() => {
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const W = 1920, H = 1080;
const C = {
  bg: '#0b1020', bg2: '#0f1730', panel: '#131b31', panel2: '#1a2444', line: '#2b3760',
  text: '#f1f5f9', muted: '#94a3b8', dim: '#475569',
  red: '#ef4444', blk: '#64748b', wht: '#e2e8f0', grn: '#22c55e',
  sky: '#38bdf8', amber: '#f59e0b', violet: '#a78bfa', yellow: '#facc15', pcb: '#14532d',
};
const SANS = '"Segoe UI", "Inter", Roboto, Arial, sans-serif';
const MONO = '"Cascadia Mono", Consolas, "Courier New", monospace';

// ---------- math ----------
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const prog = (t, s, d) => clamp((t - s) / d);
const ep = (t, s, d) => ease(prog(t, s, d));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- drawing primitives ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function box(x, y, w, h, o = {}) {
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  rr(x, y, w, h, o.r ?? 18);
  if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowBlur ?? 30; }
  ctx.fillStyle = o.fill ?? C.panel; ctx.fill();
  ctx.shadowBlur = 0;
  if (o.stroke !== null) { ctx.lineWidth = o.lw ?? 2; ctx.strokeStyle = o.stroke ?? C.line; ctx.stroke(); }
  ctx.restore();
}
function txt(s, x, y, o = {}) {
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  ctx.font = `${o.weight ?? 600} ${o.size ?? 32}px ${o.font ?? SANS}`;
  ctx.fillStyle = o.color ?? C.text;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = o.base ?? 'middle';
  if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowBlur ?? 20; }
  if (o.spacing) ctx.letterSpacing = o.spacing + 'px';
  ctx.fillText(s, x, y);
  ctx.restore();
}
function line(pts, color, lw = 6, alpha = 1, dash = null) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke(); ctx.restore();
}
function polyLen(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
function pointAt(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= seg || i === pts.length - 1) {
      const f = seg ? clamp(d / seg) : 0;
      return [lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)];
    }
    d -= seg;
  }
  return pts[pts.length - 1];
}
function partial(pts, frac) {
  const L = polyLen(pts) * clamp(frac);
  const out = [pts[0]]; let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc + seg >= L) { out.push(pointAt([pts[i - 1], pts[i]], L - acc)); return out; }
    out.push(pts[i]); acc += seg;
  }
  return out;
}
function wire(pts, color, frac = 1, lw = 8, alpha = 1) {
  const p = partial(pts, frac);
  line(p, '#00000080', lw + 6, alpha);
  line(p, color, lw, alpha);
}
function flow(pts, t, color, o = {}) {
  const L = polyLen(pts), sp = o.spacing ?? 70, v = o.speed ?? 240, r = o.r ?? 7;
  const rev = o.reverse;
  ctx.save(); ctx.globalAlpha *= o.alpha ?? 1;
  ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 16;
  for (let d = ((t * v) % sp); d < L; d += sp) {
    const [x, y] = pointAt(pts, rev ? L - d : d);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function chip(label, x, y, o = {}) {
  ctx.save();
  ctx.font = `700 ${o.size ?? 26}px ${o.font ?? MONO}`;
  const w = ctx.measureText(label).width + (o.padX ?? 28), h = (o.size ?? 26) + 22;
  ctx.restore();
  box(x - w / 2, y - h / 2, w, h, { fill: o.fill ?? C.panel2, stroke: o.stroke ?? C.sky, r: h / 2, alpha: o.alpha ?? 1, glow: o.glow, lw: 2 });
  txt(label, x, y + 1, { size: o.size ?? 26, font: o.font ?? MONO, weight: 700, color: o.color ?? C.text, align: 'center', alpha: o.alpha ?? 1 });
  return w;
}
function resistor(x, y, vertical, label, alpha = 1) {
  ctx.save(); ctx.globalAlpha *= alpha;
  ctx.translate(x, y); if (vertical) ctx.rotate(Math.PI / 2);
  rr(-34, -13, 68, 26, 6); ctx.fillStyle = '#c8a46b'; ctx.fill();
  ctx.fillStyle = '#7c2d12'; [-18, -6, 6].forEach(b => ctx.fillRect(b, -13, 6, 26));
  ctx.fillStyle = '#facc15'; ctx.fillRect(20, -13, 5, 26);
  ctx.restore();
  if (label) txt(label, x + (vertical ? 26 : 0), y + (vertical ? 0 : -32), { size: 22, color: C.muted, align: vertical ? 'left' : 'center', alpha });
}
function check(x, y, label, alpha, color = C.grn) {
  if (alpha <= 0) return;
  const a = easeOut(alpha);
  ctx.save(); ctx.globalAlpha *= a; ctx.translate((1 - a) * -30, 0);
  ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  line([[x - 9, y], [x - 2, y + 8], [x + 10, y - 8]], '#0b1020', 5);
  txt(label, x + 36, y + 1, { size: 32, weight: 600 });
  ctx.restore();
}
function btIcon(x, y, s, color = C.sky, alpha = 1) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(x, y); ctx.scale(s, s);
  ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  line([[-11, -10], [11, 10], [0, 20], [0, -20], [11, -10], [-11, 10]], '#fff', 4.5);
  ctx.restore();
}
function waves(x, y, t, color, alpha = 1, dir = 1) {
  for (let i = 0; i < 3; i++) {
    const p = ((t * 1.2 + i / 3) % 1);
    ctx.save(); ctx.globalAlpha *= alpha * (1 - p);
    ctx.strokeStyle = color; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, 30 + p * 70, dir > 0 ? -0.7 : Math.PI - 0.7, dir > 0 ? 0.7 : Math.PI + 0.7); ctx.stroke();
    ctx.restore();
  }
}

// ---------- domain drawings ----------
function pdmSegments(reg, val, leadUs = 1500, tailUs = 1500) {
  const segs = [[1, leadUs]], bits = [];
  for (const byte of [reg, val]) for (let i = 0; i < 8; i++) {
    const b = (byte >> i) & 1; bits.push(b);
    segs.push([0, 500], [1, b ? 500 : 1500]);
  }
  segs.push([0, 500], [1, tailUs]);
  return { segs, bits, totalUs: segs.reduce((a, s) => a + s[1], 0) };
}
// draws a waveform; returns bit-center x positions
function drawPdm(x, y, w, h, reg, val, reveal = 1, color = C.wht, lw = 5) {
  const { segs, bits, totalUs } = pdmSegments(reg, val);
  const k = w / totalUs; const pts = []; let cx = x; const centers = [];
  segs.forEach(([lvl, us], i) => {
    const yy = lvl ? y : y + h;
    if (pts.length) pts.push([cx, yy]); else pts.push([cx, yy]);
    cx += us * k; pts.push([cx, yy]);
    if (lvl === 1 && i > 0 && i < segs.length - 1 && (i % 2 === 0)) centers.push(cx - us * k / 2);
  });
  const p = partial(pts, reveal);
  ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = 12; line(p, color, lw); ctx.restore();
  return { centers: centers.slice(0, 16), bits, k };
}

function treadmill(cx, cy, s, o = {}) {
  const inc = (o.incline ?? 0) * 0.55 * Math.PI / 180;
  const phase = o.phase ?? 0;
  ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
  ctx.globalAlpha *= o.alpha ?? 1;
  // floor shadow
  ctx.fillStyle = '#00000055'; ctx.beginPath(); ctx.ellipse(0, 70, 430, 22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(260, 40); ctx.rotate(-inc); ctx.translate(-260, -40);
  // deck
  rr(-400, 0, 680, 56, 26); ctx.fillStyle = '#1f2937'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#334155'; ctx.stroke();
  // belt
  rr(-385, -8, 650, 20, 10); ctx.fillStyle = '#0f172a'; ctx.fill();
  ctx.save(); rr(-385, -8, 650, 20, 10); ctx.clip();
  ctx.fillStyle = '#334155';
  const off = ((phase * 60) % 40 + 40) % 40;
  for (let bx = -400 - off + 40; bx < 280; bx += 40) ctx.fillRect(bx, -6, 18, 16);
  ctx.restore();
  // rollers
  [[-385, 2], [265, 2]].forEach(([rx, ry]) => { ctx.beginPath(); ctx.arc(rx, ry, 12, 0, Math.PI * 2); ctx.fillStyle = '#64748b'; ctx.fill(); });
  // motor hood
  rr(220, -40, 110, 96, 24); ctx.fillStyle = '#111827'; ctx.fill(); ctx.strokeStyle = '#334155'; ctx.stroke();
  txt('XV9', 275, 10, { size: 26, weight: 800, color: '#ef4444', align: 'center' });
  ctx.restore();
  // uprights + console
  ctx.save(); ctx.translate(260, 40); ctx.rotate(-inc); ctx.translate(-260, -40);
  line([[230, -20], [180, -330]], '#475569', 22); line([[230, -20], [180, -330]], '#64748b', 12);
  // handrail
  line([[185, -300], [40, -280]], '#64748b', 12);
  // console
  ctx.save(); ctx.translate(185, -350); ctx.rotate(-0.25);
  rr(-120, -55, 240, 110, 22); ctx.fillStyle = '#111827'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = o.consoleGlow ?? '#334155'; ctx.stroke();
  rr(-90, -35, 180, 60, 10); ctx.fillStyle = '#052e16'; ctx.fill();
  txt(o.screen ?? '', 0, -5, { size: 34, font: MONO, weight: 700, color: '#4ade80', align: 'center' });
  if (o.brain) {
    const b = o.brain;
    ctx.save(); ctx.globalAlpha *= b;
    rr(70, 20, 70, 50, 8); ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.strokeStyle = C.sky; ctx.lineWidth = 3; ctx.stroke();
    txt('S3', 105, 46, { size: 20, font: MONO, weight: 800, color: C.sky, align: 'center' });
    ctx.restore();
  }
  ctx.restore();
  ctx.restore();
  ctx.restore();
}

function esp32(x, y, w, h, alpha = 1, label = 'ESP32-S3') {
  ctx.save(); ctx.globalAlpha *= alpha;
  box(x, y, w, h, { fill: '#0b3b2a', stroke: '#16a34a', r: 14, glow: '#22c55e55', glowBlur: 40 });
  // pins
  ctx.fillStyle = '#d4d4d8';
  for (let i = 0; i < 10; i++) { ctx.fillRect(x + 22 + i * ((w - 44) / 9) - 5, y - 8, 10, 12); ctx.fillRect(x + 22 + i * ((w - 44) / 9) - 5, y + h - 4, 10, 12); }
  // shield
  rr(x + w * 0.22, y + h * 0.18, w * 0.56, h * 0.5, 8); ctx.fillStyle = '#cbd5e1'; ctx.fill();
  txt(label, x + w / 2, y + h * 0.36, { size: Math.round(w / 11), weight: 800, color: '#0f172a', align: 'center' });
  txt('WROOM-1', x + w / 2, y + h * 0.53, { size: Math.round(w / 18), weight: 700, color: '#334155', align: 'center' });
  // usb
  rr(x + w / 2 - 26, y + h - 30, 52, 26, 5); ctx.fillStyle = '#94a3b8'; ctx.fill();
  ctx.restore();
}

function unit(x, y, w, h, title, sub, o = {}) {
  box(x, y, w, h, { fill: C.panel, stroke: o.stroke ?? C.line, alpha: o.alpha ?? 1, glow: o.glow });
  txt(title, x + w / 2, y + h / 2 - (sub ? 18 : 0), { size: o.size ?? 36, weight: 800, align: 'center', alpha: o.alpha ?? 1 });
  if (sub) txt(sub, x + w / 2, y + h / 2 + 26, { size: 24, color: C.muted, align: 'center', font: MONO, alpha: o.alpha ?? 1 });
}

function phone(x, y, w, h, alpha, drawScreen) {
  ctx.save(); ctx.globalAlpha *= alpha;
  box(x, y, w, h, { fill: '#05070d', stroke: '#3f4a6b', r: 42, lw: 4, glow: '#38bdf833', glowBlur: 40 });
  rr(x + 14, y + 14, w - 28, h - 28, 32); ctx.fillStyle = '#09090b'; ctx.fill();
  ctx.save(); rr(x + 14, y + 14, w - 28, h - 28, 32); ctx.clip();
  drawScreen(x + 14, y + 14, w - 28, h - 28);
  ctx.restore();
  rr(x + w / 2 - 50, y + 24, 100, 12, 6); ctx.fillStyle = '#1f2937'; ctx.fill();
  ctx.restore();
}
function fmtPace(kmh) { if (kmh < 0.5) return '--:--'; const m = 60 / kmh; let mm = Math.floor(m), ss = Math.round((m - mm) * 60); if (ss === 60) { mm++; ss = 0; } return `${mm}:${String(ss).padStart(2, '0')}`; }
function fmtTime(s) { s = Math.floor(s); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function controllerScreen(x, y, w, h, st, o = {}) {
  const s = w / 300;
  txt(o.title ?? 'EVERLAST XV9', x + 20 * s, y + 46 * s, { size: 15 * s, weight: 800 });
  chip('● Connected', x + w - 70 * s, y + 46 * s, { size: 11 * s, font: SANS, stroke: C.grn, color: '#86efac', fill: '#102a1a', padX: 16 * s });
  box(x + 14 * s, y + 76 * s, w - 28 * s, 180 * s, { fill: '#141418', stroke: '#27272f', r: 16 * s });
  txt(st.speed.toFixed(1), x + w / 2 - 14 * s, y + 140 * s, { size: 60 * s, weight: 900, align: 'center', font: SANS });
  txt('km/h', x + w / 2 + 70 * s, y + 152 * s, { size: 15 * s, color: C.muted, align: 'left' });
  const cells = [['INCLINE', String(st.incline)], ['PACE', fmtPace(st.speed)], ['DIST', st.dist.toFixed(2)], ['TIME', fmtTime(st.time)]];
  cells.forEach(([k, v], i) => {
    const cx = x + 14 * s + (w - 28 * s) * (i + 0.5) / 4;
    txt(k, cx, y + 205 * s, { size: 9 * s, color: C.muted, align: 'center', weight: 700 });
    txt(v, cx, y + 228 * s, { size: 15 * s, weight: 800, align: 'center' });
  });
  // speed presets
  [...(o.presets ?? [2, 4, 6, 9, 12])].forEach((v, i) => {
    const bx = x + 14 * s + i * ((w - 28 * s) / 5);
    const act = o.activePreset === v;
    box(bx + 3 * s, y + 280 * s, (w - 28 * s) / 5 - 6 * s, 40 * s, { fill: act ? '#102533' : '#1e1e24', stroke: act ? C.sky : '#27272f', r: 10 * s });
    txt(String(v), bx + (w - 28 * s) / 10, y + 300 * s, { size: 15 * s, weight: 800, align: 'center', color: act ? '#e0f2fe' : C.text });
  });
  [0, 3, 6, 9, 12].forEach((v, i) => {
    const bx = x + 14 * s + i * ((w - 28 * s) / 5);
    const act = st.incline === v;
    box(bx + 3 * s, y + 334 * s, (w - 28 * s) / 5 - 6 * s, 40 * s, { fill: act ? '#2c200c' : '#1e1e24', stroke: act ? C.amber : '#27272f', r: 10 * s });
    txt(String(v), bx + (w - 28 * s) / 10, y + 354 * s, { size: 15 * s, weight: 800, align: 'center', color: act ? '#fef3c7' : C.text });
  });
  box(x + 14 * s, h + y - 92 * s, (w - 28 * s) * 0.42, 66 * s, { fill: '#102a1a', stroke: C.grn, r: 16 * s });
  txt('START', x + 14 * s + (w - 28 * s) * 0.21, h + y - 59 * s, { size: 17 * s, weight: 900, color: '#bbf7d0', align: 'center' });
  box(x + 14 * s + (w - 28 * s) * 0.46, h + y - 92 * s, (w - 28 * s) * 0.54, 66 * s, { fill: C.red, stroke: C.red, r: 16 * s });
  txt('STOP', x + 14 * s + (w - 28 * s) * 0.73, h + y - 59 * s, { size: 19 * s, weight: 900, color: '#fff', align: 'center' });
}

function safetyKey(x, y, alpha = 1, rot = 0) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(x, y); ctx.rotate(rot);
  ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fillStyle = C.red; ctx.fill();
  ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fillStyle = '#7f1d1d'; ctx.fill();
  ctx.strokeStyle = C.red; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(0, 30);
  ctx.bezierCurveTo(10, 90, -40, 110, -20, 170); ctx.stroke();
  txt('KEY', 0, 1, { size: 12, weight: 900, color: '#fff', align: 'center' });
  ctx.restore();
}

// integrate belt phase for a speed function
function beltPhase(speedFn, t) { let p = 0; const dt = 1 / 30; for (let u = 0; u < t; u += dt) p += speedFn(u) * dt; return p / 3.6; }

// ---------- captions ----------
function captionChunks(text) {
  const words = text.split(/\s+/); const chunks = []; let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 62) { chunks.push(cur.trim()); cur = w; }
    else { cur += ' ' + w; if (/[.!?]$/.test(w) && cur.trim().length > 30) { chunks.push(cur.trim()); cur = ''; } }
  }
  if (cur.trim()) chunks.push(cur.trim());
  const total = chunks.reduce((a, c) => a + c.length, 0);
  let acc = 0;
  return chunks.map(c => { const s = acc / total; acc += c.length; return { text: c, s, e: acc / total }; });
}
function drawCaption(scene, lt) {
  if (!scene.chunks) scene.chunks = captionChunks(scene.text);
  const f = lt / scene.audioDur;
  const ch = scene.chunks.find(c => f >= c.s && f < c.e) || (f >= 1 ? null : scene.chunks[0]);
  if (!ch) return;
  ctx.save();
  ctx.font = `600 40px ${SANS}`;
  const w = ctx.measureText(ch.text).width + 60;
  ctx.restore();
  box(W / 2 - w / 2, 958, w, 72, { fill: '#000000b0', stroke: null, r: 14 });
  txt(ch.text, W / 2, 995, { size: 40, align: 'center', weight: 600 });
}
const LABELS = {
  intro: 'THE PROBLEM', harness: 'THE HARNESS', scope: 'STEP 1 · PROBE', decode: 'STEP 2 · DECODE',
  registers: 'STEP 2 · THE PROTOCOL', bridge: 'STEP 3 · THE BRIDGE', passthrough: 'MODE · PASS-THROUGH',
  ble: 'MODE · BLUETOOTH FTMS', safety: 'SAFETY FIRST', tablet: 'FIRE TABLET UPGRADE', apps: 'THE APPS', outro: 'SMART TREADMILL',
};
function drawChrome(scene, idx, n, t, total) {
  const label = LABELS[scene.id] || '';
  ctx.save(); ctx.font = `800 24px ${SANS}`; const w = ctx.measureText(label).width + 48; ctx.restore();
  box(48, 40, w, 50, { fill: '#38bdf81a', stroke: '#38bdf866', r: 25 });
  txt(label, 48 + w / 2, 66, { size: 24, weight: 800, color: C.sky, align: 'center', spacing: 2 });
  txt('EVERLAST XV9 SMART BRIDGE', W - 48, 66, { size: 22, weight: 700, color: C.dim, align: 'right', spacing: 3 });
  // progress
  ctx.fillStyle = '#1e293b'; ctx.fillRect(0, H - 6, W, 6);
  ctx.fillStyle = C.sky; ctx.fillRect(0, H - 6, W * (t / total), 6);
}
function background(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, C.bg2); g.addColorStop(1, C.bg);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.07; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1;
  const off = (t * 8) % 60;
  for (let x = -off; x < W; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y < H; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.restore();
}

// ---------- scenes ----------
const S = {};

S.intro = (lt, d) => {
  const f = lt / d;
  txt('SMART TREADMILL', W / 2, 200, { size: 110, weight: 900, align: 'center', alpha: ep(lt, 0.2, 0.8), spacing: 6, glow: '#38bdf855', glowBlur: 30 });
  txt('Everlast XV9   →   Bluetooth FTMS', W / 2, 290, { size: 44, weight: 600, color: C.sky, align: 'center', alpha: ep(lt, 0.7, 0.8) });
  const brain = ep(f * d, d * 0.62, 0.8);
  const broken = brain < 0.5;
  treadmill(860, 860, 1.0, { phase: lt * 6 / 3.6, screen: broken ? 'ERR' : 'BLE', brain, consoleGlow: broken ? C.red : C.sky, alpha: ep(lt, 0.3, 0.8) });
  // cracked-screen overlay on the console before the upgrade
  if (broken) {
    ctx.save();
    ctx.globalAlpha *= ep(lt, 0.5, 0.5) * (1 - brain * 2);
    ctx.translate(1045, 510); ctx.rotate(-0.25);
    line([[-65, -28], [-15, 4], [25, -18], [70, 22]], C.red, 4);
    line([[-15, 4], [-30, 26]], C.red, 3);
    ctx.restore();
  }
  const tags = [['Strong motor · 1–16 km/h', C.text, 0.16], ['Motorised incline · 0–12', C.text, 0.26], ['✕  Console screen broken', C.red, 0.38]];
  tags.forEach(([s, c, at], i) => {
    const a = ep(lt, d * at, 0.5) * (1 - ep(lt, d * 0.58, 0.5));
    chip(s, 1520, 470 + i * 90, { font: SANS, size: 30, color: c, stroke: c === C.red ? C.red : C.line, alpha: a });
  });
  if (brain > 0) {
    btIcon(1520, 520, 1.3, C.sky, brain);
    waves(1520, 520, lt, C.sky, brain);
    waves(1520, 520, lt + 0.4, C.sky, brain, -1);
    txt('+ ESP32-S3 brain', 1520, 640, { size: 38, weight: 800, align: 'center', alpha: brain });
    txt('Bluetooth FTMS + new display', 1520, 690, { size: 28, color: C.muted, align: 'center', alpha: brain });
  }
};

S.harness = (lt, d) => {
  const f = lt / d;
  unit(250, 170, 560, 230, 'CONSOLE', 'SW-3010-REV1.0', { alpha: ep(lt, 0, 0.6) });
  unit(1150, 560, 560, 230, 'MOTOR CONTROLLER', 'MCB · lower board', { alpha: ep(lt, 0.3, 0.6) });
  const cols = [C.red, C.blk, C.wht, C.grn];
  const names = [['RED', '+12 V supply'], ['BLACK', 'Ground'], ['WHITE', 'commands  ▼  console → motor'], ['GREEN', 'heartbeat  ▲  motor → console']];
  const at = [0.2, 0.33, 0.46, 0.64];
  // connector
  box(400, 400, 240, 34, { fill: '#e5e7eb', stroke: '#9ca3af', r: 6, alpha: ep(lt, 0.4, 0.5) });
  txt('4-pin JST-XH', 660, 418, { size: 22, color: C.muted, align: 'left', alpha: ep(lt, 0.4, 0.5) });
  for (let i = 0; i < 4; i++) {
    const x0 = 590 - i * 50, y0 = 620 + i * 48;
    const pts = [[x0, 434], [x0, y0], [1150, y0]];
    const fr = ep(lt, d * at[i] - 0.6, 1.2);
    wire(pts, cols[i], fr, 9);
    const a = ep(lt, d * at[i], 0.5);
    txt(names[i][0], 690, y0 - 22, { size: 24, weight: 800, color: cols[i] === C.blk ? '#94a3b8' : cols[i], alpha: a });
    txt(names[i][1], 800, y0 - 22, { size: 24, color: C.muted, alpha: a });
    if (i === 2 && f > 0.5) flow(pts, lt, C.wht, { alpha: ep(lt, d * 0.5, 0.5), r: 6 });
    if (i === 3 && f > 0.68) flow(pts, lt, C.grn, { alpha: ep(lt, d * 0.68, 0.5), reverse: true, r: 6, spacing: 140 });
  }
};

S.scope = (lt, d) => {
  const f = lt / d;
  // white wire across top
  wire([[120, 230], [1800, 230]], C.wht, ep(lt, 0, 0.8), 9);
  txt('WHITE  · console → motor', 140, 190, { size: 26, weight: 700, color: C.muted, alpha: ep(lt, 0.3, 0.5) });
  flow([[120, 230], [1800, 230]], lt, C.wht, { r: 5, alpha: 0.7 });
  // probe
  const pa = ep(lt, 0.6, 0.8);
  line([[960, 230], [960, 300]], C.amber, 5, pa);
  resistor(960, 315, true, '10k / 10k divider', pa);
  line([[960, 330], [960, 380]], C.amber, 5, pa);
  // CYD board
  const ba = ep(lt, 0.4, 0.8);
  box(540, 380, 840, 520, { fill: '#ca8a04', stroke: '#facc15', r: 20, alpha: ba });
  box(580, 410, 760, 440, { fill: '#05070d', stroke: '#1f2937', r: 10, alpha: ba });
  txt('ESP32-2432S028R  "Cheap Yellow Display"', 960, 878, { size: 22, weight: 800, color: '#422006', align: 'center', alpha: ba });
  ctx.save(); ctx.globalAlpha *= ba;
  // grid
  ctx.strokeStyle = '#14532d'; ctx.lineWidth = 1;
  for (let gx = 600; gx <= 1320; gx += 60) { ctx.beginPath(); ctx.moveTo(gx, 430); ctx.lineTo(gx, 760); ctx.stroke(); }
  for (let gy = 430; gy <= 760; gy += 55) { ctx.beginPath(); ctx.moveTo(600, gy); ctx.lineTo(1320, gy); ctx.stroke(); }
  // reference lines
  line([[600, 520], [1320, 520]], '#22d3ee', 2, 0.7, [8, 8]); txt('3.3 V', 1325, 520, { size: 16, color: '#22d3ee', align: 'right', base: 'bottom' });
  line([[600, 470], [1320, 470]], '#e879f9', 2, 0.7, [8, 8]); txt('5.0 V', 1325, 470, { size: 16, color: '#e879f9', align: 'right', base: 'bottom' });
  // live scrolling trace (idle high 3.82V ~ y 505, low ~ y 740)
  ctx.save(); rr(600, 430, 720, 330, 4); ctx.clip();
  const { segs, totalUs } = pdmSegments(0xF1, 0x64, 3000, 30000);
  const pxPerUs = 720 / 30000; const off = (lt * 9000) % totalUs;
  const pts = []; let tx = 600 - off * pxPerUs;
  for (let rep = 0; rep < 3; rep++) for (const [lvl, us] of segs) {
    const yy = lvl ? 505 : 742; pts.push([tx, yy]); tx += us * pxPerUs; pts.push([tx, yy]);
  }
  ctx.shadowColor = '#4ade80'; ctx.shadowBlur = 10; line(pts, '#4ade80', 3);
  ctx.restore();
  ctx.restore();
  const ra = ep(lt, d * 0.45, 0.6);
  txt('Vpk  3.82 V', 620, 800, { size: 30, font: MONO, weight: 700, color: '#4ade80', alpha: ra });
  txt('Pol  IDLE-HI', 900, 800, { size: 30, font: MONO, weight: 700, color: '#4ade80', alpha: ep(lt, d * 0.52, 0.6) });
  txt('Baud  ???', 1160, 800, { size: 30, font: MONO, weight: 700, color: C.amber, alpha: ep(lt, d * 0.62, 0.6) });
  // stamp
  const sa = ep(lt, d * 0.8, 0.4);
  if (sa > 0) {
    ctx.save(); ctx.translate(1600, 620); ctx.rotate(-0.18); ctx.scale(1 + (1 - sa) * 0.6, 1 + (1 - sa) * 0.6); ctx.globalAlpha *= sa;
    rr(-200, -60, 400, 120, 14); ctx.lineWidth = 7; ctx.strokeStyle = C.red; ctx.stroke();
    txt('NOT UART', 0, -8, { size: 54, weight: 900, color: C.red, align: 'center' });
    txt('something custom…', 0, 38, { size: 22, weight: 700, color: C.red, align: 'center' });
    ctx.restore();
  }
};

S.decode = (lt, d) => {
  const f = lt / d;
  // uno
  const ua = ep(lt, 0, 0.6);
  box(80, 130, 320, 170, { fill: '#0e4f8a', stroke: '#38bdf8', r: 14, alpha: ua });
  txt('ARDUINO UNO', 240, 190, { size: 30, weight: 900, align: 'center', alpha: ua });
  txt('edge timing · 0.5 µs', 240, 240, { size: 22, font: MONO, color: '#bae6fd', align: 'center', alpha: ua });
  // AI analysis badge
  const aia = ep(lt, d * 0.14, 0.6);
  chip('✦ AI capture analysis', 610, 215, { font: SANS, size: 24, stroke: C.violet, color: '#ddd6fe', fill: '#1e1b4b', alpha: aia });
  // legend
  const la = ep(lt, d * 0.3, 0.6);
  chip('short gap  500 µs  = 1', 1180, 170, { color: C.sky, stroke: C.sky, alpha: la });
  chip('long gap  1500 µs  = 0', 1580, 170, { color: C.amber, stroke: C.amber, alpha: la });
  txt('10 frames / second · 16 bits each', 1380, 245, { size: 26, color: C.muted, align: 'center', alpha: la });
  // waveform
  const rev = ep(lt, d * 0.08, d * 0.42);
  txt('IDLE HIGH', 130, 395, { size: 20, color: C.muted, alpha: ua });
  const { centers, bits } = drawPdm(130, 420, 1660, 150, 0xF1, 0x64, rev, C.wht, 6);
  // bit labels
  centers.forEach((cx, i) => {
    const xFrac = (cx - 130) / 1660;
    if (rev < xFrac + 0.01) return;
    const b = bits[i]; const col = b ? C.sky : C.amber;
    txt(String(b), cx, 395, { size: 38, weight: 900, font: MONO, color: col, align: 'center', alpha: ep(rev, xFrac, 0.05) });
  });
  // byte grouping
  const ga = ep(lt, d * 0.58, 0.8);
  if (ga > 0) {
    const regStart = centers[0] - 50, regEnd = centers[7] + 50, valStart = centers[8] - 50, valEnd = centers[15] + 50;
    const brk = (x0, x1, col) => { line([[x0, 620], [x0, 640], [x1, 640], [x1, 620]], col, 4, ga); line([[(x0 + x1) / 2, 640], [(x0 + x1) / 2, 670]], col, 4, ga); };
    brk(regStart, regEnd, C.violet); brk(valStart, valEnd, C.grn);
    box((regStart + regEnd) / 2 - 190, 680, 380, 130, { fill: C.panel, stroke: C.violet, alpha: ga });
    txt('REGISTER', (regStart + regEnd) / 2, 712, { size: 22, weight: 800, color: C.violet, align: 'center', alpha: ga });
    txt('0xF1', (regStart + regEnd) / 2, 768, { size: 60, weight: 900, font: MONO, align: 'center', alpha: ga });
    box((valStart + valEnd) / 2 - 190, 680, 380, 130, { fill: C.panel, stroke: C.grn, alpha: ga });
    txt('VALUE', (valStart + valEnd) / 2, 712, { size: 22, weight: 800, color: C.grn, align: 'center', alpha: ga });
    txt('0x64', (valStart + valEnd) / 2, 768, { size: 60, weight: 900, font: MONO, align: 'center', alpha: ga });
    txt('bits arrive LSB-first', W / 2, 860, { size: 24, color: C.muted, align: 'center', alpha: ga });
  }
};

S.registers = (lt, d) => {
  const f = lt / d;
  const a1 = ep(lt, 0, 0.6), a2 = ep(lt, d * 0.3, 0.6);
  // speed card
  box(140, 140, 790, 360, { fill: C.panel, stroke: C.violet, alpha: a1 });
  txt('0xF1', 190, 200, { size: 54, weight: 900, font: MONO, color: C.violet, alpha: a1 });
  txt('SPEED', 360, 202, { size: 40, weight: 800, alpha: a1 });
  const sp = 1 + 15 * (0.5 - 0.5 * Math.cos(lt * 0.7));
  const raw = Math.round(sp * 10);
  txt(`0x${raw.toString(16).toUpperCase().padStart(2, '0')}  =  ${raw}`, 190, 300, { size: 48, weight: 800, font: MONO, alpha: a1 });
  txt(`→ ${(raw / 10).toFixed(1)} km/h`, 190, 370, { size: 56, weight: 900, color: C.sky, alpha: a1 });
  txt('value = km/h × 10   ·   10 – 160', 190, 450, { size: 26, color: C.muted, alpha: a1 });
  // incline card
  box(990, 140, 790, 360, { fill: C.panel, stroke: C.amber, alpha: a2 });
  txt('0xF2', 1040, 200, { size: 54, weight: 900, font: MONO, color: C.amber, alpha: a2 });
  txt('INCLINE', 1210, 202, { size: 40, weight: 800, alpha: a2 });
  const lvl = Math.round(6 + 6 * Math.sin(lt * 0.8 - 1.5));
  txt(`level ${lvl}`, 1040, 310, { size: 56, weight: 900, color: C.amber, alpha: a2 });
  txt('0 – 12, whole steps', 1040, 380, { size: 26, color: C.muted, alpha: a2 });
  ctx.save(); ctx.globalAlpha *= a2;
  const ang = lvl * 1.6 * Math.PI / 180;
  ctx.translate(1440, 430); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(300, 0); ctx.lineTo(300, -300 * Math.tan(ang)); ctx.closePath();
  ctx.fillStyle = '#f59e0b33'; ctx.fill(); ctx.strokeStyle = C.amber; ctx.lineWidth = 4; ctx.stroke();
  ctx.restore();
  // frame ticker
  const ta = ep(lt, d * 0.15, 0.6);
  box(140, 545, 1640, 100, { fill: '#0a0f1f', stroke: C.line, alpha: ta });
  ctx.save(); rr(140, 545, 1640, 100, 18); ctx.clip();
  const step = 230, off = (lt * 160) % (step * 2);
  for (let i = -1; i < 10; i++) {
    const isSpeed = i % 2 === 0;
    const x = 200 + i * step - off + step;
    chip(isSpeed ? 'F1 : 64' : 'F2 : 03', x, 595, { stroke: isSpeed ? C.violet : C.amber, alpha: ta });
  }
  ctx.restore();
  txt('CONSOLE → MOTOR  ·  every 100 ms, alternating speed & incline', 960, 675, { size: 24, color: C.muted, align: 'center', alpha: ta });
  // heartbeat
  const ha = ep(lt, d * 0.6, 0.6);
  box(140, 715, 1640, 170, { fill: '#0a0f1f', stroke: '#14532d', alpha: ha });
  ctx.save(); rr(140, 715, 1640, 170, 18); ctx.clip(); ctx.globalAlpha *= ha;
  const period = 260, pw = 26, hoff = (lt * 160) % period, pts = [];
  for (let x = 140 - hoff; x < 1800; x += period) { pts.push([x, 840], [x + 100, 840], [x + 100, 760], [x + 100 + pw, 760], [x + 100 + pw, 840], [x + period, 840]); }
  ctx.shadowColor = C.grn; ctx.shadowBlur = 14; line(pts, C.grn, 5);
  ctx.restore();
  txt('MOTOR → CONSOLE heartbeat  ·  ~969 µs HIGH every ~100 ms', 960, 912, { size: 24, color: C.muted, align: 'center', alpha: ha });
};

S.bridge = (lt, d) => {
  const f = lt / d;
  unit(90, 170, 380, 220, 'CONSOLE', 'SW-3010', {});
  unit(1450, 170, 380, 220, 'MOTOR', 'MCB', {});
  const cut = ep(lt, d * 0.08, 0.6);
  const gap = 150 * cut;
  // white wire (cut)
  wire([[470, 250], [960 - gap, 250]], C.wht, 1, 9);
  wire([[960 + gap, 250], [1450, 250]], C.wht, 1, 9);
  if (cut > 0 && cut < 1) { for (let i = 0; i < 8; i++) { const a = i * 0.8 + lt * 9; ctx.fillStyle = C.yellow; ctx.beginPath(); ctx.arc(960 + Math.cos(a) * 40 * cut, 250 + Math.sin(a) * 40 * cut, 4, 0, 7); ctx.fill(); } }
  if (cut > 0.2) txt('✂  WHITE CUT', 960, 205, { size: 26, weight: 800, color: C.yellow, align: 'center', alpha: cut * (1 - ep(lt, d * 0.3, 0.6)) });
  // green continuous
  wire([[470, 330], [1450, 330]], C.grn, 1, 9);
  // ESP
  const ea = ep(lt, d * 0.22, 0.7);
  esp32(760, 430, 400, 300, ea);
  // console white -> divider -> GPIO4
  const a4 = ep(lt, d * 0.32, 0.8);
  const p4 = [[960 - gap, 250], [640, 250], [640, 540], [760, 540]];
  if (a4 > 0) { wire([[640, 250], [640, 540], [760, 540]], C.wht, a4, 7); resistor(640, 400, true, '2.2k / 3.3k', a4); chip('GPIO 4  IN', 640, 600, { size: 22, alpha: a4, stroke: C.wht, color: C.text }); }
  // GPIO5 -> buffer -> motor white
  const a5 = ep(lt, d * 0.46, 0.8);
  if (a5 > 0) {
    wire([[1160, 540], [1280, 540], [1280, 250]], C.wht, a5, 7);
    box(1210, 400, 140, 70, { fill: '#111827', stroke: C.sky, r: 8, alpha: a5 });
    txt('74AHCT125', 1280, 435, { size: 20, font: MONO, weight: 800, align: 'center', alpha: a5, color: C.sky });
    chip('GPIO 5  OUT', 1280, 600, { size: 22, alpha: a5, stroke: C.wht });
    txt('5 V push-pull buffer', 1370, 470, { size: 20, color: C.muted, alpha: a5 });
  }
  // green tap -> GPIO6
  const a6 = ep(lt, d * 0.6, 0.8);
  if (a6 > 0) { wire([[960, 330], [960, 430]], C.grn, a6, 6); chip('GPIO 6  IN', 1060, 385, { size: 20, alpha: a6, stroke: C.grn }); }
  // buck converter
  const ab = ep(lt, d * 0.74, 0.8);
  if (ab > 0) {
    wire([[200, 390], [200, 790]], C.red, ab, 8);
    box(110, 790, 300, 120, { fill: '#1e3a8a', stroke: '#60a5fa', r: 12, alpha: ab });
    txt('MP1584EN', 260, 830, { size: 30, weight: 900, align: 'center', alpha: ab });
    txt('12 V  →  5.00 V', 260, 875, { size: 26, font: MONO, color: '#bfdbfe', align: 'center', alpha: ab });
    wire([[410, 850], [700, 850], [700, 690], [760, 690]], C.red, ab, 7);
    chip('5V / VIN', 610, 690, { size: 20, alpha: ab, stroke: C.red });
  }
  if (a4 > 0.9 && a5 > 0.9) {
    flow([[470, 250], [640, 250], [640, 540], [760, 540]], lt, C.wht, { r: 5, alpha: 0.8 });
    flow([[1160, 540], [1280, 540], [1280, 250], [1450, 250]], lt, C.wht, { r: 5, alpha: 0.8 });
  }
};

function chain(lt, o = {}) {
  unit(110, 300, 380, 220, 'CONSOLE', o.conSub ?? 'buttons', { glow: o.conGlow });
  unit(1430, 300, 380, 220, 'MOTOR', 'MCB', {});
  esp32(770, 290, 380, 240, 1);
  const inP = [[490, 410], [770, 410]], outP = [[1150, 410], [1430, 410]];
  wire(inP, C.wht, 1, 9, o.inAlpha ?? 1); wire(outP, C.wht, 1, 9, o.outAlpha ?? 1);
  return { inP, outP };
}
function frameTrain(pts, t, labelFn, o = {}) {
  const L = polyLen(pts), sp = o.spacing ?? 150, v = o.speed ?? 120;
  for (let d0 = (t * v) % sp, k = 0; d0 < L; d0 += sp, k++) {
    const idx = Math.floor((t * v - d0) / sp);
    const [x, y] = pointAt(pts, d0);
    const lab = labelFn(idx, t - d0 / v);
    if (lab === null) continue;
    chip(lab, x, y, { size: 20, stroke: o.stroke ?? C.wht, alpha: (o.alpha ?? 1) * clamp(Math.min(d0, L - d0) / 30) });
  }
}

S.passthrough = (lt, d) => {
  const { inP, outP } = chain(lt);
  const lab = i => (i % 2 ? 'F2:03' : 'F1:3C');
  frameTrain(inP, lt, lab);
  frameTrain(outP, lt, lab);
  chip('MIRROR  GPIO 4 → GPIO 5  < 1 µs', 960, 230, { size: 26, stroke: C.grn, color: '#bbf7d0', alpha: ep(lt, 0.4, 0.6) });
  treadmill(700, 870, 0.55, { phase: lt * 6 / 3.6, screen: '6.0' });
  check(1330, 650, 'Stock behaviour', prog(lt, d * 0.45, 0.6));
  check(1330, 730, 'Boot handshake untouched', prog(lt, d * 0.58, 0.6));
  check(1330, 810, 'No error beeps', prog(lt, d * 0.72, 0.6));
};

S.ble = (lt, d) => {
  const tap = d * 0.17, rampStart = d * 0.36;
  const target = lt > tap + 1.2 ? 10 : 5;
  const spd = u => (u < rampStart ? 5 : Math.min(10, 5 + (u - rampStart) * 0.83));
  const cur = spd(lt);
  phone(110, 170, 340, 720, 1, (x, y, w, h) => controllerScreen(x, y, w, h, { speed: cur, incline: 3, dist: 0.8 + lt * cur / 3600, time: 400 + lt }, { activePreset: lt > tap ? 10 : null, presets: [4, 6, 8, 10, 12] }));
  // tap ripple on the "10" preset
  if (lt > tap && lt < tap + 0.8) { const p = prog(lt, tap, 0.8); ctx.save(); ctx.globalAlpha = 1 - p; ctx.strokeStyle = C.sky; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(337, 496, 20 + p * 60, 0, 7); ctx.stroke(); ctx.restore(); }
  // console feed
  unit(800, 140, 320, 120, 'CONSOLE', null, { size: 30 });
  wire([[960, 260], [960, 360]], C.wht, 1, 8);
  esp32(780, 360, 360, 240, 1);
  wire([[1140, 480], [1460, 480]], C.wht, 1, 9);
  frameTrain([[960, 262], [960, 358]], lt, () => 'F1:32', { spacing: 120, speed: 60 });
  // BLE link
  const pk = prog(lt, tap + 0.2, 1.0);
  btIcon(560, 330, 0.8, C.sky);
  waves(600, 330, lt, C.sky, 0.9);
  if (pk > 0 && pk < 1) {
    const x = lerp(470, 780, easeOut(pk)), y = 420 - Math.sin(pk * Math.PI) * 120;
    chip('0x02 · 10.00 km/h', x, y, { size: 22, stroke: C.sky, glow: C.sky, color: '#e0f2fe' });
  }
  if (lt > tap + 1.2) chip('target 10.0 km/h', 960, 650, { size: 24, stroke: C.sky, color: '#e0f2fe', alpha: ep(lt, tap + 1.2, 0.4) });
  chip('FTMS  0x1826', 615, 230, { size: 20, stroke: C.line, color: C.muted });
  // rewritten frames out
  frameTrain([[1145, 480], [1455, 480]], lt, (i, emitT) => {
    const s = spd(Math.max(0, emitT));
    return 'F1:' + Math.round(s * 10).toString(16).toUpperCase().padStart(2, '0');
  }, { spacing: 160, speed: 110, stroke: C.sky });
  txt('rewritten on the fly', 1300, 535, { size: 22, color: C.muted, align: 'center' });
  // treadmill + gauge
  treadmill(1560, 800, 0.5, { phase: beltPhase(spd, lt), screen: cur.toFixed(1) });
  txt(cur.toFixed(1), 1560, 320, { size: 120, weight: 900, align: 'center', font: SANS });
  txt('km/h', 1560, 400, { size: 32, color: C.muted, align: 'center' });
  if (lt > rampStart) txt('smooth ramp ≈ 0.8 km/h per second', 1560, 450, { size: 22, color: C.sky, align: 'center', alpha: ep(lt, rampStart, 0.5) });
};

S.safety = (lt, d) => {
  const pull = d * 0.24, back = d * 0.58, press = d * 0.72;
  const keyIn = lt < pull || lt > back;
  const stopDecay = lt > pull && lt < back ? Math.max(0, 1 - (lt - pull) / 1.2) : 1;
  const consoleQuiet = lt > pull && lt < back;
  const { inP, outP } = chain(lt, { conSub: keyIn ? 'key in' : 'KEY OUT', inAlpha: consoleQuiet ? 0.25 : 1, outAlpha: consoleQuiet ? 0.25 : 1, conGlow: consoleQuiet ? '#ef444466' : undefined });
  if (!consoleQuiet) {
    const lab = i => (i % 2 ? 'F2:03' : (lt > press ? 'F1:3C' : 'F1:64'));
    frameTrain(inP, lt, () => 'F1:3C');
    frameTrain(outP, lt, lab, { stroke: lt > press ? C.wht : C.sky });
  }
  // key
  const kOut = ep(lt, pull, 0.6) * (1 - ep(lt, back, 0.6));
  safetyKey(160 - kOut * 60, 300 - kOut * 170, 1, 0.6 - kOut * 1.2);
  if (consoleQuiet) {
    txt('no console frame  →  no motor frame', 960, 600, { size: 30, weight: 700, color: C.red, align: 'center', alpha: ep(lt, pull + 0.3, 0.4) });
  }
  const spdNow = consoleQuiet ? 10 * stopDecay : (lt > back ? Math.min(10, (lt - back) * 4) : 10);
  treadmill(700, 890, 0.55, { phase: lt * spdNow / 3.6, screen: spdNow.toFixed(1) });
  if (consoleQuiet && stopDecay === 0) chip('■  BELT STOPPED', 1450, 680, { font: SANS, size: 34, stroke: C.red, color: '#fecaca', fill: '#2d1215' });
  // authority chip
  const auth = lt > press ? 'CONSOLE' : 'BLE';
  chip('control: ' + auth, 960, 230, { size: 26, stroke: auth === 'BLE' ? C.sky : C.amber, color: auth === 'BLE' ? '#e0f2fe' : '#fef3c7' });
  if (lt > press) {
    const p = prog(lt, press, 0.6);
    ctx.save(); ctx.globalAlpha = 1 - p; ctx.strokeStyle = C.amber; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(300, 470, 20 + p * 50, 0, 7); ctx.stroke(); ctx.restore();
    chip('SPEED +', 300, 470, { font: SANS, size: 22, stroke: C.amber, color: '#fef3c7', alpha: 1 });
    chip('CONSOLE OVERRIDE · Bluetooth released', 1450, 680, { font: SANS, size: 28, stroke: C.amber, color: '#fef3c7', fill: '#2c200c', alpha: ep(lt, press + 0.3, 0.5) });
  }
};

S.tablet = (lt, d) => {
  const ta = ep(lt, 0, 0.6);
  const mediaMode = lt > d * 0.62;
  // header comparison pill
  chip('Broken XV9 screen   →   Amazon Fire Tablet', 560, 155, { font: SANS, size: 24, stroke: C.sky, color: '#e0f2fe', alpha: ep(lt, 0.2, 0.5) });

  // Landscape Fire Tablet chassis
  const tx = 110, ty = 210, tw = 900, th = 580;
  ctx.save(); ctx.globalAlpha *= ta;
  box(tx, ty, tw, th, { fill: '#09090b', stroke: '#3f4a6b', r: 30, lw: 4, glow: '#38bdf833', glowBlur: 35 });
  rr(tx + 22, ty + 22, tw - 44, th - 44, 18); ctx.fillStyle = '#0c0f17'; ctx.fill();
  ctx.beginPath(); ctx.arc(tx + 11, ty + th / 2, 5, 0, 7); ctx.fillStyle = '#334155'; ctx.fill();

  const sx = tx + 22, sy = ty + 22, sw = tw - 44, sh = th - 44;
  // Top status bar + 5 tabs
  txt('XV9 TREADMILL', sx + 24, sy + 30, { size: 18, weight: 800, color: C.text });
  chip('● BLE Connected', sx + sw - 115, sy + 30, { size: 13, font: SANS, stroke: C.grn, color: '#86efac', fill: '#102a1a', padX: 18 });
  const tabs = ['RUN', 'PROGRAMS', 'PACER', 'HISTORY', 'MEDIA'];
  const activeTab = mediaMode ? 4 : (lt > d * 0.42 ? 1 : 0);
  tabs.forEach((tb, i) => {
    const bx = sx + 20 + i * 164;
    const act = i === activeTab;
    box(bx, sy + 56, 154, 38, { fill: act ? '#102533' : '#141824', stroke: act ? C.sky : '#27272f', r: 10 });
    txt(tb, bx + 77, sy + 75, { size: 14, weight: 800, align: 'center', color: act ? C.sky : C.muted });
  });

  if (!mediaMode) {
    // Live telemetry HUD
    box(sx + 20, sy + 112, 500, 230, { fill: '#141418', stroke: '#27272f', r: 16 });
    txt('10.0', sx + 170, sy + 200, { size: 96, weight: 900, align: 'center', font: SANS });
    txt('km/h', sx + 300, sy + 220, { size: 22, color: C.muted });
    txt('PACE 6:00 /km   ·   INCLINE 3   ·   DIST 2.45 km', sx + 270, sy + 298, { size: 16, font: MONO, color: C.sky, align: 'center' });

    // Heart rate card
    const hrBeat = 1 + 0.14 * Math.pow(Math.max(0, Math.sin(lt * 7.5)), 6);
    box(sx + 540, sy + 112, 296, 110, { fill: '#141418', stroke: '#7f1d1d', r: 16 });
    txt('♥', sx + 585, sy + 167, { size: Math.round(38 * hrBeat), color: C.red, align: 'center' });
    txt('148', sx + 665, sy + 158, { size: 48, weight: 900, align: 'center' });
    txt('BPM', sx + 740, sy + 168, { size: 16, color: C.muted });

    // Mini interval profile chart
    box(sx + 540, sy + 234, 296, 108, { fill: '#141418', stroke: '#27272f', r: 16 });
    txt('INTERVALS', sx + 560, sy + 256, { size: 12, weight: 800, color: C.muted });
    const bars = [0.35, 0.55, 0.85, 0.45, 0.9, 0.45, 0.9, 0.35];
    bars.forEach((bh, i) => {
      const col = i < 4 ? C.sky : (bh > 0.7 ? C.amber : C.grn);
      box(sx + 560 + i * 32, sy + 328 - bh * 58, 22, bh * 58, { fill: col, stroke: null, r: 4 });
    });

    // Bottom Start / Stop + presets
    box(sx + 20, sy + 360, 500, 150, { fill: '#141418', stroke: '#27272f', r: 16 });
    [4, 6, 8, 10, 12].forEach((v, i) => {
      const act = v === 10;
      box(sx + 38 + i * 94, sy + 380, 82, 48, { fill: act ? '#102533' : '#1e1e24', stroke: act ? C.sky : '#27272f', r: 10 });
      txt(String(v), sx + 79 + i * 94, sy + 404, { size: 20, weight: 800, align: 'center', color: act ? '#e0f2fe' : C.text });
    });
    [0, 3, 6, 9, 12].forEach((v, i) => {
      const act = v === 3;
      box(sx + 38 + i * 94, sy + 442, 82, 48, { fill: act ? '#2c200c' : '#1e1e24', stroke: act ? C.amber : '#27272f', r: 10 });
      txt(String(v), sx + 79 + i * 94, sy + 466, { size: 20, weight: 800, align: 'center', color: act ? '#fef3c7' : C.text });
    });
    box(sx + 540, sy + 360, 140, 150, { fill: '#102a1a', stroke: C.grn, r: 16 });
    txt('START', sx + 610, sy + 435, { size: 22, weight: 900, color: '#bbf7d0', align: 'center' });
    box(sx + 696, sy + 360, 140, 150, { fill: C.red, stroke: C.red, r: 16 });
    txt('STOP', sx + 766, sy + 435, { size: 24, weight: 900, color: '#fff', align: 'center' });
  } else {
    // MEDIA tab: YouTube scenic run + Floating HUD bar!
    box(sx + 20, sy + 112, sw - 40, sh - 132, { fill: '#0f172a', stroke: '#334155', r: 16 });
    // scenic mountain silhouette inside player
    ctx.save(); rr(sx + 20, sy + 112, sw - 40, sh - 132, 16); ctx.clip();
    const g = ctx.createLinearGradient(0, sy + 112, 0, sy + sh); g.addColorStop(0, '#1e3a8a'); g.addColorStop(1, '#0f172a');
    ctx.fillStyle = g; ctx.fillRect(sx + 20, sy + 112, sw - 40, sh - 132);
    ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.moveTo(sx + 20, sy + 420); ctx.lineTo(sx + 220, sy + 260); ctx.lineTo(sx + 440, sy + 370); ctx.lineTo(sx + 650, sy + 230); ctx.lineTo(sx + sw, sy + 420); ctx.lineTo(sx + sw, sy + sh); ctx.lineTo(sx + 20, sy + sh); ctx.closePath(); ctx.fill();
    // YouTube play badge
    box(sx + sw / 2 - 44, sy + 300, 88, 60, { fill: '#ef4444', stroke: null, r: 14 });
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(sx + sw / 2 - 12, sy + 316); ctx.lineTo(sx + sw / 2 + 18, sy + 330); ctx.lineTo(sx + sw / 2 - 12, sy + 344); ctx.closePath(); ctx.fill();
    txt('YouTube · Scenic Run', sx + sw / 2, sy + 392, { size: 22, weight: 700, align: 'center', color: '#e2e8f0' });
    // Floating HUD bar overlaid at top of Media view
    box(sx + 60, sy + 128, sw - 120, 62, { fill: '#09090be6', stroke: C.sky, r: 14, lw: 2 });
    txt('FLOATING HUD', sx + 130, sy + 159, { size: 13, weight: 900, color: C.sky, align: 'center' });
    txt('10.0 km/h  ·  6:00 /km  ·  INC 3  ·  ♥ 148', sx + 485, sy + 159, { size: 18, weight: 800, font: MONO, align: 'center' });
    box(sx + sw - 165, sy + 140, 88, 38, { fill: C.red, stroke: null, r: 8 });
    txt('STOP', sx + sw - 121, sy + 159, { size: 15, weight: 900, align: 'center' });
    ctx.restore();
  }
  ctx.restore();

  // Right-side feature callout list
  const feats = [
    ['Live Speed, Pace & Incline', C.sky, 0.14],
    ['Bluetooth Heart Rate Monitor', C.red, 0.28],
    ['Interval Programs & Pacer', C.amber, 0.42],
    ['Workout History & Calories', C.grn, 0.54],
    ['Media Tab + Floating HUD', C.violet, 0.66],
  ];
  feats.forEach(([label, col, at], i) => {
    const a = ep(lt, d * at, 0.5);
    if (a <= 0) return;
    const y = 260 + i * 105;
    box(1070, y, 710, 78, { fill: C.panel, stroke: col, r: 16, alpha: a });
    ctx.save(); ctx.globalAlpha *= a;
    ctx.beginPath(); ctx.arc(1112, y + 39, 10, 0, 7); ctx.fillStyle = col; ctx.fill();
    txt(label, 1142, y + 40, { size: 30, weight: 700 });
    ctx.restore();
  });
};

S.apps = (lt, d) => {
  const st = { speed: 10, incline: 3, dist: 1.2 + lt * 10 / 3600, time: 444 + lt };
  const a1 = ep(lt, 0.1, 0.6), a2 = ep(lt, d * 0.22, 0.6), a3 = ep(lt, d * 0.08, 0.6);
  // FTMS app panel
  box(110, 190, 640, 620, { fill: C.panel, stroke: C.line, alpha: a3 });
  ctx.save(); ctx.globalAlpha *= a3;
  const route = []; for (let i = 0; i <= 60; i++) { const u = i / 60; route.push([160 + u * 540, 560 - Math.sin(u * 7) * 90 - u * 60]); }
  line(route, '#334155', 14); const pos = (lt * 0.06) % 1; line(partial(route, pos), C.sky, 8);
  const [ax, ay] = pointAt(route, polyLen(route) * pos); ctx.beginPath(); ctx.arc(ax, ay, 16, 0, 7); ctx.fillStyle = C.yellow; ctx.fill();
  ctx.restore();
  txt('ANY FTMS APP', 430, 250, { size: 32, weight: 900, align: 'center', alpha: a3 });
  txt('10.0 km/h   ·   incline 3   ·   ' + fmtTime(st.time), 430, 720, { size: 26, font: MONO, align: 'center', alpha: a3 });
  txt('Zwift · Kinomap · and more', 430, 860, { size: 28, color: C.muted, align: 'center', alpha: a3 });
  // web controller
  phone(860, 150, 330, 690, a1, (x, y, w, h) => controllerScreen(x, y, w, h, st, { activePreset: 9 }));
  txt('Phone web controller', 1025, 880, { size: 28, color: C.muted, align: 'center', alpha: a1 });
  // android
  phone(1330, 150, 330, 690, a2, (x, y, w, h) => controllerScreen(x, y, w, h, st, { title: 'XV9 ANDROID', activePreset: 9 }));
  txt('Native Android app', 1495, 880, { size: 28, color: C.muted, align: 'center', alpha: a2 });
};

S.outro = (lt, d) => {
  treadmill(960, 930, 0.68, { phase: lt * 10 / 3.6, screen: '10.0', brain: 1, consoleGlow: C.sky, alpha: ep(lt, 0, 0.6) });
  txt('EVERLAST XV9', W / 2, 180, { size: 64, weight: 800, color: C.muted, align: 'center', alpha: ep(lt, 0.2, 0.6), spacing: 8 });
  txt('NOW A SMART TREADMILL', W / 2, 270, { size: 92, weight: 900, align: 'center', alpha: ep(lt, 0.6, 0.7), glow: '#38bdf855' });
  const ga = ep(lt, d * 0.35, 0.7);
  box(W / 2 - 430, 330, 860, 90, { fill: '#0d1117', stroke: '#30363d', r: 45, alpha: ga });
  txt('github.com/Leaper-K/Smart-treadmill-', W / 2, 376, { size: 38, font: MONO, weight: 700, align: 'center', alpha: ga });
  txt('Firmware  ·  Wiring  ·  Apps', W / 2, 460, { size: 30, color: C.sky, align: 'center', alpha: ep(lt, d * 0.5, 0.6) });
  txt('Decoded & built with AI assistance', W / 2, 515, { size: 26, color: C.violet, align: 'center', alpha: ep(lt, d * 0.58, 0.6) });
};

function drawAvatar(t, lt, sc) {
  const img = document.getElementById('avatarImg');
  if (!img || !img.complete || img.naturalWidth === 0) return;
  const speaking = lt >= (sc.audioDelay ?? 0) && lt < (sc.audioDelay ?? 0) + (sc.audioDur ?? 0);
  const cx = 1796, cy = 942, r = 80;
  const pulse = speaking ? 0.5 + 0.5 * Math.sin(t * 14) : 0;
  const bob = speaking ? Math.sin(t * 9) * 2.5 : Math.sin(t * 2.2) * 1.2;
  const tilt = speaking ? Math.sin(t * 5.5) * 0.025 : 0;

  ctx.save();
  // Outer speaking glow ring
  if (speaking) {
    ctx.beginPath(); ctx.arc(cx, cy + bob, r + 8 + pulse * 5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(245, 158, 11, ${0.35 + pulse * 0.45})`;
    ctx.lineWidth = 4; ctx.stroke();
  }
  // Circular portrait
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy + bob, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy + bob); ctx.rotate(tilt);
  ctx.drawImage(img, -r * 1.06, -r * 1.02, r * 2.12, r * 2.12);
  ctx.restore();

  // Crisp ring border
  ctx.beginPath(); ctx.arc(cx, cy + bob, r, 0, Math.PI * 2);
  ctx.strokeStyle = speaking ? C.amber : C.sky;
  ctx.lineWidth = 4; ctx.stroke();

  // Small voice-activity bars at bottom of badge when speaking
  if (speaking) {
    box(cx - 32, cy + r - 12, 64, 24, { fill: '#0b1020ee', stroke: C.amber, r: 12, lw: 1.5 });
    for (let i = -2; i <= 2; i++) {
      const h = 5 + 9 * Math.abs(Math.sin(t * 16 + i * 1.1));
      ctx.fillStyle = C.amber;
      ctx.fillRect(cx + i * 9 - 2, cy + r - h / 2, 4, h);
    }
  }
  ctx.restore();
}

// ---------- timeline ----------
let TL = null;
window.setup = tl => { TL = tl; };
window.renderAt = t => {
  if (!TL) return;
  let idx = TL.scenes.findIndex(s => t >= s.start && t < s.start + s.dur);
  if (idx < 0) idx = TL.scenes.length - 1;
  const sc = TL.scenes[idx];
  const lt = t - sc.start;
  ctx.save();
  background(t);
  (S[sc.id] || (() => {}))(lt, sc.dur);
  ctx.restore();
  drawChrome(sc, idx, TL.scenes.length, t, TL.total);
  drawCaption(sc, lt - (sc.audioDelay ?? 0));
  drawAvatar(t, lt, sc);
  // scene transitions
  const fadeIn = 1 - ep(lt, 0, 0.35);
  const fadeOut = idx === TL.scenes.length - 1 ? ep(lt, sc.dur - 1.2, 1.2) : 0;
  const a = Math.max(fadeIn, fadeOut);
  if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(0, 0, W, H); }
};
})();
