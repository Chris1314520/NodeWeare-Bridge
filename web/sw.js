// Minimal network-first Service Worker for PWA installability without stale-cache traps.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {
  // Pass through to network; real-time E2EE WebSocket + API must stay fresh.
});
