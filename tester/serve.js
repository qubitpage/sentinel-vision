const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3333;
const DIR = path.join(__dirname);

// Get local IP
const nets = require('os').networkInterfaces();
let localIP = '0.0.0.0';
for (const name of Object.keys(nets)) {
  for (const net of nets[name]) {
    if (net.family === 'IPv4' && !net.internal) { localIP = net.address; break; }
  }
  if (localIP !== '0.0.0.0') break;
}

// Generate self-signed cert as PFX (Node reads PFX directly)
const pfxPath = path.join(__dirname, 'cert.pfx');
const PASS = 'sentinel';

if (!fs.existsSync(pfxPath)) {
  console.log('Generating self-signed certificate...');
  try {
    const { execSync } = require('child_process');
    // PowerShell 5.1 compatible: create cert + export PFX
    execSync(`powershell -Command "$cert = New-SelfSignedCertificate -DnsName 'sentinel-vision','localhost' -CertStoreLocation 'Cert:\\CurrentUser\\My' -NotAfter (Get-Date).AddYears(2) -KeyLength 2048; $pwd = ConvertTo-SecureString -String '${PASS}' -Force -AsPlainText; Export-PfxCertificate -Cert $cert -FilePath '${pfxPath}' -Password $pwd | Out-Null; Remove-Item -Path $cert.PSPath -ErrorAction SilentlyContinue"`, {stdio:'pipe'});
    console.log('Certificate generated ✓');
  } catch(e) {
    console.log('Cert generation failed:', e.message.substring(0,100));
  }
}

const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function handler(req, res) {
  let url = req.url.split('?')[0];
  if (url === '/') url = '/index.html';
  const file = path.join(DIR, url);
  
  if (!file.startsWith(DIR)) { res.writeHead(403); res.end(); return; }
  
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(file);
    res.writeHead(200, { 
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(data);
  });
}

// Start HTTPS if PFX available
if (fs.existsSync(pfxPath)) {
  const opts = { pfx: fs.readFileSync(pfxPath), passphrase: PASS };
  https.createServer(opts, handler).listen(PORT, '0.0.0.0', () => {
    console.log(`\n  SENTINEL VISION TESTER (HTTPS)`);
    console.log(`  ─────────────────────────────────────`);
    console.log(`  PC:      https://localhost:${PORT}`);
    console.log(`  Phone:   https://${localIP}:${PORT}`);
    console.log(`  ─────────────────────────────────────`);
    console.log(`  On phone: open the Phone URL in Chrome`);
    console.log(`  Tap "Advanced" → "Proceed" on the cert warning`);
    console.log(`  Camera + mic will work over LAN\n`);
  });
} else {
  // Fallback HTTP
  http.createServer(handler).listen(PORT, '0.0.0.0', () => {
    console.log(`\n  SENTINEL VISION TESTER (HTTP only)`);
    console.log(`  ─────────────────────────────────────`);
    console.log(`  PC:      http://localhost:${PORT}`);
    console.log(`  Phone:   http://${localIP}:${PORT}`);
    console.log(`  ─────────────────────────────────────`);
    console.log(`  ⚠️  Mic/cam may not work on phone without HTTPS\n`);
  });
}
