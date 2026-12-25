import {readFile,writeFile} from 'node:fs/promises';import {pagina} from './leer.mjs';
const i=JSON.parse(await readFile('informe.json','utf8')),v=new Set,L=[];
for(const u in i){const h=new URL(u).host;if(v.has(h)||/HTTP|TIME/.test(i[u].motivo??''))continue;if(i[u].ok&&/\/products\/[^/]+$/.test(new URL(u).pathname)&&!i[u].moneda)continue;v.add(h);L.push(u)}
const o={};
await Promise.all(Array.from({length:10},async()=>{for(let u;u=L.shift();){try{const r=await fetch(u,{headers:{'user-agent':'Mozilla/5.0 (compatible; precios-camisetas/1.0)','accept-language':'es-ES,es;q=0.9,en;q=0.5'},signal:AbortSignal.timeout(25000)});const t=(await r.text()).replace(/<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/gi,'').replace(/\s+/g,' ');
const s=[];let fin=0;for(const m of t.matchAll(/(price|precio|prezzo|prix|preis|prijs|preco|preço|amount|<del|<s>|strike|was-|old-)[^<>]{0,60}[>"':= ]{0,6}[^<>]{0,20}\d{2,5}/gi)){if(m.index<fin)continue;s.push(t.slice(Math.max(0,m.index-120),m.index+220));fin=m.index+220;if(s.length>=14)break}
o[u]={estado:r.status,final:r.url,largo:t.length,lee:pagina(t),s}}catch(e){o[u]={error:e.cause?.code??e.message}}}}));
await writeFile('diag.json',JSON.stringify(o,null,1));
