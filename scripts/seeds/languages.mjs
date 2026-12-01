/** مصفوفة لغات × اهتمامات. كل خلية قائمة فحص محددة، لا لقباً فارغاً. */
import { languagePattern } from './concern-patterns.mjs'
import { defaultsEn, hintEn } from './hint-en.mjs'

const hint = {
  javascript: {
    security: ['راجع eval وFunction والنصوص المدمجة في أوامر', 'راجع innerHTML وdocument.write', 'راجع تخزين الرموز في localStorage', 'راجع prototype pollution عبر الدمج العميق'],
    bugs: ['راجع await المفقود', 'راجع == الذي يخلط null وundefined', 'راجع catch الفارغ', 'راجع تعديل مصفوفة أثناء التكرار'],
    performance: ['راجع حلقات متداخلة على بيانات الواجهة', 'راجع إنشاء كائنات داخل مسار ساخن', 'راجع JSON.parse المتكرر للنص نفسه', 'راجع استماع أحداث بلا إزالة'],
    concurrency: ['راجع سباق طلبين على الحالة نفسها', 'راجع Promise بلا catch', 'راجع مشاركة مصفوفة بين طلبات', 'راجع مؤقتاً لا يُلغى عند المغادرة'],
    testing: ['راجع المسارات غير السعيدة في الدوال المصدرة', 'راجع الاعتماد على الوقت الحقيقي', 'راجع اختباراً يمر بلا assert', 'راجع ترتيب اختبارات يشارك حالة عامة'],
    reliability: ['راجع مهلة الطلبات الشبكية', 'راجع إعادة المحاولة بلا سقف', 'راجع process.exit داخل مكتبة', 'راجع افتراض أن JSON الخارجي صالح'],
    errors: ['راجع رمي سلسلة بدل Error', 'راجع فقدان المكدس عند التغليف', 'راجع رد 200 على فشل', 'راجع تسجيل الكائن كله بما فيه الرموز'],
    data: ['راجع تحويل التاريخ بنص محلي', 'راجع الأعداد المالية عبر float', 'راجع دمج كائنات بلا نسخ', 'راجع undefined الذي يصبح حقلاً في JSON']
  },
  typescript: {
    security: ['راجع any الذي يمرر نصاً إلى منفذ خطِر', 'راجع تأكيد النوع على إدخال خارجي', 'راجع تجاهل ts-ignore قرب حدود الثقة', 'راجع أسراراً في أنواع ثابتة'],
    bugs: ['راجع as الذي يخفي null', 'راجع ! غير المبررة', 'راجع enum رقمياً يقارَن بنص', 'راجع optional لم يُفحص قبل الاستخدام'],
    performance: ['راجع أنواعاً معقدة تُعاد حسابها في واجهة ساخنة', 'راجع استنساخ كائنات كبيرة للعرض', 'راجع حراسة نوع داخل حلقة ضخمة'],
    concurrency: ['راجع Promise<void> المهملة', 'راجع حالة مشتركة بلا تضييق', 'راجع إلغاء AbortSignal غير الممرَّر'],
    testing: ['راجع اختباراً بلا توقع على النوع الناتج', 'راجع mock يطابق any', 'راجع لقطة كبيرة تخفي تغييراً سلوكياً'],
    reliability: ['راجع دالة async ترمي دون نوع خطأ معروف', 'راجع timeout غير ممثل في النوع', 'راجع قيمة افتراضية تخفي غياب الإعداد'],
    errors: ['راجع catch (e: any)', 'راجع خطأ اتحاد غير معالج', 'راجع Result مهمل'],
    data: ['راجع interface أوسع من الـ JSON الفعلي', 'راجع partial يُحفظ كسجل كامل', 'راجع تاريخاً كسلسلة بلا تحقق']
  },
  python: {
    security: ['راجع pickle وyaml.load', 'راجع shell=True', 'راجع verify=False', 'راجع تنسيق SQL بالنص'],
    bugs: ['راجع متغيراً افتراضياً قابلاً للتغيير', 'راجع except عارياً', 'راجع مقارنة الهوية بـ is على الأعداد', 'راجع مسار ملف مبنياً من إدخال'],
    performance: ['راجع حلقة بايثون مكان عملية دفعية', 'راجع قراءة ملف كاملاً بلا حاجة', 'راجع pandas.apply على صفوف', 'راجع استعلام N+1 في الحلقة'],
    concurrency: ['راجع requests مشتركة بين خيوط', 'راجع time.sleep داخل async', 'راجع قفلاً يُمسك أثناء الشبكة', 'راجع جلسة SQLAlchemy مشتركة'],
    testing: ['راجع اختباراً يعتمد على ترتيب القاموس', 'راجع شبكة حقيقية في وحدة', 'راجع fixture يغيّر البيئة بلا إعادة'],
    reliability: ['راجع مهلة requests الغائبة', 'راجع إعادة المحاولة على 4xx', 'راجع ملفاً يُفتح بلا with'],
    errors: ['راجع except Exception: pass', 'راجع تسجيل الاستثناء بلا logger.exception', 'راجع raise من None يقطع السلسلة'],
    data: ['راجع naive datetime', 'راجع float للمال', 'راجع json.loads بلا مخطط']
  },
  go: {
    security: ['راجع fmt.Sprintf داخل SQL', 'راجع tls InsecureSkipVerify', 'راجع مساراً من إدخال بلا filepath.Clean', 'راجع سراً في ثابت'],
    bugs: ['راجع خطأ مهملاً بـ _', 'راجع nil pointer بعد خطأ', 'راجع إغلاق response body', 'راجع shadowing للمتغير err'],
    performance: ['راجع تخصيص شريحة في حلقة ساخنة', 'راجع قفل mutex على المسار كله', 'راجع JSON marshal المتكرر'],
    concurrency: ['راجع goroutine بلا إلغاء context', 'راجع تسريب قناة', 'راجع خريطة بلا قفل', 'راجع WaitGroup يُضاف داخل الغوروتين'],
    testing: ['راجع t.Fatal بعد goroutine', 'راجع اختباراً بلا t.Parallel بحذر على حالة عامة', 'راجع مقارنة خطأ بالنص'],
    reliability: ['راجع http.Client بلا Timeout', 'راجع إعادة المحاولة بلا context', 'راجع defer داخل حلقة'],
    errors: ['راجع إرجاع خطأ بلا تغليف %w', 'راجع log ثم استمرار بعد خطأ قاتل', 'راجع panic في مكتبة'],
    data: ['راجع time بلا Location', 'راجع json بلا حقول مطلوبة', 'راجع float64 لمعرّف كبير']
  },
  rust: {
    security: ['راجع unsafe بلا ثابت', 'راجع Command::new مع إدخال', 'راجع unwrap على بيانات خارجية', 'راجع سراً في include_str'],
    bugs: ['راجع unwrap في مسار غير اختباري', 'راجع clone يخفي مشكلة ملكية', 'راجع فهرساً بلا فحص حدود', 'راجع expect برسالة عامة'],
    performance: ['راجع clone داخل حلقة', 'راجع String حيث تكفي &str', 'راجع قفل Mutex على قسم طويل'],
    concurrency: ['راجع حظر داخل async', 'راجع ترتيب أقفال مختلف', 'راجع قناة غير محدودة', 'راجع Send/Sync يُتجاوز بـ unsafe'],
    testing: ['راجع اختباراً يعتمد على الترتيب', 'راجع #[ignore] دائم', 'راجع assert_eq على خطأ عام'],
    reliability: ['راجع مهلة عميل HTTP الغائبة', 'راجع ? الذي يبتلع السياق', 'راجع ملفاً بلا حد حجم'],
    errors: ['راجع anyhow بلا سياق للمكتبة العامة', 'راجع panic في دالة مكتبة', 'راجع خطأ لا يُعرض للمستخدم بأمان'],
    data: ['راجع NaN في مقارنة', 'راجع زمناً بلا منطقة', 'راجع تحويل سلسلة بلا تحقق']
  },
  sql: {
    security: ['راجع تنفيذاً ديناميكياً بإدخال', 'راجع صلاحية PUBLIC', 'راجع دالة SECURITY DEFINER بلا تثبيت مسار', 'راجع تسريب بيانات في رسالة الخطأ'],
    bugs: ['راجع NULL في مقارنة مساواة', 'راجع تمييز حالة الأحرف في التجميع', 'راجع معاملة بلا قفل مناسب', 'راجع تحديث بلا WHERE'],
    performance: ['راجع فهرساً مفقوداً على مرشح شائع', 'راجع SELECT *', 'راجع دالة على عمود مفهرس تمنع الفهرس', 'راجع ارتباطاً متشابكاً بلا حاجة'],
    concurrency: ['راجع مستوى عزل غير مناسب للرصيد', 'راجع قفلاً طويلاً داخل معاملة', 'راجع قراءة ثم كتابة بلا قفل'],
    testing: ['راجع قيداً بلا اختبار رفض', 'راجع ترحيلاً بلا اختبار عكسي', 'راجع بيانات ثابتة تتغير مع المنطقة الزمنية'],
    reliability: ['راجع معاملة مفتوحة عبر انتظار شبكة', 'راجع قيد مؤجل يخفي الخطأ', 'راجع حذف بلا حد'],
    errors: ['راجع RAISE بلا SQLSTATE', 'راجع ابتلاع الخطأ في إجراء', 'راجع رسالة تكشف بنية الجدول'],
    data: ['راجع FLOAT للمال', 'راجع TIMESTAMP بلا منطقة', 'راجع نصاً لمعرّف يفترض رقماً']
  }
}

const defaults = {
  security: (l) => [`ابحث عن تنفيذ ديناميكي في ${l.nameAr}`, `ابحث عن دمج إدخال في استعلام أو أمر`, `ابحث عن تعطيل التحقق من الشهادات`, `ابحث عن سر في ثابت أو ملف مثال يُشحن`],
  bugs: (l) => [`راجع القيم الفارغة قبل الاستخدام في ${l.nameAr}`, `راجع أخطاء الحدود في الحلقات`, `راجع الموارد التي لا تُغلق عند الاستثناء`, `راجع المقارنات التي تخلط النوع`],
  performance: (l) => [`راجع عملاً متكرراً داخل حلقة في ${l.nameAr}`, `راجع قراءة كاملة حيث يكفي جزء`, `راجع قفلاً أو انتظاراً على المسار الساخن`, `راجع إعادة حساب لا تتغير مدخلاته`],
  concurrency: (l) => [`راجع حالة مشتركة بلا مزامنة في ${l.nameAr}`, `راجع مهمة تُطلق بلا إلغاء`, `راجع قفلاً يُمسك أثناء انتظار خارجي`, `راجع ترتيباً غير ثابت للأقفال`],
  testing: (l) => [`راجع سلوك الفشل لا النجاح فقط في ${l.nameAr}`, `راجع اختباراً يتصل بشبكة حقيقية`, `راجع حالة مشتركة بين الاختبارات`, `راجع تأكيداً غائباً يمر صامتاً`],
  reliability: (l) => [`راجع مهلة غائبة على نداء خارجي في ${l.nameAr}`, `راجع إعادة محاولة بلا سقف`, `راجع افتراض أن الملف أو الشبكة متاحان`, `راجع عملية لا تُنظَّف عند الإلغاء`],
  errors: (l) => [`راجع التقاطاً يبتلع الخطأ في ${l.nameAr}`, `راجع رسالة خطأ تكشف سراً أو مساراً داخلياً`, `راجع فقدان سبب الخطأ عند التغليف`, `راجع استمرار التنفيذ بعد فشل حرج`],
  data: (l) => [`راجع تمثيل المال والزمن في ${l.nameAr}`, `راجع تحليلاً لبنية خارجية بلا تحقق`, `راجع ترميزاً يفترض ASCII`, `راجع معرفاً كبيراً يمر عبر عدد عائم`]
}

export const languages = [
  ['javascript', 'جافاسكربت', 'JavaScript', '**/*.{js,jsx,mjs,cjs}', 'Promise,prototype'],
  ['typescript', 'تايب سكربت', 'TypeScript', '**/*.{ts,tsx}', 'any,strict,satisfies'],
  ['python', 'بايثون', 'Python', '**/*.py', 'pickle,except,async'],
  ['go', 'غو', 'Go', '**/*.go', 'context,goroutine,defer'],
  ['rust', 'رست', 'Rust', '**/*.rs', 'unsafe,unwrap,async'],
  ['java', 'جافا', 'Java', '**/*.java', 'ObjectInputStream,Statement,null'],
  ['kotlin', 'كوتلن', 'Kotlin', '**/*.kt', '!!,lateinit,coroutine'],
  ['scala', 'سكالا', 'Scala', '**/*.scala', 'null,Future,var'],
  ['csharp', 'سي شارب', 'C#', '**/*.cs', 'dynamic,SqlCommand,async'],
  ['php', 'بي إتش بي', 'PHP', '**/*.php', 'eval,mysqli,$_GET'],
  ['ruby', 'روبي', 'Ruby', '**/*.rb', 'eval,html_safe,system'],
  ['elixir', 'إليكسير', 'Elixir', '**/*.{ex,exs}', 'atom,GenServer,pipe'],
  ['swift', 'سويفت', 'Swift', '**/*.swift', 'try!,force,URL'],
  ['c', 'سي', 'C', '**/*.{c,h}', 'strcpy,printf,malloc'],
  ['cpp', 'سي بلس بلس', 'C++', '**/*.{cpp,cc,hpp}', 'new,string_view,mutex'],
  ['dart', 'دارت', 'Dart', '**/*.dart', 'dynamic,!,Future'],
  ['lua', 'لوا', 'Lua', '**/*.lua', 'load,rawset,global'],
  ['perl', 'بيرل', 'Perl', '**/*.pl', 'eval,open,taint'],
  ['r', 'آر', 'R', '**/*.R', 'eval,parse,data.frame'],
  ['haskell', 'هاسكل', 'Haskell', '**/*.hs', 'unsafePerformIO,partial,error'],
  ['clojure', 'كلوجر', 'Clojure', '**/*.clj', 'eval,atom,read-string'],
  ['zig', 'زيغ', 'Zig', '**/*.zig', 'undefined,errdefer,allocator'],
  ['bash', 'باش', 'Bash', '**/*.{sh,bash}', 'eval,unquoted,set -e'],
  ['powershell', 'باورشل', 'PowerShell', '**/*.ps1', 'Invoke-Expression,secret,Stop'],
  ['sql', 'إس كيو إل', 'SQL', '**/*.sql', 'dynamic,grant,transaction'],
  ['solidity', 'سوليدتي', 'Solidity', '**/*.sol', 'tx.origin,reentrancy,delegatecall'],
  ['julia', 'جوليا', 'Julia', '**/*.jl', 'eval,global,type'],
  ['groovy', 'غروفي', 'Groovy', '**/*.groovy', 'Eval,def,process'],
  ['objc', 'أوبجكتف سي', 'Objective-C', '**/*.{m,mm}', 'format,retain,performSelector'],
  ['erlang', 'إرلانغ', 'Erlang', '**/*.erl', 'atom,process,binary'],
  ['fsharp', 'إف شارب', 'F#', '**/*.fs', 'null,async,partial'],
  ['nim', 'نيم', 'Nim', '**/*.nim', 'unsafe,nil,string'],
  ['ocaml', 'أوكامل', 'OCaml', '**/*.ml', 'Obj.magic,ref,exception'],
  ['vbnet', 'في بي', 'VB.NET', '**/*.vb', 'On Error,late,sql'],
  ['html', 'إتش تي إم إل', 'HTML', '**/*.{html,htm}', 'script,iframe,target'],
  ['css', 'سي إس إس', 'CSS', '**/*.{css,scss}', 'expression,url,important'],
  ['yaml', 'يامل', 'YAML', '**/*.{yml,yaml}', 'anchor,secret,tag'],
  ['xml', 'إكس إم إل', 'XML', '**/*.xml', 'dtd,entity,xxe'],
  ['graphql', 'غراف كيو إل', 'GraphQL', '**/*.{graphql,gql}', 'depth,auth,n+1'],
  ['docker', 'دوكر', 'Dockerfile', '**/Dockerfile*', 'latest,root,secret']
].map(([id, nameAr, nameEn, glob, keywords]) => ({ id, nameAr, nameEn, globs: [glob], keywords: keywords.split(',') }))

const concerns = [
  ['security', 'security', 'أمن', 'security', 72],
  ['bugs', 'bugs', 'أعطال', 'defects', 64],
  ['performance', 'performance', 'أداء', 'performance', 48],
  ['concurrency', 'concurrency', 'تزامن', 'concurrency', 56],
  ['testing', 'testing', 'اختبار', 'testing', 44],
  ['reliability', 'reliability', 'متانة', 'reliability', 52],
  ['errors', 'errors', 'أخطاء', 'errors', 50],
  ['data', 'data', 'بيانات', 'data', 42]
]

const fixAr = ['أصلح السطر المصاب فقط', 'لا تُعد تنسيق الملف', 'إن تغيّر السلوك فاتركه اقتراحاً']
const fixEn = ['Change only the affected line', 'Do not reformat the file', 'If behavior changes, leave a suggestion']

export function languageAgents() {
  const agents = []
  for (const lang of languages) {
    for (const [id, domain, nameAr, nameEn, priority] of concerns) {
      const specific = hint[lang.id]?.[id]
      const specificEn = hintEn[lang.id]?.[id]
      const checklistAr = specific ?? defaults[id](lang)
      const checklistEn = specificEn ?? defaultsEn[id](lang.nameEn)
      if (specific && specificEn && specific.length !== specificEn.length) {
        throw new Error(`طول القائمتين مختلف: ${lang.id}.${id}`)
      }
      const pattern = languagePattern(lang.id, id, lang.nameEn, lang.nameAr)
      agents.push({
        id: `lang.${lang.id}.${id}`,
        nameAr: `${nameAr} ${lang.nameAr}`,
        nameEn: `${lang.nameEn} ${nameEn}`,
        domain,
        summaryAr: `يفحص ${nameAr} في ملفات ${lang.nameAr} عبر قائمة مرتبطة بأدوات اللغة لا بوصف عام.`,
        summaryEn: `Reviews ${nameEn} in ${lang.nameEn} files using a language-specific checklist.`,
        languages: lang.id === 'docker' ? [] : [lang.id],
        frameworks: lang.id === 'docker' ? ['docker'] : [],
        globs: lang.globs,
        tools: ['list_files', 'read_file', 'search', 'report_finding'],
        keywords: lang.keywords,
        checklistAr,
        checklistEn,
        patterns: pattern ? [pattern] : [],
        fixPrinciplesAr: fixAr,
        fixPrinciplesEn: fixEn,
        priority,
        core: false
      })
    }
  }
  return agents
}
