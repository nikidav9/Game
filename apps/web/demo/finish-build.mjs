import {createHash} from 'node:crypto';
import {copyFile,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
const root=new URL('../dist/demo/',import.meta.url);
await mkdir(new URL('icons/',root),{recursive:true});
for(const size of [192,512]){
  const file='icons/icon-'+size+'.png';
  await copyFile(new URL('../public/'+file,import.meta.url),new URL(file,root));
}
const files=['index.html','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png',
  ...(await readdir(new URL('assets/',root))).sort().map(name=>'assets/'+name)];
const digest=createHash('sha256');
for(const file of files)digest.update(await readFile(new URL(file,root)));
const contentId=digest.digest('hex').slice(0,20);
await writeFile(new URL('.nojekyll',root),'');
await writeFile(new URL('sw.js',root),`const base=new URL(self.registration.scope);
const prefix='skilltools-demo:'+base.pathname+':', cacheName=prefix+'${contentId}';
const allowed=new Set(${JSON.stringify(files)}.map(path=>new URL(path,base).href));
const index=new URL('index.html',base).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 await cache.addAll([...allowed].map(url=>new Request(url,{credentials:'omit',cache:'reload',redirect:'error'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=='GET'||u.origin!==base.origin||u.search||req.headers.has('authorization'))return;
 const isHome=req.mode==='navigate'&&(u.href===base.href||u.href===index);
 if(isHome){event.respondWith(fetch(req).catch(async()=>await caches.match(index,{cacheName})||Response.error()));return;}
 if(allowed.has(u.href))event.respondWith(caches.match(u.href,{cacheName}).then(hit=>hit||fetch(req)));
});
`);
