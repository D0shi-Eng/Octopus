/** نسخة قابلة للكتابة من المثال حتى لا يُمس المصدر المشحون. */

import { cp, rm } from 'node:fs/promises'

export async function prepareWritableSample(source: string, dest: string): Promise<string> {
  await rm(dest, { recursive: true, force: true })
  await cp(source, dest, { recursive: true })
  return dest
}
