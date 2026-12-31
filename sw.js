// Muscle Atlas 3D — Split-Cache Offline Service Worker
// 每次更新网页代码后，只需修改下方 APP_VERSION（例如 1.0.0 -> 1.0.1），
// 已安装到 iPhone / 安卓主屏幕的 App 就会自动提示“发现新版本，立即更新”。
// 重型 3D 模型资源单独存放在 ASSET_CACHE 中，日常更新代码无需重复下载 8 MB 模型！

const APP_VERSION = '2.4.2';
const CORE_CACHE = `muscle-atlas-core-v${APP_VERSION}`;
const ASSET_CACHE = 'muscle-atlas-assets-v1';

const CORE_FILES = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/main.js',
  './js/fitnessCatalog.js',
  './js/formGuides.js',
  './js/equipmentGuides.js',
  './js/planner.js',
  './js/forceLines.js',
  './js/paletteEngine.js',
  './js/poseSolver.js',
];

const ASSET_FILES = [
  './assets/human-muscle-rig.male.glb',
  './assets/human-muscle-rig.json',
  './assets/setup.pullup_bar.glb',
  './vendor/three.module.min.js',
  './vendor/OrbitControls.js',
  './vendor/GLTFLoader.js',
  './vendor/BufferGeometryUtils.js',
  './vendor/RoomEnvironment.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

function isHeavyAsset(url) {
  const p = url.pathname;
  return p.includes('/assets/') || p.includes('/vendor/') || p.includes('/icons/');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const coreCache = await caches.open(CORE_CACHE);
      await Promise.all(
        CORE_FILES.map(async (url) => {
          const resp = await fetch(new Request(url, { cache: 'reload' }));
          if (!resp.ok) throw new Error('Precache failed: ' + url);
          await coreCache.put(url, resp);
        })
      );

      // 仅缓存尚未存在的重型资源，版本升级时免重下 3D 模型；核心模型与引擎失败则中止安装以免误报离线就绪
      const assetCache = await caches.open(ASSET_CACHE);
      await Promise.all(
        ASSET_FILES.map(async (file) => {
          const hit = await assetCache.match(file, { ignoreSearch: true });
          if (hit) return;
          const isIcon = file.includes('/icons/');
          try {
            await assetCache.add(file);
          } catch (err) {
            if (isIcon) {
              console.warn('[SW] Optional icon precache skipped:', file, err);
            } else {
              throw err;
            }
          }
        })
      );
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          const isOldCore = key.startsWith('muscle-atlas-core-') && key !== CORE_CACHE;
          const isOldAsset = key.startsWith('muscle-atlas-assets-') && key !== ASSET_CACHE;
          const isLegacy = key.startsWith('kineatlas-');
          if (isOldCore || isOldAsset || isLegacy) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isHeavyAsset(url)) {
    // 3D 模型 / Three.js / 图标：缓存优先（秒开 + 省流量）
    event.respondWith(
      (async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        const resp = await fetch(req);
        if (resp && resp.ok) {
          const cache = await caches.open(ASSET_CACHE);
          await cache.put(req, resp.clone());
        }
        return resp;
      })()
    );
    return;
  }

  // 核心代码（HTML / CSS / JS / manifest）：网络优先，断网回退缓存
  event.respondWith(
    (async () => {
      try {
        const resp = await fetch(req, { cache: 'no-cache' });
        if (resp && resp.ok) {
          const cache = await caches.open(CORE_CACHE);
          await cache.put(req, resp.clone());
        }
        return resp;
      } catch {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return Response.error();
      }
    })()
  );
});
