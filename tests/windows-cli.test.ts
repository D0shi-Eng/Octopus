import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { globalBinFromPrefix, officialInstallDirs, readNpmGlobalBin } from '@core/cli/install-dirs'
import { quoteCmdArg, windowsCmdCommandLine } from '@core/tools/spawn-file'
import { runAllowed } from '@core/tools/command'

describe('ويندوز: npm ومسارات التثبيت', () => {
  it('يستدعي npm.cmd المحلول ولا الاسم العاري', async () => {
    let file = ''
    const bin = await readNpmGlobalBin({
      platform: 'win32',
      resolveNpm: () => 'C:\\Program Files\\nodejs\\npm.cmd',
      run: async (resolved, args) => {
        file = resolved
        expect(args).toEqual(['prefix', '-g'])
        return { exitCode: 0, stdout: 'C:\\Users\\me\\AppData\\Roaming\\npm\n' }
      }
    })
    expect(file.endsWith('npm.cmd')).toBe(true)
    expect(file).not.toBe('npm')
    expect(bin).toBe('C:\\Users\\me\\AppData\\Roaming\\npm')
  })

  it('يتوقف إن لم يُحل npm', async () => {
    let called = false
    const bin = await readNpmGlobalBin({
      platform: 'win32',
      resolveNpm: () => null,
      run: async () => {
        called = true
        return { exitCode: 0, stdout: 'x' }
      }
    })
    expect(called).toBe(false)
    expect(bin).toBeNull()
    expect(globalBinFromPrefix('/usr/local', 'linux')).toBe(path.join('/usr/local', 'bin'))
  })

  it('يضيف مجلدات التثبيت الرسمية دون ملفات الأسرار', () => {
    const dirs = officialInstallDirs(
      { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', USERPROFILE: 'C:\\Users\\me' },
      'win32'
    )
    expect(dirs).toContain(path.win32.join('C:\\Users\\me\\AppData\\Local', 'Programs', 'OpenAI', 'Codex', 'bin'))
    expect(dirs).toContain(path.win32.join('C:\\Users\\me\\AppData\\Local', 'agy', 'bin'))
    expect(dirs).toContain(path.win32.join('C:\\Users\\me', '.grok', 'bin'))
    expect(dirs).toContain(path.win32.join('C:\\Users\\me', '.local', 'bin'))
    expect(dirs).toContain(path.win32.join('C:\\Users\\me\\AppData\\Local', 'Programs', 'Barq Harness', 'resources', 'runtime', 'cli', 'bin'))
    expect(dirs.some((dir) => dir.toLowerCase().includes('auth.json'))).toBe(false)
    expect(dirs.some((dir) => dir.includes('.claude') || dir.includes('.codex'))).toBe(false)
  })

  it('يقتبس وسائط cmd حتى لا تُنفَّذ كأوامر', () => {
    expect(quoteCmdArg('say&calc')).toBe('"say&calc"')
    expect(quoteCmdArg('%PATH%')).toBe('"%%PATH%%"')
  })

  it('يلف سطر npm.cmd حتى لا يُقص المسار عند Program Files', () => {
    const line = windowsCmdCommandLine('C:\\Program Files\\nodejs\\npm.cmd', ['test', '--silent'])
    expect(line).toBe('""C:\\Program Files\\nodejs\\npm.cmd" "test" "--silent""')
    const afterCmdStrip = line.slice(1, -1)
    expect(afterCmdStrip).toBe('"C:\\Program Files\\nodejs\\npm.cmd" "test" "--silent"')
    expect(afterCmdStrip.startsWith('"C:\\Program Files\\nodejs\\npm.cmd"')).toBe(true)
    expect(windowsCmdCommandLine('npm.cmd', ['say&calc']).slice(1, -1)).toBe('"npm.cmd" "say&calc"')
  })

  it('يشغّل npm.cmd الحقيقي على ويندوز إن وُجد', async () => {
    if (process.platform !== 'win32') return
    const result = await runAllowed('npm', ['--version'], process.cwd(), 20_000)
    expect(result.output).not.toContain("'C:\\Program' is not recognized")
    expect(result.exitCode).toBe(0)
  })
})
