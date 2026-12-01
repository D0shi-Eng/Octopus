/** عملية إلكترون الرئيسية. العزل مفعّل لأن المعالج المسبق CommonJS ويكتفي بالجسر. */

import { app, BrowserWindow, session, type WebContents } from 'electron'
import path from 'node:path'
import { contentSecurityPolicy } from '@shared/csp'
import { allowAppNavigation } from '@shared/navigation'
import { checkUpdateFeed } from '@core/update/feed'
import { registerIpc } from './ipc/register'
import { setStateRoot } from '@core/state/paths'

let window: BrowserWindow | null = null

function createWindow(): void {
  window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    title: 'أخطبوط',
    backgroundColor: '#121816',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  })
  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void window.loadFile(path.join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  app.setName('Octopus')
  // حالة كل مشروع (ذاكرة، لقطات، سجلات تدقيق) داخل userData، لا داخل مستودع المستخدم.
  setStateRoot(app.getPath('userData'))
  void checkUpdateFeed(app.getVersion(), process.env.OCTOPUS_UPDATE_URL).then((result) => {
    if (result.state === 'available') console.log(`update available ${result.detail}`)
  })
  const dev = Boolean(process.env.ELECTRON_RENDERER_URL)
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  app.on('web-contents-created', (_event, contents) => hardenContents(contents))
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) }
    headers['Content-Security-Policy'] = [contentSecurityPolicy(dev, 'header')]
    callback({ responseHeaders: headers })
  })
  createWindow()
  if (window) registerIpc(() => window)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

function hardenContents(contents: WebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('will-navigate', (event, url) => {
    if (allowAppNavigation(url, process.env.ELECTRON_RENDERER_URL)) return
    event.preventDefault()
  })
  contents.on('will-redirect', (event, url) => {
    if (allowAppNavigation(url, process.env.ELECTRON_RENDERER_URL)) return
    event.preventDefault()
  })
}
