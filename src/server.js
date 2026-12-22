import express from 'express'
import cors from 'cors'
import { pool, initDb, getContact, getSetting, allSettings } from './db.js'
import { storeOf, scoped } from './stores.js'
import { getPage } from './pages.js'
import { getSeo, robotsTxt, sitemapXml, globalUrl } from './seo.js'
import adminRouter, { UPLOAD_DIR, PRODUCTS_WITH_PRICES } from './admin.js'

// Public products carry only the quantity of the store being browsed: stock_qty = number, or null when not tracked.
// The per-country `stock` map is admin-only.
const withStock = (rows, store) =>
  rows.map(({ stock, ...p }) => ({ ...p, stock_qty: store && stock && stock[store] != null ? Number(stock[store]) : null }))

const app = express()
app.use(cors())
app.use(express.json())

app.use('/uploads', express.static(UPLOAD_DIR))
app.use('/api/admin', adminRouter)

app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'Gorkha Fashion API' }))

// Storefronts and ship-to countries. has_store → /<slug> is a full store; otherwise only prices change.
app.get('/api/countries', async (_req, res) => {
  try {
    const list = (await pool.query('SELECT code, slug, name, currency, locale, rate, has_store, domain FROM countries WHERE active ORDER BY position, code')).rows
    // A country without a store of its own is served by the store of the admin it is assigned to
    // (Admin → Admins: an admin ticked AU, NZ, UK means NZ and UK are served by the AU store).
    const admins = (await pool.query("SELECT countries FROM admins WHERE role <> 'superadmin' AND cardinality(countries) > 0 ORDER BY id")).rows
    const stores = new Set(list.filter((c) => c.has_store).map((c) => c.code))
    const servedBy = (code) => {
      for (const a of admins) if (a.countries.includes(code)) { const s = a.countries.find((x) => stores.has(x)); if (s) return s }
      return ''
    }
    res.json(list.map((c) => ({ ...c, rate: Number(c.rate), served_by: c.has_store ? '' : servedBy(c.code) })))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// The main (global) website address, shown as "Global" in the country picker.
app.get('/api/site', async (req, res) => {
  try {
    res.json({ global_url: (await globalUrl()) || '' })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// every product carries `price` (AUD base) plus `prices` = manual per-country prices { NP: {price, compare_at_price} }
app.get('/api/products', async (req, res) => {
  try {
    const { rows } = await pool.query(`${PRODUCTS_WITH_PRICES} ORDER BY p.id`)
    const store = await storeOf(req)
    res.json(withStock(await scoped(rows, store), store))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- Men / Women homepage panels: text + image or video background (Admin → Panels) ----
app.get('/api/panels', async (req, res) => {
  try {
    let p = {}
    try { p = JSON.parse(await getSetting('panels', await storeOf(req))) || {} } catch {}
    res.json(p)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- About page split section (text on green + photo), edited in Admin → About ----
const ABOUT_DEFAULTS = {
  title: 'About Gorkha Fashion',
  text: 'Gorkha Fashion is a modern lifestyle brand inspired by the timeless legacy, bravery, and refined spirit of the Gorkha soldiers. Born from a fusion of heritage and contemporary design, the brand redefines elegance through versatile apparel and accessories that honor strength, resilience, and understated style.' + String.fromCharCode(10, 10) + 'Each piece — from sharp polos and tailored shirts to refined outerwear and accessories — is crafted for those who carry the legacy forward with pride and confidence. Gorkha Fashion isn’t just clothing; it’s a symbol of courage, heritage, and modern distinction.',
  button_text: 'Shop now',
  button_link: '/collection/all',
  image_url: '',
}
export async function getAbout(store = '') {
  let saved = {}
  try { saved = JSON.parse(await getSetting('about', store)) || {} } catch {}
  return { ...ABOUT_DEFAULTS, ...saved }
}
app.get('/api/about', async (req, res) => {
  try {
    res.json(await getAbout(await storeOf(req)))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- about / contact / terms / privacy page content, edited in Admin → Pages ----
app.get('/api/pages/:slug', async (req, res) => {
  try {
    const page = await getPage(req.params.slug, await storeOf(req))
    if (!page) return res.status(404).json({ error: 'Unknown page' })
    res.json(page)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- newsletter sign-up ----
const subSent = new Map()
app.post('/api/subscribe', async (req, res) => {
  try {
    const email = String(req.body?.email ?? '').trim().slice(0, 200)
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address' })
    if (req.body?.website) return res.status(201).json({ ok: true }) // honeypot
    const now = Date.now()
    const recent = (subSent.get(req.ip) || []).filter((t) => now - t < 3600e3)
    if (recent.length >= 10) return res.status(429).json({ error: 'Too many attempts — please try again later' })
    subSent.set(req.ip, [...recent, now])
    await pool.query('INSERT INTO subscribers (email, store) VALUES ($1,$2) ON CONFLICT DO NOTHING', [email, await storeOf(req)])
    res.status(201).json({ ok: true }) // same answer for new and existing addresses
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- contact page ----
app.get('/api/contact', async (req, res) => {
  try {
    res.json(await getContact(await storeOf(req)))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

const sent = new Map() // ip -> timestamps, a small guard against form spam
app.post('/api/contact-messages', async (req, res) => {
  try {
    const b = req.body ?? {}
    const name = String(b.name ?? '').trim().slice(0, 120)
    const email = String(b.email ?? '').trim().slice(0, 200)
    const message = String(b.message ?? '').trim().slice(0, 5000)
    if (!name) return res.status(400).json({ error: 'Please enter your name' })
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email' })
    if (!message) return res.status(400).json({ error: 'Please write a message' })
    if (b.website) return res.status(201).json({ ok: true }) // honeypot field: bots fill it in
    const now = Date.now()
    const recent = (sent.get(req.ip) || []).filter((t) => now - t < 3600e3)
    if (recent.length >= 5) return res.status(429).json({ error: 'Too many messages — please try again later' })
    sent.set(req.ip, [...recent, now])
    await pool.query(
      'INSERT INTO contact_messages (name,email,phone,order_number,message,store) VALUES ($1,$2,$3,$4,$5,$6)',
      [name, email, String(b.phone ?? '').trim().slice(0, 40) || null, String(b.order_number ?? '').trim().slice(0, 40) || null, message, await storeOf(req)],
    )
    res.status(201).json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Customer review quotes for the homepage banner (settings.reviews, edited in Admin → Reviews)
app.get('/api/reviews', async (req, res) => {
  try {
    let list = []
    try { list = JSON.parse(await getSetting('reviews', await storeOf(req))) } catch {}
    res.json(Array.isArray(list) ? list : [])
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// A scanned barcode (or the /b/<code> address in a label's QR code) -> the product id
app.get('/api/barcode/:code', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT id FROM products WHERE barcode=$1', [String(req.params.code).trim()])
    if (!rows[0]) return res.status(404).json({ error: 'Unknown barcode' })
    res.json({ id: rows[0].id })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- "Most viewed / purchased": product ids ranked by units ordered (x5) plus page views ----
const viewSeen = new Map()
app.post('/api/products/:id/view', async (req, res) => {
  try {
    const id = Number(req.params.id)
    const k = `${req.ip}:${id}`
    if (id > 0 && now() - (viewSeen.get(k) || 0) > 1800e3) {
      viewSeen.set(k, now())
      await pool.query('INSERT INTO product_views (product_id, views) VALUES ($1,1) ON CONFLICT (product_id) DO UPDATE SET views = product_views.views + 1', [id])
    }
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})
function now() { return Date.now() }
app.get('/api/best-sellers', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.id, COALESCE(b.sold, 0) AS sold, COALESCE(v.views, 0) AS views
         FROM products p
         LEFT JOIN (
           SELECT (i->>'product_id')::int AS pid, SUM(COALESCE((i->>'qty')::int, 1)) AS sold
             FROM orders o, jsonb_array_elements(o.items) i
            WHERE o.status <> 'refund' GROUP BY 1
         ) b ON b.pid = p.id
         LEFT JOIN product_views v ON v.product_id = p.id
        ORDER BY (COALESCE(b.sold, 0) * 5 + COALESCE(v.views, 0)) DESC, p.id DESC LIMIT 12`,
    )
    res.json(rows.map((r) => ({ id: r.id, sold: Number(r.sold), views: Number(r.views) })))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Customer reviews of one product: anyone can write one; it shows after the owner approves it (Admin → Product reviews)
app.get('/api/products/:id/reviews', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT author, stars, body AS text, created_at AS date FROM customer_reviews WHERE product_id=$1 AND status='approved' ORDER BY created_at DESC LIMIT 100`,
      [Number(req.params.id) || 0],
    )
    res.json(rows)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})
const revSent = new Map()
app.post('/api/products/:id/reviews', async (req, res) => {
  try {
    const b = req.body ?? {}
    const id = Number(req.params.id)
    const author = String(b.author ?? '').trim().slice(0, 80)
    const email = String(b.email ?? '').trim().slice(0, 200)
    const text = String(b.text ?? '').trim().slice(0, 1000)
    const stars = Math.round(Number(b.stars))
    if (!author) return res.status(400).json({ error: 'Please enter your name' })
    if (!(stars >= 1 && stars <= 5)) return res.status(400).json({ error: 'Please choose 1 to 5 stars' })
    if (text.length < 5) return res.status(400).json({ error: 'Please write a few words about the product' })
    if (email && !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email, or leave it empty' })
    if (b.website) return res.status(201).json({ ok: true }) // honeypot
    const { rowCount } = await pool.query('SELECT 1 FROM products WHERE id=$1', [id])
    if (!rowCount) return res.status(404).json({ error: 'Product not found' })
    const now = Date.now()
    const recent = (revSent.get(req.ip) || []).filter((t) => now - t < 3600e3)
    if (recent.length >= 5) return res.status(429).json({ error: 'Too many reviews, please try again later' })
    revSent.set(req.ip, [...recent, now])
    await pool.query('INSERT INTO customer_reviews (product_id, author, email, stars, body) VALUES ($1,$2,$3,$4,$5)', [id, author, email || null, stars, text])
    res.status(201).json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- SEO: public settings for the page head + robots.txt + sitemap.xml ----
app.get('/api/seo', async (req, res) => {
  try {
    res.json(await getSeo(await storeOf(req)))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})
app.get('/robots.txt', async (req, res) => {
  try {
    res.type('text/plain').send(await robotsTxt(req))
  } catch (e) {
    res.status(500).send(e.message)
  }
})
app.get('/sitemap.xml', async (req, res) => {
  try {
    res.type('application/xml').send(await sitemapXml(req, `${PRODUCTS_WITH_PRICES} ORDER BY p.id`))
  } catch (e) {
    res.status(500).send(e.message)
  }
})

// Mega-menu content (columns, links, caption, photo) lives in settings.menu, edited from Admin → Menu.
// Empty = the site falls back to its built-in default menu.
app.get('/api/menu', async (req, res) => {
  try {
    let menu = null
    try { menu = JSON.parse(await getSetting('menu', await storeOf(req))) } catch {}
    res.json(menu && typeof menu === 'object' ? menu : {})
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Logos (nav bar, footer, favicon) live in settings.logos, edited from Admin → Logos. Empty = built-in files.
app.get('/api/logos', async (req, res) => {
  try {
    let logos = null
    try { logos = JSON.parse(await getSetting('logos', await storeOf(req))) } catch {}
    res.json(logos && typeof logos === 'object' ? logos : {})
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Sale config lives in settings.sale (JSON), edited from Admin → Sale.
export async function getSale(store = '') {
  let sale
  try { sale = JSON.parse(await getSetting('sale', store)) } catch { return null }
  if (!sale?.enabled) return null
  const pct = Number(sale.discount_percent)
  if (!(pct > 0 && pct <= 100)) return null
  const now = Date.now()
  if (sale.starts_at && now < new Date(sale.starts_at).getTime()) return null
  if (sale.ends_at && now > new Date(sale.ends_at).getTime()) return null
  return { ...sale, discount_percent: pct }
}
app.get('/api/sale', async (req, res) => {
  try {
    const sale = await getSale(await storeOf(req))
    res.json(sale ? { active: true, ...sale } : { active: false })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

const HIGHLIGHTS = [
  { title: 'Men', tag: 'Men', path: '/?category=men#products' },
  { title: 'Women', tag: 'Women', path: '/?category=women#products' },
  { title: 'Bags', tag: 'Bags', path: '/?category=bags#products' },
  { title: 'Accessories', tag: 'Accessories', path: '/?category=accessories#products' },
]

app.get('/api/highlights', async (req, res) => {
  try {
    const store = await storeOf(req)
    const out = []
    const used = new Set()
    for (const h of HIGHLIGHTS) {
      const { rows } = await pool.query(
        `SELECT image_url FROM products
         WHERE image_url IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(tags) t WHERE lower(t) = lower($1))
           AND (cardinality(stores) = 0 OR $2 = ANY(stores))
         ORDER BY id DESC`,
        [h.tag, store],
      )
      const pick = (rows.find((r) => !used.has(r.image_url)) ?? rows[0])?.image_url ?? null
      used.add(pick)
      out.push({
        title: h.title,
        count: rows.length,
        image_url: pick,
        url: h.path,
      })
    }
    res.json(out)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/shop-categories', async (req, res) => {
  try {
    const store = await storeOf(req)
    const { rows } = await pool.query(
      `SELECT c.id, c.section, c.title, c.tag,
         COALESCE(NULLIF(c.image_url, ''), (
           SELECT p.image_url FROM products p
           WHERE p.image_url IS NOT NULL
             AND (cardinality(p.stores) = 0 OR $1 = ANY(p.stores))
             AND EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE lower(t) = lower(c.section))
             AND (c.keyword IS NULL OR c.keyword = '' OR p.category ~* c.keyword)
             AND (c.keyword IS NOT NULL AND c.keyword <> '' OR EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE lower(t) = lower(c.tag)))
           ORDER BY p.id LIMIT 1
         )) AS image_url
       FROM shop_categories c
       WHERE c.store = CASE WHEN EXISTS (SELECT 1 FROM shop_categories x WHERE x.store = $1 AND $1 <> '') THEN $1 ELSE '' END
       ORDER BY c.position, c.id`,
      [store],
    )
    res.json(rows)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// products that belong to one "Shop by category" card (same rule as its photo)
app.get('/api/shop-categories/:id/products', async (req, res) => {
  try {
    const { rows: c } = await pool.query('SELECT * FROM shop_categories WHERE id=$1', [Number(req.params.id) || 0])
    if (!c[0]) return res.status(404).json({ error: 'Not found' })
    const cat = c[0]
    const store = await storeOf(req)
    const { rows: all } = await pool.query(
      `${PRODUCTS_WITH_PRICES}
       WHERE EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE lower(t) = lower($1))
         AND ($3::text IS NULL OR $3 = '' OR p.category ~* $3)
         AND ($3::text IS NOT NULL AND $3 <> '' OR EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE lower(t) = lower($2)))
       ORDER BY p.id`,
      [cat.section, cat.tag, cat.keyword],
    )
    const rows = withStock(await scoped(all, store), store)
    res.json({ category: { id: cat.id, section: cat.section, title: cat.title }, products: rows })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

const CLOTHES = `(category ~* 'shirt|jacket|puffer|pants|shorts|dress|top')`

app.get('/api/sections', async (req, res) => {
  try {
    const store = await storeOf(req)
    const q = async (tag) =>
      (
        await pool.query(
          `SELECT name, image_url FROM products
           WHERE image_url IS NOT NULL AND ${CLOTHES}
             AND (cardinality(stores) = 0 OR $2 = ANY(stores))
             AND EXISTS (SELECT 1 FROM unnest(tags) t WHERE lower(t) = lower($1))
           ORDER BY id`,
          [tag, store],
        )
      ).rows
    const women = await q('Women')
    const men = await q('Men')
    res.json([
      { key: 'women', title: 'Women', tagline: 'Elegant, confident and effortless', count: women.length, items: women.slice(0, 3), url: '/?category=women#products' },
      { key: 'men', title: 'Men', tagline: 'Tailored heritage for every occasion', count: men.length, items: men.slice(0, 3), url: '/?category=men#products' },
    ])
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/products/:id', async (req, res) => {
  try {
    const { rows: base } = await pool.query(`${PRODUCTS_WITH_PRICES} WHERE p.id = $1`, [req.params.id])
    const store = await storeOf(req)
    const rows = withStock(await scoped(base, store), store)
    if (rows[0]) return res.json(rows[0])
    // the product exists but is not sold in this country (or is hidden there): show it as out of stock, not as missing
    if (base[0]) {
      const { stock, ...p } = base[0]
      return res.json({ ...p, stock_qty: 0, unavailable: true })
    }
    res.status(404).json({ error: 'Not found' })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/settings', async (req, res) => {
  try {
    res.json(await allSettings(await storeOf(req)))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ---- cart & checkout (public) ----
const cleanItems = (items) => {
  const merged = new Map()
  for (const i of Array.isArray(items) ? items : []) {
    const id = Number(i?.id ?? i?.product_id)
    const qty = Math.min(99, Math.floor(Number(i?.qty)))
    if (!(Number.isInteger(id) && qty > 0)) continue
    const cur = merged.get(id) || { qty: 0, options: '' }
    const opt = String(i?.options ?? '').slice(0, 120).trim()
    merged.set(id, { qty: Math.min(99, cur.qty + qty), options: opt || cur.options })
  }
  return [...merged].map(([product_id, v]) => ({ product_id, qty: v.qty, options: v.options }))
}
const validSid = (s) => typeof s === 'string' && /^[\w-]{8,64}$/.test(s)

app.put('/api/cart', async (req, res) => {
  try {
    const { session_id } = req.body ?? {}
    if (!validSid(session_id)) return res.status(400).json({ error: 'Bad session' })
    const items = cleanItems(req.body.items)
    if (!items.length) await pool.query('DELETE FROM carts WHERE session_id=$1', [session_id])
    else
      await pool.query(
        `INSERT INTO carts (session_id, items) VALUES ($1,$2)
         ON CONFLICT (session_id) DO UPDATE SET items=$2, updated_at=now()`,
        [session_id, JSON.stringify(items)],
      )
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/orders', async (req, res) => {
  try {
    const b = req.body ?? {}
    const name = String(b.name ?? '').trim()
    const email = String(b.email ?? '').trim()
    const phone = String(b.phone ?? '').trim()
    const address = String(b.address ?? '').trim()
    if (!name || !address) return res.status(400).json({ error: 'Name and address are required' })
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'A valid email is required' })
    const wanted = cleanItems(b.items)
    if (!wanted.length) return res.status(400).json({ error: 'Your cart is empty' })

    // prices come from the database, never from the browser: the country's manual price if set, else base AUD × rate
    const cq = await pool.query('SELECT * FROM countries WHERE active AND (slug=$1 OR code=upper($1))', [String(b.country ?? '').toLowerCase()])
    const country = cq.rows[0] || (await pool.query("SELECT * FROM countries WHERE code='AU'")).rows[0]
    const rate = Number(country?.rate ?? 1)
    const digits = ['NPR', 'JPY', 'KRW'].includes(country?.currency) ? 0 : 2
    const { rows } = await pool.query(
      `SELECT p.id, p.name, p.image_url, COALESCE(pp.price, ROUND(p.price * $2, $3)) AS price
       FROM products p LEFT JOIN product_prices pp ON pp.product_id = p.id AND pp.country_code = $4
       WHERE p.id = ANY($1)`,
      [wanted.map((w) => w.product_id), rate, digits, country?.code || 'AU'],
    )
    const byId = new Map(rows.map((r) => [r.id, r]))
    const items = wanted
      .filter((w) => byId.has(w.product_id))
      .map((w) => {
        const p = byId.get(w.product_id)
        return { product_id: p.id, name: p.name, price: Number(p.price), image_url: p.image_url, qty: w.qty, ...(w.options ? { options: w.options } : {}) }
      })
    if (!items.length) return res.status(400).json({ error: 'Those products are no longer available' })
    // a product that is not sold in this store cannot be ordered there
    const shop = await storeOf(req)
    if (shop) {
      const full = (await pool.query(`${PRODUCTS_WITH_PRICES} WHERE p.id = ANY($1)`, [items.map((i) => i.product_id)])).rows
      const sold = new Set((await scoped(full, shop)).map((p) => p.id))
      const bad = items.find((i) => !sold.has(i.product_id))
      if (bad) return res.status(409).json({ error: `${bad.name} is out of stock in this country` })
    }
    // an active sale discounts every item; the price saved on the order is the discounted one
    const sale = await getSale(country?.code || '')
    if (sale) for (const i of items) i.price = Math.round(i.price * (100 - sale.discount_percent)) / 100
    const total = items.reduce((s, i) => s + i.price * i.qty, 0)

    // quantity on hand is kept per store: take what was ordered, or refuse if the store doesn't have enough.
    // Products with no quantity row for this store aren't tracked.
    const store = await storeOf(req)
    const db = await pool.connect()
    let ins
    try {
      await db.query('BEGIN')
      const want = new Map()
      for (const i of items) want.set(i.product_id, (want.get(i.product_id) || 0) + i.qty)
      if (store) {
        for (const [pid, qty] of want) {
          const t = await db.query('SELECT 1 FROM product_stock WHERE product_id=$1 AND country_code=$2', [pid, store])
          if (!t.rows.length) continue
          const u = await db.query('UPDATE product_stock SET qty = qty - $3 WHERE product_id=$1 AND country_code=$2 AND qty >= $3 RETURNING qty', [pid, store, qty])
          if (!u.rows.length) {
            await db.query('ROLLBACK')
            const left = (await pool.query('SELECT qty FROM product_stock WHERE product_id=$1 AND country_code=$2', [pid, store])).rows[0]?.qty ?? 0
            const nm = items.find((i) => i.product_id === pid)?.name
            return res.status(409).json({ error: left > 0 ? `Only ${left} of ${nm} left` : `${nm} is sold out` })
          }
        }
      }
      ins = await db.query(
        `INSERT INTO orders (customer_name, email, phone, address, items, total, country, currency)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, total, currency`,
        [name, email, phone || null, address, JSON.stringify(items), total.toFixed(2), country?.code || null, country?.currency || null],
      )
      await db.query('COMMIT')
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      db.release()
    }
    if (validSid(b.session_id)) await pool.query('DELETE FROM carts WHERE session_id=$1', [b.session_id])
    res.status(201).json(ins.rows[0])
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// customers track an order with its number + the email used at checkout (both must match)
app.post('/api/orders/track', async (req, res) => {
  try {
    const id = parseInt(String(req.body?.id ?? '').replace(/\D/g, ''), 10)
    const email = String(req.body?.email ?? '').trim().toLowerCase()
    if (!Number.isInteger(id) || id < 1 || id > 2147483647 || !email) return res.status(400).json({ error: 'Enter your order number and email' })
    const { rows } = await pool.query(
      `SELECT id, status, items, total, currency, created_at, status_updated_at, tracking_number, tracking_url
       FROM orders WHERE id=$1 AND lower(email)=$2`, [id, email])
    if (!rows[0]) return res.status(404).json({ error: 'We could not find an order with those details' })
    const o = rows[0]
    res.json({ ...o, items: o.items.map((i) => ({ name: i.name, qty: i.qty, options: i.options || '', image_url: i.image_url || '' })) })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

const PORT = process.env.PORT || 5000
initDb()
  .then(() => app.listen(PORT, () => console.log(`Gorkha Fashion API on http://localhost:${PORT}`)))
  .catch((e) => {
    console.error('Database init failed:', e.message)
    process.exit(1)
  })
