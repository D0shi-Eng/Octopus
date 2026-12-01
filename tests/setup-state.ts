/** كل اختبار يكتب حالة أخطبوط في مجلد مؤقت معزول، لا في مجلد المستخدم. */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.env.OCTOPUS_STATE_DIR = mkdtempSync(path.join(tmpdir(), 'octopus-test-state-'))
