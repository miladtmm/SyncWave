const CACHE_PREFIX='syncwave-shell-';
const CACHE_NAME=CACHE_PREFIX+'v2';
const BASE=new URL('./',self.location.href);
const ASSETS=['','index.html','styles.css','app.js','manifest.webmanifest','icon.svg'].map(path=>new URL(path,BASE).href);

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET') return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin) return;
  event.respondWith((async()=>{
    const cached=await caches.match(event.request);
    if(cached) return cached;
    const response=await fetch(event.request);
    if(response.ok && url.pathname.startsWith(new URL('./',BASE).pathname)){
      const cache=await caches.open(CACHE_NAME);
      await cache.put(event.request,response.clone());
    }
    return response;
  })());
});