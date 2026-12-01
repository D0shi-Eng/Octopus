/** ملفات البيئة والمفاتيح لا تُقرأ ولا تُرسل إلى نموذج. */

// اسم الملف الأخير بعد توحيد الفاصل، بحروف صغيرة لأن ويندوز لا يميّز الحالة.
function baseName(file: string): string {
  const parts = file.replace(/\\/g, '/').split('/')
  return (parts.pop() ?? file).toLowerCase()
}

/** ملف بيئة فقط (.env وأشباهه) دون القوالب. */
export function isEnvPath(file: string): boolean {
  const base = baseName(file)
  if (base === '.env') return true
  return base.startsWith('.env.') && !base.endsWith('.example') && !base.endsWith('.sample') && !base.endsWith('.template')
}

const KEY_NAMES = new Set(['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', '.npmrc', '.pypirc', '.netrc', '_netrc', '.git-credentials', '.htpasswd'])
const KEY_EXT = /\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk)$/

/** ملف بيئة أو مادة مفاتيح خاصة. */
export function isSensitivePath(file: string): boolean {
  if (isEnvPath(file)) return true
  const base = baseName(file)
  return KEY_NAMES.has(base) || KEY_EXT.test(base)
}
