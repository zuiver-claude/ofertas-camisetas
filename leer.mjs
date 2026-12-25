// Saca de una página de producto el precio actual y el anterior.
// Solo hay oferta si la propia tienda publica los dos precios.

export function numero(texto) {
  if (typeof texto === 'number') return texto;
  let s = String(texto ?? '').replace(/&nbsp;|&#160;|&euro;|&pound;/g, ' ').replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!s) return null;
  if (/^\d+\.\d{4,}$/.test(s)) return Math.round(Number(s) * 100) / 100; // 84.996001
  const decimal = s.match(/[.,](\d{1,2})$/);
  if (decimal) s = s.slice(0, -decimal[0].length).replace(/[.,]/g, '') + '.' + decimal[1];
  else s = s.replace(/[.,]/g, '');
  return Number(s) || null;
}

export function oferta(ahora, antes, moneda) {
  if (!ahora) return null;
  const pct = antes ? Math.round((1 - ahora / antes) * 100) : 0;
  // Menos del 5 % o más del 80 % suele ser un dato mal leído, no una rebaja.
  return pct >= 5 && pct <= 80 ? { ahora, antes, moneda, pct } : { ahora, moneda };
}

// Tiendas Shopify: /products/loquesea.js da los precios en céntimos.
export function shopify(producto, moneda) {
  const tallas = producto.variants?.filter(v => v.price) ?? [];
  const talla = tallas.find(v => v.available);
  if (!talla) return tallas.length ? { ahora: tallas[0].price / 100, moneda, agotada: true } : null; // sin tallas no se anuncia la oferta
  return oferta(talla.price / 100, talla.compare_at_price ? talla.compare_at_price / 100 : null, moneda);
}

const atributos = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m => [m[1].toLowerCase(), m[2] ?? m[3]]));

function* nodos(x) {
  if (Array.isArray(x)) for (const y of x) yield* nodos(y);
  else if (x && typeof x === 'object') { yield x; for (const y of Object.values(x)) yield* nodos(y); }
}
const esTipo = (x, t) => [x['@type']].flat().some(v => String(v).replace(/^.*\//, '').toLowerCase() === t.toLowerCase());

function deJsonLd(html) {
  for (const [, texto] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let datos;
    try { datos = JSON.parse(texto.replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    for (const p of nodos(datos)) {
      if (!esTipo(p, 'Product') && !esTipo(p, 'ProductGroup')) continue;
      const o = [...nodos(p.offers ?? p.hasVariant ?? [])].find(x => x.price != null || x.lowPrice != null);
      if (!o) continue;
      const tachado = [...nodos(o.priceSpecification ?? [])].find(x => /ListPrice|StrikethroughPrice|SRP/.test(x.priceType ?? ''));
      const moneda = o.priceCurrency ?? [...nodos(o)].find(x => x.priceCurrency)?.priceCurrency;
      return { ahora: numero(o.price ?? o.lowPrice), antes: numero(tachado?.price), moneda };
    }
  }
  return {};
}

function deMetas(html) {
  const m = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = atributos(tag), k = a.property ?? a.name ?? a.itemprop;
    if (k && a.content != null) m[k.toLowerCase()] ??= a.content;
  }
  return {
    ahora: numero(m['product:sale_price:amount'] ?? m['product:price:amount'] ?? m['og:price:amount'] ?? m.price),
    antes: numero(m['product:original_price:amount'] ?? m['og:price:standard_amount'] ?? (m['product:sale_price:amount'] && m['product:price:amount'])),
    moneda: m['product:price:currency'] ?? m['og:price:currency'] ?? m.pricecurrency,
  };
}

const entidades = s => s.replace(/&quot;|&#0?34;/g, '"').replace(/&amp;/g, '&');

// WooCommerce con tallas: cada talla lleva su precio normal y el rebajado.
function deTallas(html) {
  const m = html.match(/data-product_variations=(?:"([^"]+)"|'([^']+)')/);
  if (!m) return {};
  try {
    const tallas = JSON.parse(entidades(m[1] ?? m[2])).filter(v => v.display_price);
    const t = tallas.find(v => v.is_in_stock) ?? tallas[0];
    return t ? { ahora: numero(Number(t.display_price)), antes: numero(Number(t.display_regular_price)) } : {};
  } catch { return {}; }
}

// Tienda común a muchos clubes ingleses: el precio y el anterior van en dos campos ocultos.
function deCampos(html) {
  const campo = id => numero(html.match(new RegExp(`id=["']${id}["'][^>]*\\bvalue=["']([\\d.,]+)["']`))?.[1]);
  return { ahora: campo('nowprice_value'), antes: campo('wasprice_value') };
}

// Tiendas con un formato propio. Cada lector devuelve {} si la página no es la suya.
function deTiendaPropia(html, zona) {
  let m;
  // Arsenal
  if ((m = html.match(/"price":\s*\{\s*"value":\s*"([\d.]+)",[^{}]*"wasPrice":\s*"([^"]*)"[^{}]*"currencyIso":\s*"(\w+)"/)))
    return { ahora: numero(Number(m[1])), antes: numero(m[2]), moneda: m[3] };
  // Werder Bremen: la tarjeta cuyo nombre es el del título
  const titulo = zona.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1].replace(/<[^>]*>/g, '').trim();
  for (const [tag] of html.matchAll(/<[\w-]+\b[^>]*\bsales-price=[^>]*>/g)) {
    const a = atributos(tag);
    if (titulo && a.name?.trim() === titulo) return { ahora: numero(a['sales-price']), antes: numero(a['default-price']), moneda: a.currency };
  }
  // Stuttgart: «Dein Preis» y «Regulärer Preis»; el de socios no cuenta
  if ((m = zona.replace(/<[^>]*>/g, ' ').match(/Dein Preis\s*:\s*([\d.,]+)\s*€\s*Regulärer Preis\s*:\s*([\d.,]+)\s*€/)))
    return { ahora: numero(m[1]), antes: numero(m[2]), moneda: 'EUR' };
  // AZ
  if ((m = zona.match(/class="product-sale-price[^>]*>([^<]*)<\/span>\s*<span class="product-base-price[^>]*>([^<]*)</))) {
    const rebajado = numero(m[1]), normal = numero(m[2]);
    return { ahora: rebajado ?? normal, antes: rebajado ? normal : null, moneda: 'EUR' };
  }
  // Hoffenheim: el resumen del producto
  if ((m = zona.match(/<tsgh-product-summary\b[\s\S]{0,1500}/))) return deLoVisible(m[0]);
  // Monza
  if ((m = html.match(/"variant_videos":\{[^{}]*\},"regular":\{"price":"([\d.]+)"[^}]*\}(?:,"final":\{"price":"([\d.]+)")?/)))
    return { ahora: numero(Number(m[2] ?? m[1])), antes: m[2] ? numero(Number(m[1])) : null, moneda: 'EUR' };
  // Heerenveen
  if ((m = html.match(/item_name:\s*"[^"]*",\s*currency:\s*"(\w+)",\s*price:\s*([\d.]+)/)))
    return { ahora: numero(Math.round(m[2] * 100) / 100), moneda: m[1] };
  return {};
}

// Último recurso: el primer precio que se ve debajo del título. Por debajo de 25 no es una camiseta, sino un extra.
function deLoVisible(zona) {
  const [a, b] = importesDe(zona).filter(x => x.v >= 25);
  if (!a) return {};
  const simbolo = zona.slice(a.i, a.i + 60).match(/€|£|EUR|GBP/)?.[0];
  const moneda = { '€': 'EUR', '£': 'GBP' }[simbolo] ?? simbolo ?? null;
  return b && b.v < a.v && b.i - a.i < 700 && vaTachado(zona, a.i) ? { ahora: b.v, antes: a.v, moneda } : { ahora: a.v, moneda };
}

// La zona de la ficha: desde el título del producto, sin llegar a los productos relacionados.
function ficha(html, largo = 15000) {
  const limpio = html.replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, '').replace(/&#32;|&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
  const i = limpio.search(/<h1\b/i);
  return i < 0 ? '' : limpio.slice(i, i + largo);
}

const IMPORTE = /(?:€|£|\$|&euro;|&pound;)\s*(?:<[^>]*>\s*)*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:&nbsp;|\s|<[^>]*>)*(?:€|£|\$|&euro;|&pound;|EUR\b|GBP\b)/g;
const importesDe = zona => [...zona.matchAll(IMPORTE)].map(m => ({ i: m.index, v: numero(m[1] ?? m[2]) }));
const TACHADO = /^<(?:del|s|strike)\b|\b(?:line-through|strike\w*|crossed\w*|old-?price|price-?old|was-?price|price-?was|regular-price|original-?price|price-?original|isDiscounted)\b|_isDiscounted|Originele prijs/i;

const vaTachado = (zona, i) => (zona.slice(Math.max(0, i - 300), i + 1).match(/<[^/][^>]*>?/g)?.slice(-3) ?? []).some(e => TACHADO.test(e));

// Precio tachado que aparece pegado al precio actual.
function tachadoJunto(zona, ahora) {
  const importes = importesDe(zona);
  for (const a of importes) {
    if (!a.v || a.v <= ahora) continue;
    if (!vaTachado(zona, a.i)) continue;
    if (importes.some(b => Math.abs(b.v - ahora) < 0.011 && Math.abs(b.i - a.i) < 700)) return a.v;
  }
  return null;
}

// Magento apunta el precio anterior y el final en atributos.
function deMagento(zona, ahora) {
  const p = [...zona.matchAll(/<[^>]*data-price-type=["'](oldPrice|finalPrice)["'][^>]*>/gi)].map(m => [m[1], numero(Number(atributos(m[0])['data-price-amount']))]);
  for (let i = 0; i + 1 < p.length; i++) {
    const viejo = p[i][0] === 'oldPrice' ? p[i][1] : p[i + 1][1], final = p[i][0] === 'oldPrice' ? p[i + 1][1] : p[i][1];
    if (p[i][0] !== p[i + 1][0] && Math.abs(final - ahora) < 0.011 && viejo > ahora) return viejo;
  }
  return null;
}

export function pagina(html) {
  const campos = deCampos(html);
  if (campos.ahora) return oferta(campos.ahora, campos.antes, deMetas(html).moneda ?? deJsonLd(html).moneda ?? null);
  const ld = deJsonLd(html), meta = deMetas(html), tallas = deTallas(html);
  const zona = ficha(html), propia = deTiendaPropia(html, ficha(html, 60000));
  if (propia.antes) return oferta(propia.ahora, propia.antes, propia.moneda);
  const ahora = ld.ahora ?? meta.ahora ?? tallas.ahora ?? propia.ahora, moneda = ld.moneda ?? meta.moneda ?? propia.moneda ?? null;
  if (!ahora) { const v = deLoVisible(zona); return oferta(v.ahora, v.antes, v.moneda); }
  const igual = (a, b) => a && b && Math.abs(a - b) < 0.011;
  // El precio actual tiene que coincidir: así no se cuela la rebaja de otro producto.
  const antes = ld.antes
    ?? (igual(meta.ahora, ahora) ? meta.antes : null)
    ?? (igual(tallas.ahora, ahora) ? tallas.antes : null)
    ?? deMagento(zona, ahora)
    ?? tachadoJunto(zona, ahora);
  return oferta(ahora, antes, moneda);
}
