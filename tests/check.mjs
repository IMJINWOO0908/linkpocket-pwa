import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extractMediaFromBody as parse, isAllowedUrl, MAX_DOWNLOAD_BYTES} from '../functions/_lib/ig.js';
import {onRequestGet as post} from '../functions/api/fetch.js';
import {onRequestGet as download} from '../functions/api/download.js';
import {onRequestGet as thumb} from '../functions/api/thumb.js';

const id='Abc12', jpg='https://a.cdninstagram.com/a.jpg', mp4='https://b.fbcdn.net/b.mp4';
const photo={display_url:jpg}, video={video_url:mp4,is_video:true};
const pair=[photo,video];
const json=JSON.stringify({code:id,carousel_media:pair});
const html='<script>'+JSON.stringify({'polaris.loginPage':1,contextJSON:json})+'</script>';
assert.deepEqual(parse(html,id).map(x=>x.url),[jpg,mp4]);
assert.equal(parse(json,'other').length,0);
assert.deepEqual(parse(JSON.stringify({shortcode:id,carousel_media:[],edge_sidecar_to_children:{edges:pair.map(node=>({node}))}}),id).map(x=>x.video),[false,true]);
assert.equal(parse(`/p/${id}/<img src='${jpg}?a=1&amp;b=2' class="a EmbeddedMediaImage">`,id)[0].url,jpg+'?a=1&b=2');
assert.equal(parse(JSON.stringify({code:id,is_video:true,...photo}),id).length,0);
for(const u of ['http://instagram.com','https://m.instagram.com','https://instagram.com:444','https://foo@instagram.com'])assert(!isAllowedUrl(u));
for(const u of [jpg,mp4])assert(isAllowedUrl(u,true));
const ctx=(path,params)=>({request:new Request('https://localhost/api/'+path+'?'+new URLSearchParams(params))});
const p=ctx('fetch',{id}), d=ctx('download',{url:jpg,name:'../bad.exe'});
globalThis.fetch=async()=>new Response(html);
assert.equal((await (await post(p)).json()).count,2);
for(const status of [401,403,429]){
 let calls=0;
 globalThis.fetch=async()=>{calls++;return new Response('',{status})};
 assert.equal((await post(p)).status,status===429?429:502);
 assert.equal(calls,1);
}
for(const [handler,c] of [[thumb,d],[download,d],[post,p]]){
 let calls=0;
 globalThis.fetch=async()=>Response.redirect(++calls===1?(handler===post?'https://instagram.com/':mp4):'https://example.org/');
 const r=await handler(c);
 assert.equal(r.status,502);assert.equal(calls,2);assert.match(r.headers.get('cache-control'),/no-store/);
}
globalThis.fetch=async()=>Response.redirect('https://www.instagram.com/accounts/login/');
assert.equal((await (await post(p)).json()).code,'login_required');
const headers={'Content-Type':'image/jpeg'};
globalThis.fetch=async()=>new Response('abc',{headers});
assert.match((await thumb(d)).headers.get('cache-control'),/no-store/);
const file=await download(d);
assert.match(file.headers.get('content-disposition'),/filename="linkpocket_media.jpg"/);
assert.equal(await file.text(),'abc');
globalThis.fetch=async()=>new Response('<html>',{headers:{'content-type':'text/html'}});
assert.equal((await download(d)).status,415);
globalThis.fetch=async()=>new Response('x',{headers:{...headers,'Content-Length':MAX_DOWNLOAD_BYTES+1}});
assert.equal((await download(d)).status,413);
const chunk=new Uint8Array(1024*1024);
for(const count of [100,101]){
 let n=0;
 globalThis.fetch=async()=>new Response(new ReadableStream({pull(c){if(n++<count)c.enqueue(chunk);else c.close()}}),{headers});
 const reader=(await download(d)).body.getReader();
 const drain=async()=>{let size=0;while(true){const {done,value}=await reader.read();if(done)return size;size+=value.length}};
 if(count===100)assert.equal(await drain(),MAX_DOWNLOAD_BYTES);
 else await assert.rejects(drain(),{code:'too_large'});
}
const app=readFileSync('public/app.js','utf8');
const {crc32,buildZip}=Function(app.slice(app.indexOf('const CRC_TABLE'),app.indexOf('function triggerBrowserDownload'))+';return {crc32,buildZip}')();
const data=new TextEncoder().encode('123456789');
assert.equal(crc32(data),0xcbf43926);
const zip=buildZip(['사진.jpg','clip.mp4'].map(filename=>({filename,data})));
const {spawnSync}=await import('node:child_process');
const check=spawnSync('python3',['-c','import io,sys,zipfile; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.namelist()==["사진.jpg","clip.mp4"] and all(i.compress_type==0 and z.read(i)==b"123456789" for i in z.infolist())'],{input:Buffer.from(await zip.arrayBuffer())});
assert.equal(check.status,0);
console.log('Parser, endpoints, redirects, limits, CRC32 and ZIP passed');

let canceled=false;
globalThis.fetch=async()=>new Response(new ReadableStream({
  pull(c){c.enqueue(chunk)},
  cancel(){canceled=true},
}),{headers});
await (await download(d)).body.cancel();
assert(canceled);
assert.equal((await thumb(d)).status,413);
globalThis.fetch=async()=>new Response('abc',{headers:{...headers,'Content-Length':'4'}});
await assert.rejects((await download(d)).arrayBuffer());
globalThis.fetch=async()=>new Response('{"message":"login_required"}');
assert.equal((await (await post(p)).json()).code,'login_required');
globalThis.fetch=async()=>new Response('{"message":"challenge_required"}');
assert.equal((await (await post(p)).json()).code,'upstream_blocked');
assert.equal((await post({request:new Request(p.request.url,{headers:{Origin:'https://example.org'}})})).status,403);
console.log('Cancellation, thumbnail limit, truncation, blocks and origin checks passed');
