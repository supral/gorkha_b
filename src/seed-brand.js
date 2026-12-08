// Adds Gorkha-branded demo products (brand green / red / white) with generated product images.
// Images are written to uploads/ as SVG; products are upserted by handle, so re-running is safe.
//   npm run seed:brand
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool, initDb } from './db.js'

const UPLOAD_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads')
const SWATCH = {
  Green: { fill: '#4a5626', shade: '#3a4420', ink: '#ffffff', accent: '#ed1f29' },
  Red: { fill: '#ed1f29', shade: '#c8161f', ink: '#ffffff', accent: '#ffffff' },
  White: { fill: '#ffffff', shade: '#e6e2d9', ink: '#4a5626', accent: '#ed1f29' },
}

const logo = (c, y = 400, size = 46) =>
  `<text x="300" y="${y}" text-anchor="middle" font-family="Georgia,serif" font-size="${size}" letter-spacing="8" fill="${c.ink}">GORKHA</text>
   <rect x="${300 - 40}" y="${y + 14}" width="80" height="4" fill="${c.accent}"/>`

const SHAPES = {
  tee: (c) => `
    <path d="M200 170 L120 220 L70 330 L135 365 L170 315 L170 650 Q170 672 192 672 L408 672 Q430 672 430 650 L430 315 L465 365 L530 330 L480 220 L400 170 Q300 240 200 170 Z" fill="${c.fill}" stroke="${c.shade}" stroke-width="3"/>
    <path d="M200 170 Q300 240 400 170 Q300 205 200 170 Z" fill="${c.shade}"/>
    ${logo(c)}`,
  polo: (c) => `
    <path d="M200 170 L120 220 L70 330 L135 365 L170 315 L170 650 Q170 672 192 672 L408 672 Q430 672 430 650 L430 315 L465 365 L530 330 L480 220 L400 170 L340 190 L300 250 L260 190 Z" fill="${c.fill}" stroke="${c.shade}" stroke-width="3"/>
    <path d="M200 170 L260 190 L300 250 L300 175 Z M400 170 L340 190 L300 250 L300 175 Z" fill="${c.shade}"/>
    <rect x="293" y="250" width="14" height="110" fill="${c.shade}"/><circle cx="300" cy="280" r="4" fill="${c.ink}"/><circle cx="300" cy="320" r="4" fill="${c.ink}"/>
    <text x="395" y="290" font-family="Georgia,serif" font-size="22" fill="${c.ink}" text-anchor="middle">G</text>`,
  hoodie: (c) => `
    <path d="M205 165 L110 215 L60 520 L130 535 L170 330 L170 660 Q170 680 192 680 L408 680 Q430 680 430 660 L430 330 L470 535 L540 520 L490 215 L395 165 Q300 245 205 165 Z" fill="${c.fill}" stroke="${c.shade}" stroke-width="3"/>
    <path d="M205 165 Q215 90 300 85 Q385 90 395 165 Q300 245 205 165 Z" fill="${c.shade}"/>
    <path d="M240 175 Q300 215 360 175 Q300 140 240 175 Z" fill="#00000022"/>
    <path d="M270 215 L268 290 M330 215 L332 290" stroke="${c.ink}" stroke-width="5" stroke-linecap="round"/>
    <path d="M215 520 L385 520 L410 640 L190 640 Z" fill="${c.shade}" opacity=".55"/>
    ${logo(c, 440, 40)}`,
  cap: (c) => `
    <path d="M130 470 Q130 220 300 215 Q470 220 470 470 Z" fill="${c.fill}" stroke="${c.shade}" stroke-width="3"/>
    <path d="M300 215 L300 470 M215 235 Q210 350 225 470 M385 235 Q390 350 375 470" stroke="${c.shade}" stroke-width="3" fill="none"/>
    <path d="M110 470 L490 470 Q560 500 520 540 Q300 590 90 520 Q60 495 110 470 Z" fill="${c.shade}"/>
    <circle cx="300" cy="215" r="14" fill="${c.accent}"/>
    <text x="300" y="400" text-anchor="middle" font-family="Georgia,serif" font-size="34" letter-spacing="6" fill="${c.ink}">GORKHA</text>`,
  tote: (c) => `
    <path d="M200 280 Q200 110 300 110 Q400 110 400 280" fill="none" stroke="${c.shade}" stroke-width="22" stroke-linecap="round"/>
    <path d="M130 270 L470 270 L490 690 Q490 710 470 710 L130 710 Q110 710 110 690 Z" fill="${c.fill}" stroke="${c.shade}" stroke-width="3"/>
    <rect x="130" y="270" width="340" height="30" fill="${c.shade}" opacity=".5"/>
    ${logo(c, 490, 50)}`,
}

const svg = (shape, color) => {
  const c = SWATCH[color]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="900" height="1200">
  <defs><radialGradient id="g" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#fffaf4"/><stop offset="1" stop-color="#f0e2d3"/></radialGradient></defs>
  <rect width="600" height="800" fill="url(#g)"/>
  <ellipse cx="300" cy="735" rx="190" ry="20" fill="#3a442022"/>
  ${SHAPES[shape](c)}
</svg>`
}

const PRODUCTS = [
  { handle: 'gorkha-heritage-tee', name: 'GORKHA HERITAGE TEE', category: "Men's T-shirt", shape: 'tee', price: 45, compare: 59, colors: ['Green', 'Red', 'White'], sizes: ['S', 'M', 'L', 'XL'], tags: ['Men', 'Women', "Men's Tshirt"],
    description: 'Soft ring-spun cotton tee with the Gorkha wordmark. Relaxed fit, made to be worn every day.', washcare: 'Machine wash cold. Do not bleach. Tumble dry low.' },
  { handle: 'gorkha-classic-polo', name: 'GORKHA CLASSIC POLO', category: "Men's Shirt", shape: 'polo', price: 65, compare: null, colors: ['Green', 'White'], sizes: ['S', 'M', 'L', 'XL'], tags: ['Men'],
    description: 'A clean piqué polo with a two-button placket and embroidered crest.', washcare: 'Machine wash cold. Iron on low heat.' },
  { handle: 'gorkha-everyday-hoodie', name: 'GORKHA EVERYDAY HOODIE', category: 'Hoodie', shape: 'hoodie', price: 89, compare: 119, colors: ['Green', 'Red', 'White'], sizes: ['S', 'M', 'L', 'XL', 'XXL'], tags: ['Men', 'Women'],
    description: 'Heavyweight brushed-fleece hoodie with a roomy kangaroo pocket and drawstring hood.', washcare: 'Wash inside out, cold. Do not tumble dry hot.' },
  { handle: 'kukri-field-cap', name: 'KUKRI FIELD CAP', category: 'Caps', shape: 'cap', price: 32, compare: 40, colors: ['Green', 'Red'], sizes: [], tags: ['Accessories', 'Caps', 'Men', 'Women'],
    description: 'Six-panel cotton twill cap with an adjustable strap and embroidered wordmark.', washcare: 'Spot clean only.' },
  { handle: 'gorkha-canvas-tote', name: 'GORKHA CANVAS TOTE', category: "Women's Handbag", shape: 'tote', price: 38, compare: null, colors: ['Green', 'White'], sizes: [], tags: ['Accessories', 'bags', 'Women'],
    description: 'Sturdy cotton canvas tote with reinforced handles — roomy enough for daily carry.', washcare: 'Hand wash cold. Air dry.' },
]

await initDb()
for (const p of PRODUCTS) {
  const colors = []
  for (const name of p.colors) {
    const file = `brand-${p.handle}-${name.toLowerCase()}.svg`
    fs.writeFileSync(path.join(UPLOAD_DIR, file), svg(p.shape, name))
    colors.push({ name, hex: SWATCH[name].fill, image_url: `/uploads/${file}` })
  }
  const images = colors.map((c) => c.image_url)
  await pool.query(
    `INSERT INTO products (handle, name, category, price, compare_at_price, image_url, description, tags, images, sizes, colors, washcare)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (handle) DO UPDATE SET name=EXCLUDED.name, category=EXCLUDED.category, price=EXCLUDED.price,
       compare_at_price=EXCLUDED.compare_at_price, image_url=EXCLUDED.image_url, description=EXCLUDED.description,
       tags=EXCLUDED.tags, images=EXCLUDED.images, sizes=EXCLUDED.sizes, colors=EXCLUDED.colors, washcare=EXCLUDED.washcare`,
    [p.handle, p.name, p.category, p.price, p.compare, images[0], p.description, p.tags, images, p.sizes, JSON.stringify(colors), p.washcare],
  )
}
console.log(`Seeded ${PRODUCTS.length} brand products`)
await pool.end()
