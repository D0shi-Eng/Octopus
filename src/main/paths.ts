/** مواقع الكتالوج والمثال في التطوير وفي الحزمة. */

import { existsSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

export function bundleRoot(): string {
  const candidates = app.isPackaged ? [process.resourcesPath, process.cwd()] : [process.cwd(), app.getAppPath()]
  return candidates.find((item) => existsSync(path.join(item, 'catalog', 'agents'))) ?? candidates[0]
}

export function catalogDir(): string {
  return path.join(bundleRoot(), 'catalog', 'agents')
}

export function sampleProject(): string {
  return path.join(bundleRoot(), 'examples', 'vulnerable-shop')
}
