// Imports the product catalog from gorkhafashion.com.au (Shopify /products.json) into Postgres.
import { pool, initDb } from './db.js'

const BASE = 'https://www.gorkhafashion.com.au'

const stripHtml = (s = '') =>
  s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

async function fetchAll() {
  const all = []
  for (let page = 1; ; page++) {
    const res = await fetch(`${BASE}/products.json?limit=250&page=${page}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    if (!res.ok) throw new Error(`Fetch failed: ${res.status}`)
    const { products } = await res.json()
    if (!products.length) break
    all.push(...products)
  }
  return all
}

await initDb()
const products = await fetchAll()

// remove old placeholder rows that didn't come from the store
await pool.query('DELETE FROM products WHERE handle IS NULL')

for (const p of products) {
  const v = p.variants?.[0] ?? {}
  await pool.query(
    `INSERT INTO products (handle, name, category, price, compare_at_price, image_url, description, tags, source_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (handle) DO UPDATE SET
       name = EXCLUDED.name, category = EXCLUDED.category, price = EXCLUDED.price,
       compare_at_price = EXCLUDED.compare_at_price, image_url = EXCLUDED.image_url,
       description = EXCLUDED.description, tags = EXCLUDED.tags, source_url = EXCLUDED.source_url`,
    [
      p.handle,
      p.title,
      p.product_type || '',
      v.price ?? 0,
      v.compare_at_price || null,
      p.images?.[0]?.src ?? null,
      stripHtml(p.body_html),
      p.tags ?? [],
      `${BASE}/products/${p.handle}`,
    ],
  )
}

console.log(`Imported ${products.length} products`)
await pool.end()
