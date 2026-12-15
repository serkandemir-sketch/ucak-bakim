import * as pdfjs from './vendor/pdfjs/pdf.min.mjs';
import { findRefs } from './refs.js';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
const V = new URL('./vendor/pdfjs/', import.meta.url).href;

export const openPdf = url => pdfjs.getDocument({
  url, cMapUrl: V + 'cmaps/', standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/', verbosity: 0,
}).promise;

export async function pageText(page) {
  const { items } = await page.getTextContent();
  let text = ''; const spans = [];
  for (const it of items) {
    if (it.str === undefined) continue;
    spans.push({ start: text.length, it });
    text += it.str + (it.hasEOL ? '\n' : '');
  }
  return { text, spans };
}

const measure = document.createElement('canvas').getContext('2d');
measure.font = '20px sans-serif';
const frac = (s, n) => measure.measureText(s.slice(0, n)).width / (measure.measureText(s).width || 1);

/** Metin aralığının sayfadaki yeri (sayfanın yüzdesi olarak). */
function rects({ spans }, index, length, vp) {
  const out = [], end = index + length;
  for (const { start, it } of spans) {
    const a = Math.max(index, start), b = Math.min(end, start + it.str.length);
    if (a >= b || !it.width) continue;
    const [m0, m1, m2, m3, x, y] = it.transform, n = Math.hypot(m0, m1) || 1, h = Math.hypot(m2, m3) || 1;
    const ux = m0 / n, uy = m1 / n, vx = m2 / h, vy = m3 / h;
    const s = frac(it.str, a - start) * it.width, e = frac(it.str, b - start) * it.width;
    const pts = [[s, -0.22 * h], [e, -0.22 * h], [s, 0.85 * h], [e, 0.85 * h]]
      .map(([u, v]) => vp.convertToViewportPoint(x + ux * u + vx * v, y + uy * u + vy * v));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const l = Math.min(...xs), t = Math.min(...ys);
    out.push({ left: l / vp.width * 100, top: t / vp.height * 100, width: (Math.max(...xs) - l) / vp.width * 100, height: (Math.max(...ys) - t) / vp.height * 100 });
  }
  return out;
}
const place = (el, r) => { for (const k in r) el.style[k] = r[k] + '%'; return el; };

export class Viewer {
  constructor(scroller, content, { onRef, refState, onPage }) {
    Object.assign(this, { scroller, content, onRef, refState, onPage, zoom: 1, pages: [], gen: 0 });
    this.io = new IntersectionObserver(es => es.forEach(e => {
      const p = e.target._p; p.near = e.isIntersecting;
      if (p.near) this.render(p); else this.release(p);
    }), { root: scroller, rootMargin: '700px 200px' });
    scroller.addEventListener('scroll', () => this.reportPage(), { passive: true });
    new ResizeObserver(() => {
      if (this.pages.length && scroller.clientWidth && scroller.clientWidth !== this.fitWidth) this.setZoom(this.zoom);
    }).observe(scroller);
    // Satırlar sık olduğunda komşu referans açılmasın: dokunulan noktaya en yakın olan seçilir
    content.addEventListener('click', e => {
      if (!e.detail && e.target._ref) { this.onRef(e.target._ref); return; } // klavye
      let best = null, min = 14;
      for (const b of e.target.closest('.page')?.querySelectorAll('.ref') || []) {
        const r = b.getBoundingClientRect();
        const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right), dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
        const d = Math.hypot(dx, dy) + Math.abs(e.clientY - (r.top + r.bottom) / 2) / 1000;
        if (d < min) { min = d; best = b; }
      }
      if (best) this.onRef(best._ref);
    });
    this.gestures();
  }

  async open(url, { zoom = 1, top = 0, left = 0 } = {}) {
    this.close(); const gen = ++this.gen;
    const pdf = await openPdf(url);
    if (gen !== this.gen) { pdf.loadingTask.destroy(); return; }
    this.pdf = pdf; this.zoom = zoom;
    const loaded = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
    if (gen !== this.gen) return;
    this.pages = loaded.map((page, i) => {
      const el = document.createElement('div'); el.className = 'page';
      const p = { n: i + 1, page, el, vp: page.getViewport({ scale: 1 }) }; el._p = p; return p;
    });
    this.layout();
    this.content.replaceChildren(...this.pages.map(p => p.el));
    this.scroller.scrollTo(left, top);
    this.pages.forEach(p => this.io.observe(p.el));
    this.reportPage();
  }

  close() {
    this.gen++; this.io.disconnect(); this.pages.forEach(p => this.release(p)); this.pages = [];
    this.content.replaceChildren(); this.pdf?.loadingTask.destroy(); this.pdf = null; this.finds = null;
  }
  state() { return { zoom: this.zoom, top: this.scroller.scrollTop, left: this.scroller.scrollLeft }; }

  layout() {
    this.fitWidth = this.scroller.clientWidth;
    for (const p of this.pages) {
      p.scale = (Math.min(this.fitWidth, 1100) / p.vp.width) * this.zoom;
      p.el.style.width = p.vp.width * p.scale + 'px'; p.el.style.height = p.vp.height * p.scale + 'px';
    }
  }

  setZoom(z, cx = this.scroller.clientWidth / 2, cy = this.scroller.clientHeight / 2) {
    const box = this.scroller.getBoundingClientRect();
    const at = this.pages.find(p => p.el.getBoundingClientRect().bottom >= box.top + cy) || this.pages.at(-1);
    if (!at) return;
    const r = at.el.getBoundingClientRect(), fx = (box.left + cx - r.left) / r.width, fy = (box.top + cy - r.top) / r.height;
    this.zoom = Math.min(6, Math.max(1, z)); this.layout();
    const q = at.el.getBoundingClientRect();
    this.scroller.scrollBy(q.left + fx * q.width - (box.left + cx), q.top + fy * q.height - (box.top + cy));
    this.pages.forEach(p => p.near && this.render(p));
  }

  text(p) { return p.text ||= pageText(p.page); }

  async render(p) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const want = Math.min(p.scale * dpr, Math.sqrt(16e6 / (p.vp.width * p.vp.height)));
    if (p.want === want) return;
    p.task?.cancel(); p.want = want;
    const vp = p.page.getViewport({ scale: want }), canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
    const task = p.task = p.page.render({ canvas, viewport: vp });
    try { await task.promise; } catch (e) {
      if (p.task === task) p.want = 0;
      if (e?.name !== 'RenderingCancelledException') console.error('sayfa', p.n, e);
      return;
    }
    if (p.task !== task) return;
    p.el.querySelector('canvas')?.remove(); p.el.prepend(canvas);
    if (!p.linked) { p.linked = true; this.link(p); }
  }
  release(p) { p.task?.cancel(); p.task = null; p.want = 0; p.el.querySelector('canvas')?.remove(); }

  async link(p) {
    const t = await this.text(p);
    for (const ref of findRefs(t.text)) {
      const state = this.refState(ref); if (state === 'self') continue;
      for (const r of rects(t, ref.index, ref.length, p.vp)) {
        const b = place(document.createElement('button'), r);
        b.className = 'ref' + (state === 'missing' ? ' off' : '');
        b.setAttribute('aria-label', `${ref.manual} ${ref.ref} ${ref.subject}`.trim());
        b._ref = ref; p.el.append(b);
      }
    }
  }
  relink() {
    for (const p of this.pages) {
      p.el.querySelectorAll('.ref').forEach(e => e.remove());
      if (p.linked) this.link(p);
    }
  }

  async find(query) {
    this.content.querySelectorAll('.hit').forEach(e => e.remove());
    const q = query.trim().toLowerCase(), gen = this.gen, mine = this.finds = []; this.findAt = -1;
    if (!q) return 0;
    for (const p of this.pages) {
      const t = await this.text(p);
      if (gen !== this.gen || mine !== this.finds) return null;
      const s = t.text.replace(/\n/g, ' ').toLowerCase();
      for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) mine.push({ p, t, i, n: q.length });
    }
    return mine.length;
  }
  step(dir) {
    if (!this.finds?.length) return 0;
    this.findAt = (this.findAt + dir + this.finds.length) % this.finds.length;
    const f = this.finds[this.findAt];
    this.content.querySelectorAll('.hit').forEach(e => e.remove());
    for (const r of rects(f.t, f.i, f.n, f.p.vp)) {
      const h = place(document.createElement('div'), r); h.className = 'hit'; f.p.el.append(h);
    }
    const a = (f.p.el.querySelector('.hit') || f.p.el).getBoundingClientRect(), b = this.scroller.getBoundingClientRect();
    this.scroller.scrollBy(a.left - b.left - b.width / 3, a.top - b.top - b.height / 3);
    return this.findAt + 1;
  }

  reportPage() {
    const b = this.scroller.getBoundingClientRect(), mid = b.top + b.height / 2;
    const p = this.pages.find(p => p.el.getBoundingClientRect().bottom >= mid) || this.pages.at(-1);
    if (p) this.onPage(p.n, this.pages.length);
  }

  gestures() {
    const s = this.scroller; let g = null, tap = 0;
    const two = e => {
      const [a, b] = e.touches, r = s.getBoundingClientRect();
      return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top };
    };
    s.addEventListener('touchstart', e => { if (e.touches.length === 2) g = { ...two(e), k: 1 }; }, { passive: true });
    s.addEventListener('touchmove', e => {
      if (!g) { tap = 0; return; }
      if (e.touches.length !== 2) return;
      e.preventDefault();
      g.k = Math.min(6 / this.zoom, Math.max(1 / this.zoom, two(e).d / g.d));
      this.content.style.transformOrigin = `${g.x + s.scrollLeft}px ${g.y + s.scrollTop}px`;
      this.content.style.transform = `scale(${g.k})`;
    }, { passive: false });
    const end = e => {
      if (g) {
        if (e.touches.length >= 2) return;
        const { k, x, y } = g; g = null; tap = 0;
        this.content.style.transform = ''; if (k !== 1) this.setZoom(this.zoom * k, x, y);
        return;
      }
      if (e.type !== 'touchend' || e.target.closest('.ref')) return;
      const t = e.changedTouches[0], r = s.getBoundingClientRect();
      if (Date.now() - tap < 300) { tap = 0; this.setZoom(this.zoom > 1.2 ? 1 : 2.4, t.clientX - r.left, t.clientY - r.top); } else tap = Date.now();
    };
    s.addEventListener('touchend', end); s.addEventListener('touchcancel', end);
  }
}
