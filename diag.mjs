import {readFile,writeFile} from 'node:fs/promises';
const i=JSON.parse(await readFile('informe.json','utf8'));
const L=Object.keys(i).filter(u=>/no encuentro/.test(i[u].motivo??'')),v={},o={};
await Promise.all(L.filter(u=>{const h=new URL(u).host;return v[h]?0:(v[h]=1)}).map(async u=>{try{const r=await fetch(u,{headers:{'user-agent':'Mozilla/5.0 (compatible; precios-camisetas/1.0)','accept-language':'es-ES,es;q=0.9,en;q=0.5'},signal:AbortSignal.timeout(25000)});
const t=(await r.text()).replace(/\s+/g,' '),z=t.replace(/<(style|svg)\b[\s\S]*?<\/\1>/gi,''),s=[];
const ld=[...z.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1].slice(0,1500));
let fin=0;for(const m of z.matchAll(/(?<!\d)([4-9]\d|1[0-3]\d)[.,](\d\d)(?!\d)/g)){if(m.index<fin)continue;s.push([m.index,z.slice(Math.max(0,m.index-260),m.index+200)]);fin=m.index+200;if(s.length>=12)break}
o[u]={estado:r.status,final:r.url,largo:z.length,h1:z.search(/<h1/i),ld,s}}catch(e){o[u]={error:e.cause?.code??e.message}}}));
await writeFile('diag.json',JSON.stringify(o,null,1));
