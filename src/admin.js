import { Router } from 'express'
import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool, getContact, CONTACT_DEFAULTS, getSetting, setSetting, delSetting } from './db.js'
import { scoped, OVERRIDE_FIELDS } from './stores.js'
import { getPage, savePage, PAGE_DEFAULTS, PAGE_LABELS } from './pages.js'
import { getSeo, cleanSeo } from './seo.js'
import { hashPassword, checkPassword } from './auth.js'
import { autoBarcode, cleanBarcode } from './barcode.js'

export const CATEGORIES = ['Men', 'Women', 'Bags', 'Accessories']
export const UPLOAD_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads')
fs.mkdirSync(UPLOAD_DIR, { recursive: true })

const SECRET = () => process.env.ADMIN_SECRET || 'dev-secret'
const sign = (s) => crypto.createHmac('sha256', SECRET()).update(s).digest('hex')
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))

// token = base64url(JSON {id, exp}) . signature ; the admin row is re-read on every request
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function makeToken(id) {
  const body = b64({ id, exp: Date.now() + 12 * 3600 * 1000 })
  return `${body}.${sign(body)}`
}
function readToken(t = '') {
  const [body, sig] = t.split('.')
  if (!body || !sig || !same(sig, sign(body))) return null
  try {
    const d = JSON.parse(Buffer.from(body, 'base64url').toString())
    return d.exp > Date.now() ? d : null
  } catch {
    return null
  }
}
const publicAdmin = (a) => ({ id: a.id, username: a.username, role: a.role, countries: a.countries })

// A store's own admin page (/np/admin) only accepts the admin assigned to that store: not a superadmin, not another
// store's admin. The page sends the store it was opened from in X-Admin-Site; plain /admin sends nothing.
async function siteAllows(admin, site) {
  site = String(site ?? '').trim().toLowerCase()
  if (!site) return true
  if (!/^[a-z]{2,5}$/.test(site) || admin.role === 'superadmin' || !admin.countries?.length) return false
  const { rows } = await pool.query('SELECT code FROM countries WHERE slug=$1 AND has_store', [site])
  return !!rows[0] && admin.countries.includes(rows[0].code)
}
const WRONG_SITE = 'These details do not belong to this store’s admin. Use this store’s own login, or sign in at /admin.'

async function requireAdmin(req, res, next) {
  try {
    const d = readToken((req.headers.authorization || '').replace(/^Bearer /, ''))
    const { rows } = d ? await pool.query('SELECT * FROM admins WHERE id=$1', [d.id]) : { rows: [] }
    if (!rows[0]) return res.status(401).json({ error: 'Unauthorized' })
    if (!(await siteAllows(rows[0], req.headers['x-admin-site']))) return res.status(401).json({ error: WRONG_SITE })
    req.admin = rows[0]
    next()
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
}
// Which store an admin request edits: ?store=NP. '' = the defaults shared by every store (superadmin only).
// An admin limited to some countries is always held to one of them, so their edits can only reach their own site.
function storeScope(req) {
  const asked = String(req.query?.store ?? '').toUpperCase()
  const mine = scopeOf(req.admin)
  return mine ? (mine.includes(asked) ? asked : mine[0]) : asked
}
const requireSuper = (req, res, next) =>
  req.admin?.role === 'superadmin' ? next() : res.status(403).json({ error: 'Superadmin only' })
// store codes this admin may price / see orders for; null = all
// superadmins manage every account; admins manage only Shop staff and Website editor accounts (within their own countries)
const requireStaffManager = (req, res, next) => (['superadmin', 'admin'].includes(req.admin?.role) ? next() : res.status(403).json({ error: 'Not allowed' }))
const LIMITED = ['shop', 'content']
const scopeOf = (a) => (a.role === 'superadmin' || !a.countries?.length ? null : a.countries)

// tags = the chosen category + any extra tags
const buildTags = (category, extra) => {
  const rest = (Array.isArray(extra) ? extra : String(extra ?? '').split(','))
    .map((t) => t.trim())
    .filter((t) => t && !CATEGORIES.some((c) => c.toLowerCase() === t.toLowerCase()))
  return [category, ...rest]
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function parse(body) {
  const name = String(body.name ?? '').trim()
  const category = CATEGORIES.find((c) => c.toLowerCase() === String(body.collection ?? '').toLowerCase())
  const price = Number(body.price)
  if (!name) return { error: 'Name is required' }
  if (!category) return { error: `Category must be one of ${CATEGORIES.join(', ')}` }
  if (!(price >= 0)) return { error: 'Valid price is required' }
  const cmp = body.compare_at_price === '' || body.compare_at_price == null ? null : Number(body.compare_at_price)
  if (cmp !== null && !(cmp >= 0)) return { error: 'Invalid compare-at price' }
  // extra photos / sizes / colors for the product page
  const list = (x, sep) => (Array.isArray(x) ? x : String(x ?? '').split(sep)).map((t) => String(t).trim()).filter(Boolean)
  const NL = String.fromCharCode(10)
  const images = list(body.images, new RegExp(`${NL}|,`))
  const sizes = list(body.sizes, new RegExp(`,|${NL}`))
  const colors = (Array.isArray(body.colors) ? body.colors : list(body.colors, NL).map((l) => {
    const [n, ...u] = l.split('|')
    return { name: n.trim(), image_url: u.join('|').trim() }
  })).filter((c) => c?.name)
  return {
    v: [name, String(body.type ?? '').trim(), price, cmp, body.image_url || null, body.description || null, buildTags(category, body.tags),
        images, sizes, JSON.stringify(colors), String(body.washcare ?? '').trim() || null,
        // "Complete the Look": product ids, in display order (empty = automatic suggestions)
        [...new Set((Array.isArray(body.look_ids) ? body.look_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))]],
  }
}

const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => res.status(500).json({ error: e.message }))
const router = Router()

router.post('/login', h(async (req, res) => {
  const username = String(req.body?.username ?? 'superadmin').trim() || 'superadmin'
  const { rows } = await pool.query('SELECT * FROM admins WHERE lower(username)=lower($1)', [username])
  const a = rows[0]
  if (!a || !checkPassword(String(req.body?.password ?? ''), a.password_hash)) return res.status(401).json({ error: 'Wrong username or password' })
  if (!(await siteAllows(a, req.headers['x-admin-site']))) return res.status(401).json({ error: WRONG_SITE })
  res.json({ token: makeToken(a.id), categories: CATEGORIES, admin: publicAdmin(a) })
}))

router.use(requireAdmin)

// Roles: superadmin (everything), admin (everything except countries and staff),
// shop (products, POS, orders, stock) and content (website pages and look).
const ROLES = ['superadmin', 'admin', 'shop', 'content']
const SHARED = ['/session', '/countries', '/upload', '/resolve-media']
const ROLE_AREAS = {
  shop: ['/products', '/shop-categories', '/orders', '/carts', '/pos'],
  content: ['/about', '/pages', '/pages-defaults', '/panels', '/contact', '/reviews', '/customer-reviews', '/menu', '/seo', '/logos', '/settings', '/sale', '/messages', '/subscribers'],
}
router.use((req, res, next) => {
  const role = req.admin?.role
  const areas = ROLE_AREAS[role]
  if (!areas) return next() // superadmin / admin
  const under = (list) => list.some((p) => req.path === p || req.path.startsWith(p + '/'))
  if (under(SHARED) || under(areas)) return next()
  if (role === 'content' && req.method === 'GET' && req.path === '/products') return next() // the menu editor lists products
  res.status(403).json({ error: 'Your account does not have access to this' })
})

router.get('/session', (req, res) => res.json({ ok: true, categories: CATEGORIES, admin: publicAdmin(req.admin) }))

// ---- superadmin: countries / stores ----
const countryBody = (b, partial = false) => {
  const code = String(b.code ?? '').trim().toUpperCase()
  const slug = String(b.slug ?? '').trim().toLowerCase()
  const name = String(b.name ?? '').trim()
  const currency = String(b.currency ?? '').trim().toUpperCase()
  const rate = Number(b.rate)
  if (!partial && !/^[A-Z]{2,3}$/.test(code)) return { error: 'Country code must be 2–3 letters (e.g. NP)' }
  if (!/^[a-z]{2,5}$/.test(slug)) return { error: 'URL path must be 2–5 letters (e.g. np → /np)' }
  if (RESERVED.includes(slug)) return { error: `"${slug}" is reserved` }
  if (!name) return { error: 'Name is required' }
  if (!/^[A-Z]{3}$/.test(currency)) return { error: 'Currency must be a 3-letter code (e.g. NPR)' }
  if (!(rate > 0)) return { error: 'Rate must be above 0 (units of this currency per 1 AUD)' }
  // own website: "www.gorkhaco.com.au" or "https://www.gorkhaco.com.au" → https://www.gorkhaco.com.au ('' = none)
  let domain = String(b.domain ?? '').trim().toLowerCase().replace(/\/+$/, '')
  if (domain) {
    if (!/^https?:\/\//.test(domain)) domain = `https://${domain}`
    if (!/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/.test(domain)) return { error: 'Website must look like https://www.gorkhaco.com.au (no path)' }
  }
  return { code, slug, name, currency, locale: String(b.locale || 'en').trim(), rate, has_store: !!b.has_store, active: b.active !== false, domain }
}
const RESERVED = ['admin', 'api', 'about', 'contact', 'terms', 'privacy', 'returns', 'track', 'product', 'category', 'collection', 'wishlist', 'cart', 'uploads']
router.get('/countries', h(async (_req, res) => {
  res.json((await pool.query('SELECT * FROM countries ORDER BY position, code')).rows)
}))
router.post('/countries', requireSuper, h(async (req, res) => {
  const c = countryBody(req.body)
  if (c.error) return res.status(400).json(c)
  try {
    const { rows } = await pool.query(
      `INSERT INTO countries (code,slug,name,currency,locale,rate,has_store,active,domain,position)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,(SELECT COALESCE(MAX(position),0)+1 FROM countries)) RETURNING *`,
      [c.code, c.slug, c.name, c.currency, c.locale, c.rate, c.has_store, c.active, c.domain])
    res.status(201).json(rows[0]) // has_store → the storefront is live at /<slug> straight away
  } catch (e) {
    res.status(400).json({ error: e.code === '23505' ? 'That country code or URL path already exists' : e.message })
  }
}))
router.put('/countries/:code', requireSuper, h(async (req, res) => {
  const c = countryBody({ ...req.body, code: req.params.code }, true)
  if (c.error) return res.status(400).json(c)
  try {
    const { rows } = await pool.query(
      `UPDATE countries SET slug=$2,name=$3,currency=$4,locale=$5,rate=$6,has_store=$7,active=$8,domain=$9 WHERE code=$1 RETURNING *`,
      [req.params.code, c.slug, c.name, c.currency, c.locale, c.rate, c.has_store, c.active, c.domain])
    rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'Not found' })
  } catch (e) {
    res.status(400).json({ error: e.code === '23505' ? 'That URL path is already used' : e.message })
  }
}))
router.delete('/countries/:code', requireSuper, h(async (req, res) => {
  const left = await pool.query('SELECT 1 FROM countries WHERE has_store AND active AND code<>$1', [req.params.code])
  if (!left.rows.length) return res.status(400).json({ error: 'Keep at least one active store' })
  await pool.query('DELETE FROM countries WHERE code=$1', [req.params.code])
  res.json({ ok: true })
}))

// ---- superadmin: staff accounts ----
const adminBody = (b, needPw, me) => {
  const username = String(b.username ?? '').trim()
  const role = ROLES.includes(b.role) ? b.role : 'admin'
  const pw = String(b.password ?? '')
  if (!/^[\w.@-]{3,40}$/.test(username)) return { error: 'Username: 3–40 letters, numbers, . _ - @' }
  if (needPw ? pw.length < 8 : pw && pw.length < 8) return { error: 'Password must be at least 8 characters' }
  let countries = (Array.isArray(b.countries) ? b.countries : []).map((c) => String(c).toUpperCase())
  if (me && me.role !== 'superadmin') {
    if (!LIMITED.includes(role)) return { error: 'You can only create Shop staff or Website editor accounts' }
    if (me.countries?.length) { countries = countries.filter((c) => me.countries.includes(c)); if (!countries.length) countries = me.countries }
  }
  return { username, role, pw, countries: role === 'superadmin' ? [] : countries }
}
router.get('/admins', requireStaffManager, h(async (req, res) => {
  const all = req.admin.role === 'superadmin'
  res.json((await pool.query(`SELECT id, username, role, countries, created_at FROM admins ${all ? '' : "WHERE role IN ('shop','content')"} ORDER BY id`)).rows)
}))
router.post('/admins', requireStaffManager, h(async (req, res) => {
  const a = adminBody(req.body, true, req.admin)
  if (a.error) return res.status(400).json(a)
  try {
    const { rows } = await pool.query(
      'INSERT INTO admins (username, password_hash, role, countries) VALUES ($1,$2,$3,$4) RETURNING id, username, role, countries, created_at',
      [a.username, hashPassword(a.pw), a.role, a.countries])
    res.status(201).json(rows[0])
  } catch (e) {
    res.status(400).json({ error: e.code === '23505' ? 'That username is taken' : e.message })
  }
}))
router.put('/admins/:id', requireStaffManager, h(async (req, res) => {
  const a = adminBody(req.body, false, req.admin)
  if (a.error) return res.status(400).json(a)
  if (req.admin.role !== 'superadmin' && !(await pool.query("SELECT 1 FROM admins WHERE id=$1 AND role IN ('shop','content')", [req.params.id])).rows.length) return res.status(403).json({ error: 'Not allowed' })
  if (Number(req.params.id) === req.admin.id && a.role !== 'superadmin') return res.status(400).json({ error: 'You cannot demote yourself' })
  try {
    const { rows } = await pool.query(
      `UPDATE admins SET username=$2, role=$3, countries=$4, password_hash=COALESCE($5, password_hash) WHERE id=$1
       RETURNING id, username, role, countries, created_at`,
      [req.params.id, a.username, a.role, a.countries, a.pw ? hashPassword(a.pw) : null])
    rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'Not found' })
  } catch (e) {
    res.status(400).json({ error: e.code === '23505' ? 'That username is taken' : e.message })
  }
}))
router.delete('/admins/:id', requireStaffManager, h(async (req, res) => {
  if (Number(req.params.id) === req.admin.id) return res.status(400).json({ error: 'You cannot delete yourself' })
  if (req.admin.role !== 'superadmin' && !(await pool.query("SELECT 1 FROM admins WHERE id=$1 AND role IN ('shop','content')", [req.params.id])).rows.length) return res.status(403).json({ error: 'Not allowed' })
  await pool.query('DELETE FROM admins WHERE id=$1', [req.params.id])
  res.json({ ok: true })
}))

// ---- newsletter subscribers ----
// rows tagged with a store belong to that store's admins; a store filter of '' (superadmin) shows everything
const storeFilter = (req) => {
  const st = storeScope(req)
  return st ? ['WHERE store = $1', [st]] : ['', []]
}
router.get('/subscribers', h(async (req, res) => {
  const [w, a] = storeFilter(req)
  const { rows } = await pool.query(`SELECT * FROM subscribers ${w} ORDER BY id DESC`, a)
  res.json(rows)
}))
router.delete('/subscribers/:id', h(async (req, res) => {
  const st = storeScope(req)
  await pool.query('DELETE FROM subscribers WHERE id=$1 AND ($2 = \'\' OR store = $2)', [req.params.id, st])
  res.json({ ok: true })
}))

// ---- About page section ----
router.get('/about', h(async (req, res) => {
  let saved = {}
  try { saved = JSON.parse(await getSetting('about', storeScope(req))) || {} } catch {}
  res.json(saved)
}))
router.put('/about', h(async (req, res) => {
  const b = req.body ?? {}
  const str = (k, n) => String(b[k] ?? '').trim().slice(0, n)
  const out = {
    title: str('title', 120),
    text: str('text', 4000),
    button_text: str('button_text', 40),
    button_link: str('button_link', 300),
    image_url: str('image_url', 4000),
  }
  await setSetting('about', JSON.stringify(out), storeScope(req))
  res.json(out)
}))

// ---- editable pages: about, contact, terms, privacy (see pages.js) ----
router.get('/pages', h(async (_req, res) => res.json(Object.keys(PAGE_DEFAULTS).map((slug) => ({ slug, label: PAGE_LABELS[slug] })))))
router.get('/pages-defaults', h(async (_req, res) => res.json(PAGE_DEFAULTS)))
router.get('/pages/:slug', h(async (req, res) => {
  const page = await getPage(req.params.slug, storeScope(req))
  if (!page) return res.status(404).json({ error: 'Unknown page' })
  res.json(page)
}))
router.put('/pages/:slug', h(async (req, res) => {
  const page = await savePage(req.params.slug, req.body, storeScope(req))
  if (!page) return res.status(404).json({ error: 'Unknown page' })
  res.json(page)
}))
// back to the built-in text for this store
router.delete('/pages/:slug', h(async (req, res) => {
  if (!PAGE_DEFAULTS[req.params.slug]) return res.status(404).json({ error: 'Unknown page' })
  await delSetting([`page_${req.params.slug}`], storeScope(req))
  res.json(await getPage(req.params.slug, storeScope(req)))
}))

// ---- Men / Women panels ----
router.get('/panels', h(async (req, res) => {
  let p = {}
  try { p = JSON.parse(await getSetting('panels', storeScope(req))) || {} } catch {}
  res.json(p)
}))
router.put('/panels', h(async (req, res) => {
  const out = {}
  for (const k of ['men', 'women', 'accessories', 'bottles', 'bags', 'newsletter', 'c_men', 'c_women', 'c_accessories', 'c_bags', 'c_all']) {
    const x = req.body?.[k] ?? {}
    const media_url = String(x.media_url ?? '').trim().slice(0, 4000)
    out[k] = {
      title: String(x.title ?? '').trim().slice(0, 80),
      text: String(x.text ?? '').trim().slice(0, 300),
      media_url,
      media_type: /\.(mp4|webm)(\?|$)/i.test(media_url.split('\n')[0]) ? 'video' : 'image',
    }
  }
  await setSetting('panels', JSON.stringify(out), storeScope(req))
  res.json(out)
}))

// ---- contact page content + messages ----
router.get('/contact', h(async (req, res) => res.json(await getContact(storeScope(req)))))
router.put('/contact', h(async (req, res) => {
  const b = req.body ?? {}
  const str = (k, n = 500) => String(b[k] ?? '').trim().slice(0, n)
  const time = (v) => (/^\d{1,2}:\d{2}$/.test(String(v ?? '').trim()) ? String(v).trim() : '')
  const out = {
    ...CONTACT_DEFAULTS,
    title: str('title', 80) || CONTACT_DEFAULTS.title,
    subtitle: str('subtitle', 400),
    form_title: str('form_title', 80) || CONTACT_DEFAULTS.form_title,
    message_placeholder: str('message_placeholder', 200),
    reply_note: str('reply_note', 300),
    shop_title: str('shop_title', 80) || CONTACT_DEFAULTS.shop_title,
    shop_name: str('shop_name', 120),
    address: str('address', 400),
    map_query: str('map_query', 300),
    parking_note: str('parking_note', 300),
    phone: str('phone', 60),
    phone_note: str('phone_note', 200),
    emails: (Array.isArray(b.emails) ? b.emails : [])
      .map((e) => ({ email: String(e?.email ?? '').trim().slice(0, 200), label: String(e?.label ?? '').trim().slice(0, 60) }))
      .filter((e) => e.email).slice(0, 6),
    timezone: str('timezone', 60),
    hours: CONTACT_DEFAULTS.hours.map((d, i) => {
      const x = (Array.isArray(b.hours) ? b.hours : [])[i] ?? {}
      return { day: d.day, open: time(x.open), close: time(x.close), closed: !!x.closed }
    }),
    holidays_note: str('holidays_note', 120),
    pickup_note: str('pickup_note', 400),
    faq_title: str('faq_title', 80) || CONTACT_DEFAULTS.faq_title,
    faq_intro: str('faq_intro', 200),
    faqs: (Array.isArray(b.faqs) ? b.faqs : [])
      .map((f) => ({ q: String(f?.q ?? '').trim().slice(0, 200), a: String(f?.a ?? '').trim().slice(0, 2000) }))
      .filter((f) => f.q && f.a).slice(0, 30),
  }
  if (out.timezone) {
    try { new Intl.DateTimeFormat('en', { timeZone: out.timezone }) } catch { return res.status(400).json({ error: 'Unknown time zone (use e.g. Asia/Kathmandu or Australia/Sydney)' }) }
  }
  await setSetting('contact', JSON.stringify(out), storeScope(req))
  res.json(out)
}))
router.get('/messages', h(async (req, res) => {
  const [w, a] = storeFilter(req)
  const { rows } = await pool.query(`SELECT * FROM contact_messages ${w} ORDER BY handled, id DESC LIMIT 500`, a)
  res.json(rows)
}))
router.put('/messages/:id', h(async (req, res) => {
  const { rows } = await pool.query("UPDATE contact_messages SET handled=$2 WHERE id=$1 AND ($3 = '' OR store = $3) RETURNING *", [req.params.id, !!req.body?.handled, storeScope(req)])
  rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'Not found' })
}))
router.delete('/messages/:id', h(async (req, res) => {
  await pool.query("DELETE FROM contact_messages WHERE id=$1 AND ($2 = '' OR store = $2)", [req.params.id, storeScope(req)])
  res.json({ ok: true })
}))

// ---- review quotes shown in the homepage banner ----
router.get('/reviews', h(async (req, res) => {
  let list = []
  try { list = JSON.parse(await getSetting('reviews', storeScope(req))) } catch {}
  res.json(Array.isArray(list) ? list : [])
}))
router.put('/reviews', h(async (req, res) => {
  const list = (Array.isArray(req.body) ? req.body : [])
    .map((r) => ({
      quote: String(r?.quote ?? '').trim().slice(0, 400),
      author: String(r?.author ?? '').trim().slice(0, 80),
      stars: Math.min(5, Math.max(1, Math.round(Number(r?.stars) || 5))),
    }))
    .filter((r) => r.quote)
    .slice(0, 20)
  await setSetting('reviews', JSON.stringify(list), storeScope(req))
  res.json(list)
}))

// ---- reviews written by customers on product pages: approve, hide or delete them ----
router.get('/customer-reviews', h(async (req, res) => {
  const status = req.query.status === 'approved' ? 'approved' : req.query.status === 'all' ? null : 'pending'
  const { rows } = await pool.query(
    `SELECT r.id, r.product_id, p.name AS product_name, r.author, r.email, r.stars, r.body, r.status, r.created_at
       FROM customer_reviews r LEFT JOIN products p ON p.id = r.product_id
      WHERE ($1::text IS NULL OR r.status = $1) ORDER BY r.created_at DESC LIMIT 300`,
    [status],
  )
  res.json(rows)
}))
router.put('/customer-reviews/:id', h(async (req, res) => {
  const status = req.body?.status === 'approved' ? 'approved' : 'pending'
  await pool.query('UPDATE customer_reviews SET status=$1 WHERE id=$2', [status, Number(req.params.id)])
  res.json({ ok: true })
}))
router.delete('/customer-reviews/:id', h(async (req, res) => {
  await pool.query('DELETE FROM customer_reviews WHERE id=$1', [Number(req.params.id)])
  res.json({ ok: true })
}))

// ---- sale pop-up + site-wide discount ----
router.get('/sale', h(async (req, res) => {
  let sale = {}
  try { sale = JSON.parse(await getSetting('sale', storeScope(req))) || {} } catch {}
  res.json(sale)
}))
router.put('/sale', h(async (req, res) => {
  const b = req.body ?? {}
  const pct = Number(b.discount_percent)
  if (!(pct > 0 && pct <= 100)) return res.status(400).json({ error: 'Discount must be between 1 and 100%' })
  const date = (v) => {
    if (!v) return ''
    const t = new Date(v).getTime()
    return Number.isNaN(t) ? null : v
  }
  const starts_at = date(b.starts_at)
  const ends_at = date(b.ends_at)
  if (starts_at === null || ends_at === null) return res.status(400).json({ error: 'Invalid date' })
  if (starts_at && ends_at && new Date(ends_at) <= new Date(starts_at)) return res.status(400).json({ error: 'End must be after start' })
  const sale = {
    enabled: !!b.enabled,
    title: String(b.title ?? '').trim() || 'Sale',
    message: String(b.message ?? '').trim(),
    discount_percent: pct,
    button_text: String(b.button_text ?? '').trim() || 'Shop the sale',
    image_url: String(b.image_url ?? '').trim(),
    starts_at,
    ends_at,
    version: Date.now(), // a change re-shows the pop-up to visitors who closed the old one
  }
  await setSetting('sale', JSON.stringify(sale), storeScope(req))
  res.json(sale)
}))

// ---- SEO settings: titles, descriptions, indexing, analytics, search-console verification ----
router.get('/seo', h(async (req, res) => res.json(await getSeo(storeScope(req)))))
router.put('/seo', h(async (req, res) => {
  const r = cleanSeo(req.body)
  if (r.error) return res.status(400).json({ error: r.error })
  await setSetting('seo', JSON.stringify(r.value), storeScope(req))
  res.json(await getSeo(storeScope(req)))
}))

// ---- mega-menu (Men / Women / Accessories dropdowns) ----
router.get('/menu', h(async (req, res) => {
  let menu = {}
  try { menu = JSON.parse(await getSetting('menu', storeScope(req))) || {} } catch {}
  res.json(menu)
}))
router.put('/menu', h(async (req, res) => {
  const b = req.body ?? {}
  const str = (v, n) => String(v ?? '').trim().slice(0, n)
  const raw = Array.isArray(b.items) ? b.items : []
  if (!raw.length) return res.status(400).json({ error: 'The menu needs at least one item' })
  const items = []
  for (const it of raw.slice(0, 12)) {
    const label = str(it?.label, 40)
    if (!label) return res.status(400).json({ error: 'Every menu item needs a name' })
    if (it.panel) {
      const m = it.panel
      const columns = (Array.isArray(m.columns) ? m.columns : [])
        .slice(0, 6)
        .map((c) => ({
          title: str(c?.title, 60),
          links: (Array.isArray(c?.links) ? c.links : [])
            .slice(0, 20)
            .map((l) => [str(l?.[0], 80), str(l?.[1], 300)])
            .filter(([name, path]) => name && path),
        }))
        .filter((c) => c.title)
      if (!columns.length || !columns[0].links.length) return res.status(400).json({ error: `${label}: a dropdown needs a column with at least one link (or turn the dropdown off)` })
      items.push({ label, href: str(it.href, 300), panel: { caption: str(m.caption, 80), image_url: str(m.image_url, 4000), columns } })
    } else {
      const href = str(it.href, 300)
      if (!href) return res.status(400).json({ error: `${label}: choose where it links to` })
      items.push({ label, href })
    }
  }
  const out = { items }
  await setSetting('menu', JSON.stringify(out), storeScope(req))
  res.json(out)
}))

// ---- homepage "Shop by category" cards ----
const SECTIONS = ['Men', 'Women', 'Accessories', 'Bags']
const parseCat = (b) => {
  const section = SECTIONS.find((x) => x.toLowerCase() === String(b.section ?? '').toLowerCase())
  const title = String(b.title ?? '').trim()
  const tag = String(b.tag ?? '').trim()
  if (!section) return { error: 'Section must be Men, Women, Accessories or Bags' }
  if (!title) return { error: 'Title is required' }
  if (!tag) return { error: 'Link tag is required' }
  const keyword = String(b.keyword ?? '').trim() || null
  if (keyword) {
    try { new RegExp(keyword) } catch { return { error: 'Photo keyword is not a valid pattern' } }
  }
  return { v: [section, title, tag, keyword, String(b.image_url ?? '').trim() || null] }
}
// A store starts on the shared category list. Its first change copies that list for the store (src_id remembers
// which shared card each copy came from), so the edit never reaches other stores.
async function forkCategories(store) {
  if (!store) return
  if ((await pool.query('SELECT 1 FROM shop_categories WHERE store=$1 LIMIT 1', [store])).rows.length) return
  await pool.query(
    `INSERT INTO shop_categories (section,title,tag,keyword,image_url,position,store,src_id)
     SELECT section,title,tag,keyword,image_url,position,$1,id FROM shop_categories WHERE store=''`, [store])
}
// the row an edit should hit in this store: its own copy of a shared card, or its own card
async function ownCategory(store, id) {
  await forkCategories(store)
  const { rows } = await pool.query('SELECT * FROM shop_categories WHERE id=$1', [id])
  const row = rows[0]
  if (!row || row.store === store) return row
  const own = await pool.query('SELECT * FROM shop_categories WHERE store=$1 AND src_id=$2', [store, id])
  return own.rows[0]
}
router.get('/shop-categories', h(async (req, res) => {
  const st = storeScope(req)
  const own = st && (await pool.query('SELECT 1 FROM shop_categories WHERE store=$1 LIMIT 1', [st])).rows.length
  const { rows } = await pool.query('SELECT * FROM shop_categories WHERE store=$1 ORDER BY section DESC, position, id', [own ? st : ''])
  res.json(rows)
}))
router.post('/shop-categories', h(async (req, res) => {
  const { v, error } = parseCat(req.body)
  if (error) return res.status(400).json({ error })
  const st = storeScope(req)
  await forkCategories(st)
  const { rows } = await pool.query(
    `INSERT INTO shop_categories (section,title,tag,keyword,image_url,position,store)
     VALUES ($1,$2,$3,$4,$5,(SELECT COALESCE(MAX(position),0)+1 FROM shop_categories),$6) RETURNING *`, [...v, st])
  res.status(201).json(rows[0])
}))
router.put('/shop-categories/:id', h(async (req, res) => {
  const { v, error } = parseCat(req.body)
  if (error) return res.status(400).json({ error })
  const st = storeScope(req)
  const row = await ownCategory(st, req.params.id)
  if (!row || row.store !== st) return res.status(404).json({ error: 'Not found' })
  const { rows } = await pool.query(
    'UPDATE shop_categories SET section=$1,title=$2,tag=$3,keyword=$4,image_url=$5 WHERE id=$6 RETURNING *', [...v, row.id])
  res.json(rows[0])
}))
router.delete('/shop-categories/:id', h(async (req, res) => {
  const st = storeScope(req)
  const row = await ownCategory(st, req.params.id)
  if (row && row.store === st) await pool.query('DELETE FROM shop_categories WHERE id=$1', [row.id])
  res.json({ ok: true })
}))

export const PRODUCTS_WITH_PRICES = `
  SELECT p.*, COALESCE((SELECT json_object_agg(pp.country_code, json_build_object('price', pp.price, 'compare_at_price', pp.compare_at_price))
                        FROM product_prices pp WHERE pp.product_id = p.id), '{}'::json) AS prices,
         COALESCE((SELECT json_object_agg(ps.country_code, ps.qty) FROM product_stock ps WHERE ps.product_id = p.id), '{}'::json) AS stock
  FROM products p`

// manual per-country prices: { NP: { price: "11000", compare_at_price: "" } }. A blank price removes the override.
// Non-superadmins can only touch the countries they are assigned to.
async function savePrices(productId, prices, admin) {
  const scope = scopeOf(admin)
  const known = new Set((await pool.query('SELECT code FROM countries')).rows.map((r) => r.code))
  for (const [code, v] of Object.entries(prices && typeof prices === 'object' ? prices : {})) {
    if (!known.has(code) || (scope && !scope.includes(code))) continue
    const price = v?.price === '' || v?.price == null ? null : Number(v.price)
    const cmp = v?.compare_at_price === '' || v?.compare_at_price == null ? null : Number(v.compare_at_price)
    if (price === null) {
      await pool.query('DELETE FROM product_prices WHERE product_id=$1 AND country_code=$2', [productId, code])
    } else if (price >= 0 && (cmp === null || cmp >= 0)) {
      await pool.query(
        `INSERT INTO product_prices (product_id, country_code, price, compare_at_price) VALUES ($1,$2,$3,$4)
         ON CONFLICT (product_id, country_code) DO UPDATE SET price=$3, compare_at_price=$4`, [productId, code, price, cmp])
    }
  }
}

// quantity per country: { AU: "12", NP: "" }. Blank = not tracked (removes the row). Same country rules as prices.
async function saveStock(productId, stock, admin) {
  const scope = scopeOf(admin)
  const known = new Set((await pool.query('SELECT code FROM countries')).rows.map((r) => r.code))
  for (const [code, v] of Object.entries(stock && typeof stock === 'object' ? stock : {})) {
    if (!known.has(code) || (scope && !scope.includes(code))) continue
    if (v === '' || v == null) await pool.query('DELETE FROM product_stock WHERE product_id=$1 AND country_code=$2', [productId, code])
    else {
      const qty = Math.floor(Number(v))
      if (qty >= 0) await pool.query(
        `INSERT INTO product_stock (product_id, country_code, qty) VALUES ($1,$2,$3)
         ON CONFLICT (product_id, country_code) DO UPDATE SET qty=$3`, [productId, code, qty])
    }
  }
}

// Products are one shared catalogue; each store sees its own version:
//  • superadmin on "all stores" edits the shared product
//  • an admin on a store creates products only that store sells, and edits to shared ones become that store's own copy
//  • deleting a shared product from a store just hides it there
router.get('/products', h(async (req, res) => {
  const { rows } = await pool.query(`${PRODUCTS_WITH_PRICES} ORDER BY p.id DESC`)
  res.json(await scoped(rows, storeScope(req), { admin: true }))
}))

router.post('/products', h(async (req, res) => {
  const { v, error } = parse(req.body)
  if (error) return res.status(400).json({ error })
  const st = storeScope(req)
  const typed = cleanBarcode(req.body.barcode)
  if (typed === null) return res.status(400).json({ error: 'The barcode number can only have letters, numbers and dashes (4 to 40 characters)' })
  if (typed) {
    const used = (await pool.query('SELECT name FROM products WHERE barcode=$1', [typed])).rows[0]
    if (used) return res.status(400).json({ error: `The barcode ${typed} is already used by “${used.name}”` })
  }
  const handle = `${slug(v[0])}-${Date.now().toString(36)}`
  const { rows } = await pool.query(
    `INSERT INTO products (handle, name, category, price, compare_at_price, image_url, description, tags, images, sizes, colors, washcare, look_ids, stores)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [handle, ...v, st ? [st] : []],
  )
  // the typed barcode, or one made automatically from the id
  let code = typed || autoBarcode(rows[0].id)
  await pool.query('UPDATE products SET barcode=$2 WHERE id=$1', [rows[0].id, code]).catch(() => { code = null })
  rows[0].barcode = code
  await savePrices(rows[0].id, req.body.prices, req.admin)
  await saveStock(rows[0].id, req.body.stock, req.admin)
  res.status(201).json(rows[0])
}))

router.put('/products/:id', h(async (req, res) => {
  const { v, error } = parse(req.body)
  if (error) return res.status(400).json({ error })
  const st = storeScope(req)
  const cur = (await pool.query('SELECT * FROM products WHERE id=$1', [req.params.id])).rows[0]
  if (!cur) return res.status(404).json({ error: 'Not found' })
  const own = !st || (cur.stores.length === 1 && cur.stores[0] === st)
  const typed = cleanBarcode(req.body.barcode)
  if (typed === null) return res.status(400).json({ error: 'The barcode number can only have letters, numbers and dashes (4 to 40 characters)' })
  if (own && typed && typed !== cur.barcode) {
    const used = (await pool.query('SELECT name FROM products WHERE barcode=$1 AND id<>$2', [typed, cur.id])).rows[0]
    if (used) return res.status(400).json({ error: `The barcode ${typed} is already used by “${used.name}”` })
  }
  if (own) {
    await pool.query(
      `UPDATE products SET name=$2, category=$3, price=$4, compare_at_price=$5, image_url=$6, description=$7, tags=$8,
       images=$9, sizes=$10, colors=$11, washcare=$12, look_ids=$13 WHERE id=$1`,
      [req.params.id, ...v],
    )
    // changed or typed: use it; emptied: go back to the automatic one
    const next = typed || (req.body.barcode !== undefined ? autoBarcode(cur.id) : cur.barcode || autoBarcode(cur.id))
    if (next !== cur.barcode) await pool.query('UPDATE products SET barcode=$2 WHERE id=$1', [cur.id, next])
  } else {
    const [name, category, , , image_url, description, tags, images, sizes, colors, washcare, look_ids] = v
    const data = { name, category, image_url, description, tags, images, sizes, colors: JSON.parse(colors), washcare, look_ids }
    await pool.query(
      `INSERT INTO product_overrides (product_id, country_code, data) VALUES ($1,$2,$3)
       ON CONFLICT (product_id, country_code) DO UPDATE SET data=$3`, [req.params.id, st, JSON.stringify(data)])
  }
  await savePrices(cur.id, req.body.prices, req.admin)
  await saveStock(cur.id, req.body.stock, req.admin)
  res.json({ ok: true })
}))

router.delete('/products/:id', h(async (req, res) => {
  const st = storeScope(req)
  const cur = (await pool.query('SELECT * FROM products WHERE id=$1', [req.params.id])).rows[0]
  if (!cur) return res.status(404).json({ error: 'Not found' })
  if (!st || (cur.stores.length === 1 && cur.stores[0] === st)) await pool.query('DELETE FROM products WHERE id=$1', [cur.id])
  else
    await pool.query(
      `INSERT INTO product_overrides (product_id, country_code, hidden) VALUES ($1,$2,true)
       ON CONFLICT (product_id, country_code) DO UPDATE SET hidden=true`, [cur.id, st])
  res.json({ ok: true })
}))

// live carts, joined with current product details
router.get('/carts', h(async (_req, res) => {
  const { rows: carts } = await pool.query('SELECT * FROM carts ORDER BY updated_at DESC')
  const ids = [...new Set(carts.flatMap((c) => c.items.map((i) => i.product_id)))]
  const { rows: prods } = ids.length
    ? await pool.query('SELECT id, name, price, image_url FROM products WHERE id = ANY($1)', [ids])
    : { rows: [] }
  const byId = new Map(prods.map((p) => [p.id, p]))
  res.json(
    carts.map((c) => {
      const items = c.items
        .filter((i) => byId.has(i.product_id))
        .map((i) => {
          const p = byId.get(i.product_id)
          return { product_id: p.id, name: p.name, price: Number(p.price), image_url: p.image_url, qty: i.qty }
        })
      return {
        session_id: c.session_id,
        updated_at: c.updated_at,
        items,
        total: items.reduce((s, i) => s + i.price * i.qty, 0),
      }
    }).filter((c) => c.items.length),
  )
}))

const ORDER_STATUSES = ['new', 'dispatched', 'delivered', 'refund', 'exchange']
router.get('/orders', h(async (req, res) => {
  const st = storeScope(req)
  const { rows } = st
    ? await pool.query('SELECT * FROM orders WHERE country = $1 ORDER BY id DESC', [st])
    : await pool.query('SELECT * FROM orders ORDER BY id DESC')
  res.json({ orders: rows, statuses: ORDER_STATUSES })
}))
router.put('/orders/:id/status', h(async (req, res) => {
  const status = String(req.body?.status ?? '')
  if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' })
  const tn = req.body?.tracking_number
  const tu = req.body?.tracking_url
  const { rows } = await pool.query(
    `UPDATE orders SET status=$2, status_updated_at = CASE WHEN status <> $2 THEN now() ELSE status_updated_at END,
       tracking_number = CASE WHEN $3::text IS NULL THEN tracking_number ELSE NULLIF($3,'') END,
       tracking_url = CASE WHEN $4::text IS NULL THEN tracking_url ELSE NULLIF($4,'') END
     WHERE id=$1 RETURNING *`,
    [req.params.id, status, tn == null ? null : String(tn).trim().slice(0, 100), tu == null ? null : String(tu).trim().slice(0, 500)],
  )
  rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'Not found' })
}))

// ---- logos: nav bar, footer, favicon ----
router.get('/logos', h(async (req, res) => {
  let l = {}
  try { l = JSON.parse(await getSetting('logos', storeScope(req))) || {} } catch {}
  res.json(l)
}))
router.put('/logos', h(async (req, res) => {
  const b = req.body ?? {}
  const one = (v) => String(v ?? '').split('\n')[0].trim().slice(0, 1000)
  const out = { header: one(b.header), footer: one(b.footer), favicon: one(b.favicon), admin: one(b.admin), social: one(b.social) }
  await setSetting('logos', JSON.stringify(out), storeScope(req))
  res.json(out)
}))

// hero background (image or video) shown on the homepage
router.put('/settings', h(async (req, res) => {
  const store = storeScope(req)
  const url = String(req.body?.hero_media_url ?? '').trim()
  if (!url) {
    await delSetting(['hero_media_url', 'hero_media_type'], store)
    return res.json({ ok: true })
  }
  const type = req.body?.hero_media_type === 'image' ? 'image' : 'video'
  await setSetting('hero_media_url', url, store)
  await setSetting('hero_media_type', type, store)
  res.json({ ok: true })
}))

const EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/webm': '.webm',
}
router.post(
  '/upload',
  express.raw({ type: Object.keys(EXT), limit: '125mb' }),
  (req, res) => {
    const ext = EXT[req.headers['content-type']?.split(';')[0]]
    if (!ext || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Send a JPG, PNG, WEBP, GIF, MP4 or WEBM file' })
    const file = `${crypto.randomUUID()}${ext}`
    fs.writeFileSync(path.join(UPLOAD_DIR, file), req.body)
    res.status(201).json({ url: `/uploads/${file}` })
  },
)

// Paste a Pinterest pin link (pin.it/... or pinterest.com/pin/...): find its video, save it to uploads/, return the local address.
router.post('/resolve-media', h(async (req, res) => {
  const link = String(req.body?.url ?? '').trim()
  let host = ''
  try { host = new URL(link).hostname } catch {}
  if (!/(^|\.)(pin\.it|pinterest\.[a-z.]+)$/i.test(host)) return res.status(400).json({ error: 'Only Pinterest links can be fetched' })
  const get = (u) => fetch(u, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) })
  const page = await (await get(link)).text()
  const mp4 = page.match(/https:[^"'\\\s]+?\.mp4[^"'\\\s]*/)?.[0]
  if (!mp4) return res.status(422).json({ error: 'No video found at that Pinterest link (is it an image pin?)' })
  const vid = await get(mp4.replace(/\\u002F/g, '/'))
  if (!vid.ok) return res.status(502).json({ error: 'Could not download the video from Pinterest' })
  const buf = Buffer.from(await vid.arrayBuffer())
  if (buf.length > 125 * 1024 * 1024) return res.status(413).json({ error: 'Video is too large' })
  const file = `${crypto.randomUUID()}.mp4`
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf)
  res.status(201).json({ url: `/uploads/${file}` })
}))

// ---- POS & billing: sales made at the shop counter ----
const money2 = (n) => Math.round(Number(n) * 100) / 100
const PAYMENTS = ['cash', 'card', 'wallet', 'other']
router.post('/pos/sales', h(async (req, res) => {
  const b = req.body ?? {}
  const st = storeScope(req)
  const lines = (Array.isArray(b.items) ? b.items : [])
    .map((i) => ({ product_id: Number(i?.product_id), qty: Math.floor(Number(i?.qty)), price: money2(i?.price) }))
    .filter((i) => Number.isInteger(i.product_id) && i.qty > 0 && i.qty <= 999 && i.price >= 0)
  if (!lines.length) return res.status(400).json({ error: 'Add at least one product to the bill' })
  const payment = PAYMENTS.includes(b.payment) ? b.payment : 'cash'
  const taxRate = Math.min(100, Math.max(0, Number(b.tax_rate) || 0))
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const names = new Map((await db.query('SELECT id, name, barcode FROM products WHERE id = ANY($1)', [lines.map((l) => l.product_id)])).rows.map((r) => [r.id, r]))
    const items = []
    for (const l of lines) {
      const p = names.get(l.product_id)
      if (!p) throw Object.assign(new Error('A product on the bill no longer exists'), { code: 400 })
      if (st) {
        const t = await db.query('SELECT qty FROM product_stock WHERE product_id=$1 AND country_code=$2 FOR UPDATE', [l.product_id, st])
        if (t.rows.length) {
          if (t.rows[0].qty < l.qty) throw Object.assign(new Error(`Only ${t.rows[0].qty} of ${p.name} left in stock`), { code: 409 })
          await db.query('UPDATE product_stock SET qty = qty - $3 WHERE product_id=$1 AND country_code=$2', [l.product_id, st, l.qty])
        }
      }
      items.push({ product_id: l.product_id, name: p.name, barcode: p.barcode || '', qty: l.qty, price: l.price })
    }
    const subtotal = money2(items.reduce((n, i) => n + i.price * i.qty, 0))
    const discount = money2(Math.min(subtotal, Math.max(0, Number(b.discount) || 0)))
    const total = money2(subtotal - discount)
    const tax = taxRate ? money2(total - total / (1 + taxRate / 100)) : 0 // prices already include the tax
    const received = payment === 'cash' ? money2(b.received) : total
    if (payment === 'cash' && !(received >= total)) throw Object.assign(new Error('The cash received is less than the total'), { code: 400 })
    const change = payment === 'cash' ? money2(received - total) : 0
    const cur = st ? (await db.query('SELECT currency FROM countries WHERE code=$1', [st])).rows[0]?.currency : null
    const { rows } = await db.query(
      `INSERT INTO pos_sales (store, cashier, customer_name, customer_phone, items, subtotal, discount, tax_rate, tax, total, payment, received, change, currency)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [st, req.admin?.username || '', String(b.customer_name ?? '').trim().slice(0, 120), String(b.customer_phone ?? '').trim().slice(0, 40), JSON.stringify(items), subtotal, discount, taxRate, tax, total, payment, received, change, cur || 'AUD'],
    )
    await db.query('COMMIT')
    res.status(201).json(rows[0])
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    res.status(e.code === 400 || e.code === 409 ? e.code : 500).json({ error: e.message })
  } finally {
    db.release()
  }
}))
// the shop's own payment QR (its text), used to show a QR with the exact amount at the till
router.get('/pos/qr', h(async (req, res) => res.json({ payload: (await getSetting('pos_qr', storeScope(req))) || '' })))
router.put('/pos/qr', h(async (req, res) => {
  const payload = String(req.body?.payload ?? '').trim().slice(0, 2000)
  if (payload) await setSetting('pos_qr', payload, storeScope(req))
  else await delSetting(['pos_qr'], storeScope(req))
  res.json({ payload })
}))
// the shop's sales between two moments (the browser sends the start and end of the chosen day)
router.get('/pos/sales', h(async (req, res) => {
  const st = storeScope(req)
  const from = new Date(String(req.query.from || '')); const to = new Date(String(req.query.to || ''))
  if (isNaN(from) || isNaN(to)) return res.status(400).json({ error: 'Choose a day' })
  const { rows } = await pool.query(
    `SELECT * FROM pos_sales WHERE created_at >= $1 AND created_at < $2 AND ($3 = '' OR store = $3) ORDER BY created_at DESC LIMIT 500`,
    [from, to, st],
  )
  res.json(rows)
}))
router.post('/pos/sales/:id/void', h(async (req, res) => {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const sale = (await db.query('SELECT * FROM pos_sales WHERE id=$1 FOR UPDATE', [Number(req.params.id)])).rows[0]
    if (!sale) throw Object.assign(new Error('Sale not found'), { code: 404 })
    if (sale.status !== 'paid') throw Object.assign(new Error('This sale is already cancelled'), { code: 400 })
    if (sale.store)
      for (const i of sale.items)
        await db.query('UPDATE product_stock SET qty = qty + $3 WHERE product_id=$1 AND country_code=$2', [i.product_id, sale.store, i.qty])
    await db.query("UPDATE pos_sales SET status='void' WHERE id=$1", [sale.id])
    await db.query('COMMIT')
    res.json({ ok: true })
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    res.status([400, 404].includes(e.code) ? e.code : 500).json({ error: e.message })
  } finally {
    db.release()
  }
}))

export default router
