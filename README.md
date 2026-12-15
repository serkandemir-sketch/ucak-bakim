# Uçak Bakım

Referans seçince bakım dokümanını doğrudan PDF olarak açan Android uygulaması.

- Portallar (MyBoeingFleet, w3.airbus.com) gerçek Chrome'da açılır; uygulama giriş bilgisi görmez ve internet izni istemez.
- PDF'in uçak tipi, el kitabı, referans ve revizyonu ilk sayfasından okunur (`www/refs.js`).
- Başka uçak tipinin dokümanı kendiliğinden açılmaz; eski revizyonlar ayrı gösterilir.
- Bakım dokümanları bu depoya konmaz (`.gitignore`).

`npm install`, `npm test`, `npm run dev -- <PDF klasörü>` (http://localhost:4173)
