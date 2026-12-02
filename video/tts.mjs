// Generates one WAV per scene into ./audio/<id>.wav (24 kHz, 16-bit, mono).
//   node tts.mjs gemini   -> Gemini TTS (needs GEMINI_API_KEY env var or video/.env)
//   node tts.mjs sapi     -> offline Windows built-in voice (preview quality)
// Add --force to regenerate files that already exist.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const script = JSON.parse(fs.readFileSync(path.join(dir, 'script.json'), 'utf8'));
const engine = process.argv[2] || 'gemini';
const force = process.argv.includes('--force');
const outDir = path.join(dir, 'audio', engine);
fs.mkdirSync(outDir, { recursive: true });

function loadEnvKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  for (const f of [path.join(dir, '.env'), path.join(dir, '..', '.env')]) {
    if (!fs.existsSync(f)) continue;
    const m = fs.readFileSync(f, 'utf8').match(/^\s*GEMINI_API_KEY\s*=\s*"?([^"\r\n]+)"?/m);
    if (m && !m[1].startsWith('MY_')) return m[1].trim();
  }
  return null;
}

function pcmToWav(pcm, sampleRate = 24000, channels = 1, bits = 16) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22); h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * channels * bits / 8, 28);
  h.writeUInt16LE(channels * bits / 8, 32); h.writeUInt16LE(bits, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function geminiTts(text, outFile) {
  const key = loadEnvKey();
  if (!key) throw new Error('GEMINI_API_KEY not found (set env var or add it to video/.env)');
  const { GoogleGenAI } = await import('@google/genai');
  const client = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: 'v1beta' } });
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const interaction = await client.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: [{
          type: 'user_input',
          content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: script.style }] }],
        }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: script.voice }] },
      });
      const data = interaction.output_audio?.data;
      if (!data) throw new Error('No audio returned');
      const buf = Buffer.from(data, 'base64');
      fs.writeFileSync(outFile, buf.subarray(0, 4).toString() === 'RIFF' ? buf : pcmToWav(buf));
      return;
    } catch (err) {
      const msg = String(err?.message || err);
      if ((msg.includes('too_many_requests') || msg.includes('429') || msg.includes('Rate limit')) && attempt < 5) {
        process.stdout.write(`(rate limit, waiting 25s) `);
        await new Promise(r => setTimeout(r, 25000));
        continue;
      }
      throw err;
    }
  }
}

function sapiTts(text, outFile) {
  const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'en-*' } | Select-Object -First 1
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
$s.Rate = 1
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(24000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($env:TTS_OUT, $fmt)
$s.Speak($env:TTS_TEXT)
$s.Dispose()`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    env: { ...process.env, TTS_OUT: outFile, TTS_TEXT: text },
    stdio: 'inherit',
  });
}

for (const scene of script.scenes) {
  const outFile = path.join(outDir, `${scene.id}.wav`);
  if (fs.existsSync(outFile) && fs.statSync(outFile).size > 1000 && !force) { console.log(`skip ${scene.id}`); continue; }
  process.stdout.write(`${engine}: ${scene.id} ... `);
  if (engine === 'sapi') sapiTts(scene.text, outFile);
  else await geminiTts(scene.text, outFile);
  console.log('ok');
}
