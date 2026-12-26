import { assets, immutable, prerendered } from "$app/manifest";
import { version } from "$app/env";
import { resolve } from "$app/paths";

declare const self: ServiceWorkerGlobalScope;

const appRoot = resolve("/");
const cachePrefix = `s400-pwa-${encodeURIComponent(appRoot)}-`;
const cacheName = `${cachePrefix}${version}`;
const pageRoots = new Set<string>([appRoot, ...prerendered.map(page => resolve(page.path))]);
const files: string[] = [...new Set([
  ...pageRoots,
  ...immutable.map(file => `${appRoot}${file.path}`),
  ...assets.map(file => `${appRoot}${file.path}`)
])];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key))
  )));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.mode === "navigate") {
    const normalized = url.pathname.endsWith("/index.html")
      ? url.pathname.slice(0, -"index.html".length)
      : url.pathname.length > 1 && url.pathname.endsWith("/")
        ? url.pathname.slice(0, -1)
        : url.pathname;
    const target = pageRoots.has(url.pathname) ? url.pathname : pageRoots.has(normalized) ? normalized : null;
    if (target) {
      event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(target)) || fetch(event.request)));
      return;
    }
  }
  if (files.includes(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(url.pathname)) || fetch(event.request)));
  }
});
