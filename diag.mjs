import {readFile,writeFile} from 'node:fs/promises';import {pagina} from './leer.mjs';
const i=JSON.parse(await readFile('informe.json','utf8')),v=new Set,L=[];
for(const u in i){const h=new URL(u).host;if(v.has(h)||/HTTP|TIME/.test(i[u].motivo??''))continue;if(i[u].ok&&/\/products\/[^/]+$/.test(new URL(u).pathname)&&!i[u].moneda)continue;v.add(h);L.push(u)}
const o={};
await Promise.all(Array.from({length:10},async()=>{for(let u;u=L.shift();){try{const r=await fetch(u,{headers:{'user-agent':'Mozilla/5.0 (compatible; precios-camisetas/1.0)','accept-language':'es-ES,es;q=0.9,en;q=0.5'},signal:AbortSignal.timeout(25000)});const t=await r.text(),lee=pagina(t);
const z=t.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi,'').replace(/\s+/g,' ');const h=z.search(/<h1/i),s=[];
if(lee){const n=String(lee.ahora).replace('.','[.,]');for(const m of z.slice(Math.max(0,h-3000)).matchAll(new RegExp('(?<!\\d)'+n+'(?!\\d)','g'))){s.push([m.index,z.slice(Math.max(0,h-3000)+m.index-350,Math.max(0,h-3000)+m.index+250)]);if(s.length>2)break}}
o[u]={estado:r.status,h,lee,s}}catch(e){o[u]={error:e.cause?.code??e.message}}}}));
await writeFile('diag.json',JSON.stringify(o,null,1));
