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
  const talla = tallas.find(v => v.available) ?? tallas[0];
  if (!talla) return null;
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

// Pares «antes / ahora» visibles en la página, según el programa de la tienda.
function* pares(html) {
  const texto = s => numero(s.replace(/<[^>]*>/g, ' ').match(/\d[\d.,\s]*/)?.[0].replace(/\s/g, ''));
  // WooCommerce
  for (const m of html.matchAll(/<del\b[^>]*>([\s\S]{1,600}?)<\/del>[\s\S]{0,400}?<ins\b[^>]*>([\s\S]{1,600}?)<\/ins>/gi)) yield [texto(m[1]), texto(m[2])];
  // Magento
  const magento = [...html.matchAll(/<[^>]*data-price-type=["'](oldPrice|finalPrice)["'][^>]*>/gi)].map(m => [m[1], numero(Number(atributos(m[0])['data-price-amount']))]);
  for (let i = 0; i + 1 < magento.length; i++) {
    const [a, b] = [magento[i], magento[i + 1]];
    if (a[0] !== b[0]) yield a[0] === 'oldPrice' ? [a[1], b[1]] : [b[1], a[1]];
  }
  // PrestaShop
  for (const m of html.matchAll(/class=["'][^"']*\bregular-price\b[^"']*["'][^>]*>([^<]+)</gi)) yield [texto(m[1]), null];
}

export function pagina(html) {
  const ld = deJsonLd(html), meta = deMetas(html);
  const ahora = ld.ahora ?? meta.ahora, moneda = ld.moneda ?? meta.moneda ?? null;
  if (!ahora) return null;
  const igual = (a, b) => a && b && Math.abs(a - b) < 0.011;
  let antes = ld.antes ?? (igual(meta.ahora, ahora) ? meta.antes : null);
  // El precio actual tiene que coincidir: así no se cuela la rebaja de otro producto de la página.
  if (!antes) for (const [a, b] of pares(html)) if (a > ahora && igual(b, ahora)) { antes = a; break; }
  if (!antes) {
    const bloque = html.match(/class=["'][^"']*\bproduct-prices\b[\s\S]{0,2500}/i)?.[0]; // PrestaShop
    if (bloque) for (const [a, b] of pares(bloque)) if (b === null && a > ahora) { antes = a; break; }
  }
  return oferta(ahora, antes, moneda);
}
