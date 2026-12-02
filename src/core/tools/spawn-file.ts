/** تشغيل ملف بمصفوفة وسائط. ملفات cmd على ويندوز تُقتبس بلا shell: true. */

import { spawn } from 'node:child_process'

export interface SpawnResult {
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  /** صحيح إن تجاوز تقرير الأداة سقف reportBytes فلم يُحفظ كاملاً. */
  stdoutTruncated?: boolean
}

/** اقتباس وسيط لـ cmd.exe حتى لا يُفسَّر & أو % كأمر. */
export function quoteCmdArg(arg: string): string {
  if (/[\0\r\n]/.test(arg)) throw new Error('وسيط غير مقبول')
  return `"${arg.replace(/%/g, '%%').replace(/"/g, '""')}"`
}

/**
 * سطر ما بعد /c.
 * cmd.exe مع /s يحذف أول علامة اقتباس وآخرها، فيصير
 * "C:\Program Files\nodejs\npm.cmd" أمراً يبدأ عند C:\Program.
 * اللفّ الإضافي يُبقي المسار مقتبساً بعد ذلك الحذف.
 */
export function windowsCmdCommandLine(file: string, args: string[]): string {
  const inner = [quoteCmdArg(file), ...args.map(quoteCmdArg)].join(' ')
  return `"${inner}"`
}

/** على ويندوز kill يقتل cmd.exe وحده ويترك أبناءه؛ taskkill /T يقتل الشجرة كاملة. */
function killTree(pid: number | undefined, fallback: () => void): void {
  if (process.platform !== 'win32' || !pid) return fallback()
  try {
    const killer = spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, shell: false, stdio: 'ignore' })
    killer.on('error', fallback)
  } catch {
    fallback()
  }
}

const STDOUT_CAP = 12_000
const STDERR_CAP = 4_000

function keepTail(text: string, cap: number): string {
  // هامش مضاعف يقلّل النسخ المتكرر ويبقي الذاكرة محدودة.
  return text.length > cap * 2 ? text.slice(-cap) : text
}

export function spawnCaptured(
  file: string,
  args: string[],
  options: { cwd?: string; timeoutMs: number; env?: NodeJS.ProcessEnv; stdin?: string; reportBytes?: number; signal?: AbortSignal }
): Promise<SpawnResult> {
  let child
  try {
    const windowsShim = process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)
    child = windowsShim
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', windowsCmdCommandLine(file, args)], {
          cwd: options.cwd,
          env: options.env,
          windowsHide: true,
          shell: false,
          windowsVerbatimArguments: true
        })
      : spawn(file, args, { cwd: options.cwd, env: options.env, windowsHide: true, shell: false })
    if (options.stdin != null) {
      child.stdin?.on('error', () => undefined)
      child.stdin?.end(options.stdin)
    }
  } catch (error) {
    return Promise.resolve({
      exitCode: null,
      stdout: '',
      stderr: error instanceof Error ? error.message : 'تعذّر التشغيل',
      timedOut: false
    })
  }
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false
    const finish = (result: SpawnResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }
    // الإلغاء يقتل شجرة العملية كما تفعل المهلة؛ النتيجة تُعامل كمنتهية المهلة.
    const onAbort = () => {
      timedOut = true
      killTree(child.pid, () => child.kill())
    }
    if (options.signal?.aborted) onAbort()
    else options.signal?.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child.pid, () => child.kill())
    }, options.timeoutMs)
    // نحتفظ بذيل محدود أثناء الجمع؛ أداة ثرثارة لا تستنزف ذاكرة العملية.
    // تقرير JSON يُحفظ من أوله حتى سقف صريح؛ قطع ذيله يُعلَن ولا يُحلَّل كتقرير كامل (V05).
    let truncated = false
    child.stdout?.on('data', (chunk: Buffer) => {
      if (!options.reportBytes) stdout = keepTail(stdout + chunk.toString(), STDOUT_CAP)
      else if (stdout.length + chunk.length <= options.reportBytes) stdout += chunk.toString()
      else truncated = true
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = keepTail(stderr + chunk.toString(), STDERR_CAP)
    })
    child.on('error', (error) => finish({ exitCode: null, stdout, stderr: stderr || error.message, timedOut: false }))
    child.on('close', (code) => finish({ exitCode: timedOut ? null : code, stdout: options.reportBytes ? stdout : stdout.slice(-12_000), stderr: stderr.slice(-4_000), timedOut, stdoutTruncated: truncated }))
  })
}
