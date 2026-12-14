// SEO settings (Admin → SEO), saved per store in settings.seo, plus robots.txt and sitemap.xml.
import { getSetting, pool } from './db.js'
import { scoped } from './stores.js'

export const PAGE_KEYS = ['home', 'about', 'contact', 'franchise', 'terms', 'privacy', 'returns', 'collection', 'product', 'wishlist']
const PATHS = { home: '/', about: '/about', contact: '/contact', franchise: '/franchise', terms: '/terms', privacy: '/privacy', returns: '/returns' }
const COLLECTIONS = ['all', 'men', 'women', 'accessories', 'bags']
export const VERIFY = ['google', 'bing', 'yandex', 'baidu', 'pinterest', 'facebook']

export const SEO_DEFAULTS = {
  site_name: 'Gorkha Fashion',
  title_suffix: true, // append " | Site name" to page titles
  default_description: 'Gorkha Fashion — modern menswear, womenswear and accessories inspired by Gorkha heritage. Culture in every stitch, made in Nepal.',
  default_image: '',
  site_url: '', // e.g. https://www.gorkhafashion.com
  robots_index: true,
  robots_follow: true,
  google_analytics_id: '', // GA4 measurement id, G-XXXXXXXXXX
  gtm_id: '', // Google Tag Manager, GTM-XXXXXXX
  meta_pixel_id: '',
  verification: Object.fromEntries(VERIFY.map((k) => [k, ''])),
  pages: Object.fromEntries(PAGE_KEYS.map((k) => [k, { title: '', description: '', index: k !== 'wishlist', follow: true }])),
}

export async function getSeo(store = '') {
  let saved = {}
  try { saved = JSON.parse(await getSetting('seo', store)) || {} } catch {}
  const pages = {}
  for (const k of PAGE_KEYS) pages[k] = { ...SEO_DEFAULTS.pages[k], ...(saved.pages?.[k] || {}) }
  return { ...SEO_DEFAULTS, ...saved, verification: { ...SEO_DEFAULTS.verification, ...(saved.verification || {}) }, pages }
}

const str = (v, n) => String(v ?? '').trim().slice(0, n)
// verification: accept the bare token or the whole <meta … content="TOKEN"> tag pasted from the console
const token = (v) => {
  const s = str(v, 500)
  const m = s.match(/content\s*=\s*["']([^"']+)["']/i)
  const t = (m ? m[1] : s).trim()
  return /^[\w\-.=]{0,200}$/.test(t) ? t : null
}
const tagId = (v, re) => {
  const s = str(v, 40).replace(/\s/g, '')
  return !s || re.test(s) ? s : null
}

export function cleanSeo(b = {}) {
  const out = {
    site_name: str(b.site_name, 80) || SEO_DEFAULTS.site_name,
    title_suffix: b.title_suffix !== false,
    default_description: str(b.default_description, 320),
    default_image: str(b.default_image, 500),
    site_url: str(b.site_url, 200).replace(/\/+$/, ''),
    robots_index: b.robots_index !== false,
    robots_follow: b.robots_follow !== false,
    verification: {},
    pages: {},
  }
  if (out.site_url && !/^https?:\/\/[^\s/]+/i.test(out.site_url)) return { error: 'Site URL must start with https://' }
  const ga = tagId(b.google_analytics_id, /^(G|UA|AW)-[A-Z0-9-]{4,20}$/i)
  const gtm = tagId(b.gtm_id, /^GTM-[A-Z0-9]{4,12}$/i)
  const px = tagId(b.meta_pixel_id, /^\d{5,20}$/)
  if (ga === null) return { error: 'Google Analytics ID looks like G-XXXXXXXXXX' }
  if (gtm === null) return { error: 'Tag Manager ID looks like GTM-XXXXXXX' }
  if (px === null) return { error: 'Meta Pixel ID is a number' }
  Object.assign(out, { google_analytics_id: ga, gtm_id: gtm, meta_pixel_id: px })
  for (const k of VERIFY) {
    const t = token(b.verification?.[k])
    if (t === null) return { error: `${k}: paste only the verification code (or the whole meta tag)` }
    out.verification[k] = t
  }
  for (const k of PAGE_KEYS) {
    const p = b.pages?.[k] || {}
    out.pages[k] = { title: str(p.title, 120), description: str(p.description, 320), index: p.index !== false, follow: p.follow !== false }
  }
  return { value: out }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const hostOf = (req) => String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase().replace(/^www\./, '')
const strip = (u) => String(u).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '').toLowerCase()

// the store whose own website is the one being requested (null = the main / global site)
export async function hostCountry(req) {
  const h = hostOf(req)
  const { rows } = await pool.query("SELECT code, slug, domain FROM countries WHERE active AND has_store AND domain <> ''")
  return rows.find((c) => strip(c.domain) === h) || null
}

// the main website's address: SITE_URL, else the shared SEO "website address"
export async function globalUrl() {
  return (process.env.SITE_URL || (await getSeo('')).site_url || '').replace(/\/+$/, '')
}

export async function baseUrl(req) {
  const c = await hostCountry(req)
  if (c) return c.domain
  const g = await globalUrl()
  if (g) return g
  const host = req.get('x-forwarded-host') || req.get('host')
  return `${req.get('x-forwarded-proto') || req.protocol}://${host}`
}

export async function robotsTxt(req) {
  const own = await hostCountry(req)
  const seo = await getSeo(own?.code || '')
  const base = await baseUrl(req)
  const lines = ['User-agent: *']
  if (seo.robots_index === false) lines.push('Disallow: /')
  else lines.push('Disallow: /admin', 'Disallow: /api/', 'Disallow: /wishlist', 'Allow: /')
  lines.push('', `Sitemap: ${base}/sitemap.xml`)
  return lines.join('\n') + '\n'
}

// how often each kind of page changes and how important it is (same shape as a standard sitemap)
const META = {
  home: ['weekly', '1.0'], about: ['monthly', '0.7'], contact: ['monthly', '0.7'], franchise: ['monthly', '0.7'],
  terms: ['monthly', '0.5'], privacy: ['monthly', '0.5'], returns: ['monthly', '0.5'],
  collection: ['weekly', '0.8'], product: ['weekly', '0.8'],
}

export async function sitemapXml(req, productsQuery) {
  const base = await baseUrl(req)
  const own = await hostCountry(req)
  const { rows: all } = await pool.query(productsQuery)
  // Which sites this sitemap covers: a store's own website → just that store (no /slug in its addresses);
  // the main website → the global site plus every store that has no website of its own (served at /<slug>).
  const { rows: stores } = await pool.query("SELECT code, slug, domain FROM countries WHERE active AND has_store ORDER BY position, code")
  const sites = own
    ? [{ store: own.code, prefix: '' }]
    : [{ store: '', prefix: '' }, ...stores.filter((s) => !s.domain).map((s) => ({ store: s.code, prefix: `/${s.slug}` }))]
  const urls = []
  for (const site of sites) {
    const seo = await getSeo(site.store)
    if (seo.robots_index === false) continue
    const add = (p, kind) => urls.push({ loc: `${base}${site.prefix}${p === '/' && site.prefix ? '/' : p}`, freq: META[kind][0], prio: META[kind][1] })
    for (const [k, p] of Object.entries(PATHS)) if (seo.pages[k].index !== false) add(p, k)
    if (seo.pages.collection.index !== false) for (const c of COLLECTIONS) add(`/collection/${c}`, 'collection')
    if (seo.pages.product.index !== false) for (const p of await scoped(all, site.store)) add(`/product/${p.id}`, 'product')
  }
  const body = urls.map((u) => `  <url>\n    <loc>${esc(u.loc)}</loc>\n    <changefreq>${u.freq}</changefreq>\n    <priority>${u.prio}</priority>\n  </url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
}
