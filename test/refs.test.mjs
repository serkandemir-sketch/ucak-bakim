import test from 'node:test'; import assert from 'node:assert/strict';
import { parseDoc, findRefs, resolveRef, splitRevisions, isComplete, isoDate } from '../www/refs.js';

const boeing = `PROCEDURE-54-10-01/ALLOWABLE\nDAMAGE 1\nLast Update: 10 Jul 2026\n737-9 - SRM\nD634A242\nRev 26, 10 Jul 2026\nPrinted by Toolbox: 19 Oct 2026, 20:23:30 UTC\nNote: x\nEffectivity : ALL\nStructural Repair Manual\nInlet Cowl Skins\nALL\nALLOWABLE DAMAGE 1 - Inlet Cowl Skins\n1. Applicability\nRegistry Number : TC-LYA`;
const doc = (aircraft, manual, ref, subject, rev = '26', printDate = '2026-10-19') =>
  ({ id: [aircraft, manual, ref, subject, rev, printDate].join(), meta: { maker: 'Boeing', aircraft, manual, ref, subject, title: 't', rev, revDate: '', printDate } });

test('Boeing kimliği', () => {
  assert.deepEqual(parseDoc(boeing, 'abc.pdf'), { maker: 'Boeing', aircraft: '737-9', manual: 'SRM', ref: '54-10-01', subject: 'ALLOWABLE DAMAGE 1', title: 'Inlet Cowl Skins', rev: '26', revDate: '2026-07-10', printDate: '2026-10-19', printTime: '20:23:30', reg: 'TC-LYA' });
});
test('Airbus kimliği', () => {
  const m = parseDoc('CUSTOMIZATION AIRCRAFT TYPES DOCTYPES REVISION DATE REVISION NUMBER TITLE\nA321neo ACF SRM 01-Aug-2026 37 Aircraft Cross Reference Table - MSN range From 07877 To 11567\nPrint date: 2026-10-18 11:30:13', 'x.pdf');
  assert.equal(m.aircraft, 'A321neo ACF'); assert.equal(m.rev, '37'); assert.equal(m.printDate, '2026-10-18'); assert.ok(isComplete(m));
});
test('okunamayan doküman elle sorulur', () => {
  const m = parseDoc('', 'body stations.pdf'); assert.equal(m.title, 'body stations'); assert.ok(!isComplete(m));
});
test('referanslar kendi el kitabıyla bulunur', () => {
  const r = findRefs('Refer to SUBJECT 51-10-02. as given in SOPM\n20-44-04. AMM PAGEBLOCK\n51-21-00/701. 737 NDT Part 1, 51-01-00, see 54-10-01/ALLOWABLE\nDAMAGE 2 and 54-10-01/IDENTIFICATION 1,\nFigure 3. TASK 53-00-00-300-802-A 2026-10-18 18-10-2026');
  assert.deepEqual(r.map(x => [x.ref, x.manual, x.subject]), [['51-10-02', '', ''], ['20-44-04', 'SOPM', ''], ['51-21-00', 'AMM', ''], ['51-01-00', 'NDT', ''], ['54-10-01', '', 'ALLOWABLE DAMAGE 2'], ['54-10-01', '', 'IDENTIFICATION 1'], ['53-00-00-300-802-A', '', '']]);
});
test('eşleme: tek sonuç açılır, çok sonuç sorulur, başka tip açılmaz', () => {
  const a = doc('737-9', 'SRM', '54-10-01', 'ALLOWABLE DAMAGE 1'), b = doc('737-9', 'SRM', '54-10-01', 'IDENTIFICATION 1'), c = doc('737-8', 'SRM', '51-10-02', ''), d = doc('737-9', 'SRM', '20-30-03', '');
  const docs = [a, b, c, d], t = (ref, manual = '', subject = '') => resolveRef({ ref, manual, subject }, docs, a);
  assert.equal(t('54-10-01', '', 'IDENTIFICATION 1').doc, b);
  assert.equal(t('54-10-01').type, 'choose');
  assert.equal(t('54-10-01', '', 'REPAIR 1').subjectMissing, true);
  assert.equal(t('51-10-02').type, 'other-aircraft');
  assert.equal(t('20-30-03', 'SOPM').type, 'missing');
  assert.equal(t('20-30-03').doc, d);
});
test('yalnızca en yeni revizyon güncel sayılır', () => {
  const o = doc('737-9', 'SRM', '54-10-01', 'REPAIR 1', '9'), n = doc('737-9', 'SRM', '54-10-01', 'REPAIR 1', '26');
  assert.deepEqual(splitRevisions([n, o]), { current: [n], old: [o] });
});
test('aynı gün alınan iki baskıdan geç olanı güncel', () => {
  const a = doc('737-9', 'SRM', '54-10-01', 'REPAIR 1'), b = structuredClone(a); a.meta.printTime = '20:23:30'; b.meta.printTime = '20:21:26'; b.addedAt = 9;
  assert.deepEqual(splitRevisions([a, b]).current, [a]);
});
test('tarih', () => assert.equal(isoDate('01-Aug-2026'), '2026-08-01'));
