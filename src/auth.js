import crypto from 'node:crypto'

// scrypt password hashes: "salt:hash" (hex)
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex')
  return `${salt}:${crypto.scryptSync(String(pw), salt, 64).toString('hex')}`
}
export function checkPassword(pw, stored = '') {
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  const given = crypto.scryptSync(String(pw), salt, 64)
  const want = Buffer.from(hash, 'hex')
  return given.length === want.length && crypto.timingSafeEqual(given, want)
}
