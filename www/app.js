import { platform } from './platform.js';
import { parseDoc, isComplete, resolveRef, splitRevisions, emptyMeta } from './refs.js';
import { Viewer, openPdf, pageText } from './viewer.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
const PORTALS = [
  { key: 'boeing', name: 'MyBoeingFleet', host: 'www.myboeingfleet.com' },
  { key: 'airbus', name: 'AirbusWorld', host: 'w3.airbus.com' },
];
let docs = platform.load();
const filter = { aircraft: localStorage.aircraft || '', manual: localStorage.manual || '', q: '' };
const stack = []; // açık dokümanlar; geri tuşu bir öncekinin kaldığı yere döner
const save = () => platform.save(docs);
const date = iso => iso ? new Date(iso + 'T12:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const ageDays = iso => iso ? Math.floor((Date.now() - new Date(iso + 'T00:00')) / 864e5) : 0;

let toastTimer;
function toast(t) {
  $('toast').textContent = t; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}

/* ---------- alt pencere ---------- */
let sheetFocus;
function sheet(...kids) {
  sheetFocus ||= document.activeElement;
  $('sheet').replaceChildren(...kids.filter(Boolean)); $('sheet-bg').hidden = false; $('sheet').scrollTop = 0;
  $('sheet').querySelector('button')?.focus({ preventScroll: true });
}
function closeSheet() { $('sheet-bg').hidden = true; sheetFocus?.focus?.({ preventScroll: true }); sheetFocus = null; }
$('sheet-bg').onclick = e => { if (e.target === $('sheet-bg')) closeSheet(); };
const button = (text, cls, onclick, type = 'button') => el('button', { type, className: 'btn ' + cls, textContent: text, onclick });

/* ---------- liste ---------- */
const typeLine = m => [m.aircraft || 'Uçak tipi yok', m.manual, m.rev && 'Rev ' + m.rev, m.reg].filter(Boolean).join(' · ');
const heading = m => [m.ref, m.subject].filter(Boolean).join('  ') || m.title;

function docRow(d, old = false) {
  const m = d.meta;
  return el('button', { className: 'row', onclick: () => { closeSheet(); openDoc(d); } },
    el('div', { className: 'main' }, el('b', { textContent: heading(m) }),
      (m.ref || m.subject) && el('small', { textContent: m.title }),
      el('small', { className: old ? 'warn' : '', textContent: typeLine(m) + (old ? ' · eski revizyon veya baskı' : '') })));
}

function chips(box, key, values) {
  box.hidden = values.length < 2;
  box.replaceChildren(...['', ...values].map(v => {
    const b = el('button', { textContent: v || (key === 'aircraft' ? 'Tüm tipler' : 'Tümü'), onclick: () => { filter[key] = v; localStorage[key] = v; drawList(); } });
    b.setAttribute('aria-pressed', filter[key] === v); return b;
  }));
}

function matches(d) {
  const m = d.meta, q = filter.q.trim();
  if ((filter.aircraft && m.aircraft !== filter.aircraft) || (filter.manual && m.manual !== filter.manual)) return false;
  if (!q) return true;
  const raw = Object.values(m).join(' ') + ' ' + d.name;
  if (/^[\d\s-]+$/.test(q)) return m.ref.replace(/\D/g, '').startsWith(q.replace(/\D/g, '') || '-') || raw.includes(q);
  const hay = raw.toLocaleLowerCase('tr') + ' ' + raw.toLowerCase();
  return q.split(/\s+/).every(w => hay.includes(w.toLocaleLowerCase('tr')) || hay.includes(w.toLowerCase()));
}

function drawList() {
  const uniq = (list, k) => [...new Set(list.map(d => d.meta[k]).filter(Boolean))].sort();
  const types = uniq(docs, 'aircraft'); if (!types.includes(filter.aircraft)) filter.aircraft = '';
  const manuals = uniq(docs.filter(d => !filter.aircraft || d.meta.aircraft === filter.aircraft), 'manual');
  if (!manuals.includes(filter.manual)) filter.manual = '';
  chips($('aircraft'), 'aircraft', types); chips($('manual'), 'manual', manuals);

  const list = $('list'); list.replaceChildren();
  if (!docs.length) {
    list.append(el('div', { className: 'empty' }, el('strong', { textContent: 'Henüz doküman yok' }),
      'Portaldan indirdiğin PDF’leri ekle. Uygulama referansı, uçak tipini ve revizyonu PDF’ten okur.',
      button('PDF ekle', '', () => platform.pick()), button('Portala git', 'alt', () => tab('portals'))));
    return;
  }
  const { current, old } = splitRevisions(docs), shown = current.filter(matches), oldShown = old.filter(matches);
  const groups = new Map();
  for (const d of shown) {
    const m = d.meta, g = !isComplete(m) ? 'Bilgisi eksik' : m.ref ? 'Bölüm ' + m.ref.slice(0, 2) : 'Referanssız';
    if (!groups.has(g)) groups.set(g, new Map());
    const k = m.ref ? [m.aircraft, m.manual, m.ref].join('|') : d.id, sub = groups.get(g);
    sub.set(k, [...(sub.get(k) || []), d]);
  }
  const name = r => r[0].meta.ref || r[0].meta.title;
  for (const g of [...groups.keys()].sort((a, b) => a.localeCompare(b, 'tr'))) {
    const rows = [...groups.get(g).values()].sort((a, b) => name(a).localeCompare(name(b), 'tr', { numeric: true }));
    list.append(el('h2', { textContent: g }), el('div', { className: 'group' }, ...rows.map(r => r.length === 1 ? docRow(r[0]) : refRow(r))));
  }
  if (oldShown.length) list.append(el('h2', { textContent: 'Eski revizyon ve baskılar' }), el('div', { className: 'group' }, ...oldShown.map(d => docRow(d, true))));
  if (!shown.length && !oldShown.length) {
    list.append(el('div', { className: 'empty' }, el('strong', { textContent: 'Sonuç yok' }),
      'Bu doküman eklenmemiş ya da seçili uçak tipinde bulunmuyor.', button('Portala git', 'alt', () => tab('portals'))));
  }
}
function refRow(group) {
  const m = group[0].meta;
  return el('button', { className: 'row', onclick: () => choose(m.ref, group, `${m.aircraft} ${m.manual}`) },
    el('div', { className: 'main' }, el('b', { textContent: m.ref }),
      el('small', { textContent: [...new Set(group.map(d => d.meta.title))].join(', ') }), el('small', { textContent: typeLine(m) })),
    el('span', { className: 'end', textContent: group.length + ' PDF' }));
}
function choose(title, list, text, warn) {
  const rows = [...list].sort((a, b) => a.meta.subject.localeCompare(b.meta.subject, 'en', { numeric: true }));
  sheet(el('h3', { textContent: title }), el('p', { textContent: text }), warn && el('div', { className: 'note', textContent: warn }),
    el('div', { className: 'group' }, ...rows.map(d => docRow(d))), button('Vazgeç', 'alt', closeSheet));
}

/* ---------- görüntüleyici ---------- */
const viewer = new Viewer($('v-scroll'), $('v-pages'), {
  onPage: (n, t) => { $('v-page').textContent = `Sayfa ${n} / ${t}`; },
  refState: ref => {
    const cur = stack.at(-1)?.doc; if (!cur) return 'self';
    const r = resolveRef(ref, docs, cur);
    if (r.type === 'missing' || r.type === 'other-aircraft' || r.subjectMissing) return 'missing';
    return r.doc?.id === cur.id || (!ref.subject && r.docs?.every(d => d.id === cur.id)) ? 'self' : 'ok';
  },
  onRef: ref => {
    const cur = stack.at(-1).doc, r = resolveRef(ref, docs, cur);
    const label = [r.manual, ref.ref, ref.subject].filter(Boolean).join(' '), type = cur.meta.aircraft || 'Bu uçak tipi';
    if (r.type === 'open') return openDoc(r.doc);
    if (r.type === 'choose') return choose(label, r.docs, type, r.subjectMissing && `${ref.subject} eklenmemiş. Aynı referansın eklenmiş diğer bölümleri:`);
    if (r.type === 'other-aircraft') return choose(label, r.docs, `${type} için eklenmemiş.`, 'Aşağıdakiler başka uçak tiplerine ait. Uygulanabilirliğini kontrol etmeden kullanma.');
    const portal = PORTALS.find(p => p.key === cur.meta.maker.toLowerCase());
    return sheet(el('h3', { textContent: label }), el('p', { textContent: `${type} için bu doküman telefona eklenmemiş.` }),
      portal && button(`${portal.name} portalını Chrome’da aç`, '', () => { closeSheet(); platform.openPortal(portal.key); }),
      button('PDF ekle', 'alt', () => { closeSheet(); platform.pick(); }), button('Vazgeç', 'alt', closeSheet));
  },
});

async function openDoc(d, view) {
  if (!view) {
    const top = stack.at(-1);
    if (top) top.view = viewer.state();
    stack.push({ doc: d });
  }
  const m = d.meta, isOld = splitRevisions(docs).old.includes(d), age = ageDays(m.printDate);
  $('viewer').hidden = false; $('v-search').hidden = true; $('v-page').textContent = 'Açılıyor…';
  $('v-ref').textContent = heading(m); $('v-name').textContent = m.ref || m.subject ? m.title : d.name;
  $('v-rev').textContent = [m.aircraft || 'Uçak tipi bilinmiyor', m.reg, m.manual,
    m.rev && `Rev ${m.rev}${m.revDate ? ` (${date(m.revDate)})` : ''}`,
    m.printDate && `Baskı ${date(m.printDate)}${age > 30 ? `, ${age} gün önce` : ''}`,
    isOld && 'ESKİ REVİZYON VEYA BASKI'].filter(Boolean).join(' · ');
  $('v-rev').classList.toggle('warn', isOld || !m.aircraft || age > 30);
  try { await viewer.open(platform.url(d), view); } catch (e) {
    if (stack.at(-1)?.doc !== d) return;
    console.error(e); toast(e?.name === 'PasswordException' ? 'Bu PDF parola korumalı, açılamadı.' : 'PDF açılamadı.');
    popDoc();
  }
}
function popDoc() {
  stack.pop();
  const top = stack.at(-1);
  if (top) openDoc(top.doc, top.view || {}); else { viewer.close(); $('viewer').hidden = true; drawList(); }
}
function back() {
  if (!$('sheet-bg').hidden) { closeSheet(); return true; }
  if (!$('viewer').hidden) {
    if (!$('v-search').hidden) { $('v-search').hidden = true; viewer.find(''); } else popDoc();
    return true;
  }
  if ($('lib').hidden) { tab('lib'); return true; }
  return false;
}
window.appBack = back;
$('v-back').onclick = () => popDoc();
$('v-in').onclick = () => viewer.setZoom(viewer.zoom * 1.4);
$('v-out').onclick = () => viewer.setZoom(viewer.zoom / 1.4);
$('v-more').onclick = () => editDoc(stack.at(-1).doc);
$('v-find').onclick = () => {
  const box = $('v-search'); box.hidden = !box.hidden; $('v-count').textContent = ''; lastFind = null;
  if (box.hidden) viewer.find(''); else { $('v-q').focus(); $('v-q').select(); }
};
let lastFind = null;
async function doFind(dir) {
  const q = $('v-q').value;
  if (q !== lastFind || !viewer.finds) {
    lastFind = q; $('v-count').textContent = '…';
    const n = await viewer.find(q); if (n === null) return;
    if (!n) { $('v-count').textContent = q.trim() ? 'Yok' : ''; return; }
    dir = 1;
  }
  const at = viewer.step(dir); $('v-count').textContent = at ? `${at} / ${viewer.finds.length}` : 'Yok';
}
$('v-search').onsubmit = e => { e.preventDefault(); $('v-q').blur(); doFind(1); };
$('v-prev').onclick = () => doFind(-1);

/* ---------- doküman bilgisi ---------- */
const FIELDS = { maker: 'Üretici', aircraft: 'Uçak tipi (ör. 737-9)', manual: 'El kitabı (ör. SRM)', ref: 'Referans (ör. 54-10-01)', subject: 'Bölüm (ör. ALLOWABLE DAMAGE 1)', title: 'Başlık', rev: 'Revizyon' };
function editDoc(d, note) {
  const m = d.meta;
  const form = el('form', {}, el('h3', { textContent: 'Doküman bilgisi' }), el('p', { textContent: d.name }), note && el('div', { className: 'note', textContent: note }));
  for (const k in FIELDS) {
    const input = k === 'maker'
      ? el('select', { name: k }, ...['', 'Boeing', 'Airbus'].map(v => el('option', { value: v, textContent: v || 'Seç' })))
      : el('input', { name: k, autocomplete: 'off' });
    input.value = m[k] || ''; form.append(el('label', {}, FIELDS[k], input));
  }
  const del = button('Bu PDF’i uygulamadan sil', 'del', () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Silmek için tekrar dokun'; return; }
    docs = docs.filter(x => x !== d); save(); platform.remove(d); closeSheet();
    for (let i = stack.length; i--;) if (stack[i].doc === d) stack.splice(i, 1);
    stack.push(null); popDoc(); drawList();
  });
  form.append(button('Kaydet', '', null, 'submit'), button('Vazgeç', 'alt', closeSheet), del);
  form.onsubmit = e => {
    e.preventDefault(); const f = new FormData(form);
    for (const k in FIELDS) m[k] = f.get(k).trim();
    for (const k of ['manual', 'subject']) m[k] = m[k].toUpperCase();
    save(); closeSheet(); drawList();
    if (stack.at(-1)?.doc === d) openDoc(d, viewer.state());
  };
  sheet(form);
}

/* ---------- içe aktarma ---------- */
async function importFiles(files) {
  const added = []; let dup = 0, bad = 0, last;
  for (const f of files) {
    const known = docs.find(d => d.id === f.id);
    if (known) { dup++; last = known; continue; }
    let meta = emptyMeta(f.name.replace(/\.pdf$/i, '')), pdf;
    try {
      pdf = await openPdf(platform.url(f));
      meta = parseDoc((await pageText(await pdf.getPage(1))).text, f.name);
    } catch (e) {
      console.error(f.name, e); bad++; platform.remove(f); continue;
    } finally { pdf?.loadingTask.destroy(); }
    const d = { id: f.id, file: f.file, name: f.name, addedAt: Date.now(), meta };
    docs.push(d); added.push(d);
  }
  if (added.length) save();
  tab('lib'); drawList();
  const one = files.length === 1 && (added[0] || last);
  if (one) {
    if (stack.at(-1)?.doc !== one) openDoc(one);
    if (added.length && !isComplete(one.meta)) editDoc(one, 'Bu PDF’in uçak tipi veya referansı okunamadı. Referanstan açılabilmesi için doldur.');
    return;
  }
  viewer.relink();
  const missing = added.filter(d => !isComplete(d.meta)).length;
  toast([added.length && `${added.length} PDF eklendi`, dup && `${dup} tanesi zaten vardı`, missing && `${missing} tanesinin bilgisi eksik`, bad && `${bad} dosya açılamadı (bozuk veya parola korumalı)`].filter(Boolean).join(', '));
}
let importing = Promise.resolve();
window.onNativeImport = files => (importing = importing.then(() => importFiles(files)).catch(e => { console.error(e); toast('İçe aktarma başarısız oldu.'); }));
window.onNativeResume = () => drawPortals();
window.onNativeMessage = toast;

/* ---------- portallar ---------- */
function drawPortals() {
  const auto = platform.autoImport();
  $('portal-list').replaceChildren(
    ...PORTALS.map(p => el('div', { className: 'card' }, el('h3', { textContent: p.name }), el('p', { textContent: p.host }), button('Chrome’da aç', '', () => platform.openPortal(p.key)))),
    el('div', { className: 'card' }, el('h3', { textContent: 'İndirileni otomatik aç' }),
      el('p', { textContent: auto
        ? 'Açık. Portaldan indirdiğin PDF, uygulamaya döndüğünde eklenip açılır. Yalnızca portalı açtıktan sonra İndirilenler klasörüne gelen PDF’lere bakılır.'
        : 'Kapalı. Açarsan portaldan indirdiğin PDF, uygulamaya döndüğünde kendiliğinden eklenip açılır. Android bunun için dosyalara erişim izni ister. İzin vermezsen PDF’i Chrome’dan Paylaş ile gönderebilirsin.' }),
      button(auto ? 'İzni yönet' : 'İzin ver', 'alt', () => platform.requestAutoImport())),
    el('div', { className: 'card' }, el('p', { textContent: 'Giriş gerçek Chrome’da yapılır, uygulama şifreni görmez. Buradaki dokümanlar birer kopyadır. İşlemden önce güncel revizyonu portaldan doğrula.' })));
}
function tab(name) {
  for (const t of ['lib', 'portals']) {
    $(t).hidden = t !== name;
    const b = document.querySelector(`[data-tab=${t}]`);
    if (t === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
}
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => tab(b.dataset.tab); });
$('add').onclick = () => platform.pick();
$('q').oninput = e => { filter.q = e.target.value; drawList(); };
$('q').onkeydown = e => { // tam referans yazıp Enter'a basınca doğrudan aç
  if (e.key !== 'Enter') return;
  e.target.blur();
  const r = $('list').querySelectorAll('.row'); if (r.length === 1) r[0].click();
};
drawList(); drawPortals(); platform.ready();
