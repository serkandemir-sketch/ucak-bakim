// Android köprüsü. Tarayıcıda (geliştirme) aynı arayüzü dev sunucusu sağlar.
const A = window.AndroidBridge;
export const platform = A ? {
  load: () => JSON.parse(A.loadIndex() || '[]'),
  save: docs => A.saveIndex(JSON.stringify(docs)),
  url: d => '/docs/' + encodeURIComponent(d.file),
  pick: () => A.pickFiles(),
  openPortal: key => A.openPortal(key),
  remove: d => A.deleteDoc(d.file),
  autoImport: () => A.hasDownloadAccess(),
  requestAutoImport: () => A.requestDownloadAccess(),
  ready: () => A.ready(),
} : {
  load: () => JSON.parse(localStorage.docs || '[]'),
  save: docs => { localStorage.docs = JSON.stringify(docs); },
  url: d => '/dev-docs/' + encodeURIComponent(d.file),
  pick: async () => window.onNativeImport(await (await fetch('/dev-list')).json()),
  openPortal: key => console.log('portal', key),
  remove() {}, autoImport: () => false, requestAutoImport() {}, ready() {},
};
