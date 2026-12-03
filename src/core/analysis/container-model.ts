/**
 * نموذج دقيق للحاويات داخل الدالة: موضع كل عنصر في القائمة، وكل مفتاح حرفي في الخريطة.
 * يجيب «هل هذا العنصر ملوّث؟» لقراءة بفهرس أو مفتاح حرفي (list.get(1)، d["k"]، m.get("k")).
 *
 * محافظ: أي عملية غير مفهومة (فهرس غير حرفي، ترتيب، نسخ، تمرير الحاوية لدالة تعدّلها) تجعل
 * الحاوية «غير دقيقة» فتعود القراءة إلى حكم الحاوية كلها (ملوّثة إن دخلها أي ملوّث).
 */

import type { LangFamily } from './lexer'

const LITERAL_KEY = /^\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(-?\d+))\s*$/

type Slot = boolean

interface Model {
  list: Slot[] | null
  keys: Map<string, Slot> | null
  /** مستوى الكتلة التي أُنشئت فيها الحاوية (عمق أقواس أو بادئة). */
  level: number
  /** غادر التحليل تلك الكتلة: ما بعدها ليس مؤكداً بالنسبة للحاوية. */
  exited: boolean
}

/** يقسم وسائط الاستدعاء على الفواصل في المستوى الأعلى. */
export function splitArgs(raw: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | null = null
  let start = 0
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) {
      out.push(raw.slice(start, i).trim())
      start = i + 1
    }
  }
  const last = raw.slice(start).trim()
  if (last) out.push(last)
  return out
}

function literalKey(text: string): string | number | null {
  const match = LITERAL_KEY.exec(text)
  if (!match) return null
  return match[3] != null ? Number(match[3]) : (match[1] ?? match[2] ?? null)
}

/** مفتاح من وسائط حرفية كلها (نص أو رقم)، مجموعة بفاصل لا يظهر في الشيفرة؛ وإلا null. */
function compositeKey(args: string[]): string | null {
  const keys = args.map(literalKey)
  return keys.length > 0 && keys.every((key) => key != null) ? keys.map(String).join('\u0000') : null
}

/** عمليات لا تغيّر المحتوى المتتبَّع: إضافة قسم فارغ في ConfigParser. */
const NO_EFFECT = new Set(['add_section', 'has_section', 'sections', 'options', 'has_option'])

/** حاوية أو بانٍ نصي غير فارغ أو مجهول المحتوى: نموذج غير دقيق لكنه «حاوية معروفة». */
const CONTAINER_LIKE = /^\s*(?:new\s+(?:java\.(?:util|lang|io)\.)?(?:\w*(?:List|Map|Set|Vector|Deque|Queue|Stack|Table)|StringBuilder|StringBuffer|StringWriter|ByteArrayOutputStream)\b|new\s+[\w.]+\s*\[\s*\]\s*\{|\[|\{|(?:list|dict|set|bytearray|collections\.\w+|io\.StringIO|StringIO|Arrays\.asList|List\.of|Map\.of|Array\.from|new\s+(?:Map|Set|Array))\s*\(|\[\]\w+\{|map\[)/

/** أفعال إضافة صريحة تعني حاوية مهما كان المستقبِل؛ update/set/write ملتبسة فتُقبل لحاوية معروفة فقط. */
export const CONTAINER_VERBS = new Set(['append', 'extend', 'push', 'unshift', 'add', 'addAll', 'insert', 'put', 'putAll', 'concat', 'setdefault', 'writelines'])

const READ_ONLY = new Set(['get', 'size', 'length', 'isEmpty', 'contains', 'containsKey', 'containsValue', 'indexOf', 'count', 'keys', 'values', 'items', 'toString', 'hashCode', 'equals', 'getOrDefault'])
const APPEND = new Set(['add', 'append', 'push', 'addLast', 'insert'])
const REMOVE = new Set(['remove', 'pop', 'shift', 'removeFirst', 'removeLast', 'poll'])
const PUT = new Set(['put', 'set', 'setdefault'])

const LIST_KIND = /ArrayList|LinkedList|Vector|^\s*\[|^\s*list\s*\(/

const EMPTY_CONTAINER = /^\s*(?:new\s+(?:java\.util\.)?(?:ArrayList|LinkedList|Vector|HashMap|LinkedHashMap|TreeMap|Hashtable)\s*(?:<[^>]*>)?\s*\(\s*\)|\[\s*\]|\{\s*\}|list\s*\(\s*\)|dict\s*\(\s*\)|new\s+Map\s*\(\s*\)|(?:configparser\.)?(?:Raw|Safe)?ConfigParser\s*\(\s*\)|make\s*\(\s*map\[[^\]]*\][\w.*]+\s*\))\s*;?\s*$/

export class ContainerModel {
  private models = new Map<string, Model>()

  /** أسماء تشير إلى الحاوية نفسها (b = a). */
  private groups = new Map<string, Set<string>>()

  constructor(private readonly family: LangFamily) {}

  /** كل الأسماء المستعارة للحاوية (غير الاسم نفسه). */
  aliasesOf(name: string): string[] {
    return [...(this.groups.get(name) ?? [])].filter((member) => member !== name)
  }

  /**
   * إسناد حاوية فارغة جديدة يبدأ نموذجاً دقيقاً بنوعه (قائمة أو خريطة)؛ الاسم المستعار (b = a) يلغي
   * دقة الأصل لأن التعديل عبر أحدهما يغيّر الآخر؛ أي إسناد آخر للاسم يلغي النموذج.
   */
  assigned(name: string, rhs: string, level: number): void {
    const alias = /^\s*([A-Za-z_$][\w$]*)\s*;?\s*$/.exec(rhs)?.[1]
    if (alias && this.models.has(alias)) {
      this.blur(this.models.get(alias)!)
      this.models.set(name, { list: null, keys: null, level, exited: false })
      const group = this.groups.get(alias) ?? new Set([alias])
      group.add(name)
      for (const member of group) this.groups.set(member, group)
    } else if (EMPTY_CONTAINER.test(rhs)) {
      const list = LIST_KIND.test(rhs)
      this.models.set(name, { list: list ? [] : null, keys: list ? null : new Map(), level, exited: false })
    } else if (CONTAINER_LIKE.test(rhs)) this.models.set(name, { list: null, keys: null, level, exited: false })
    else this.models.delete(name)
  }

  /** الاسم أُنشئ حاويةً أو بانياً نصياً داخل الدالة (دقيقاً كان النموذج أم لا). */
  knows(name: string): boolean {
    return this.models.has(name)
  }

  /**
   * يمرّ على سطر: كل استدعاء طريقة على حاوية متتبَّعة يُطبَّق أو يُلغي الدقة، وتمرير الحاوية
   * وسيطاً لاستدعاء آخر يُعدّ تسرّباً قد يعدّلها. `isTainted` يحكم على نص وسيط.
   */
  observe(text: string, isTainted: (arg: string) => boolean, definite: boolean, level: number | null): void {
    for (const [name, model] of this.models) {
      const certain = this.certain(model, definite, level)
      const n = name.replace(/\$/g, '\\$')
      for (const call of text.matchAll(new RegExp(String.raw`(?<![\w$.])${n}\s*\.\s*([A-Za-z_]\w*)\s*\(((?:[^()]|\([^()]*\))*)\)`, 'g'))) {
        // داخل فرع أو حلقة قد لا يُنفَّذ التعديل (أو يتكرر): تُلغى الدقة بدل تطبيقه.
        if (!certain && !READ_ONLY.has(call[1]) && !NO_EFFECT.has(call[1])) this.blur(model)
        else this.apply(model, call[1], splitArgs(call[2]), isTainted)
      }
      // الحاوية وسيطاً لاستدعاء (لا مستقبِلاً): Collections.reverse(vals)، fill(xs).
      if (new RegExp(String.raw`\([^()]*(?<![\w$.])${n}(?![\w$.(\[])`).test(text)) this.blur(model)
    }
  }

  private apply(model: Model, method: string, args: string[], isTainted: (arg: string) => boolean): void {
    if (READ_ONLY.has(method)) return
    // دلالات الإزالة تختلف بين اللغات: pop في JS يتجاهل وسيطه ويزيل الأخير، وpop في Deque بـ Java
    // يزيل الأول، وremove في Python يزيل بالقيمة لا بالموضع.
    if (this.family === 'js' && method === 'pop') { model.list?.pop(); return }
    if (this.family === 'java' && method === 'pop' && args.length === 0) { model.list?.shift(); return }
    if (this.family === 'py' && method === 'remove') { this.blur(model); return }
    const lit = args.map(literalKey)
    const len = model.list?.length ?? 0
    if (APPEND.has(method) && args.length === 1) {
      model.list?.push(isTainted(args[0]))
      model.keys = null
    } else if (APPEND.has(method) && args.length === 2 && typeof lit[0] === 'number' && model.list && lit[0] >= 0 && lit[0] <= len) {
      model.list.splice(lit[0], 0, isTainted(args[1]))
      model.keys = null
    } else if (REMOVE.has(method) && args.length === 0 && (method === 'pop' || method === 'removeLast')) {
      model.list?.pop()
    } else if (REMOVE.has(method) && args.length === 0 && method !== 'pop') {
      model.list?.shift()
    } else if (REMOVE.has(method) && args.length === 1 && typeof lit[0] === 'number' && model.list) {
      const at = lit[0] < 0 ? len + lit[0] : lit[0]
      if (at >= 0 && at < len) model.list.splice(at, 1)
      else this.blur(model)
    } else if (REMOVE.has(method) && args.length === 1 && typeof lit[0] === 'string' && model.keys) {
      model.keys.delete(lit[0])
      model.list = null
    } else if (PUT.has(method) && args.length === 2 && typeof lit[0] === 'number' && model.list && lit[0] >= 0 && lit[0] < len) {
      model.list[lit[0]] = isTainted(args[1])
      model.keys = null
    } else if (PUT.has(method) && args.length >= 2 && compositeKey(args.slice(0, -1)) != null && model.keys && !(args.length === 2 && typeof lit[0] === 'number')) {
      // مفتاح مركّب من وسائط حرفية كلها: m.put("k", v)، conf.set("section", "key", v).
      model.keys.set(compositeKey(args.slice(0, -1))!, isTainted(args[args.length - 1]))
      model.list = null
    } else if (NO_EFFECT.has(method)) {
      return
    } else if (method === 'clear') {
      model.list = []
      model.keys = new Map()
    } else this.blur(model)
  }

  /** تعيين بفهرس أو مفتاح حرفي: d["k"] = v، xs[0] = v. */
  subscriptAssigned(name: string, key: string, tainted: boolean, definite: boolean, level: number | null): void {
    const model = this.models.get(name)
    if (!model) return
    if (!this.certain(model, definite, level)) return this.blur(model)
    const lit = literalKey(key)
    if (typeof lit === 'string' && model.keys) model.keys.set(lit, tainted)
    else if (typeof lit === 'number' && model.list && lit >= 0 && lit < model.list.length) model.list[lit] = tainted
    else this.blur(model)
  }

  /**
   * يستبدل كل قراءة دقيقة لعنصر نظيف بنص فارغ: vals.get(1)، xs[0]، m.get("k")، d['k'].
   * القراءة غير الدقيقة تبقى كما هي فيحكم عليها تلوث الحاوية كلها.
   */
  cleanReads(expr: string): string {
    if (this.models.size === 0) return expr
    return expr.replace(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:\.get\s*\(([^()]*)\)|\[([^\[\]]*)\])/g, (whole, name: string, call?: string, index?: string) => {
      const model = this.models.get(name)
      if (!model) return whole
      const parts = splitArgs(call ?? index ?? '')
      if (call != null && parts.length > 1) {
        const key = compositeKey(parts)
        return key != null && model.keys && !model.keys.get(key) ? '""' : whole
      }
      const lit = literalKey(call ?? index ?? '')
      if (typeof lit === 'number' && model.list) {
        const at = lit < 0 ? model.list.length + lit : lit
        return at >= 0 && at < model.list.length && !model.list[at] ? '""' : whole
      }
      if (typeof lit === 'string' && model.keys) return model.keys.get(lit) ? whole : '""'
      return whole
    })
  }

  /**
   * العملية مؤكدة بالنسبة للحاوية إن كانت في جسم الدالة، أو في الكتلة نفسها التي أُنشئت فيها الحاوية
   * دون مغادرتها قبلُ (إن لم تُنفَّذ الكتلة فلا حاوية أصلاً). `level` فارغ لعبارة شرطية على السطر نفسه.
   */
  private certain(model: Model, definite: boolean, level: number | null): boolean {
    if (level != null && level < model.level) model.exited = true
    return definite || (level != null && !model.exited && level === model.level)
  }

  private blur(model: Model): void {
    model.list = null
    model.keys = null
  }
}
