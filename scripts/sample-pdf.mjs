// Emülatör testi için uydurma doküman üretir (gerçek bakım verisi içermez)
import fs from 'node:fs';
const [out, ref, subject, link] = process.argv.slice(2);
const lines = [`PROCEDURE-${ref}/${subject}`, 'Last Update: 10 Jul 2026', '737-9 - SRM', 'TEST', 'Rev 1, 10 Jul 2026', 'Printed by Toolbox: 19 Oct 2026, 20:48:49 UTC', `${subject} - Sample Title`, `Refer to SUBJECT ${link} for the sample.`];
const body = 'BT /F1 14 Tf 60 780 Td 22 TL ' + lines.map(l => `(${l}) Tj T*`).join(' ') + ' ET';
const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${body.length}>>stream\n${body}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
let pdf = '%PDF-1.4\n'; const at = [];
objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj${o}endobj\n`; });
const x = pdf.length;
pdf += `xref\n0 6\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
fs.writeFileSync(out, pdf, 'latin1');
