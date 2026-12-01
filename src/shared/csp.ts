/** سياسة الواجهة. بلا unsafe-eval. frame-ancestors يُرسل رأساً لأن وسم meta يتجاهله Chromium. */

export function contentSecurityPolicy(dev: boolean, place: 'meta' | 'header' = 'header'): string {
  const connect = dev
    ? "connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*"
    : "connect-src 'self'"
  const directives = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    connect,
    "object-src 'none'",
    "base-uri 'none'"
  ]
  if (place === 'header') directives.push("frame-ancestors 'none'")
  return directives.join('; ')
}
