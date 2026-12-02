/** نتيجة بوابات التحقق الأربع لكل نتيجة. لا يُستنتج «مؤكد» إلا منها. */

/** structural: عيب بنيوي بدليل حتمي (ربط ناقص، استيراد مكسور، دالة وهمية…)، ليس ثغرة أمنية. */
export type Verdict = 'confirmed' | 'needs_validation' | 'rejected' | 'hardening' | 'structural'

export type GateStatus = 'pass' | 'fail' | 'n/a' | 'not_run'

export interface GateResult {
  status: GateStatus
  detail: string
}

export interface FlowStepView {
  /** الملف عند عبور التدفق حدود الملف؛ غيابه يعني ملف النتيجة. */
  file?: string
  line: number
  kind: 'source' | 'propagation' | 'sink'
  name: string
}

/** المحركات المستقلة التي يمكن أن تشهد على نتيجة. */
export type Engine = 'catalog' | 'semantic' | 'architecture' | 'semgrep' | 'gitleaks' | 'model' | 'model-verifier' | 'dependency' | 'project-rule' | 'binary' | 'registry' | 'sarif'

export interface Verification {
  verdict: Verdict
  cls: string
  cwe?: string
  engines: Engine[]
  gates: {
    /** البوابة 1: السطر موجود، كود لا تعليق، والفئة تنطبق على لغة الملف. */
    source: GateResult
    /** البوابة 2: مسار تدفق من مصدر غير موثوق إلى المصرف (لفئات الحقن). */
    flow: GateResult
    /** البوابة 3: محركان مستقلان على الأقل يتفقان على الفئة والسطر. */
    corroboration: GateResult
    /** البوابة 4: أثر تنفيذي في بيئة معزولة. */
    execution: GateResult
  }
  flow?: FlowStepView[]
  /** من أين يأتي المدخل: طلب حقيقي، وسيط دالة فقط، أو ثوابت فقط. */
  reach?: 'request' | 'parameter' | 'constant-only'
  context?: 'test'
  reason: string
}
