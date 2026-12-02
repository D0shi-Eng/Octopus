/** تسجيل قناة IPC يرفض أي نداء لا يأتي من صفحة التطبيق نفسها. */

import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { isTrustedSender } from '@shared/ipc-sender'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event.senderFrame?.url, process.env.ELECTRON_RENDERER_URL)) throw new Error('مصدر النداء غير موثوق')
    return listener(event, ...args)
  })
}
