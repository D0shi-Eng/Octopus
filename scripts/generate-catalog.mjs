/** يكتب الكتالوج الإعلاني إلى ملفات JSON تُحمَّل وقت التشغيل. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { coreAgents } from './seeds/core.mjs'
import { frameworkAgents } from './seeds/frameworks.mjs'
import { languageAgents } from './seeds/languages.mjs'
import { securityAgents } from './seeds/security.mjs'

const root = join(import.meta.dirname, '..', 'catalog', 'agents')
rmSync(root, { recursive: true, force: true })

// أدوار التدقيق (hunter/verifier…) لم تعد وكلاء كتالوج: التحقق تنفّذه بوابات src/core/verify فعلياً.
const all = [...coreAgents, ...languageAgents(), ...frameworkAgents(), ...securityAgents()]
const ids = new Set()
for (const agent of all) {
  if (ids.has(agent.id)) throw new Error(`معرّف مكرر: ${agent.id}`)
  ids.add(agent.id)
  const bucket = agent.core
    ? 'core'
    : agent.id.startsWith('sec.topic.')
      ? 'security'
      : agent.id.startsWith('fw.')
        ? 'frameworks'
        : 'languages'
  const file = join(root, bucket, `${agent.id}.json`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(agent, null, 2)}\n`)
}
console.log(`كتالوج: ${all.length} وكيلاً`)
