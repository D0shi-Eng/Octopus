/**
 * ملفات .cmd/.bat تُشغَّل عبر cmd.exe، وcmd.exe لا يعرف اقتباساً آمناً للوسائط:
 * علامة " داخل نص التعليمات تكسر الاقتباس وتنفّذ أوامر، و%VAR% يُوسَّع (ثُبت باختبار فعلي).
 * الحل: shim npm يشير إلى سكربت Node؛ نشغّل node مباشرة بلا cmd.exe. ما لا يُحل يُرفض مع نص غير آمن.
 */

import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'

export function isCmdShim(bin: string): boolean {
  return /\.(cmd|bat)$/i.test(bin)
}

/** يستخرج سكربت JS من shim npm القياسي، ويختار node.exe المجاور أو node من PATH. */
export function resolveNpmShim(bin: string, findNode: () => string | null): { command: string; prefix: string[] } | null {
  let text: string
  try {
    text = readFileSync(bin, 'utf8')
  } catch {
    return null
  }
  const match = /"%(?:~)?dp0%?\\?([^"%]+?\.(?:js|cjs|mjs))"/i.exec(text)
  if (!match) return null
  const dir = path.dirname(bin)
  const script = path.join(dir, match[1].replace(/^\\+/, ''))
  if (!existsSync(script)) return null
  const local = path.join(dir, 'node.exe')
  const node = existsSync(local) ? local : findNode()
  return node ? { command: node, prefix: [script] } : null
}

/** محارف يفسّرها cmd.exe داخل الوسائط أو يوسّعها. */
export const CMD_UNSAFE = /["%!^&|<>\r\n]/

export function cmdArgsSafe(args: string[]): boolean {
  return !args.some((arg) => CMD_UNSAFE.test(arg))
}
