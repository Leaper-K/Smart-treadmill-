/* Smart Treadmill Instagram Reel – 1080x1920 vertical canvas animation. */
(() => {
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const W = 1080, H = 1920;
const C = {
  bg: '#0b1020', bg2: '#0f1730', panel: '#131b31', panel2: '#1a2444', line: '#2b3760',
  text: '#f1f5f9', muted: '#94a3b8', dim: '#475569',
  red: '#ef4444', wht: '#e2e8f0', grn: '#22c55e',
  sky: '#38bdf8', amber: '#f59e0b', violet: '#a78bfa', yellow: '#facc15',
};
const SANS = '"Segoe UI", "Inter", Roboto, Arial, sans-serif';
const MONO = '"Cascadia Mono", Consolas, "Courier New", monospace';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const prog = (t, s, d) => clamp((t - s) / d);
const ep = (t, s, d) => ease(prog(t, s, d));
const lerp = (a, b, t) => a + (b - a) * t;

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function box(x, y, w, h, o = {}) {
  ctx.save(); ctx.globalAlpha *= o.alpha ?? 1;
  rr(x, y, w, h, o.r ?? 22);
  if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowBlur ?? 30; }
  ctx.fillStyle = o.fill ?? C.panel; ctx.fill(); ctx.shadowBlur = 0;
  if (o.stroke !== null) { ctx.lineWidth = o.lw ?? 2.5; ctx.strokeStyle = o.stroke ?? C.line; ctx.stroke(); }
  ctx.restore();
}
function txt(s, x, y, o = {}) {
  ctx.save(); ctx.globalAlpha *= o.alpha ?? 1;
  ctx.font = `${o.weight ?? 600} ${o.size ?? 32}px ${o.font ?? SANS}`;
  ctx.fillStyle = o.color ?? C.text; ctx.textAlign = o.align ?? 'left'; ctx.textBaseline = o.base ?? 'middle';
  if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowBlur ?? 22; }
  if (o.spacing) ctx.letterSpacing = o.spacing + 'px';
  ctx.fillText(s, x, y); ctx.restore();
}
function line(pts, color, lw = 6, alpha = 1, dash = null) {
  if (pts.length < 2) return;
  ctx.save(); ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke(); ctx.restore();
}
function chip(label, x, y, o = {}) {
  ctx.save(); ctx.font = `700 ${o.size ?? 26}px ${o.font ?? MONO}`;
  const w = ctx.measureText(label).width + (o.padX ?? 34), h = (o.size ?? 26) + 24;
  ctx.restore();
  box(x - w / 2, y - h / 2, w, h, { fill: o.fill ?? C.panel2, stroke: o.stroke ?? C.sky, r: h / 2, alpha: o.alpha ?? 1, glow: o.glow, lw: 2.5 });
  txt(label, x, y + 1, { size: o.size ?? 26, font: o.font ?? MONO, weight: 700, color: o.color ?? C.text, align: 'center', alpha: o.alpha ?? 1 });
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
function treadmill(cx, cy, s, o = {}) {
  const inc = (o.incline ?? 0) * 0.55 * Math.PI / 180;
  const phase = o.phase ?? 0;
  ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s); ctx.globalAlpha *= o.alpha ?? 1;
  ctx.fillStyle = '#00000055'; ctx.beginPath(); ctx.ellipse(0, 70, 430, 22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(260, 40); ctx.rotate(-inc); ctx.translate(-260, -40);
  rr(-400, 0, 680, 56, 26); ctx.fillStyle = '#1f2937'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#334155'; ctx.stroke();
  rr(-385, -8, 650, 20, 10); ctx.fillStyle = '#0f172a'; ctx.fill();
  ctx.save(); rr(-385, -8, 650, 20, 10); ctx.clip();
  ctx.fillStyle = '#334155';
  const off = ((phase * 60) % 40 + 40) % 40;
  for (let bx = -400 - off + 40; bx < 280; bx += 40) ctx.fillRect(bx, -6, 18, 16);
  ctx.restore();
  [[-385, 2], [265, 2]].forEach(([rx, ry]) => { ctx.beginPath(); ctx.arc(rx, ry, 12, 0, Math.PI * 2); ctx.fillStyle = '#64748b'; ctx.fill(); });
  rr(220, -40, 110, 96, 24); ctx.fillStyle = '#111827'; ctx.fill(); ctx.strokeStyle = '#334155'; ctx.stroke();
  txt('XV9', 275, 10, { size: 26, weight: 800, color: '#ef4444', align: 'center' });
  ctx.restore();
  ctx.save(); ctx.translate(260, 40); ctx.rotate(-inc); ctx.translate(-260, -40);
  line([[230, -20], [180, -330]], '#475569', 22); line([[230, -20], [180, -330]], '#64748b', 12);
  line([[185, -300], [40, -280]], '#64748b', 12);
  ctx.save(); ctx.translate(185, -350); ctx.rotate(-0.25);
  rr(-120, -55, 240, 110, 22); ctx.fillStyle = '#111827'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = o.consoleGlow ?? '#334155'; ctx.stroke();
  rr(-90, -35, 180, 60, 10); ctx.fillStyle = '#052e16'; ctx.fill();
  txt(o.screen ?? '', 0, -5, { size: 34, font: MONO, weight: 700, color: '#4ade80', align: 'center' });
  if (o.brain) {
    ctx.save(); ctx.globalAlpha *= o.brain;
    rr(70, 20, 70, 50, 8); ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.strokeStyle = C.sky; ctx.lineWidth = 3; ctx.stroke();
    txt('S3', 105, 46, { size: 20, font: MONO, weight: 800, color: C.sky, align: 'center' });
    ctx.restore();
  }
  ctx.restore(); ctx.restore(); ctx.restore();
}
function esp32(x, y, w, h, alpha = 1) {
  ctx.save(); ctx.globalAlpha *= alpha;
  box(x, y, w, h, { fill: '#0b3b2a', stroke: '#16a34a', r: 16, glow: '#22c55e55', glowBlur: 40 });
  ctx.fillStyle = '#d4d4d8';
  for (let i = 0; i < 8; i++) { ctx.fillRect(x + 22 + i * ((w - 44) / 7) - 5, y - 8, 10, 12); ctx.fillRect(x + 22 + i * ((w - 44) / 7) - 5, y + h - 4, 10, 12); }
  rr(x + w * 0.2, y + h * 0.18, w * 0.6, h * 0.5, 8); ctx.fillStyle = '#cbd5e1'; ctx.fill();
  txt('ESP32-S3', x + w / 2, y + h * 0.36, { size: Math.round(w / 9), weight: 800, color: '#0f172a', align: 'center' });
  txt('BLE FTMS', x + w / 2, y + h * 0.54, { size: Math.round(w / 14), weight: 700, color: '#334155', align: 'center' });
  ctx.restore();
}
function pdmSegments(reg, val, leadUs = 1500, tailUs = 1500) {
  const segs = [[1, leadUs]], bits = [];
  for (const byte of [reg, val]) for (let i = 0; i < 8; i++) {
    const b = (byte >> i) & 1; bits.push(b); segs.push([0, 500], [1, b ? 500 : 1500]);
  }
  segs.push([0, 500], [1, tailUs]);
  return { segs, bits, totalUs: segs.reduce((a, s) => a + s[1], 0) };
}
function drawPdm(x, y, w, h, reg, val, reveal = 1, color = C.wht, lw = 5) {
  const { segs, totalUs } = pdmSegments(reg, val);
  const k = w / totalUs; const pts = []; let cx = x;
  segs.forEach(([lvl, us]) => { const yy = lvl ? y : y + h; pts.push([cx, yy]); cx += us * k; pts.push([cx, yy]); });
  const maxX = x + w * clamp(reveal);
  const clipped = pts.filter(p => p[0] <= maxX);
  if (clipped.length >= 2) { ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = 12; line(clipped, color, lw); ctx.restore(); }
}

// ---------- captions + chrome + avatar ----------
function captionChunks(text) {
  const words = text.split(/\s+/); const chunks = []; let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 34) { chunks.push(cur.trim()); cur = w; }
    else { cur += ' ' + w; if (/[.!?]$/.test(w) && cur.trim().length > 18) { chunks.push(cur.trim()); cur = ''; } }
  }
  if (cur.trim()) chunks.push(cur.trim());
  const total = chunks.reduce((a, c) => a + c.length, 0); let acc = 0;
  return chunks.map(c => { const s = acc / total; acc += c.length; return { text: c, s, e: acc / total }; });
}
function drawCaption(scene, lt) {
  if (!scene.chunks) scene.chunks = captionChunks(scene.text);
  const f = lt / scene.audioDur;
  const ch = scene.chunks.find(c => f >= c.s && f < c.e) || (f >= 1 ? null : scene.chunks[0]);
  if (!ch) return;
  ctx.save(); ctx.font = `700 42px ${SANS}`;
  const w = Math.min(960, ctx.measureText(ch.text).width + 64); ctx.restore();
  box(W / 2 - w / 2, 1465, w, 82, { fill: '#000000cc', stroke: '#ffffff22', r: 18, lw: 1.5 });
  txt(ch.text, W / 2, 1506, { size: 42, align: 'center', weight: 700 });
}
const LABELS = { hook: 'BROKEN TREADMILL', decode: 'DECODING WITH AI', bridge: 'ESP32-S3 + SAFETY', tablet: 'FIRE TABLET DISPLAY', outro: 'SMART TREADMILL' };
function drawChrome(scene, t, total) {
  const label = LABELS[scene.id] || '';
  ctx.save(); ctx.font = `800 24px ${SANS}`; const w = ctx.measureText(label).width + 48; ctx.restore();
  box(52, 110, w, 52, { fill: '#38bdf81a', stroke: '#38bdf866', r: 26 });
  txt(label, 52 + w / 2, 137, { size: 24, weight: 800, color: C.sky, align: 'center', spacing: 2 });
  ctx.fillStyle = '#1e293b'; ctx.fillRect(0, 0, W, 8);
  ctx.fillStyle = C.sky; ctx.fillRect(0, 0, W * (t / total), 8);
}
function drawAvatar(t, lt, sc) {
  const img = document.getElementById('avatarImg');
  if (!img || !img.complete || img.naturalWidth === 0) return;
  const speaking = lt >= (sc.audioDelay ?? 0) && lt < (sc.audioDelay ?? 0) + (sc.audioDur ?? 0);
  const cx = 936, cy = 174, r = 74;
  const pulse = speaking ? 0.5 + 0.5 * Math.sin(t * 14) : 0;
  const bob = speaking ? Math.sin(t * 9) * 2.5 : Math.sin(t * 2.2) * 1.2;
  const tilt = speaking ? Math.sin(t * 5.5) * 0.025 : 0;

  ctx.save();
  if (speaking) {
    ctx.beginPath(); ctx.arc(cx, cy + bob, r + 8 + pulse * 5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(245, 158, 11, ${0.35 + pulse * 0.45})`; ctx.lineWidth = 4; ctx.stroke();
  }
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy + bob, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy + bob); ctx.rotate(tilt);
  ctx.drawImage(img, -r * 1.06, -r * 1.02, r * 2.12, r * 2.12);
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy + bob, r, 0, Math.PI * 2);
  ctx.strokeStyle = speaking ? C.amber : C.sky; ctx.lineWidth = 4; ctx.stroke();
  if (speaking) {
    box(cx - 30, cy + r - 12, 60, 22, { fill: '#0b1020ee', stroke: C.amber, r: 11, lw: 1.5 });
    for (let i = -2; i <= 2; i++) {
      const h = 5 + 8 * Math.abs(Math.sin(t * 16 + i * 1.1));
      ctx.fillStyle = C.amber; ctx.fillRect(cx + i * 8 - 1.5, cy + r - 1 - h / 2, 3, h);
    }
  }
  ctx.restore();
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

// ---------- vertical scenes ----------
const S = {};

S.hook = (lt, d) => {
  const brain = ep(lt, d * 0.52, 0.7);
  const broken = brain < 0.5;
  txt('BROKEN SCREEN', W / 2, 340, { size: 84, weight: 900, align: 'center', color: broken ? C.red : C.text, alpha: ep(lt, 0.1, 0.5) });
  txt(broken ? 'Everlast XV9 Console Dead' : '→  Smart Bluetooth Upgrade', W / 2, 425, { size: 40, weight: 700, color: broken ? C.muted : C.sky, align: 'center', alpha: ep(lt, 0.3, 0.5) });
  treadmill(540, 1020, 1.05, { phase: lt * 6 / 3.6, screen: broken ? 'ERR' : 'BLE', brain, consoleGlow: broken ? C.red : C.sky, alpha: ep(lt, 0.2, 0.6) });
  if (broken) {
    ctx.save(); ctx.globalAlpha *= ep(lt, 0.4, 0.4) * (1 - brain * 2);
    ctx.translate(734, 652); ctx.rotate(-0.25);
    line([[-70, -30], [-15, 6], [28, -20], [72, 24]], C.red, 5);
    ctx.restore();
    chip('✕  No speed or stats', W / 2, 1260, { font: SANS, size: 32, stroke: C.red, color: '#fecaca', fill: '#2d1215', alpha: ep(lt, 0.5, 0.5) });
  } else {
    btIcon(W / 2, 1250, 1.35, C.sky, brain);
    waves(W / 2, 1250, lt, C.sky, brain); waves(W / 2, 1250, lt + 0.4, C.sky, brain, -1);
    txt('+ ESP32-S3 Smart Brain', W / 2, 1345, { size: 36, weight: 800, align: 'center', alpha: brain });
  }
};

S.decode = (lt, d) => {
  txt('CRACKING THE CABLE', W / 2, 330, { size: 70, weight: 900, align: 'center', alpha: ep(lt, 0, 0.5) });
  // CYD scope + Uno + AI badge stacked vertically
  box(100, 420, 410, 210, { fill: '#ca8a04', stroke: '#facc15', r: 20, alpha: ep(lt, 0.15, 0.5) });
  box(125, 445, 360, 140, { fill: '#05070d', stroke: '#1f2937', r: 10, alpha: ep(lt, 0.15, 0.5) });
  txt('CYD SCOPE · 3.82V', 305, 608, { size: 22, weight: 800, color: '#422006', align: 'center', alpha: ep(lt, 0.15, 0.5) });
  drawPdm(145, 475, 320, 80, 0xF1, 0x64, ep(lt, 0.25, 1.5), '#4ade80', 3.5);

  box(570, 420, 410, 210, { fill: '#0e4f8a', stroke: C.sky, r: 20, alpha: ep(lt, 0.3, 0.5) });
  txt('ARDUINO UNO', 775, 495, { size: 34, weight: 900, align: 'center', alpha: ep(lt, 0.3, 0.5) });
  txt('0.5 µs edge timing', 775, 555, { size: 24, font: MONO, color: '#bae6fd', align: 'center', alpha: ep(lt, 0.3, 0.5) });

  chip('✦ AI-Assisted Capture Analysis', W / 2, 710, { font: SANS, size: 30, stroke: C.violet, color: '#ddd6fe', fill: '#1e1b4b', alpha: ep(lt, d * 0.35, 0.5) });

  // Big decoded waveform box
  const wa = ep(lt, d * 0.45, 0.5);
  box(90, 790, 900, 340, { fill: C.panel, stroke: C.line, alpha: wa });
  drawPdm(130, 845, 820, 120, 0xF1, 0x64, ep(lt, d * 0.5, d * 0.3), C.wht, 5);
  chip('0xF1 : Speed', 320, 1050, { size: 28, stroke: C.violet, alpha: ep(lt, d * 0.65, 0.4) });
  chip('0xF2 : Incline', 760, 1050, { size: 28, stroke: C.amber, alpha: ep(lt, d * 0.72, 0.4) });
  txt('16-bit Pulse-Distance Modulation · 10 Hz', W / 2, 1210, { size: 28, color: C.muted, align: 'center', alpha: wa });
};

S.bridge = (lt, d) => {
  txt('ESP32-S3 IN THE MIDDLE', W / 2, 325, { size: 68, weight: 900, align: 'center', alpha: ep(lt, 0, 0.5) });
  box(140, 410, 340, 140, { fill: C.panel, stroke: C.line }); txt('CONSOLE', 310, 480, { size: 34, weight: 800, align: 'center' });
  box(600, 410, 340, 140, { fill: C.panel, stroke: C.line }); txt('MOTOR', 770, 480, { size: 34, weight: 800, align: 'center' });
  line([[310, 550], [310, 710], [400, 710]], C.wht, 8);
  line([[680, 710], [770, 710], [770, 550]], C.wht, 8);
  esp32(390, 620, 300, 200, 1);

  const keyPulled = lt > d * 0.55;
  chip('FTMS 0x1826 · Speed + Incline', W / 2, 910, { font: SANS, size: 30, stroke: C.sky, color: '#e0f2fe', alpha: ep(lt, 0.3, 0.5) });
  box(130, 995, 820, 130, { fill: keyPulled ? '#2d1215' : '#102a1a', stroke: keyPulled ? C.red : C.grn, r: 22, alpha: ep(lt, d * 0.45, 0.5) });
  txt(keyPulled ? '■  SAFETY KEY PULLED — BELT STOPS' : '✓  Lockstep Safety Key Interlock', W / 2, 1060, { size: 34, weight: 800, color: keyPulled ? '#fecaca' : '#bbf7d0', align: 'center', alpha: ep(lt, d * 0.45, 0.5) });
  txt('Physical console buttons always override Bluetooth', W / 2, 1185, { size: 28, color: C.muted, align: 'center', alpha: ep(lt, d * 0.6, 0.5) });
};

S.tablet = (lt, d) => {
  txt('REUSED FIRE TABLET', W / 2, 320, { size: 74, weight: 900, align: 'center', alpha: ep(lt, 0, 0.5) });
  const mediaMode = lt > d * 0.58;
  // Tablet chassis
  const tx = 90, ty = 400, tw = 900, th = 560;
  box(tx, ty, tw, th, { fill: '#09090b', stroke: '#3f4a6b', r: 28, lw: 4, glow: '#38bdf833', glowBlur: 35 });
  rr(tx + 20, ty + 20, tw - 40, th - 40, 16); ctx.fillStyle = '#0c0f17'; ctx.fill();
  const sx = tx + 20, sy = ty + 20, sw = tw - 40, sh = th - 40;
  txt('XV9 TREADMILL', sx + 24, sy + 28, { size: 18, weight: 800 });
  chip('● Connected', sx + sw - 105, sy + 28, { size: 13, font: SANS, stroke: C.grn, color: '#86efac', fill: '#102a1a', padX: 16 });
  ['RUN', 'PROGRAMS', 'PACER', 'HISTORY', 'MEDIA'].forEach((tb, i) => {
    const act = mediaMode ? i === 4 : i === 0;
    const bx = sx + 20 + i * 165;
    box(bx, sy + 54, 155, 36, { fill: act ? '#102533' : '#141824', stroke: act ? C.sky : '#27272f', r: 9 });
    txt(tb, bx + 77, sy + 72, { size: 14, weight: 800, align: 'center', color: act ? C.sky : C.muted });
  });
  if (!mediaMode) {
    box(sx + 20, sy + 110, 500, 230, { fill: '#141418', stroke: '#27272f', r: 16 });
    txt('10.0', sx + 175, sy + 198, { size: 96, weight: 900, align: 'center' });
    txt('km/h', sx + 305, sy + 216, { size: 22, color: C.muted });
    txt('PACE 6:00 /km  ·  INCLINE 3  ·  2.45 km', sx + 270, sy + 296, { size: 16, font: MONO, color: C.sky, align: 'center' });
    box(sx + 540, sy + 110, 300, 110, { fill: '#141418', stroke: '#7f1d1d', r: 16 });
    txt('♥  148 BPM', sx + 690, sy + 165, { size: 34, weight: 900, color: C.red, align: 'center' });
    box(sx + 540, sy + 232, 300, 108, { fill: '#141418', stroke: '#27272f', r: 16 });
    [0.35, 0.55, 0.85, 0.45, 0.9, 0.45, 0.9, 0.35].forEach((bh, i) => box(sx + 565 + i * 32, sy + 324 - bh * 62, 22, bh * 62, { fill: i < 4 ? C.sky : C.amber, stroke: null, r: 4 }));
    box(sx + 20, sy + 358, 400, 140, { fill: '#102a1a', stroke: C.grn, r: 16 }); txt('START', sx + 220, sy + 428, { size: 28, weight: 900, color: '#bbf7d0', align: 'center' });
    box(sx + 440, sy + 358, 400, 140, { fill: C.red, stroke: C.red, r: 16 }); txt('STOP', sx + 640, sy + 428, { size: 30, weight: 900, align: 'center' });
  } else {
    box(sx + 20, sy + 110, sw - 40, sh - 130, { fill: '#0f172a', stroke: '#334155', r: 16 });
    box(sx + sw / 2 - 48, sy + 290, 96, 66, { fill: '#ef4444', stroke: null, r: 16 });
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(sx + sw / 2 - 14, sy + 308); ctx.lineTo(sx + sw / 2 + 20, sy + 323); ctx.lineTo(sx + sw / 2 - 14, sy + 338); ctx.closePath(); ctx.fill();
    txt('YouTube + Floating HUD', sx + sw / 2, sy + 392, { size: 24, weight: 800, align: 'center' });
    box(sx + 55, sy + 128, sw - 110, 62, { fill: '#09090be6', stroke: C.sky, r: 14, lw: 2 });
    txt('FLOATING HUD · 10.0 km/h · 6:00 /km · INC 3 · ♥ 148', sx + sw / 2, sy + 159, { size: 20, font: MONO, weight: 800, color: C.sky, align: 'center' });
  }
  const pills = [['Live Pace & HR', 260, 1060, C.sky], ['Interval Programs', 780, 1060, C.amber], ['Pacer & History', 260, 1150, C.grn], ['YouTube Floating HUD', 780, 1150, C.violet]];
  pills.forEach(([s, x, y, c], i) => chip(s, x, y, { font: SANS, size: 28, stroke: c, alpha: ep(lt, d * (0.2 + i * 0.14), 0.45) }));
};

S.outro = (lt, d) => {
  txt('BROKEN TREADMILL', W / 2, 340, { size: 70, weight: 800, color: C.muted, align: 'center', alpha: ep(lt, 0.1, 0.5) });
  txt('TO SMART TRAINER', W / 2, 430, { size: 84, weight: 900, align: 'center', glow: '#38bdf855', alpha: ep(lt, 0.25, 0.5) });
  treadmill(540, 930, 0.9, { phase: lt * 10 / 3.6, screen: '10.0', brain: 1, consoleGlow: C.sky });
  box(110, 1080, 860, 96, { fill: '#0d1117', stroke: '#30363d', r: 48, alpha: ep(lt, d * 0.3, 0.5) });
  txt('github.com/Leaper-K/Smart-treadmill-', W / 2, 1128, { size: 34, font: MONO, weight: 700, align: 'center', alpha: ep(lt, d * 0.3, 0.5) });
  txt('Decoded & built with AI assistance', W / 2, 1235, { size: 32, color: C.violet, weight: 700, align: 'center', alpha: ep(lt, d * 0.45, 0.5) });
};

let TL = null;
window.setup = tl => { TL = tl; };
window.renderAt = t => {
  if (!TL) return;
  let idx = TL.scenes.findIndex(s => t >= s.start && t < s.start + s.dur);
  if (idx < 0) idx = TL.scenes.length - 1;
  const sc = TL.scenes[idx], lt = t - sc.start;
  ctx.save(); background(t); (S[sc.id] || (() => {}))(lt, sc.dur); ctx.restore();
  drawChrome(sc, t, TL.total);
  drawCaption(sc, lt - (sc.audioDelay ?? 0));
  drawAvatar(t, lt, sc);
  const a = Math.max(1 - ep(lt, 0, 0.25), idx === TL.scenes.length - 1 ? ep(lt, sc.dur - 0.8, 0.8) : 0);
  if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(0, 0, W, H); }
};
})();
