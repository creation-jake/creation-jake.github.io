// 로또 번호 추첨기 서비스 워커 (버전 dcdcacb8ea66)
const CACHE = 'lotto-dcdcacb8ea66';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'lotto-core.js', 'sync-core.js', 'remote.js', 'qr-core.js', 'qr-view.js', 'qr-scanner.min.js', 'qr-scanner-worker.min.js', 'qr-scanner.LICENSE.txt', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // 브라우저가 갖고 있던 옛 파일을 쓰지 않고 서버에서 새로 받아 담는다
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lotto-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  // 다른 사이트(동행복권, 글꼴)로 가는 요청과 GET이 아닌 요청은 건드리지 않는다
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      // 인터넷이 끊겼을 때만, 지금 버전 저장소에 담아 둔 것을 쓴다
      .catch(() =>
        caches
          .open(CACHE)
          .then((cache) => cache.match(request, { ignoreSearch: true }).then((hit) => hit || cache.match('index.html'))),
      ),
  );
});
