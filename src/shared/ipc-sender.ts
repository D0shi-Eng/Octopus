/** يقبل نداءات IPC من صفحة التطبيق فقط: ملف الواجهة المحلي أو خادم التطوير. */

export function isTrustedSender(url: string | undefined, devOrigin: string | undefined, expectedFileUrl?: string): boolean {
  if (!url) return false
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (devOrigin) {
    try {
      if (parsed.origin === new URL(devOrigin).origin) return true
    } catch {
      return false
    }
  }
  if (parsed.protocol !== 'file:' || !/\/renderer\/index\.html$/i.test(parsed.pathname)) return false
  // مطابقة الملف الذي حمّله التطبيق نفسه، لا أي ملف محلي ينتهي بالاسم ذاته (S11).
  if (!expectedFileUrl) return true
  const want = new URL(expectedFileUrl)
  const norm = (value: string) => decodeURIComponent(value).replace(/\\/g, '/').toLowerCase()
  return norm(parsed.pathname) === norm(want.pathname)
}
