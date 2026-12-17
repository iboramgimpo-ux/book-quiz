// 최소 서비스워커: 홈 화면 앱 설치(PWA)용. 파일을 따로 저장하지 않고 항상 최신 사이트를 불러옵니다.
// v3 (2026-12-17): 결제 관리 대표자녀 중심 형제 묶음·새 기본 문자 문구 반영 — 캐시 버전을 올려 새 버전이 바로 반영되게 합니다.
const SW_VERSION = 'v3-sibling-2026-12-17';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (e.data && (e.data === 'skipWaiting' || e.data.type === 'SKIP_WAITING')) self.skipWaiting();
});
self.addEventListener('fetch', () => {});
