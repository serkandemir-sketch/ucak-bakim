// pdf.js dosyalarını node_modules'ten www/vendor/pdfjs içine kopyalar
import { cpSync, rmSync, mkdirSync } from 'node:fs';
const src = 'node_modules/pdfjs-dist/', dst = 'www/vendor/pdfjs/';
rmSync(dst, { recursive: true, force: true }); mkdirSync(dst, { recursive: true });
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(src + 'legacy/build/' + f, dst + f);
for (const d of ['standard_fonts', 'wasm', 'cmaps']) cpSync(src + d, dst + d, { recursive: true });
cpSync(src + 'LICENSE', dst + 'LICENSE');
