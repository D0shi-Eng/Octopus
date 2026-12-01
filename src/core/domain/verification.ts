/** نتيجة بوابات التحقق الأربع لكل نتيجة. لا يُستنتج «مؤكد» إلا منها. */

export type Verdict = 'confirmed' | 'needs_validation' | 'rejected' | 'hardening'

export type GateStatus = 'pass' | 'fail' | 'n/a' | 'not_run'

export interface GateResult {
  status: GateStatus
  detail: string
}

export interface FlowStepView {
  line: number
  kind: 'source' | 'propagation' | 'sink'
  name: string
}

/** المحركات المستقلة التي يمكن أن تشهد على نتيجة. */
export type Engine = 'catalog' | 'semantic' | 'semgrep' | 'gitleaks' | 'model' | 'model-verifier' | 'dependency' | 'project-rule' | 'binary' | 'registry'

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
  context?: 'test'
  reason: string
}
