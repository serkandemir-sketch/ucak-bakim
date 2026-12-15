// Doküman kimliği tanıma, metindeki referansları bulma ve doğru dokümana eşleme.
// Burada tarayıcıya bağlı kod yok; test/refs.test.mjs doğrudan çalıştırır.

const MANUALS = 'SRM|AMM|SOPM|CMM|NDT|NTM|AIPC|IPC|AIPD|IPD|WDM|SWPM|FIM|TSM|ESPM|EM|MPD|AWM|ASM|ESPM|CPCM|DDG|MEL';
const REF = '\\d{2}-\\d{2}-\\d{2}(?:-\\d{3}-\\d{3}(?:-[A-Z]\\d{0,2})?)?';
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

const clean = s => (s || '').replace(/\s+/g, ' ').trim();
export const baseRef = r => (r || '').slice(0, 8);

/** "19 Oct 2026, 20:48:49 UTC" | "01-Aug-2026" | "2026-10-18 11:27:42" -> "2026-10-19" */
export function isoDate(s) {
  if (!s) return '';
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return m[0];
  m = /(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})/.exec(s);
  const mon = m && MONTHS[m[2].toLowerCase()];
  return mon === undefined || mon === null ? '' : `${m[3]}-${String(mon + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function emptyMeta(title = '') {
  return { maker: '', aircraft: '', manual: '', ref: '', subject: '', title, rev: '', revDate: '', printDate: '', printTime: '', reg: '' };
}

/** İlk sayfanın metninden (satırlar \n ile ayrık) dokümanın kimliğini çıkarır. */
export function parseDoc(text, filename = '') {
  const meta = emptyMeta(filename.replace(/\.pdf$/i, '').replace(/\s*\(\d+\)$/, '').trim());
  const head = (text || '').slice(0, 2500);
  meta.printTime = (/(?:Printed by|Print date)[^\n]*?(\d{2}:\d{2}:\d{2})/.exec(head) || [])[1] || '';
  meta.reg = (/Registry Number\s*:\s*([A-Z0-9]{1,2}-[A-Z0-9]+)/.exec(text || '') || [])[1] || '';

  const airbus = new RegExp(`^(A\\d{3}\\S*(?: [A-Z]{2,4})?) (${MANUALS}) (\\d{2}-[A-Za-z]{3}-\\d{4}) (\\S+) (.+)$`, 'm').exec(head);
  if (airbus) {
    Object.assign(meta, { maker: 'Airbus', aircraft: airbus[1], manual: airbus[2], revDate: isoDate(airbus[3]), rev: airbus[4], title: clean(airbus[5]) });
    meta.printDate = isoDate((/Print date: (.+)/.exec(head) || [])[1]);
    const r = new RegExp(`(?<![\\d-])${REF}(?![\\d])`).exec(meta.title);
    if (r) meta.ref = r[0];
    return meta;
  }

  const line = new RegExp(`^(7\\d7\\S*(?: \\S+)?) - (${MANUALS})\\s*$`, 'm').exec(head);
  const boeing = new RegExp(`(?:^|-)(${REF})(?:/([A-Z][A-Z \\n]*?(?:\\s?\\d+)?))?\\s*\\nLast Update:`, 'm').exec(head);
  if (line || boeing) {
    meta.maker = 'Boeing';
    if (line) { meta.aircraft = line[1]; meta.manual = line[2]; }
    if (boeing) { meta.ref = boeing[1]; meta.subject = clean(boeing[2]); }
    const rev = /^Rev (\S+?), (.+)$/m.exec(head);
    if (rev) { meta.rev = rev[1]; meta.revDate = isoDate(rev[2]); }
    meta.printDate = isoDate((/Printed by Toolbox: (.+)/.exec(head) || [])[1]);
    if (meta.subject) {
      const t = new RegExp(`^${meta.subject.replace(/ /g, '\\s+')} - (.+)$`, 'm').exec(head);
      if (t) meta.title = clean(t[1]);
    }
  }
  return meta;
}

/** Kimlik yeterince okunabildi mi? Okunamadıysa kullanıcıya elle sorulur. */
export const isComplete = m => !!(m.aircraft && m.manual && (m.ref || m.title));

const LEAD = new RegExp(`\\b(${MANUALS})\\b(?:\\s|,|PAGEBLOCK|TASK|SUBJECT|CHAPTER|Part \\d+)*$`);
const TAIL = /^\s*[\/,]\s*(ALLOWABLE\s+DAMAGE|IDENTIFICATION|REPAIR|GENERAL)(?:\s+(\d+)(?!\d))?/;

/** Metindeki tüm referanslar: [{index, length, ref, manual, subject}] */
export function findRefs(text) {
  const out = [];
  for (const m of text.matchAll(new RegExp(`(?<![\\d-])(?:${REF})(?![\\d]|-\\d)`, 'g'))) {
    const ch = +m[0].slice(0, 2);
    if (ch < 5 || ch > 92) continue;
    const before = text.slice(Math.max(0, m.index - 45), m.index);
    const after = TAIL.exec(text.slice(m.index + m[0].length, m.index + m[0].length + 40));
    out.push({
      index: m.index, length: m[0].length, ref: m[0],
      manual: (LEAD.exec(before) || [])[1] || '',
      subject: after ? clean(after[1] + ' ' + (after[2] || '')) : '',
    });
  }
  return out;
}

const groupKey = m => [m.maker, m.aircraft, m.manual, m.ref, m.subject, m.ref && m.subject ? '' : m.title].join('|').toLowerCase();
const newer = (a, b) => (parseInt(a.meta.rev) || 0) - (parseInt(b.meta.rev) || 0)
  || (a.meta.revDate || '').localeCompare(b.meta.revDate || '')
  || (a.meta.printDate + (a.meta.printTime || '')).localeCompare(b.meta.printDate + (b.meta.printTime || ''))
  || (a.addedAt || 0) - (b.addedAt || 0);

/** Aynı dokümanın eski revizyon/baskılarını ayırır; referanstan yalnızca en yenisi açılır. */
export function splitRevisions(docs) {
  const best = new Map();
  for (const d of docs) {
    const k = groupKey(d.meta), b = best.get(k);
    if (!b || newer(d, b) > 0) best.set(k, d);
  }
  const current = new Set(best.values());
  return { current: docs.filter(d => current.has(d)), old: docs.filter(d => !current.has(d)) };
}

const refMatches = (docRef, wanted) => docRef === wanted || docRef === baseRef(wanted) || (wanted.length === 8 && baseRef(docRef) === wanted);

/**
 * target: {ref, manual, subject}, cur: içinde bulunulan doküman.
 * Sonuç: {type:'open',doc} | {type:'choose',docs,note} | {type:'other-aircraft',docs} | {type:'missing'}
 * Başka uçak tipinin dokümanı asla kendiliğinden açılmaz.
 */
export function resolveRef(target, docs, cur) {
  const manual = target.manual || cur.meta.manual;
  const hits = splitRevisions(docs).current.filter(d => d.meta.manual === manual && refMatches(d.meta.ref, target.ref));
  const same = hits.filter(d => d.meta.aircraft === cur.meta.aircraft);
  if (!same.length) return hits.length ? { type: 'other-aircraft', docs: hits, manual } : { type: 'missing', docs: [], manual };
  if (target.subject) {
    const exact = same.filter(d => d.meta.subject === target.subject);
    if (exact.length === 1) return { type: 'open', doc: exact[0], manual };
    return { type: 'choose', docs: same, manual, subjectMissing: !exact.length };
  }
  return same.length === 1 ? { type: 'open', doc: same[0], manual } : { type: 'choose', docs: same, manual };
}
