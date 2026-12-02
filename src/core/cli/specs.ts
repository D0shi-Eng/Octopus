/** مواصفات الأدوات الرسمية فقط. لا تُخترع أداة بلا أمر موثّق. */

export interface CliSpec {
  id: string
  providerId: string
  binaries: string[]
  labelAr: string
  labelEn: string
  /** never: نكشفها ولا نختارها كمزوّد جلسة. */
  selectable: 'when-logged-in' | 'when-configured' | 'never'
  statusArgs: string[] | null
  classify: (exitCode: number | null, output: string) => boolean
  defaultModel: string
  models: string[]
  /** إن وُجدت علامة نموذج موثّقة تُمرَّر في الأمر. */
  passesModel: boolean
  promptArgs: (model: string) => { args: string[]; stdin: boolean }
  detailAr: string
  detailEn: string
  subscriptionAr?: string
  subscriptionEn?: string
}

const noLogin = () => false

export const CLI_SPECS: CliSpec[] = [
  {
    id: 'claude',
    providerId: 'cli:claude',
    binaries: ['claude'],
    labelAr: 'كلود كود',
    labelEn: 'Claude Code',
    selectable: 'when-logged-in',
    statusArgs: ['auth', 'status'],
    classify: (_code, output) => /"loggedIn"\s*:\s*true/.test(output),
    defaultModel: 'sonnet',
    models: ['sonnet', 'opus', 'haiku', 'fable', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-sonnet-5', 'claude-opus-5', 'claude-fable-5-1'],
    passesModel: true,
    promptArgs: (model) => ({
      args: ['-p', '--output-format', 'text', '--permission-mode', 'dontAsk', '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--max-turns', '2', '--no-session-persistence', '--model', model],
      stdin: true
    }),
    detailAr: 'الجلسة تُستخدم عبر claude -p. أمر الدخول: claude auth login في الطرفية.',
    detailEn: 'The session is used via claude -p. Log in with claude auth login in a terminal.',
    subscriptionAr: 'اشتراك كلود (Pro/Max) ليس مفتاح API. المفتاح يبقى في بطاقة أنثروبيك.',
    subscriptionEn: 'A Claude subscription is not an API key. API keys stay on the Anthropic card.'
  },
  {
    id: 'codex',
    providerId: 'cli:codex',
    binaries: ['codex'],
    labelAr: 'كودكس',
    labelEn: 'Codex',
    selectable: 'when-logged-in',
    statusArgs: ['login', 'status'],
    classify: (code) => code === 0,
    defaultModel: 'gpt-6.1-sol',
    models: ['gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-6-astra'],
    passesModel: true,
    promptArgs: (model) => ({
      // جلسة تحليل فقط: لا أوامر صدفة ولا متصفح ولا تطبيقات (ثبت حياً أن الأداة ترفض التنفيذ بها).
      args: ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--disable', 'shell_tool', '--disable', 'apps', '--disable', 'browser_use', '--disable', 'computer_use', '--disable', 'in_app_browser', '--model', model, '-'],
      stdin: true
    }),
    detailAr: 'جلسة ChatGPT عبر codex exec. أمر الدخول: codex login في الطرفية. ظهور معرّف في القائمة لا يعني أن الحساب يقبله.',
    detailEn: 'ChatGPT session via codex exec. Log in with codex login in a terminal. A listed model id can still be rejected by the account.',
    subscriptionAr: 'جلسة Codex ليست مفتاح OpenAI. المفتاح يبقى لواجهة api.openai.com.',
    subscriptionEn: 'A Codex login is not an OpenAI API key. Keys still target api.openai.com.'
  },
  {
    id: 'openai',
    providerId: 'cli:openai',
    binaries: ['openai'],
    labelAr: 'أوبن إيه آي CLI',
    labelEn: 'OpenAI CLI',
    selectable: 'never',
    statusArgs: null,
    classify: noLogin,
    defaultModel: '',
    models: [],
    passesModel: false,
    promptArgs: () => ({ args: ['api', 'chat.completions.create', '-g'], stdin: false }),
    detailAr: 'الأمر openai واجهة مفتاح API وليست جلسة Codex. لا نختاره كاشتراك.',
    detailEn: 'The openai command is an API-key CLI, not a Codex subscription. It is not offered as a session.',
    subscriptionAr: 'للاشتراك استخدم codex. لمفتاح API استخدم بطاقة أوبن إيه آي.',
    subscriptionEn: 'For a subscription use codex. For an API key use the OpenAI card.'
  },
  {
    id: 'grok',
    providerId: 'cli:grok',
    binaries: ['grok'],
    labelAr: 'جروك CLI',
    labelEn: 'Grok CLI',
    selectable: 'when-logged-in',
    statusArgs: ['models'],
    classify: (_code, output) => /you are logged in|logged in with/i.test(output),
    defaultModel: 'grok-4.7',
    models: ['grok-4.7', 'grok-4.6', 'grok-4.5'],
    passesModel: true,
    promptArgs: (model) => ({
      args: ['--no-auto-update', '--output-format', 'plain', '--model', model, '-p'],
      stdin: false
    }),
    detailAr: 'الاشتراك يمر عبر grok -p بعد grok login. لا نرسل رمز الجلسة إلى api.x.ai.',
    detailEn: 'A subscription goes through grok -p after grok login. The session token is never sent to api.x.ai.',
    subscriptionAr: 'اشتراك جروك (SuperGrok أو X Premium+) ليس مفتاح xAI. مفاتيح API تبقى لـ https://api.x.ai/v1.',
    subscriptionEn: 'A Grok subscription (SuperGrok or X Premium+) is not an xAI API key. API keys still use https://api.x.ai/v1.'
  },
  {
    id: 'gemini',
    providerId: 'cli:gemini',
    binaries: ['gemini'],
    labelAr: 'جيميناي CLI',
    labelEn: 'Gemini CLI',
    selectable: 'when-configured',
    statusArgs: null,
    classify: noLogin,
    defaultModel: 'gemini-3.5-flash-lite',
    models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.1-pro-preview'],
    passesModel: true,
    // --skip-trust آمن لأن كل أداة تعمل في مجلد مؤقت فارغ (cli/provider)؛ الموجّه يأتي مباشرة بعد -p
    promptArgs: (model) => ({ args: ['--skip-trust', ...(model ? ['-m', model] : []), '-p'], stdin: false }),
    detailAr: 'تُختار عند وجود نوع مصادقة محفوظ في ~/.gemini/settings.json. قد يرفض المزوّد النموذج بسبب الحصة.',
    detailEn: 'Selectable when an auth type is saved in ~/.gemini/settings.json. The vendor may still refuse a model on quota.',
    subscriptionAr: 'مفتاح Gemini API يبقى في بطاقة جيميناي.',
    subscriptionEn: 'A Gemini API key stays on the Gemini card.'
  },
  {
    id: 'antigravity',
    providerId: 'cli:antigravity',
    binaries: ['antigravity', 'agy'],
    labelAr: 'أنتيغرافيتي',
    labelEn: 'Antigravity',
    selectable: 'when-logged-in',
    statusArgs: ['models'],
    classify: (code, output) =>
      code === 0 && /model/i.test(output) && !/not logged in|please log in|sign in|unauthorized|login required/i.test(output),
    defaultModel: '',
    models: [],
    passesModel: true,
    // --print يأخذ الموجّه وسيطاً تالياً له، لذا يأتي آخراً
    promptArgs: (model) => ({ args: ['--sandbox', '--print-timeout', '170s', ...(model ? ['--model', model] : []), '--print'], stdin: false }),
    detailAr: 'الوضع غير التفاعلي: --print. الدخول من الطرفية بأمر الأداة نفسها.',
    detailEn: 'Headless mode is --print. Log in from a terminal with the vendor command.',
    subscriptionAr: 'هذه جلسة حساب جوجل عبر الأداة، وليست مفتاح Gemini API.',
    subscriptionEn: 'This is a Google account session through the CLI, not a Gemini API key.'
  },
  {
    id: 'qwen',
    providerId: 'cli:qwen',
    binaries: ['qwen'],
    labelAr: 'كوين كود',
    labelEn: 'Qwen Code',
    selectable: 'never',
    statusArgs: null,
    classify: noLogin,
    defaultModel: '',
    models: [],
    passesModel: false,
    promptArgs: () => ({ args: ['-p'], stdin: false }),
    detailAr: 'qwen -p موثّق، لكن لا أمر حالة دخول رسمي نثق به دون حلقة طرفية. لن نبدأ دخولاً من التطبيق.',
    detailEn: 'qwen -p is documented, but there is no login-status command we trust without a terminal loop.',
    subscriptionAr: 'مفتاح داش سكوب يبقى في بطاقة كوين.',
    subscriptionEn: 'A DashScope key stays on the Qwen card.'
  },
  {
    id: 'dsh',
    providerId: 'cli:dsh',
    binaries: ['dsh'],
    labelAr: 'ديب سيك هارنس',
    labelEn: 'DeepSeek Harness',
    selectable: 'never',
    statusArgs: null,
    classify: noLogin,
    defaultModel: '',
    models: [],
    passesModel: false,
    promptArgs: () => ({ args: ['--profile', 'headless'], stdin: false }),
    detailAr: 'dsh --profile headless موثّق، لكن لا أمر حالة يثبت الجلسة دون قراءة أسرار. لن نشغّله حتى يوجد أمر حالة.',
    detailEn: 'dsh --profile headless is documented, but no status command proves a session without reading secrets.',
    subscriptionAr: 'مفتاح DeepSeek API يبقى في بطاقة ديب سيك.',
    subscriptionEn: 'A DeepSeek API key stays on the DeepSeek card.'
  },
  {
    id: 'zcode',
    providerId: 'cli:zcode',
    binaries: ['zcode'],
    labelAr: 'زد كود',
    labelEn: 'Zcode',
    selectable: 'never',
    statusArgs: null,
    classify: noLogin,
    defaultModel: '',
    models: [],
    passesModel: false,
    promptArgs: () => ({ args: ['--prompt'], stdin: false }),
    detailAr: 'إن وُجد zcode فلا نشغّله بوضع yolo ولا بلا أمر حالة. إن غاب فلا واجهة أوامر أخرى مؤكدة لزي إيه آي.',
    detailEn: 'If zcode exists we do not run it in yolo mode or without a status command. If it is missing, Z.ai has no other confirmed CLI.',
    subscriptionAr: 'مسار مفتاح Z.ai / GLM يبقى في بطاقة زي إيه آي.',
    subscriptionEn: 'The Z.ai / GLM API-key path stays on the Z.ai card.'
  }
]

export function specByProviderId(id: string): CliSpec | undefined {
  return CLI_SPECS.find((item) => item.providerId === id)
}

export function cliProviderIds(): string[] {
  return CLI_SPECS.map((item) => item.providerId)
}

/** حد وسيط سطر الأوامر حين لا توثّق الأداة القراءة من stdin. */
export const CLI_ARGV_PROMPT_MAX = 6_000

/**
 * كلود وكودكس يأخذان النص من stdin حتى لا يبتلعه وسيط قصير.
 * الأدوات بلا stdin تُسطَّح وتُقصّ، ويُعاد عدد الأحرف المُرسَل مقابل الأصل.
 */
export function deliverCliPrompt(spec: CliSpec, model: string, prompt: string): { args: string[]; stdin?: string; sourceChars: number; sentChars: number } {
  const plan = spec.promptArgs(model)
  if (plan.stdin) return { args: plan.args, stdin: prompt, sourceChars: prompt.length, sentChars: prompt.length }
  const flat = prompt.replace(/[\r\n]+/g, ' ')
  const sent = flat.slice(0, CLI_ARGV_PROMPT_MAX)
  return { args: [...plan.args, sent], sourceChars: prompt.length, sentChars: sent.length }
}

/** يرفض معرّفًا يُفسَّر كعلامة، ويرد الافتراضي عند القيمة القديمة cli-session. */
export function usableCliModel(spec: CliSpec, requested: string | undefined): string {
  const raw = (requested ?? '').trim()
  if (!raw || raw === 'cli-session') return spec.defaultModel
  if (raw.length > 80 || /[\0\r\n\s]/.test(raw) || raw.startsWith('-')) return spec.defaultModel
  return raw
}

/** شرط واحد يشترك فيه الكشف والواجهة وحلّ المزوّد: الأداة تُستخدم جلسةً إن لم تكن «never» (A02). */
export function usableAsSession(spec: CliSpec): boolean {
  return spec.selectable !== 'never'
}
