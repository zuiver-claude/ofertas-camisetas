import {writeFile} from 'node:fs/promises';
const S=['https://boutique.rclens.fr/','https://shop.scfreiburg.com/','https://shop.acmonza.com/','https://www.empolifc.it/','https://shop.vfb.de/de','https://shop.werder.de/','https://www.feanstoreonline.nl/','https://www.az.nl/webshop','https://shop.tsg-hoffenheim.de/de/','https://arsenaldirect.arsenal.com/'];
const g=async u=>{const r=await fetch(u,{headers:{'user-agent':'Mozilla/5.0 (compatible; precios-camisetas/1.0)','accept-language':'es-ES,es;q=0.9,en;q=0.5'},signal:AbortSignal.timeout(15000)});return (await r.text()).replace(/<(style|svg)\b[\s\S]*?<\/\1>/gi,'').replace(/\s+/g,' ')};
const o={},P=/(?<!\d)(\d{1,3}[.,]\d\d)(?!\d)/g;
const dobles=z=>{const p=[...z.matchAll(P)].map(m=>[m.index,parseFloat(m[1].replace(',','.'))]),r=[];for(let i=0;i+1<p.length;i++){const[a,b]=[p[i],p[i+1]];const q=Math.min(a[1],b[1])/Math.max(a[1],b[1]);if(b[0]-a[0]<450&&q<.96&&q>.25&&Math.max(a[1],b[1])>12){r.push([a[0],b[0]]);i++}}return r};
await Promise.all(S.map(async s=>{const x=o[s]={};try{const h=await g(s);const L=[...new Set([...h.matchAll(/href=["']([^"'#]+)["']/g)].map(m=>{try{return new URL(m[1].replace(/&amp;/g,'&'),s).href}catch{return ''}}))].filter(u=>u.startsWith(new URL(s).origin));
x.venta=L.filter(u=>/sale|outlet|promo|scont|sold|angebot|reduz|aanbied|uitverkoop|korting|offert|saldi|bons-plans|destock/i.test(u)&&!/\.(css|js|png|jpg)/.test(u)).slice(0,4);x.n=L.length;
for(const v of x.venta.length?x.venta.slice(0,3):[s]){const z=await g(v),d=dobles(z);if(!d.length)continue;x.lista=v;x.tarjeta=z.slice(Math.max(0,d[0][0]-500),d[0][1]+150);
const hs=[...z.slice(0,d[0][1]+900).matchAll(/<a[^>]*href=["']([^"'#]+)["']/g)].map(m=>[m.index,m[1]]).filter(m=>m[0]>d[0][0]-3000).map(m=>new URL(m[1].replace(/&amp;/g,'&'),v).href).filter(u=>u!=v);
const near=[...new Set(hs)].slice(-6);x.prod=[];
for(const u of near.reverse()){const y=await g(u);const i=y.search(/<h1/i);if(i<0)continue;const e=dobles(y);const c=e.filter(q=>q[0]>i-3000).slice(0,2);if(!c.length)continue;x.prod.push([u,i,c.map(q=>[q[0],y.slice(Math.max(0,q[0]-300),q[1]+200)])]);if(x.prod.length>1)break}
break}}catch(e){x.error=e.cause?.code??e.message}}));
await writeFile('diag.json',JSON.stringify(o,null,1));
