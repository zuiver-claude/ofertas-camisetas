// Saca de una página de producto el precio actual y el anterior.
// Solo hay oferta si la propia tienda publica los dos precios.

export function numero(texto) {
  if (typeof texto === 'number') return texto;
  let s = String(texto ?? '').replace(/&nbsp;|&#160;|&euro;|&pound;/g, ' ').replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!s) return null;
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
const esTipo = (x, t) => [x['@type']].flat().some(v => String(v).replace(/^.*\//, '') === t);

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

// La zona de la ficha: desde el título del producto, sin llegar a los productos relacionados.
function ficha(html) {
  const limpio = html.replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, '').replace(/\s+/g, ' ');
  const i = limpio.search(/<h1\b/i);
  return i < 0 ? '' : limpio.slice(i, i + 15000);
}

const IMPORTE = /(?:€|£|\$|&euro;|&pound;)\s*(?:<[^>]*>\s*)*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:&nbsp;|\s|<[^>]*>)*(?:€|£|\$|&euro;|&pound;|EUR\b|GBP\b)/g;
const TACHADO = /^<(?:del|s|strike)\b|\b(?:line-through|strike\w*|crossed\w*|old-?price|price-?old|was-?price|price-?was|regular-price|original-?price|price-?original|isDiscounted)\b|_isDiscounted|Originele prijs/i;

// Precio tachado que aparece pegado al precio actual.
function tachadoJunto(zona, ahora) {
  const importes = [...zona.matchAll(IMPORTE)].map(m => ({ i: m.index, v: numero(m[1] ?? m[2]) }));
  for (const a of importes) {
    if (!a.v || a.v <= ahora) continue;
    const etiquetas = zona.slice(Math.max(0, a.i - 300), a.i + 1).match(/<[^/][^>]*>?/g)?.slice(-3) ?? [];
    if (!etiquetas.some(e => TACHADO.test(e))) continue;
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
  const ahora = ld.ahora ?? meta.ahora ?? tallas.ahora, moneda = ld.moneda ?? meta.moneda ?? null;
  if (!ahora) return null;
  const igual = (a, b) => a && b && Math.abs(a - b) < 0.011;
  const zona = ficha(html);
  // El precio actual tiene que coincidir: así no se cuela la rebaja de otro producto.
  const antes = ld.antes
    ?? (igual(meta.ahora, ahora) ? meta.antes : null)
    ?? (igual(tallas.ahora, ahora) ? tallas.antes : null)
    ?? deMagento(zona, ahora)
    ?? tachadoJunto(zona, ahora);
  return oferta(ahora, antes, moneda);
}
