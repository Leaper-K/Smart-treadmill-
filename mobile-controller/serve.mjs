import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/manifest+json; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.svg':  'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const fileName = urlPath === '/' ? 'index.html' : path.basename(urlPath);
  const filePath = path.join(__dirname, fileName);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(fileName);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

function getLanIps() {
  const ips = [];
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces || []) {
      if (iface.family === 'IPv4' && !iface.internal) ips.push(iface.address);
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIps();
  console.log('\n=======================================================');
  console.log('  Everlast XV9 Android Controller Server Running');
  console.log('=======================================================');
  console.log(`  Local PC  : http://localhost:${PORT}`);
  for (const ip of ips) {
    console.log(`  Phone URL : http://${ip}:${PORT}`);
  }
  console.log('\n  NOTE: Android Chrome requires HTTPS or localhost for BLE.');
  console.log('  Quickest ways to open on Android Chrome:');
  console.log('   1) Over Wi-Fi: open chrome://flags on phone, search');
  console.log('      "unsafely-treat-insecure-origin-as-secure", add');
  if (ips[0]) console.log(`      http://${ips[0]}:${PORT} and relaunch Chrome.`);
  console.log('   2) Or host mobile-controller/ on GitHub Pages / Netlify');
  console.log('      for permanent HTTPS + "Add to Home screen" install.');
  console.log('=======================================================\n');
});
