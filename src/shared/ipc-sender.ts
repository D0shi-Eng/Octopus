/** يقبل نداءات IPC من صفحة التطبيق فقط: ملف الواجهة المحلي أو خادم التطوير. */

export function isTrustedSender(url: string | undefined, devOrigin: string | undefined): boolean {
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
  return parsed.protocol === 'file:' && /\/renderer\/index\.html$/i.test(parsed.pathname)
}
