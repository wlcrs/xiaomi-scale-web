import { assets, immutable } from "$app/manifest";
import { version } from "$app/env";
import { resolve } from "$app/paths";

declare const self: ServiceWorkerGlobalScope;

const appRoot = resolve("/");
const cachePrefix = `s400-pwa-${encodeURIComponent(appRoot)}-`;
const cacheName = `${cachePrefix}${version}`;
const files: string[] = [...new Set([appRoot, ...immutable.map(file => `${appRoot}${file.path}`), ...assets.map(file => `${appRoot}${file.path}`)])];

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
  if (event.request.mode === "navigate" && (url.pathname === appRoot || url.pathname === `${appRoot}index.html`)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(appRoot)) || fetch(event.request)));
  } else if (files.includes(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(url.pathname)) || fetch(event.request)));
  }
});
