/** التنقل مسموح لخادم التطوير فقط. أي file: أو أصل آخر يُمنع. */

export function allowAppNavigation(url: string, devOrigin: string | undefined): boolean {
  if (!devOrigin) return false
  try {
    return new URL(url).origin === new URL(devOrigin).origin
  } catch {
    return false
  }
}
