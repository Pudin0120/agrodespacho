/* Cache only anonymous, versioned static field assets. No APIs, HTML from ERP, cookies or auth responses. */
const CACHE='agro-field-shell-v13';
const ASSETS=['/field/index.html','/field/app.js','/field/vault.js','/field/photos.js','/field/commercial.js','/field/field-ui.js','/field/style.css','/field/icon.svg','/field/manifest.webmanifest'];
const allowed=new Set(ASSETS);
const types={
 '.html':['text/html'],
 '.js':['text/javascript','application/javascript'],
 '.css':['text/css'],
 '.svg':['image/svg+xml'],
 '.webmanifest':['application/manifest+json','application/json']
};
function validAsset(path,response){
 const ext=path.slice(path.lastIndexOf('.'));
 const mime=(response.headers.get('Content-Type')||'').split(';',1)[0].trim().toLowerCase();
 return response.status===200&&response.type==='basic'&&!response.redirected&&!response.headers.has('Set-Cookie')&&types[ext]?.includes(mime);
}
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{try{const cache=await caches.open(CACHE);for(const path of ASSETS){const response=await fetch(new Request(path,{credentials:'omit',cache:'reload',redirect:'error'}));if(!validAsset(path,response))throw new Error('Static asset unavailable or invalid');await cache.put(path,response);} }catch(e){await caches.delete(CACHE);throw e;} })());
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith('agro-field-shell-')&&name!==CACHE)await caches.delete(name);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==self.location.origin||!allowed.has(u.pathname))return;
 if(u.search&&u.pathname!=='/field/index.html')return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE),cached=await cache.match(u.pathname);if(cached&&validAsset(u.pathname,cached))return cached;return new Response('Recurso local no disponible. Conéctate y actualiza la aplicación.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});})());
});
