// Geliştirme: arayüzü tarayıcıda dener. Kullanım: node scripts/dev-server.mjs <PDF klasörü>
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const www = path.resolve('www'), docs = path.resolve(process.argv[2] || '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.pdf': 'application/pdf' };
const list = () => fs.readdirSync(docs).filter(f => f.endsWith('.pdf')).map(f => ({
  file: f, name: f, id: crypto.createHash('sha256').update(fs.readFileSync(path.join(docs, f))).digest('hex'),
}));
http.createServer((q, s) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/dev-list') { s.end(JSON.stringify(list())); return; }
  const isDoc = p.startsWith('/dev-docs/'), root = isDoc ? docs : www;
  const file = path.join(root, isDoc ? p.slice(10) : p === '/' ? 'index.html' : p);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) { s.statusCode = 404; s.end(); return; }
  s.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
  s.setHeader('cache-control', 'no-store');
  fs.createReadStream(file).pipe(s);
}).listen(4173, '127.0.0.1', () => console.log('http://localhost:4173'));
