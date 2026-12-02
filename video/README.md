# Explainer video (animated, with AI voice-over)

Renders a ~2.5 min 1080p YouTube explainer of the Smart Treadmill build from code.

| File | Purpose |
| :--- | :--- |
| `script.json` | Narration text per scene + voice settings (edit this to change what's said) |
| `tts.mjs` | Voice-over: `gemini` (Gemini TTS, needs `GEMINI_API_KEY`) or `sapi` (offline Windows voice preview) |
| `scenes.js` | Canvas animations for every scene (timing auto-fits the narration length) |
| `build.mjs` | Builds the timeline, captures frames with headless Chrome, encodes MP4 with ffmpeg |

```powershell
cd video
npm install
# put GEMINI_API_KEY=... in video/.env (gitignored) or set it as an environment variable
node tts.mjs gemini
node build.mjs gemini            # -> out/smart-treadmill-gemini.mp4
node build.mjs gemini --stills   # quick PNG review frames
```
