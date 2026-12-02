/** تسجيل قناة IPC يرفض أي نداء لا يأتي من صفحة التطبيق نفسها. */

import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isTrustedSender } from '@shared/ipc-sender'

// guard.ts يُحزم في out/main/index.js مثل index.ts، فالمسار النسبي نفسه الذي يحمّله loadFile.
const RENDERER_FILE_URL = pathToFileURL(path.join(__dirname, '../renderer/index.html')).href

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event.senderFrame?.url, process.env.ELECTRON_RENDERER_URL, RENDERER_FILE_URL)) throw new Error('مصدر النداء غير موثوق')
    return listener(event, ...args)
  })
}
