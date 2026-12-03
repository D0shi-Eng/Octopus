/**
 * أنواع المستقبِلات لحل استدعاءات الكائنات عبر الملفات: this.repo.save(x)، self.svc.run(x)، repo.find(x).
 * يُستنتج اسم الصنف من الإعلان في الملف نفسه: حقل أو معامل مُنمَّط (Java/TS/Python)، أو حقن تبعية في
 * المُنشئ (constructor(private repo: Repo))، أو إسناد new X() / X() — ثم يُحل الصنف المجرد أو الواجهة
 * إلى تنفيذ وحيد في المشروع (implements/extends).
 *
 * محافظ: نوعان مختلفان للاسم نفسه، أو أكثر من تنفيذ للواجهة، أو صنف غير موجود — كلها null فلا يُحل
 * الاستدعاء ويبقى السلوك السابق (لا ملخص، لا رفض).
 */

const escape = (name: string) => name.replace(/[$]/g, '\\$')

/** اسم الصنف لمستقبِل (this.repo أو self.repo أو repo) في نص الملف، أو null إن لم يُعرف بلا لبس. */
export function receiverType(text: string, receiver: string): string | null {
  const name = receiver.replace(/^(?:this|self)\s*\.\s*/, '')
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null
  const n = escape(name)
  const patterns = [
    // Java: Repo repo; / private final Repo repo = …; / Service(Repo repo)
    new RegExp(String.raw`(?<![\w$.])([A-Z][\w$]*)(?:<[^<>;()]*>)?\s+${n}\s*[;=,)]`, 'g'),
    // TS / Python: repo: Repo (حقل، معامل، حقن في المُنشئ، تلميح نوع)
    new RegExp(String.raw`(?<![\w$])${n}\s*\??\s*:\s*([A-Z][\w$]*)\b`, 'g'),
    // new في JS/TS/Java: this.repo = new Repo(…) / const repo = new Repo(…)
    new RegExp(String.raw`(?<![\w$])${n}\s*=\s*new\s+([A-Z][\w$]*)\s*[(<]`, 'g'),
    // Python: self.repo = Repo(…) / repo = Repo(…)
    new RegExp(String.raw`(?<![\w$])${n}\s*=\s*([A-Z][\w]*)\s*\(`, 'g')
  ]
  const found = new Set<string>()
  for (const pattern of patterns) for (const match of text.matchAll(pattern)) found.add(match[1])
  return found.size === 1 ? [...found][0] : null
}

/**
 * كيف يرتبط اسم النوع في الملف (مراجعة Codex T4): مستورد باسم مستعار (لا يُحل)، أو مستورد من مسار
 * (يُقبل فقط صنف في ملف ينتهي بذلك المسار)، أو غير مستورد (null).
 */
export function typeImport(text: string, type: string): { aliased: true } | { aliased: false; path: string } | null {
  const t = escape(type)
  for (const match of text.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]|^\s*from\s+([\w.]+)\s+import\s+\(?([^)\n]+)\)?/gm)) {
    const list = match[1] ?? match[4]
    const source = match[2] ?? match[3]
    for (const part of list.split(',')) {
      const spec = /^\s*(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part)
      if (!spec || (spec[2] ?? spec[1]) !== type) continue
      if (spec[2] && spec[2] !== spec[1]) return { aliased: true }
      if (source.split('/').includes('..')) return { aliased: true }
      const path = source.startsWith('.') || source.includes('/')
        ? source.replace(/\.[cm]?[jt]sx?$/, '').split('/').filter((seg) => seg && seg !== '.').join('/')
        : source.replace(/^\.+/, '').replace(/\./g, '/')
      return { aliased: false, path }
    }
  }
  const java = new RegExp(String.raw`^\s*import\s+([\w.]+)\.${t}\s*;`, 'm').exec(text)
  if (java) return { aliased: false, path: `${java[1].replace(/\./g, '/')}/${type}` }
  // استيراد افتراضي (import Repo from) أو باسم مستعار (as Repo) في أي صيغة: الصنف الفعلي غير معروف بالاسم.
  if (new RegExp(String.raw`^[^\n]*\bimport\b[^\n]*(?:\bas\s+${t}\b|\bimport\s+${t}\s*(?:,|\bfrom\b))`, 'm').test(text)) return { aliased: true }
  return null
}

/**
 * فهرس الوراثة في مرور واحد على كل الملفات (مراجعة Codex R10): الأساس ← الأصناف التي ترثه أو تنفّذه
 * (class X implements Repo، class X extends Base، class X(Repo):).
 */
export function heritageIndex(texts: Iterable<string>): Map<string, string[]> {
  const heritage = /\bclass\s+([A-Za-z_$][\w$]*)(?:<[^>{]*>)?\s*(?:((?:extends|implements)\s+[^{]*)\{|\(([^)]*)\)\s*:)/g
  const out = new Map<string, Set<string>>()
  for (const text of texts) {
    for (const match of text.matchAll(heritage)) {
      const bases = (match[2] ?? match[3] ?? '').replace(/<[^<>]*>/g, '').replace(/\b(?:extends|implements)\b/g, ',').split(',')
      for (const raw of bases) {
        const base = raw.trim().split('.').pop()
        if (!base || !/^[A-Za-z_$][\w$]*$/.test(base)) continue
        out.set(base, (out.get(base) ?? new Set()).add(match[1]))
      }
    }
  }
  return new Map([...out].map(([base, impls]) => [base, [...impls]]))
}
