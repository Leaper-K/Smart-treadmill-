// Builds the 1080x1920 vertical Instagram Reel.
//   node build-reel.mjs [epidemic|sapi] [--stills]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import ffmpegPath from 'ffmpeg-static';

const dir = path.dirname(fileURLToPath(import.meta.url));
const engine = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'epidemic';
const stillsArg = process.argv.find(a => a.startsWith('--stills'));
const FPS = 30;
const AUDIO_DELAY = 0.25;
const script = JSON.parse(fs.readFileSync(path.join(dir, 'reel-script.json'), 'utf8'));
const audioDir = path.join(dir, 'audio', `${engine}-reel`);
const outDir = path.join(dir, 'out');
fs.mkdirSync(outDir, { recursive: true });

function readWav(file) {
  const b = fs.readFileSync(file);
  let off = 12, fmt = null, data = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4), size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { channels: b.readUInt16LE(off + 10), rate: b.readUInt32LE(off + 12), bits: b.readUInt16LE(off + 22) };
    if (id === 'data') data = b.subarray(off + 8, off + 8 + Math.min(size, b.length - off - 8));
    off += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('Bad WAV: ' + file);
  return { ...fmt, data };
}
function writeWav(file, pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, pcm]));
}

let t = 0; const parts = []; let rate = null;
const scenes = script.scenes.map((s, i) => {
  const wav = readWav(path.join(audioDir, `${s.id}.wav`));
  rate ??= wav.rate;
  const audioDur = wav.data.length / 2 / rate;
  const extra = i === script.scenes.length - 1 ? 1.2 : 0;
  const dur = AUDIO_DELAY + audioDur + script.padAfterSec + extra;
  const sc = { id: s.id, text: s.text, start: t, dur, audioDur, audioDelay: AUDIO_DELAY };
  const silence = n => Buffer.alloc(Math.round(n * rate) * 2);
  parts.push(silence(AUDIO_DELAY), wav.data, silence(dur - AUDIO_DELAY - audioDur));
  t += dur;
  return sc;
});
const timeline = { total: t, fps: FPS, scenes };
const narration = path.join(outDir, 'reel-narration.wav');
writeWav(narration, Buffer.concat(parts), rate);
console.log(`Reel timeline: ${scenes.length} scenes, ${t.toFixed(1)} s`);

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--allow-file-access-from-files', '--force-device-scale-factor=1'] });
const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1920 });
await page.goto(pathToFileURL(path.join(dir, 'reel.html')).href);
await page.evaluate(tl => window.setup(tl), timeline);

async function frames(times, type = 'image/jpeg') {
  return page.evaluate((ts, ty) => ts.map(x => { window.renderAt(x); return document.getElementById('c').toDataURL(ty, 0.93); }), times, type);
}

if (stillsArg) {
  const sd = path.join(outDir, 'reel-stills'); fs.mkdirSync(sd, { recursive: true });
  const list = scenes.flatMap(s => [s.start + s.dur * 0.35, s.start + s.dur * 0.78]);
  const imgs = await frames(list, 'image/png');
  imgs.forEach((u, i) => fs.writeFileSync(path.join(sd, `reel_${String(i).padStart(2, '0')}.png`), Buffer.from(u.split(',')[1], 'base64')));
  console.log(`Wrote ${imgs.length} stills to ${sd}`);
  await browser.close();
  process.exit(0);
}

const outFile = path.join(outDir, `smart-treadmill-reel-${engine}.mp4`);
const ff = spawn(ffmpegPath, [
  '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
  '-i', narration,
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS),
  '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', outFile,
], { stdio: ['pipe', 'ignore', 'pipe'] });
let ffErr = ''; ff.stderr.on('data', d => { ffErr = (ffErr + d).slice(-4000); });
const ffDone = new Promise((res, rej) => ff.on('close', c => (c === 0 ? res() : rej(new Error('ffmpeg failed:\n' + ffErr)))));

const nFrames = Math.ceil(t * FPS); const BATCH = 15;
for (let i = 0; i < nFrames; i += BATCH) {
  const ts = []; for (let j = i; j < Math.min(nFrames, i + BATCH); j++) ts.push(j / FPS);
  const imgs = await frames(ts);
  for (const u of imgs) {
    if (!ff.stdin.write(Buffer.from(u.split(',')[1], 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
  }
}
ff.stdin.end();
await ffDone;
await browser.close();
console.log('DONE ->', outFile);
