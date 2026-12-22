import pg from 'pg'
import 'dotenv/config'
import { hashPassword } from './auth.js'
import { autoBarcode } from './barcode.js'

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      handle TEXT UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      price NUMERIC(10,2) NOT NULL,
      compare_at_price NUMERIC(10,2),
      image_url TEXT,
      description TEXT,
      tags TEXT[] NOT NULL DEFAULT '{}',
      source_url TEXT
    )`)
  // upgrade tables created by earlier versions
  await pool.query(`
    ALTER TABLE products
      ADD COLUMN IF NOT EXISTS handle TEXT UNIQUE,
      ADD COLUMN IF NOT EXISTS compare_at_price NUMERIC(10,2),
      ADD COLUMN IF NOT EXISTS image_url TEXT,
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS source_url TEXT,
      ADD COLUMN IF NOT EXISTS images TEXT[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS sizes TEXT[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS colors JSONB NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS washcare TEXT,
      ADD COLUMN IF NOT EXISTS look_ids INTEGER[] NOT NULL DEFAULT '{}'`)

  await pool.query(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)

  // live carts: one row per browser session, items = [{ product_id, qty }]
  await pool.query(`
    CREATE TABLE IF NOT EXISTS carts (
      session_id TEXT PRIMARY KEY,
      items JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)

  // checkouts: items are a price/name snapshot at purchase time
  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      customer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      address TEXT NOT NULL,
      items JSONB NOT NULL,
      total NUMERIC(10,2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)

  // "Shop by category" cards on the homepage, managed from the admin
  await pool.query(`
    CREATE TABLE IF NOT EXISTS shop_categories (
      id SERIAL PRIMARY KEY,
      section TEXT NOT NULL,          -- 'Men' | 'Women' (the homepage tab)
      title TEXT NOT NULL,
      tag TEXT NOT NULL,              -- product tag the card links to
      keyword TEXT,                   -- optional regex on product category, used to pick a photo
      image_url TEXT,                 -- optional; falls back to a matching product's photo
      position INT NOT NULL DEFAULT 0
    )`)
  const { rows } = await pool.query('SELECT 1 FROM shop_categories LIMIT 1')
  if (!rows.length) {
    const seed = [
      ['Men', 'Shirts', 'men', "^men.?s? shirt"],
      ['Men', 'T-Shirts & Polos', "men's tshirt", 't-?shirt'],
      ['Men', 'Pants & Shorts', 'men', 'pants|shorts'],
      ['Men', 'Jackets', 'men', 'jacket'],
      ['Men', 'Bags', 'bags', null],
      ['Men', 'Accessories', 'accessories', null],
      ['Women', 'Jackets', 'women', 'jacket|puffer'],
      ['Women', 'Handbags', 'bags', null],
      ['Women', 'Accessories', 'accessories', null],
      ['Accessories', 'Sunglasses', 'accessories', 'sunglass'],
      ['Accessories', 'Bags', 'bags', null],
      ['Accessories', 'Water Bottles', 'accessories', 'bottle'],
      ['Accessories', 'Caps', 'caps', null],
      ['Bags', 'Handbags', 'bags', 'handbag'],
      ['Bags', 'Duffle Bags', 'bags', 'duffle'],
    ]
    for (const [i, [section, title, tag, keyword]] of seed.entries())
      await pool.query('INSERT INTO shop_categories (section,title,tag,keyword,position) VALUES ($1,$2,$3,$4,$5)', [section, title, tag, keyword, i])
  }

  // newsletter sign-ups ("Subscribe to our emails")
  await pool.query(`
    CREATE TABLE IF NOT EXISTS subscribers (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS subscribers_email_key ON subscribers (lower(email))')

  // barcode number per product (typed in when the product is created, or made automatically)
  await pool.query('ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode TEXT')
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_key ON products (barcode) WHERE barcode IS NOT NULL')
  for (const { id } of (await pool.query('SELECT id FROM products WHERE barcode IS NULL')).rows)
    await pool.query('UPDATE products SET barcode=$2 WHERE id=$1 AND barcode IS NULL', [id, autoBarcode(id)]).catch(() => {})

  // sales rung up at the shop counter (Admin → POS & billing)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pos_sales (
      id SERIAL PRIMARY KEY,
      store TEXT NOT NULL DEFAULT '',
      cashier TEXT,
      customer_name TEXT,
      customer_phone TEXT,
      items JSONB NOT NULL,
      subtotal NUMERIC(12,2) NOT NULL,
      discount NUMERIC(12,2) NOT NULL DEFAULT 0,
      tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
      tax NUMERIC(12,2) NOT NULL DEFAULT 0,
      total NUMERIC(12,2) NOT NULL,
      payment TEXT NOT NULL DEFAULT 'cash',
      received NUMERIC(12,2),
      change NUMERIC(12,2),
      currency TEXT NOT NULL DEFAULT 'AUD',
      status TEXT NOT NULL DEFAULT 'paid',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)

  // page views per product, used for "Most viewed / purchased"
  await pool.query('CREATE TABLE IF NOT EXISTS product_views (product_id INTEGER PRIMARY KEY, views INTEGER NOT NULL DEFAULT 0)')

  // reviews written by customers on a product page; shown only once approved in Admin → Product reviews
  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_reviews (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL,
      author TEXT NOT NULL,
      email TEXT,
      stars INTEGER NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)
  await pool.query('CREATE INDEX IF NOT EXISTS customer_reviews_product ON customer_reviews (product_id, status)')

  // messages sent from the Contact page form
  await pool.query(`
    CREATE TABLE IF NOT EXISTS contact_messages (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      order_number TEXT,
      message TEXT NOT NULL,
      handled BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)

  // ---- multi-country stores ----
  // One row per country. has_store = a full storefront at /<slug> (e.g. /aus, /np); without a store the
  // country is "ship-to only": the same site just shows prices in that country's currency.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS countries (
      code TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      currency TEXT NOT NULL,
      locale TEXT NOT NULL DEFAULT 'en',
      rate NUMERIC(14,6) NOT NULL DEFAULT 1,   -- units of this currency per 1 AUD (used when no manual price is set)
      has_store BOOLEAN NOT NULL DEFAULT false,
      active BOOLEAN NOT NULL DEFAULT true,
      position INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)
  if (!(await pool.query('SELECT 1 FROM countries LIMIT 1')).rows.length) {
    const seed = [
      ['AU', 'aus', 'Australia', 'AUD', 'en-AU', 1, true],
      ['NP', 'np', 'Nepal', 'NPR', 'en-NP', 88, true],
      ['NZ', 'nz', 'New Zealand', 'NZD', 'en-NZ', 1.1, false],
      ['US', 'us', 'United States', 'USD', 'en-US', 0.65, false],
      ['UK', 'uk', 'United Kingdom', 'GBP', 'en-GB', 0.51, false],
    ]
    for (const [i, c] of seed.entries())
      await pool.query('INSERT INTO countries (code,slug,name,currency,locale,rate,has_store,position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [...c, i])
  }
  // optional own website for a store, e.g. https://www.gorkhaco.com.au (empty = served at /<slug> of the main site)
  await pool.query(`ALTER TABLE countries ADD COLUMN IF NOT EXISTS domain TEXT NOT NULL DEFAULT ''`)
  // a price typed in by hand for one product in one country (overrides the converted price)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_prices (
      product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      country_code TEXT NOT NULL REFERENCES countries(code) ON DELETE CASCADE ON UPDATE CASCADE,
      price NUMERIC(12,2) NOT NULL,
      compare_at_price NUMERIC(12,2),
      PRIMARY KEY (product_id, country_code)
    )`)
  // quantity on hand per store country. No row = not tracked (always available); qty 0 = sold out there.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_stock (
      product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      country_code TEXT NOT NULL REFERENCES countries(code) ON DELETE CASCADE ON UPDATE CASCADE,
      qty INT NOT NULL CHECK (qty >= 0),
      PRIMARY KEY (product_id, country_code)
    )`)
  await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS country TEXT, ADD COLUMN IF NOT EXISTS currency TEXT`)
  // order statuses were renamed (new / dispatched / delivered / refund / exchange)
  await pool.query(`UPDATE orders SET status = CASE status WHEN 'processing' THEN 'new' WHEN 'shipped' THEN 'dispatched' WHEN 'completed' THEN 'delivered' WHEN 'cancelled' THEN 'refund' END WHERE status IN ('processing','shipped','completed','cancelled')`)
  // order tracking: courier reference + when the status last changed
  await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number TEXT, ADD COLUMN IF NOT EXISTS tracking_url TEXT, ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ`)

  // staff accounts: 'superadmin' manages countries + admins; 'admin' manages products/orders
  // (countries = the store codes an admin may price/see orders for; empty = all)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      countries TEXT[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`)
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS admins_username_key ON admins (lower(username))')
  if (!(await pool.query('SELECT 1 FROM admins LIMIT 1')).rows.length && process.env.ADMIN_PASSWORD) {
    await pool.query("INSERT INTO admins (username, password_hash, role) VALUES ('superadmin', $1, 'superadmin')", [hashPassword(process.env.ADMIN_PASSWORD)])
    console.log('Created first superadmin "superadmin" (password = ADMIN_PASSWORD from .env)')
  }

  // ---- per-store content ----
  // Content is edited per store: settings keys are "<CODE>:about" (that store only) or plain "about" (default for
  // every store without its own). Tables get a `store` column ('' = all stores).
  await pool.query(`ALTER TABLE shop_categories ADD COLUMN IF NOT EXISTS store TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS src_id INT`)
  await pool.query(`ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS store TEXT NOT NULL DEFAULT ''`)
  await pool.query('DROP INDEX IF EXISTS subscribers_email_key')
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS subscribers_email_store_key ON subscribers (lower(email), store)')
  await pool.query(`ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS store TEXT NOT NULL DEFAULT ''`)
  // products.stores: empty = sold in every store; ['NP'] = only the Nepal store
  await pool.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS stores TEXT[] NOT NULL DEFAULT '{}'`)
  // a store's own version of a shared product (text, photos, …) or a hidden flag, without touching other stores
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_overrides (
      product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      country_code TEXT NOT NULL REFERENCES countries(code) ON DELETE CASCADE ON UPDATE CASCADE,
      data JSONB NOT NULL DEFAULT '{}',
      hidden BOOLEAN NOT NULL DEFAULT false,
      PRIMARY KEY (product_id, country_code)
    )`)
}

// ---- store-scoped settings ----
const skey = (key, store) => (store ? `${store}:${key}` : key)
export async function getSetting(key, store = '') {
  const keys = store ? [skey(key, store), key] : [key]
  const { rows } = await pool.query('SELECT key, value FROM settings WHERE key = ANY($1)', [keys])
  return (rows.find((r) => r.key === keys[0]) || rows[0])?.value ?? null
}
export const setSetting = (key, value, store = '') =>
  pool.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [skey(key, store), value])
export const delSetting = (keys, store = '') => pool.query('DELETE FROM settings WHERE key = ANY($1)', [keys.map((k) => skey(k, store))])
// every setting as the given store sees it: its own values on top of the defaults
export async function allSettings(store = '') {
  const { rows } = await pool.query('SELECT key, value FROM settings')
  const out = {}
  for (const r of rows) if (!r.key.includes(':')) out[r.key] = r.value
  if (store) for (const r of rows) if (r.key.startsWith(`${store}:`)) out[r.key.slice(store.length + 1)] = r.value
  return out
}
// Contact page content (settings.contact). Everything is editable in Admin → Contact;
// sections with no content are hidden on the page.
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const CONTACT_DEFAULTS = {
  title: 'Contact',
  subtitle: 'Questions about an order, a product or sizing? Get in touch with the Gorkha Fashion team.',
  form_title: 'Send us a message',
  message_placeholder: 'Tell us what you need.',
  reply_note: 'We’ll reply to your email within one business day.',
  shop_title: 'Visit the shop',
  shop_name: '',
  address: '',
  map_query: '',
  parking_note: '',
  phone: '',
  phone_note: '',
  emails: [],
  timezone: '',
  hours: DAYS.map((day) => ({ day, open: '', close: '', closed: false })),
  holidays_note: '',
  pickup_note: '',
  faq_title: 'Quick answers',
  faq_intro: 'The things we’re asked most.',
  faqs: [],
}
export async function getContact(store = '') {
  let saved = {}
  try { saved = JSON.parse(await getSetting('contact', store)) || {} } catch {}
  return { ...CONTACT_DEFAULTS, ...saved }
}
