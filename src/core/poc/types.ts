/** حالة إثبات واحدة: دالة مصدّرة ووسيط يصل إلى مصرف من فئة معروفة. */

export interface PocCase {
  /** ملف:سطر:فئة، يطابق مفتاح بوابات التحقق. */
  key: string
  file: string
  fn: string
  params: string[]
  index: number
  cls: string
  /** سطر المصرف، لاختيار الحمولة (مثل yaml مقابل pickle). */
  sinkText: string
  /** جداول SQL المذكورة في سطر المصرف، تُنشأ في قاعدة ذاكرية. */
  tables: string[]
}

export interface PocResult {
  key: string
  status: 'pass' | 'fail' | 'blocked'
  detail: string
}
