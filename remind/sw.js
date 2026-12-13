const cacheName='ding-home-1'
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(['./','192.png','180.png','512.png','manifest.webmanifest','到点提醒.scriptable'])).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 if(!e.request.url.startsWith(self.registration.scope)||e.request.method!=='GET')return
 e.respondWith(fetch(e.request).catch(async()=> (await caches.open(cacheName)).match(e.request,{ignoreSearch:true})))
})
