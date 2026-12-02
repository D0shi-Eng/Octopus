/** قناة تصدير التقرير: Markdown وHTML وPDF وSARIF وSBOM. */

import { app, BrowserWindow, dialog } from 'electron'
import { writeFile } from 'node:fs/promises'
import type { ScanReport, VerifyResult } from '@core/domain/report'
import { reportToHtml } from '@core/report/html'
import { reportToMarkdown } from '@core/report/markdown'
import { reportToSarif } from '@core/report/sarif'
import { buildSbom } from '@core/report/sbom'
import { realRoot } from '@core/util/path'
import { readSettings } from '../../settings-file'
import { handle } from '../guard'

type Format = 'md' | 'html' | 'pdf' | 'sarif' | 'sbom'

const FILES: Record<Format, { ext: string; name: string; suffix: string }> = {
  md: { ext: 'md', name: 'Markdown', suffix: 'md' },
  html: { ext: 'html', name: 'HTML', suffix: 'html' },
  pdf: { ext: 'pdf', name: 'PDF', suffix: 'pdf' },
  sarif: { ext: 'sarif', name: 'SARIF', suffix: 'sarif' },
  sbom: { ext: 'json', name: 'CycloneDX', suffix: 'cdx.json' }
}

export function registerExportHandlers(getWindow: () => BrowserWindow | null): void {
  handle('report:export', async (_event, report: ScanReport, verify: VerifyResult | null, format: string, localeArg: unknown) => {
    if (!(format in FILES)) throw new Error('صيغة التصدير غير معروفة')
    const kind = format as Format
    const win = getWindow()
    if (!win) return null
    const spec = FILES[kind]
    const save = await dialog.showSaveDialog(win, { defaultPath: `octopus-${report.projectName}.${spec.suffix}`, filters: [{ name: spec.name, extensions: [spec.ext] }] })
    if (save.canceled || !save.filePath) return null
    const locale = localeArg === 'en' || localeArg === 'ar' ? localeArg : readSettings().locale
    if (kind === 'pdf') await writeFile(save.filePath, await renderPdf(reportToHtml(report, verify, locale)))
    else if (kind === 'sarif') await writeFile(save.filePath, reportToSarif(report, app.getVersion()), 'utf8')
    else if (kind === 'sbom') {
      const project = realRoot(report.root)
      if (!project) throw new Error('المسار ليس مجلداً')
      await writeFile(save.filePath, (await buildSbom(project, report.projectName, app.getVersion())).json, 'utf8')
    } else await writeFile(save.filePath, kind === 'html' ? reportToHtml(report, verify, locale) : reportToMarkdown(report, verify, locale), 'utf8')
    return save.filePath
  })
}

/** يطبع HTML إلى PDF في نافذة مخفية معزولة. */
async function renderPdf(html: string): Promise<Buffer> {
  const pdfWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  try {
    await pdfWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    return await pdfWindow.webContents.printToPDF({ printBackground: true })
  } finally {
    pdfWindow.destroy()
  }
}
