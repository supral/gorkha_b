// Product barcodes. Every product has one: the number typed in when it was created (its own manufacturer barcode),
// or an automatic EAN-13 made from its id (200 + 9-digit id + check digit) when that was left empty.
const check = (d12) => {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(d12[i]) * (i % 2 ? 3 : 1)
  return String((10 - (sum % 10)) % 10)
}
export const autoBarcode = (id) => {
  const d = '200' + String(id).padStart(9, '0')
  return d + check(d)
}
// '' when empty; the cleaned code, or null when it is not a usable barcode number
export const cleanBarcode = (raw) => {
  const c = String(raw ?? '').replace(/\s+/g, '')
  if (!c) return ''
  return /^[A-Za-z0-9-]{4,40}$/.test(c) ? c : null
}
