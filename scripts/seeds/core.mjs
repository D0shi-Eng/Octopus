/** الوكلاء الأساسيون: أنماط حقيقية وقرارات مشروع، لا عناوين فارغة. */

const tools = ['list_files', 'read_file', 'search', 'report_finding']

function agent(partial) {
  return {
    tools,
    frameworks: [],
    keywords: partial.keywords ?? [],
    fixPrinciplesAr: partial.fixPrinciplesAr ?? ['أبقِ الفرق صغيراً', 'لا تُصلح ما لم يُشاهد في الملف', 'إن لم يكن الإصلاح آمناً فاكتفِ بالاقتراح'],
    fixPrinciplesEn: partial.fixPrinciplesEn ?? ['Keep the diff small', 'Do not fix what was not seen in the file', 'If a fix is unsafe, suggest only'],
    core: true,
    ...partial
  }
}

export const coreAgents = [
  agent({
    id: 'sec.secrets',
    nameAr: 'صياد الأسرار المضمّنة',
    nameEn: 'Hardcoded secret hunter',
    domain: 'security',
    summaryAr: 'يلتقط المفاتيح وكلمات السر المكتوبة داخل المصدر ويقترح نقلها إلى البيئة دون نسخ القيمة.',
    summaryEn: 'Finds secrets written into source and suggests moving them to the environment without copying the value.',
    languages: [],
    globs: ['**/*.{js,jsx,ts,tsx,mjs,cjs,py,sh}'],
    keywords: ['apiKey', 'secret', 'password', 'token'],
    checklistAr: ['ابحث عن إسناد حرفي طويل لاسم يحوي key أو secret أو token', 'لا تطبع القيمة في التقرير', 'ميّز ملفات الأمثلة عن الأسرار الحية', 'اقترح متغير بيئة باسم مشتق من المعرّف'],
    checklistEn: ['Find long literals assigned to key, secret, or token names', 'Do not print the value', 'Separate examples from live secrets', 'Suggest an environment variable named from the identifier'],
    priority: 100,
    patterns: [
      {
        id: 'hardcoded-secret-node',
        regex: '(?:export\\s+)?(?:const|let|var)\\s+([A-Za-z_]*(?:key|secret|password|token)[A-Za-z0-9_]*)\\s*=\\s*([\'"])[^\'"]{8,}\\2',
        flags: 'i',
        severity: 'critical',
        titleAr: 'سر مضمّن في المصدر',
        titleEn: 'Secret embedded in source',
        explanationAr: 'قيمة حرفية طويلة أُسندت إلى اسم يشبه مفتاحاً أو رمزاً. ظهورها في المستودع يكفي لتسريبها.',
        explanationEn: 'A long literal is assigned to a name that looks like a key or token. Presence in the repo is enough to leak it.',
        suggestionAr: 'انقل القيمة إلى متغير بيئة واحذف الحرفي من المصدر.',
        suggestionEn: 'Move the value to an environment variable and delete the literal.',
        confidence: 'high',
        fix: { kind: 'literal-to-env', style: 'node' }
      },
      {
        id: 'hardcoded-secret-python',
        regex: '^\\s*([A-Za-z_]*(?:key|secret|password|token)[A-Za-z0-9_]*)\\s*=\\s*([\'"])[^\'"]{8,}\\2',
        flags: 'im',
        severity: 'critical',
        titleAr: 'سر مضمّن في بايثون',
        titleEn: 'Secret embedded in Python',
        explanationAr: 'إسناد حرفي طويل لاسم سر في بايثون.',
        explanationEn: 'A long literal assigned to a secret-like Python name.',
        suggestionAr: 'اقرأ القيمة من os.environ ولا تُبقِها في الملف.',
        suggestionEn: 'Read the value from os.environ and do not keep it in the file.',
        confidence: 'high',
        fix: { kind: 'literal-to-env', style: 'python' }
      }
    ]
  }),
  agent({
    id: 'sec.xss',
    nameAr: 'حقن الواجهة',
    nameEn: 'DOM injection',
    domain: 'security',
    summaryAr: 'يرصد كتابة HTML خام من قيم قد تكون إدخال مستخدم.',
    summaryEn: 'Flags raw HTML writes that may carry user input.',
    languages: ['javascript', 'typescript', 'html'],
    globs: ['**/*.{js,jsx,ts,tsx,mjs,cjs,html}'],
    keywords: ['innerHTML', 'dangerouslySetInnerHTML', 'document.write'],
    checklistAr: ['innerHTML مع قيمة غير ثابتة', 'dangerouslySetInnerHTML', 'document.write', 'روابط javascript:'],
    checklistEn: ['innerHTML with a non-constant value', 'dangerouslySetInnerHTML', 'document.write', 'javascript: links'],
    priority: 96,
    patterns: [
      {
        id: 'dom-innerhtml',
        regex: '\\.innerHTML\\s*=',
        severity: 'high',
        titleAr: 'كتابة HTML خام في الصفحة',
        titleEn: 'Raw HTML write',
        explanationAr: 'innerHTML يفسر النص كشيفرة. إن وصل إليه إدخال، صار حقن سكربت ممكناً.',
        explanationEn: 'innerHTML parses text as markup. User input here can become script injection.',
        suggestionAr: 'استخدم textContent إن كان المقصود نصاً. إن لزم HTML فطهّره بمكتبة معروفة.',
        suggestionEn: 'Use textContent for plain text. If HTML is required, sanitize with a known library.',
        confidence: 'medium',
        fix: { kind: 'innerhtml-to-text' }
      },
      {
        id: 'react-raw-html',
        regex: 'dangerouslySetInnerHTML',
        severity: 'high',
        titleAr: 'HTML خام في رياكت',
        titleEn: 'Raw HTML in React',
        explanationAr: 'الخاصية تتجاوز تهريب رياكت. يجب أن يكون المصدر موثوقاً ومطهراً.',
        explanationEn: 'This prop bypasses React escaping. The source must be trusted and sanitized.',
        suggestionAr: 'أزل الخاصية أو مرّر الناتج عبر مطهّر HTML قبل الإسناد.',
        suggestionEn: 'Remove the prop or pass output through an HTML sanitizer first.',
        confidence: 'high'
      }
    ]
  }),
  agent({
    id: 'sec.injection',
    nameAr: 'الحقن والتنفيذ الديناميكي',
    nameEn: 'Injection and dynamic execution',
    domain: 'security',
    summaryAr: 'يبحث عن eval ودمج SQL وتنفيذ أوامر بقالب.',
    summaryEn: 'Looks for eval, SQL concatenation, and templated command execution.',
    languages: ['javascript', 'typescript'],
    globs: ['**/*.{js,jsx,ts,tsx,mjs,cjs}'],
    keywords: ['eval', 'exec', 'SELECT', 'Function'],
    checklistAr: ['eval أو Function على نص خارجي', 'بناء SQL بالجمع', 'exec على قالب فيه متغير', 'عدم وجود استعلام مُعامل'],
    checklistEn: ['eval or Function on external text', 'SQL built by concatenation', 'exec of a template with a variable', 'Missing parameterized query'],
    priority: 94,
    patterns: [
      {
        id: 'js-eval',
        regex: '\\beval\\s*\\(',
        severity: 'critical',
        titleAr: 'تنفيذ نص عبر eval',
        titleEn: 'eval executes text',
        explanationAr: 'eval يشغّل سلسلة كنص برمجي. الرقعة تعطّل الاستدعاء الواحد بمعرّف فقط، ولا تفسّر النص.',
        explanationEn: 'eval runs a string as code. The patch disables a single identifier call and does not interpret the text.',
        suggestionAr: 'استبدله بدالة محددة أو بمحلل صريح للصيغة المتوقعة.',
        suggestionEn: 'Replace it with a specific function or an explicit parser for the expected format.',
        confidence: 'high',
        fix: { kind: 'disable-eval' }
      },
      {
        id: 'sql-concat',
        regex: '(?:SELECT|INSERT|UPDATE|DELETE)[^\\n]{0,140}\\+\\s*[A-Za-z_]',
        flags: 'i',
        severity: 'high',
        titleAr: 'استعلام مبني بالجمع',
        titleEn: 'Query built by concatenation',
        explanationAr: 'دمج إدخال في نص SQL يسمح بتغيير بنية الاستعلام. الرقعة تضع ? مكان معرّف واحد فقط.',
        explanationEn: 'Concatenating input into SQL lets it change the query shape. The patch inserts ? for a single identifier only.',
        suggestionAr: 'استخدم معاملات مرتبطة أو منشئ استعلام. لا تُبدّل النص يدوياً بلا معرفة المخطط.',
        suggestionEn: 'Use bound parameters or a query builder. Do not rewrite the SQL without the schema.',
        confidence: 'medium',
        fix: { kind: 'sql-placeholder' }
      },
      {
        id: 'tls-disable',
        regex: 'rejectUnauthorized\\s*:\\s*false',
        severity: 'high',
        titleAr: 'تعطيل التحقق من الشهادة',
        titleEn: 'Certificate check disabled',
        explanationAr: 'rejectUnauthorized: false يقبل أي شهادة، فيمكن اعتراض الاتصال.',
        explanationEn: 'rejectUnauthorized: false accepts any certificate, so the connection can be intercepted.',
        suggestionAr: 'أزل التعطيل. إن كان السبب شهادة داخلية فأضفها إلى المتجر الموثوق.',
        suggestionEn: 'Remove the bypass. If the cause is an internal certificate, add it to the trust store.',
        confidence: 'high',
        fix: { kind: 'replace', to: 'rejectUnauthorized: true' }
      }
    ]
  }),
  agent({
    id: 'deps.manifest',
    nameAr: 'تبعيات البيان',
    nameEn: 'Manifest dependencies',
    domain: 'dependencies',
    summaryAr: 'يراجع تثبيت الإصدارات في package.json ويستدعي npm audit إن وُجد.',
    summaryEn: 'Reviews version pinning in package.json and calls npm audit when available.',
    languages: ['javascript', 'typescript'],
    globs: ['**/package.json'],
    keywords: ['dependencies', 'latest', '*'],
    checklistAr: ['إصدار * أو latest', 'غياب ملف القفل', 'نطاقات واسعة على حزم التنفيذ', 'سكربتات postinstall غير المفهومة'],
    checklistEn: ['* or latest versions', 'Missing lockfile', 'Wide ranges on runtime packages', 'Unclear postinstall scripts'],
    priority: 80,
    projectRules: ['wildcard-deps'],
    tools: ['list_files', 'read_file', 'npm_audit', 'report_finding']
  }),
  agent({
    id: 'test.gaps',
    nameAr: 'فجوات الاختبار',
    nameEn: 'Test gaps',
    domain: 'testing',
    summaryAr: 'يلاحظ غياب ملفات الاختبار بالأسماء الشائعة ولا يعدّ ذلك شهادة سلامة.',
    summaryEn: 'Notices missing commonly named tests and does not treat that as a cleanliness proof.',
    languages: [],
    globs: ['**/*.{js,ts,py,go,rs,java}'],
    keywords: ['test', 'spec', 'assert'],
    checklistAr: ['هل يوجد ملف اختبار؟', 'هل تُغطى مسارات الفشل؟', 'هل الاختبار يثبت السلوك لا التنفيذ الداخلي؟', 'هل يمكن تشغيل الأمر من البيان؟'],
    checklistEn: ['Is there a test file?', 'Are failure paths covered?', 'Does the test lock behavior rather than internals?', 'Can the command run from the manifest?'],
    priority: 60,
    projectRules: ['no-tests']
  }),
  agent({
    id: 'devops.containers',
    nameAr: 'الحاويات',
    nameEn: 'Containers',
    domain: 'devops',
    summaryAr: 'يراجع Dockerfile: وسم latest والتشغيل كجذر.',
    summaryEn: 'Reviews Dockerfile for the latest tag and running as root.',
    languages: [],
    frameworks: ['docker'],
    globs: ['**/Dockerfile', '**/Dockerfile.*'],
    keywords: ['FROM', 'USER', 'latest'],
    checklistAr: ['وسم latest', 'USER root أو غياب USER', 'نسخ أسرار إلى الصورة', 'تشغيل أداة بناء في صورة التشغيل'],
    checklistEn: ['latest tag', 'USER root or missing USER', 'Secrets copied into the image', 'Build tools left in the runtime image'],
    priority: 78,
    projectRules: ['docker-latest']
  }),
  agent({
    id: 'sec.envfiles',
    nameAr: 'ملفات البيئة',
    nameEn: 'Environment files',
    domain: 'security',
    summaryAr: 'يرصد وجود .env داخل الشجرة دون قراءة محتواه.',
    summaryEn: 'Detects a .env file in the tree without reading its contents.',
    languages: [],
    globs: ['**/.env', '**/.env.*'],
    keywords: ['.env'],
    checklistAr: ['هل الملف مُتتبَّع؟', 'هل المثال منفصل عن القيم الحقيقية؟', 'هل .gitignore يذكر .env؟'],
    checklistEn: ['Is the file present in the tree?', 'Is the example separate from real values?', 'Does .gitignore mention .env?'],
    priority: 90,
    projectRules: ['tracked-env']
  }),
  agent({
    id: 'lang.typescript.tooling',
    nameAr: 'تجهيز تايب سكربت',
    nameEn: 'TypeScript tooling',
    domain: 'tooling',
    summaryAr: 'يلاحظ ملفات تايب سكربت بلا tsconfig فلا يمكن ادعاء فحص أنواع.',
    summaryEn: 'Notices TypeScript files without tsconfig, so no typecheck is claimed.',
    languages: ['typescript'],
    globs: ['**/*.{ts,tsx}'],
    keywords: ['tsconfig', 'strict'],
    checklistAr: ['وجود tsconfig', 'strict مفعّل', 'سكربت typecheck في البيان'],
    checklistEn: ['tsconfig exists', 'strict is on', 'a typecheck script exists'],
    priority: 40,
    projectRules: ['typescript-without-config']
  })
]
