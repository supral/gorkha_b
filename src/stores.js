import { pool } from './db.js'

// The store a public request is for: ?store=np (slug) or ?store=NP (code) → 'NP', or '' when absent/unknown.
export async function storeOf(req) {
  const q = String(req.query?.store ?? '').trim().toLowerCase()
  if (!q) return ''
  const { rows } = await pool.query('SELECT code FROM countries WHERE slug=$1 OR lower(code)=$1', [q])
  return rows[0]?.code || ''
}

// fields a store can override on a shared product (prices have their own per-country table)
export const OVERRIDE_FIELDS = ['name', 'category', 'image_url', 'description', 'tags', 'images', 'sizes', 'colors', 'washcare', 'look_ids']

// Products as one store sees them: only the ones sold there, minus the ones it hid, with its own edits applied.
// admin + no store = everything, untouched.
export async function scoped(rows, store, { admin = false } = {}) {
  if (!store && admin) return rows.map((p) => ({ ...p, stores: p.stores || [] }))
  const ov = new Map()
  if (store) {
    const { rows: o } = await pool.query('SELECT product_id, data, hidden FROM product_overrides WHERE country_code=$1', [store])
    for (const r of o) ov.set(r.product_id, r)
  }
  const out = []
  for (const p of rows) {
    const stores = p.stores || []
    if (store ? stores.length && !stores.includes(store) : stores.length) continue
    const o = ov.get(p.id)
    if (o?.hidden) continue
    const data = o?.data || {}
    out.push({ ...p, ...data, id: p.id, overridden: Object.keys(data).length > 0 })
  }
  return out
}
