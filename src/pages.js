// Editable content for the four marketing pages: about, contact, terms, privacy.
// Defaults come from the gorkha-*.html reference designs. Each page is saved as JSON in settings (key page_<slug>,
// per store like every other setting) and edited in Admin → Pages. Whatever is not saved falls back to the default.
//
// Text fields understand a little markup (see the frontend's RichText): blank line = new paragraph, "- " = bullet,
// **bold**, *italic*, [label](url), [[highlighted placeholder]].
import { getSetting, setSetting } from './db.js'

const CDN = 'https://www.gorkhafashion.com.au/cdn/shop/'
const SHOP = 'https://cdn.shopify.com/s/files/1/0697/2470/0861/files/'
const LEGAL_HELP = { help_title: 'Still have a question?', help_button: 'Contact us →', help_link: '/contact' }

const terms = {
  page_title: 'Terms & Conditions · Gorkha Fashion',
  toc_title: 'Contents',
  eyebrow: 'Legal',
  title: 'Terms & Conditions',
  intro: 'These terms explain how shopping with Gorkha Fashion works: ordering, payment, delivery, returns and your rights. We’ve kept them as clear as we can.',
  meta: ['Last updated: 8 December 2026', 'Australian Consumer Law applies'],
  glance: [
    { value: '30 days', label: 'to return unworn items with tags attached' },
    { value: '7 days', label: 'business days to process an approved refund' },
    { value: 'AUD', label: 'all prices in Australian dollars' },
    { value: 'ACL', label: 'your consumer rights are never excluded' },
  ],
  sections: [
    { id: 'about', title: 'About these terms', callout_title: '', callout_text: '', body: 'These Terms & Conditions apply to your use of gorkhafashion.com.au (the "Website") and any purchase you make from us. By using the Website or placing an order, you agree to these terms. If you don\'t agree, please don\'t use the Website.\n\nNothing in these terms limits any rights you have under the Australian Consumer Law or other laws that can\'t be excluded.' },
    { id: 'who', title: 'Who we are', callout_title: '', callout_text: '', body: 'The Website is operated by [[Legal business name]] trading as Gorkha Fashion, ABN [[ABN]], of [[Business address]] ("Gorkha Fashion", "we", "us", "our").\n\nYou can reach us on 1300 566 729 or at [info@gorkhafashion.com.au](mailto:info@gorkhafashion.com.au).' },
    { id: 'account', title: 'Using our website and your account', callout_title: '', callout_text: '', body: '- You must be at least 18, or have the permission of a parent or guardian, to place an order.\n- If you create an account, you\'re responsible for keeping your login details secure and for activity under your account.\n- Please give us accurate, up-to-date information, including your delivery address and contact details.\n- We may suspend or close an account that is used fraudulently or in breach of these terms.' },
    { id: 'products', title: 'Our products', callout_title: '', callout_text: '', body: 'We take care to show our products accurately, but colours can look different depending on your screen, and fabrics, finishes and bag hardware may vary slightly between batches.\n\nSize details are shown on each product page. If you\'re unsure, contact us before ordering and we\'ll help you choose.\n\nOur products are made both locally and overseas by manufacturing partners we choose for quality and fair value. All products are subject to availability.' },
    { id: 'pricing', title: 'Pricing and payment', callout_title: '', callout_text: '', body: '- All prices are in Australian dollars (AUD) and include GST where applicable.\n- Shipping costs are calculated at checkout based on your location and order, and shown before you pay.\n- We accept Visa, Mastercard, American Express, UnionPay, Apple Pay and Google Pay. Payments are processed securely by our payment providers, and we don\'t store your full card details.\n- If a product is listed at an obviously incorrect price because of an error, we may cancel the order and refund you in full, even after confirmation.\n- Prices and promotions can change at any time, but changes won\'t affect orders we\'ve already accepted.' },
    { id: 'orders', title: 'Orders and cancellations', callout_title: '', callout_text: '', body: 'Placing an order is an offer to buy. A contract is formed when we accept your order, which happens when we confirm payment and send your order confirmation email.\n\nWe may decline or cancel an order, for example if a product is unavailable, there\'s a pricing error, or we suspect fraud. If we cancel, we\'ll refund any amount you\'ve paid.\n\nWant to change or cancel your order? Contact us as soon as possible. We\'ll do our best, but once an order has been dispatched it can\'t be changed and our returns process applies instead.' },
    { id: 'shipping', title: 'Shipping and delivery', callout_title: '', callout_text: '', body: '- We ship orders as soon as possible and email you when your order is on its way.\n- Delivery times depend on your location and the carrier, and are estimates only.\n- Please check your delivery address carefully. We\'re not responsible for delays or losses caused by an incorrect address you\'ve provided.\n- If your parcel is lost or arrives damaged, contact us within 7 days of the expected delivery date and we\'ll work with the carrier to put it right.' },
    { id: 'returns', title: 'Returns, exchanges and refunds', callout_title: '', callout_text: '', body: 'If you change your mind, you can return an item within **30 days of purchase** as long as it is:\n\n- unworn, unwashed and undamaged\n- returned with original tags attached and in its original packaging\n- bought directly from Gorkha Fashion, with proof of purchase\n\n**How to return:** email [info@gorkhafashion.com.au](mailto:info@gorkhafashion.com.au) to request a return authorisation. We\'ll send you the return address. Pack the item securely and send it back.\n\n**Refunds:** once we\'ve received and inspected your return, approved refunds are processed within 7 business days to your original payment method.\n\n**Exchanges:** to swap for a different size, colour or style, email us. Exchanges are subject to stock availability.\n\n**Shipping costs** for change-of-mind returns are not refundable. Items marked as final sale can\'t be returned for change of mind. Final sale status is always shown before you buy.' },
    { id: 'acl', title: 'Faulty items and your consumer rights', body: 'If an item arrives faulty, damaged or not as described, contact us straight away. We\'ll offer a repair, replacement or refund, including the cost of shipping it back to us.', callout_title: 'Australian Consumer Law', callout_text: 'Our goods come with guarantees that cannot be excluded under the Australian Consumer Law. You are entitled to a replacement or refund for a major failure and compensation for any other reasonably foreseeable loss or damage. You are also entitled to have the goods repaired or replaced if the goods fail to be of acceptable quality and the failure does not amount to a major failure.', after: 'Our change-of-mind and final sale rules never limit these rights.' },
    { id: 'promos', title: 'Promotions and discount codes', callout_title: '', callout_text: '', body: '- Sales and discount codes are valid for the stated period only, while stocks last.\n- Unless we say otherwise, codes can\'t be combined, exchanged for cash or applied to past orders.\n- We may withdraw or change a promotion at any time, but this won\'t affect orders we\'ve already accepted.' },
    { id: 'ip', title: 'Intellectual property', callout_title: '', callout_text: '', body: 'The Gorkha Fashion name, logo, khukuri emblem, product designs, photography, text and all other content on the Website belong to us or our licensors. You may view and share it for personal, non-commercial use, but you may not copy, reproduce, sell or use it for any commercial purpose without our written permission.' },
    { id: 'use', title: 'Acceptable use', callout_title: '', callout_text: '', body: 'You agree not to misuse the Website. That includes attempting to gain unauthorised access, interfering with its operation, uploading harmful code, scraping content, or using it for anything unlawful or fraudulent.' },
    { id: 'third', title: 'Third-party services and links', callout_title: '', callout_text: '', body: 'Our store runs on Shopify, and payments are handled by third-party providers. Their own terms and privacy policies also apply when you use their services. Links to other websites are provided for convenience, and we aren\'t responsible for their content.' },
    { id: 'privacy', title: 'Privacy', callout_title: '', callout_text: '', body: 'We collect and use your personal information in line with our [Privacy Policy](/privacy) and the Privacy Act 1988 (Cth). We only use your details to process orders, provide support and, if you opt in, send you news and offers. You can unsubscribe at any time.' },
    { id: 'liability', title: 'Limitation of liability', callout_title: '', callout_text: '', body: 'To the extent permitted by law, and subject to your rights under the Australian Consumer Law, we are not liable for any indirect or consequential loss arising from your use of the Website or our products. Where our liability can be limited, it is limited to replacing or repairing the goods, or refunding the price you paid.' },
    { id: 'changes', title: 'Changes to these terms', callout_title: '', callout_text: '', body: 'We may update these terms from time to time. The version shown on the Website when you place an order is the one that applies to that order. We\'ll update the "last updated" date whenever we make changes.' },
    { id: 'law', title: 'Governing law', callout_title: '', callout_text: '', body: 'These terms are governed by the laws of [[State or Territory]], Australia. You and we submit to the non-exclusive jurisdiction of the courts of that State or Territory.' },
    { id: 'contact', title: 'Contact us', callout_title: '', callout_text: '', body: 'Questions about these terms? Call [1300 566 729](tel:1300566729) or email [info@gorkhafashion.com.au](mailto:info@gorkhafashion.com.au).' },
  ],
  ...LEGAL_HELP,
  help_text: 'Our team is happy to help with orders, sizing and returns.',
}

const privacy = {
  page_title: 'Privacy Policy · Gorkha Fashion',
  toc_title: 'Contents',
  eyebrow: 'Legal',
  title: 'Privacy Policy',
  intro: 'Your privacy matters to us. This policy explains what personal information we collect, why we collect it, how we keep it safe and the choices you have.',
  meta: ['Last updated: 8 December 2026', 'Privacy Act 1988 (Cth)', 'Australian Privacy Principles'],
  glance: [
    { value: 'Never sold', label: 'we don\'t sell or rent your personal information' },
    { value: 'Secure', label: 'payments handled by PCI-compliant providers' },
    { value: 'Your choice', label: 'unsubscribe from marketing at any time' },
    { value: 'Your rights', label: 'ask to access or correct your information' },
  ],
  sections: [
    { id: 'overview', title: 'Overview', body: 'This Privacy Policy applies to gorkhafashion.com.au and to any dealings you have with Gorkha Fashion. We handle personal information in line with the *Privacy Act 1988* (Cth) and the Australian Privacy Principles (APPs).\n\nBy using our website or buying from us, you acknowledge that we will handle your information as described in this policy.' },
    { id: 'who', title: 'Who we are', body: 'Gorkha Fashion is operated by [[Legal business name]], ABN [[ABN]], [[Street number]] Scanlon Dr, Epping VIC 3076, Australia ("we", "us", "our").' },
    { id: 'collect', title: 'Information we collect', body: '**Information you give us**\n\n- Your name, email address, phone number, and shipping and billing addresses\n- Order details, such as the products you buy and your order history\n- Account details if you create an account\n- Anything you tell us when you contact us, such as messages, sizing questions or return requests\n- Your preferences if you subscribe to our emails\n\n**Information collected automatically**\n\n- Device and browser information, IP address and approximate location\n- How you use our website, such as pages viewed, products browsed and items added to your cart\n- Information from cookies and similar technologies (see section 06)\n\n**Payment information.** Card and wallet payments are processed by our payment providers. We don\'t see or store your full card number.' },
    { id: 'how', title: 'How we collect it', body: 'We collect information directly from you when you browse our website, place an order, create an account, subscribe, enter a promotion, or contact us by phone, email, our contact form or social media. Some information is collected automatically through cookies, and some may come from our service providers, such as payment and delivery partners, when they help us fulfil your order.' },
    { id: 'use', title: 'How we use your information', body: '- To process, ship and track your orders, and handle returns, exchanges and refunds\n- To reply to your questions and provide customer support\n- To manage your account\n- To send order updates and service messages\n- To send news, new collections and offers, if you\'ve opted in\n- To understand how our website is used, and to improve it and your shopping experience\n- To prevent fraud, keep our website secure, and meet our legal and tax obligations' },
    { id: 'cookies', title: 'Cookies and analytics', body: 'We use cookies and similar technologies to keep your cart working, remember your preferences, understand site traffic, and measure and improve our advertising. These may include tools provided by Shopify, Google and Meta (Facebook and Instagram).\n\nYou can block or delete cookies in your browser settings. Some parts of the website, such as checkout, may not work properly without them. You can also manage ad personalisation through your Google and Meta account settings.' },
    { id: 'marketing', title: 'Marketing', body: 'We\'ll only send you marketing emails if you\'ve subscribed or otherwise agreed. Every email includes an unsubscribe link, or you can ask us to remove you at any time. Even if you opt out of marketing, we\'ll still send messages about your orders.' },
    { id: 'share', title: 'Who we share it with', body: 'We never sell, rent or trade your personal information. We only share it with trusted parties who help us run our business, and only as needed:\n\n- Shopify, which hosts our online store\n- Payment providers that process your payments\n- Couriers and postal services that deliver your orders\n- Email, analytics and advertising providers\n- Professional advisers, such as accountants and lawyers\n- Government bodies or law enforcement, where the law requires it' },
    { id: 'overseas', title: 'Overseas disclosure', body: 'Some of our service providers, including Shopify and our analytics and advertising partners, may store or process information outside Australia, including in Canada, the United States and other countries where they operate. We take reasonable steps to make sure these providers handle your information in a way that is consistent with the Australian Privacy Principles.' },
    { id: 'security', title: 'How we keep it safe', body: 'We take reasonable steps to protect your information from misuse, loss, and unauthorised access, change or disclosure. These include secure, encrypted (HTTPS) connections, PCI-compliant payment processing, and limiting access to staff who need it. No method of sending or storing data online is completely secure, so we can\'t guarantee absolute security.' },
    { id: 'retention', title: 'How long we keep it', body: 'We keep personal information only for as long as we need it for the purposes in this policy, or as the law requires (for example, tax records). When it\'s no longer needed, we securely delete it or remove anything that identifies you.' },
    { id: 'rights', title: 'Access and correction', body: 'You can ask to see the personal information we hold about you, or ask us to correct it if it\'s wrong or out of date. You can also update many details yourself in your account. To make a request, contact us using the details below. We\'ll respond within a reasonable time, usually within 30 days, and may need to confirm your identity first.\n\nYou can also ask us to delete your information. We\'ll do so unless we need to keep it for legal reasons.' },
    { id: 'anon', title: 'Anonymity', body: 'You can browse our website and ask general questions without telling us who you are. To place an order or create an account, we need your name and contact details.' },
    { id: 'children', title: 'Children', body: 'Our website isn\'t intended for children under 16. We don\'t knowingly collect their personal information. If you think we have, contact us and we\'ll delete it.' },
    { id: 'complaints', title: 'Complaints', body: 'If you think we\'ve mishandled your personal information, please contact us first. We\'ll look into it and respond within 30 days.', callout_title: 'Not satisfied?', callout_text: 'You can complain to the Office of the Australian Information Commissioner (OAIC) at [oaic.gov.au](https://www.oaic.gov.au) or on 1300 363 992.' },
    { id: 'changes', title: 'Changes to this policy', body: 'We may update this policy from time to time. The latest version will always be on this page, with the "last updated" date shown at the top.' },
    { id: 'contact', title: 'Contact us', body: 'For privacy questions, requests or complaints, contact our Privacy Officer:\n\n- Email: [info@gorkhafashion.com.au](mailto:info@gorkhafashion.com.au)\n- Phone: [1300 566 729](tel:1300566729)\n- Post: Privacy Officer, Gorkha Fashion, [[Street number]] Scanlon Dr, Epping VIC 3076' },
  ].map((s) => ({ callout_title: '', callout_text: '', after: '', ...s })),
  ...LEGAL_HELP,
  help_text: 'Our team is happy to answer any privacy question.',
}
for (const s of terms.sections) s.after ??= ''

const contact = {
  page_title: 'Contact · Gorkha Fashion',
  eyebrow: 'Contact Us',
  title: 'We\'re here *to help.*',
  intro: 'Questions about an order, sizing, returns or our collections? Reach out and a real person from the Gorkha Fashion team will get back to you.',
  image_url: CDN + 'files/GORKHA48029_1.jpg?width=1600',
  image_alt: 'Gorkha Fashion Onthego bag',
  caption_label: 'Customer care',
  caption_value: '1300 566 729',
  channels: [
    { icon: 'phone', label: 'Call us', value: '1300 566 729', note: 'Talk to our team directly', link: 'tel:1300566729' },
    { icon: 'mail', label: 'Email us', value: 'info@gorkhafashion.com.au', note: 'Orders, returns and general enquiries', link: 'mailto:info@gorkhafashion.com.au' },
    { icon: 'instagram', label: 'Message us', value: '@gorkhafashionofficial', note: 'DM us on Instagram', link: 'https://www.instagram.com/gorkhafashionofficial' },
  ],
  form_eyebrow: '',
  form_title: 'Tell us how we can help.',
  form_intro: 'Fill in the form and we\'ll reply by email. For returns, include your order number so we can help faster.',
  topics: ['Order enquiry', 'Returns & exchanges', 'Sizing help', 'Faulty item', 'Wholesale & collaborations', 'Something else'],
  topics_label: 'What\'s it about?',
  name_label: 'Name',
  name_placeholder: 'Your full name',
  email_label: 'Email',
  email_placeholder: 'you@example.com',
  phone_label: 'Phone',
  phone_placeholder: 'Optional',
  order_label: 'Order number',
  order_placeholder: 'e.g. #1042 (optional)',
  message_label: 'Message',
  message_placeholder: 'How can we help?',
  submit_text: 'Send message →',
  sending_text: 'Sending…',
  privacy_note: 'By sending this form you agree to our [Privacy Policy](/privacy).',
  success_message: 'Thanks for getting in touch. We\'ve received your message and will reply by email soon.',
  faq_title: 'Quick answers',
  faqs: [
    { q: 'Can I return an item?', a: 'Yes, within 30 days of purchase if it\'s unworn, unwashed and has its tags attached. Email us to start a return. [Full terms](/terms)' },
    { q: 'When will I get my refund?', a: 'Approved refunds are processed within 7 business days to your original payment method.' },
    { q: 'When will my order arrive?', a: 'We ship as soon as possible and email you when it\'s on its way. Delivery times depend on your location.' },
    { q: 'How much is shipping?', a: 'It depends on your location and order, and is always shown at checkout before you pay.' },
    { q: 'My item is faulty. What now?', a: 'Email us straight away. We\'ll replace or refund it, including shipping, in line with Australian Consumer Law.' },
  ],
  social_title: 'Follow the legacy',
  socials: [
    { label: 'Instagram', url: 'https://www.instagram.com/gorkhafashionofficial' },
    { label: 'Facebook', url: 'https://www.facebook.com/gorkhafashionofficial' },
    { label: 'TikTok', url: 'https://www.tiktok.com/@gorkha_fashion' },
    { label: 'YouTube', url: 'https://www.youtube.com/@GorkhaFashion' },
  ],
  band_eyebrow: 'Gorkha Fashion',
  band_title: 'Elegance & legacy, made to be worn.',
  band_links: [
    { label: 'Shop Men', url: '/collection/men' },
    { label: 'Shop Women', url: '/collection/women' },
    { label: 'Shop Accessories', url: '/collection/accessories' },
  ],
}

const about = {
  page_title: 'About Us · Gorkha Fashion',
  shop_now_text: 'Shop now',
  lookbook_link_text: 'Shop →',
  email_placeholder: 'Your email',
  subscribe_text: 'Subscribe →',
  subscribed_text: 'Subscribed ✓',
  hero: {
    image_url: CDN + 'files/IMG_20250918_192530105_HDR.jpg?width=2400',
    eyebrow: 'About Gorkha Fashion',
    title: 'Carry the legacy *forward.*',
    text: 'A modern lifestyle brand inspired by the courage, discipline and quiet refinement of the Gorkha soldiers.',
    tags: ['Menswear', 'Womenswear', 'Accessories'],
  },
  marquee: ['Courage', 'Heritage', 'Resilience', 'Understated style', 'Modern distinction'],
  entries: [
    { label: '01 — Men', title: 'Tailored with discipline', link_text: 'Shop men →', url: '/collection/men', image_url: CDN + 'collections/ConvertOut-Resized-GORKHA44550.jpg?width=1000' },
    { label: '02 — Women', title: 'Strength, worn softly', link_text: 'Shop women →', url: '/collection/women', image_url: CDN + 'collections/Gorkha-Fashion-44-scaled.jpg?width=1000' },
    { label: '03 — Accessories', title: 'The finishing detail', link_text: 'Shop accessories →', url: '/collection/accessories', image_url: CDN + 'collections/GORKHA47774.png?width=1000' },
  ],
  story: {
    eyebrow: 'Our story',
    title: 'Born from heritage. Cut for today.',
    text: 'Gorkha Fashion takes its spirit from the Gorkha soldiers: brave, disciplined and refined without ever needing to shout. We fuse that legacy with contemporary design to create apparel and accessories that feel as good as they look.\n\nFrom sharp polos and tailored shirts to refined outerwear and bags, every piece is made for people who carry their roots with pride and confidence.',
    bullets: ['Strength in simplicity', 'Quality you can feel, season after season', 'Versatile pieces that move from work to weekend', 'Pride in where we come from'],
    image_main: SHOP + 'GORKHA45153.png?v=1754903792&width=1400',
    image_small: SHOP + 'GORKHA46416_7fd855d8-82f3-4896-926e-17094a1e3896.png?v=1755080223&width=800',
    quote: '“Not just clothing. A symbol of courage, heritage and modern distinction.”',
    quote_by: 'Gorkha Fashion',
  },
  legacy: {
    eyebrow: 'The legacy we wear',
    title: 'Four values,\nwoven into every piece.',
    chapters: [
      { numeral: 'I', title: 'Courage', text: 'Designed for people who show up with conviction. Bold in spirit, never loud in style.', image_url: CDN + 'files/GORKHA44941.jpg?v=1754998291&width=1400' },
      { numeral: 'II', title: 'Discipline', text: 'Clean lines and precise tailoring, in the spirit of the uniform.', image_url: CDN + 'files/GORKHA45225.png?v=1754903792&width=1400' },
      { numeral: 'III', title: 'Resilience', text: 'Fabrics and finishes chosen to hold their shape, wear after wear.', image_url: CDN + 'files/GORKHA47740.png?v=1754826215&width=1400' },
      { numeral: 'IV', title: 'Distinction', text: 'Heritage details, from embossed ties to signature duffles, that set you quietly apart.', image_url: CDN + 'files/GORKHA46377_2f9a2de2-d168-463b-ad75-067f62569573.png?v=1755080223&width=1400' },
    ],
  },
  standard: {
    eyebrow: 'The Gorkha standard',
    title: 'Every piece earns its place.',
    steps: [
      { title: 'Designed with intent', text: 'Clean silhouettes and subtle heritage details, never logos for the sake of logos.' },
      { title: 'Chosen fabrics', text: 'Materials picked for comfort, structure and how they hold up after many wears.' },
      { title: 'Made to be versatile', text: 'Pieces that pair across the range, from boardroom shirts to weekend duffles.' },
      { title: 'Looked after, after checkout', text: 'Easy returns and a real team on the phone if anything isn\'t right.' },
    ],
    feature_image: SHOP + 'GORKHA44550.png?v=1754826659&width=900',
    feature_eyebrow: 'Signature piece',
    feature_title: 'Glazer Blazer',
    feature_text: 'A field jacket with a tailored line. Our idea of quiet confidence, in one piece.',
    feature_button: 'Shop the blazer',
    feature_link: '/collection/men',
  },
  collections: {
    eyebrow: 'The collection',
    title: 'Shop by collection.',
    link_text: 'View all →',
    link: '/collection/all',
    items: [
      { title: 'Men\'s T-Shirts', text: 'Everyday heritage.', url: '/collection/men', image_url: CDN + 'collections/ConvertOut-Resized-GORKHA45564.jpg?width=800' },
      { title: 'Men\'s Shirts', text: 'Sharp, from desk to dinner.', url: '/collection/men', image_url: CDN + 'collections/GORKHA45153_60eb86ce-0bea-4e67-933e-9e6941d18803.png?width=800' },
      { title: 'Women\'s Jackets', text: 'Warmth with presence.', url: '/collection/women', image_url: SHOP + 'GORKHA47719.png?v=1754826215&width=800' },
      { title: 'Bags', text: 'Built for the journey.', url: '/collection/bags', image_url: SHOP + 'ConvertOut-Resized-GORKHA48048_1.jpg?v=1754302655&width=800' },
    ],
  },
  lookbook: {
    eyebrow: 'Lookbook',
    title: 'Worn with pride.',
    items: [
      ['GORKHA48043.jpg?v=1', 'Ektara Crossbody'], ['GORKHA48029_1.jpg?v=1', 'Onthego'], ['GORKHA45418_1.jpg?v=1', 'Bire Polo'],
      ['GORKHA45847.png?v=1', 'Gorkhagram Duffle'], ['GORKHA48004_1.jpg?v=1', 'Grace'], ['GORKHA45814.png?v=1754826094', 'Heritage T-Shirt'],
      ['GORKHA44599_d518a056-53f3-4ed9-801b-bb389f0870ea.png?v=1755079969', 'Gorkha Chino'], ['GORKHA47570.png?v=1754826875', 'Grace'],
      ['GORKHA46416.png?v=1754911607', 'Oliven'], ['GORKHA44902_8623ec91-fa7f-4ce3-b6fd-5d9e17cd718b.png?v=1768885135', 'G-Force'],
      ['Noire_Carry_Duffle.jpg?v=1754909982', 'Noire Carry Duffle'], ['GORKHA47660.png?v=1765181673', 'Obsidian Grace'],
    ].map(([f, name]) => ({ name, url: '/collection/all', image_url: `${CDN}files/${f}&width=700` })),
  },
  trust: [
    { title: 'Secure checkout', text: 'Visa, Mastercard, Amex, Apple Pay, Google Pay' },
    { title: 'Easy returns', text: 'Simple returns and exchanges' },
    { title: 'Real support', text: 'Call 1300 566 729' },
    { title: 'Australia-wide', text: 'Shipped to your door' },
  ],
  faq: {
    eyebrow: 'Good to know',
    title: 'Questions, answered.',
    items: [
      { q: 'Why the name Gorkha?', a: 'It honours the Gorkha soldiers, known worldwide for bravery and discipline. Those values shape how we design every piece.' },
      { q: 'Can I return or exchange an item?', a: 'Yes. See our [returns and exchange policy](/terms) for the details.' },
      { q: 'How do I find my size?', a: 'Each product page lists its sizes. If you\'re between sizes, call or email us and we\'ll help you choose.' },
      { q: 'How can I contact you?', a: 'Call 1300 566 729 or email [info@gorkhafashion.com.au](mailto:info@gorkhafashion.com.au).' },
    ],
  },
  join: {
    image_url: SHOP + 'GORKHA46835.png?v=1765181673&width=1600',
    eyebrow: 'Join the regiment',
    title: 'Be first to the next collection.',
    socials: [
      { label: 'Instagram', url: 'https://www.instagram.com/gorkhafashionofficial' },
      { label: 'TikTok', url: 'https://www.tiktok.com/@gorkha_fashion' },
      { label: 'YouTube', url: 'https://www.youtube.com/@GorkhaFashion' },
    ],
  },
}


const returns = {
  page_title: 'Returns & Refunds · Gorkha Fashion',
  eyebrow: 'Returns & Refunds',
  title: 'Not quite right? *We\'ll make it easy.*',
  intro: 'If you\'re not completely happy with your order, you can return it within 30 days. Here\'s everything you need to know.',
  cta_primary_text: 'Start a return →',
  cta_primary_link: '#start',
  cta_secondary_text: 'What can I return?',
  cta_secondary_link: '#eligibility',
  image_url: CDN + 'files/GORKHA48021.jpg?width=1600',
  image_alt: 'Gorkha Fashion Grace handbag',
  stamp_number: '30',
  stamp_label: 'Day returns',
  glance: [
    { value: '30 days', label: 'to return from your purchase date' },
    { value: '7 days', label: 'business days to process an approved refund' },
    { value: 'Original', label: 'refunded to your original payment method' },
    { value: 'Free fix', label: 'faulty items replaced or refunded, shipping included' },
  ],
  steps_eyebrow: 'How it works',
  steps_title: 'Four simple steps.',
  steps: [
    { icon: 'mail', title: 'Request a return', text: 'Use the form below or email info@gorkhafashion.com.au with your order number to get a return authorisation.' },
    { icon: 'box', title: 'Pack it up', text: 'Put the item in its original packaging with tags attached, and include your proof of purchase.' },
    { icon: 'truck', title: 'Send it back', text: 'Ship it to the return address we send you. We recommend a tracked service.' },
    { icon: 'card', title: 'Get your refund', text: 'Once we\'ve checked your return, we\'ll refund you within 7 business days.' },
  ],
  elig_eyebrow: 'Eligibility',
  elig_title: 'What can be returned.',
  elig_intro: 'For change-of-mind returns, items need to be in the same condition you received them.',
  accept_title: 'We accept',
  accept: ['Items returned within 30 days of purchase', 'Unworn, unwashed and undamaged items', 'Items with original tags still attached', 'Items in their original packaging', 'Items bought directly from Gorkha Fashion'],
  reject_title: 'We can\'t accept',
  reject: ['Items returned after 30 days', 'Worn, washed, altered or damaged items', 'Items with tags removed', 'Final sale items (always marked before purchase)', 'Items bought from other retailers'],
  refund_eyebrow: 'Refunds',
  refund_title: 'Where\'s my money?',
  timeline: [
    { label: 'Day 0', title: 'We receive your return', text: 'We\'ll let you know once your parcel arrives.' },
    { label: 'Inspection', title: 'We check your item', text: 'We make sure it meets our return conditions.' },
    { label: 'Within 7 business days', title: 'Refund processed', text: 'Your refund goes back to your original payment method. Your bank may take a few extra days to show it.' },
  ],
  refund_note: 'Original shipping costs aren\'t refundable, unless the return is because of a fault or our mistake.',
  exch_eyebrow: 'Exchanges',
  exch_title: 'Need a different size?',
  exch_text: 'Swap your item for a different size, colour or style. Just email us and we\'ll arrange it, subject to stock.',
  exch_points: ['Same 30-day window and conditions apply', 'Include your order number and the item you\'d like', 'We\'ll confirm availability before you send it back'],
  exch_button: 'Request an exchange →',
  exch_link: 'mailto:info@gorkhafashion.com.au?subject=Exchange%20request',
  faulty_image: CDN + 'files/GORKHA44941.jpg?width=1200',
  faulty_eyebrow: 'Faulty or damaged items',
  faulty_title: 'If something\'s wrong, we\'ll put it right.',
  faulty_text: 'If your item arrives faulty, damaged or not as described, email us straight away with your order number and a photo. We\'ll offer a replacement or refund, and cover the cost of sending it back.',
  acl_title: 'Australian Consumer Law',
  acl_text: 'Our goods come with guarantees that cannot be excluded under the Australian Consumer Law. You are entitled to a replacement or refund for a major failure and compensation for any other reasonably foreseeable loss or damage. You are also entitled to have the goods repaired or replaced if the goods fail to be of acceptable quality and the failure does not amount to a major failure.',
  start_eyebrow: 'Start a return',
  start_title: 'Ready to send something back?',
  start_text: 'Fill in the details and our team will reply with your return authorisation and return address.',
  start_note: 'Prefer to call? [1300 566 729](tel:1300566729)',
  types: ['Refund', 'Exchange', 'Faulty item'],
  reasons: ['Doesn\'t fit', 'Changed my mind', 'Not as described', 'Faulty or damaged', 'Wrong item received', 'Other'],
  type_label: 'I\'d like a',
  name_label: 'Name',
  email_label: 'Email',
  email_placeholder: 'you@example.com',
  order_label: 'Order number',
  order_placeholder: 'e.g. #1042',
  items_label: 'Item(s)',
  items_placeholder: 'e.g. Valore Polo, size M',
  reason_label: 'Reason',
  notes_label: 'Notes',
  notes_placeholder: 'For exchanges, tell us the size, colour or style you\'d like.',
  submit_text: 'Send request →',
  sending_text: 'Sending…',
  fine_text: 'Your request goes straight to our team, who will reply by email.',
  success_message: 'Thanks. We\'ve received your request and will email you your return authorisation soon.',
  faq_eyebrow: 'FAQ',
  faq_title: 'Returns questions.',
  faqs: [
    { q: 'Who pays for return shipping?', a: 'For change-of-mind returns, return shipping is at your cost and the original shipping isn\'t refunded. If the item is faulty or we made a mistake, we cover the shipping.' },
    { q: 'Can I return a sale item?', a: 'Most sale items can be returned under the same conditions. Items marked final sale can\'t be returned for change of mind, and we always show this before you buy. Your rights for faulty items always apply.' },
    { q: 'I received a gift. Can I return it?', a: 'Yes, as long as it was bought directly from Gorkha Fashion, is within 30 days of purchase and meets our conditions. Contact us with the order details.' },
    { q: 'How long until I see my refund?', a: 'We process approved refunds within 7 business days of inspecting your return. Depending on your bank, it can take a few more days to appear.' },
    { q: 'Where do I send my return?', a: 'Please don\'t send items back without a return authorisation. Once your return is approved, we\'ll email you the return address.' },
  ],
  band_eyebrow: 'Still need help?',
  band_title: 'Our team is one call or email away.',
  band_links: [
    { label: 'Call 1300 566 729', url: 'tel:1300566729' },
    { label: 'Email us', url: 'mailto:info@gorkhafashion.com.au' },
    { label: 'Contact page', url: '/contact' },
  ],
}

const franchise = {
  page_title: 'Franchise · Gorkha Fashion',
  eyebrow: 'Franchise',
  title: 'Open a Gorkha Fashion store',
  intro: 'Bring the brand to your city. We are growing through franchise partners who share our love of everyday style.',
  button_text: 'Enquire now',
  why_title: 'Why partner with us',
  why: [
    { title: 'Established brand', text: 'Sell a label customers already know and ask for, with a proven product range.' },
    { title: 'Full launch support', text: 'Store design, fit-out guidance, staff training and a launch campaign.' },
    { title: 'Ongoing supply', text: 'Seasonal collections, replenishment and central buying so your shelves stay fresh.' },
    { title: 'Online + in-store', text: 'Your store is listed on our website and supported by our marketing.' },
  ],
  steps_title: 'How it works',
  steps: [
    { title: 'Enquire', text: 'Tell us about yourself and where you want to open.' },
    { title: 'Discuss', text: 'We call you to talk through the model, investment and territory.' },
    { title: 'Agree', text: 'Choose your location and sign the franchise agreement.' },
    { title: 'Open', text: 'We set up, train your team and launch with you.' },
  ],
  form_title: 'Franchise enquiry',
  form_intro: 'Share a few details and our team will get back to you.',
  budget_placeholder: 'Optional',
  submit_text: 'Send enquiry',
  success_message: 'Thank you — we have your enquiry and will be in touch soon.',
}

export const PAGE_DEFAULTS = { terms, privacy, returns, contact, about, franchise }
export const PAGE_LABELS = { about: 'About', franchise: 'Franchise', contact: 'Contact', terms: 'Terms & Conditions', returns: 'Returns', privacy: 'Privacy Policy' }

// keep only the keys of the default's shape, with the same types (arrays: every item shaped like the first default item)
export function clean(v, shape) {
  if (typeof shape === 'string') return String(v ?? '').slice(0, 30000)
  if (Array.isArray(shape)) {
    const t = shape[0]
    return (Array.isArray(v) ? v : []).slice(0, 200).map((x) => clean(x, t)).filter((x) => (typeof x === 'string' ? x.trim() : true))
  }
  const o = {}
  for (const k of Object.keys(shape)) o[k] = clean(v?.[k], shape[k])
  return o
}

// saved values on top of the defaults; an array that was saved replaces the default list entirely
export function merge(def, saved) {
  if (Array.isArray(def)) return Array.isArray(saved) ? saved : def
  if (def && typeof def === 'object') {
    const o = {}
    for (const k of Object.keys(def)) o[k] = merge(def[k], saved?.[k])
    return o
  }
  return typeof saved === 'string' ? saved : def
}

export async function getPage(slug, store = '') {
  const def = PAGE_DEFAULTS[slug]
  if (!def) return null
  let saved = {}
  try { saved = JSON.parse(await getSetting(`page_${slug}`, store)) || {} } catch {}
  return merge(def, saved)
}

export async function savePage(slug, body, store = '') {
  const def = PAGE_DEFAULTS[slug]
  if (!def) return null
  const out = clean(body, def)
  await setSetting(`page_${slug}`, JSON.stringify(out), store)
  return out
}
