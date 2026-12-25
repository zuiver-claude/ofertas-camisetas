// Mira una vez al día las tiendas de enlaces.json y escribe:
//   ofertas.json  lo que lee la web (solo camisetas rebajadas)
//   informe.json  qué ha pasado con cada enlace
import { readFile, writeFile } from 'node:fs/promises';
import { pagina, shopify } from './leer.mjs';

const DIAS_DE_MARGEN = 3; // si una tienda falla, su oferta anterior aguanta estos días
const PAUSA = Number(process.env.PAUSA ?? 1500), A_LA_VEZ = 12;
const NAVEGADOR = 'Mozilla/5.0 (compatible; precios-camisetas/1.0)';
const json = async (f, si) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch (e) { if (si !== undefined && e.code === 'ENOENT') return si; throw e; } };
const espera = ms => new Promise(r => setTimeout(r, ms));

const enlaces = await json('enlaces.json'), previo = await json('ofertas.json', { ofertas: {} });
const hoy = new Date(), informe = {}, ofertas = {};

async function pide(url) {
  const r = await fetch(url, { headers: { 'user-agent': NAVEGADOR, 'accept-language': 'es-ES,es;q=0.9,en;q=0.5' }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) { await r.body?.cancel(); throw new Error('HTTP ' + r.status); }
  return r;
}

// Rutas que la tienda pide no visitar (robots.txt, grupo «*»).
async function reglas(origen) {
  let texto;
  try { texto = await (await pide(origen + '/robots.txt')).text(); } catch { return () => true; }
  const lista = []; let grupo = false, agentes = false;
  for (const l of texto.split(/\r?\n/)) {
    const m = l.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'user-agent') { grupo = (agentes && grupo) || m[2] === '*'; agentes = true; continue; }
    agentes = false;
    if (grupo && /^(dis)?allow$/.test(k) && m[2]) lista.push({ si: k === 'allow', largo: m[2].length, re: new RegExp('^' + m[2].replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\?\$$/, '$')) });
  }
  return url => { const u = new URL(url), ruta = u.pathname + u.search; const r = lista.filter(x => x.re.test(ruta)).sort((a, b) => b.largo - a.largo || b.si - a.si)[0]; return !r || r.si; };
}

async function mira(url, permitido) {
  if (!permitido(url)) throw new Error('la tienda no lo permite (robots.txt)');
  if (/\/products\/[^/]+$/.test(new URL(url).pathname)) {
    const u = new URL(url); u.pathname += '.js'; u.search = '';
    try {
      const r = await pide(u);
      if (/json|javascript/.test(r.headers.get('content-type') ?? '')) {
        const p = shopify(JSON.parse(await r.text()), null);
        if (p) return p;
      }
    } catch { /* no es Shopify: se lee la página */ }
    await espera(PAUSA);
  }
  return pagina(await (await pide(url)).text());
}

const porTienda = lista => Object.entries(Object.groupBy(lista, u => new URL(u).origin));
let tiendas = porTienda(enlaces);
async function trabajador() {
  for (let t; (t = tiendas.shift());) {
    const permitido = await reglas(t[0]);
    for (const url of t[1]) {
      try {
        const p = await mira(url, permitido);
        informe[url] = p ? { ok: true, ...p } : { ok: false, motivo: 'no encuentro el precio' };
        if (p?.pct) ofertas[url] = { ...p, visto: hoy.toISOString() };
      } catch (e) {
        informe[url] = { ok: false, motivo: e.cause?.code ?? e.message };
      }
      const vieja = previo.ofertas[url];
      if (!informe[url].ok && vieja && hoy - new Date(vieja.visto) < DIAS_DE_MARGEN * 864e5) ofertas[url] = vieja;
      await espera(PAUSA);
    }
  }
}
await Promise.all(Array.from({ length: A_LA_VEZ }, trabajador));
// Segunda oportunidad para los fallos de conexión y las páginas a medio cargar, que suelen ser pasajeros. Los bloqueos (403) no se repiten.
tiendas = porTienda(enlaces.filter(u => /TIMEOUT|TIMEDOUT|SOCKET|ECONN|aborted|HTTP 5|no encuentro/i.test(informe[u].motivo ?? '')));
if (tiendas.length) { await espera(PAUSA * 10); await Promise.all(Array.from({ length: A_LA_VEZ }, trabajador)); }

const orden = o => Object.fromEntries(enlaces.filter(u => o[u]).map(u => [u, o[u]]));
await writeFile('ofertas.json', JSON.stringify({ actualizado: hoy.toISOString(), ofertas: orden(ofertas) }, null, 1) + '\n');
await writeFile('informe.json', JSON.stringify(orden(informe), null, 1) + '\n');
const ok = enlaces.filter(u => informe[u].ok).length;
console.log(`${ok} de ${enlaces.length} enlaces leídos, ${Object.keys(ofertas).length} ofertas`);
if (!ok) { console.error('No se ha podido leer ninguna tienda'); process.exit(1); }
