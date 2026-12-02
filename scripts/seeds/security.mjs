/** مواضيع أمن محددة. كل موضوع قائمة فحص مستقلة. */
import { topicPattern, topicPatternIds } from './topic-patterns.mjs'

const topics = [
  ['xss', 'حقن السكربت', 'Cross-site scripting', 'إسناد HTML خام، روابط javascript، قوالب بلا تهريب، ترويسة النوع'],
  ['csrf', 'تزوير الطلب', 'Cross-site request forgery', 'طلبات تغيير بلا رمز، اعتماد الكعكة وحدها، غياب SameSite، أفعال GET التي تعدّل'],
  ['ssrf', 'تزوير طلب الخادم', 'Server-side request forgery', 'جلب عنوان من المستخدم، حظر الشبكة الداخلية، إعادة التوجيه المفتوحة، بروتوكولات غير http'],
  ['sqli', 'حقن SQL', 'SQL injection', 'دمج نص في الاستعلام، إجراءات ديناميكية، رسائل خطأ تكشف الجملة، صلاحيات حساب القاعدة'],
  ['nosqli', 'حقن نو سكو إل', 'NoSQL injection', 'معاملات في الاستعلام، حيث بلا نوع، $where، دمج كائنات الطلب'],
  ['command-injection', 'حقن الأوامر', 'Command injection', 'صدفة مع إدخال، فصل غير موثوق، وسائط بلا تهريب، مسار قابل من PATH'],
  ['path-traversal', 'اجتياز المسار', 'Path traversal', '.. في المسار، فك ترميز مزدوج، رابط رمزي، جذر غير مثبّت'],
  ['xxe', 'كيان XML خارجي', 'XML external entity', 'محلل يسمح بالكيانات، DTD خارجي، SOAP قديم، ملفات مرفوعة XML'],
  ['ssti', 'حقن القالب', 'Template injection', 'قالب من إدخال، بيئة القالب الغنية، دوال خطرة متاحة، عزل غائب'],
  ['open-redirect', 'إعادة توجيه مفتوحة', 'Open redirect', 'معامل next، تحقق بالمقدمة فقط، شرطة مائلة مزدوجة، مجال فرعي غير مثبّت'],
  ['idor', 'مرجع كائن مباشر', 'Insecure direct object reference', 'معرّف في الرابط بلا مالك، تخمين متسلسل، غياب فحص الملكية، تحديث بمعرّف الغير'],
  ['authn', 'فشل المصادقة', 'Authentication failure', 'كلمات سر بلا حد، رسائل تكشف المستخدم، جلسة لا تُبطل، إعادة تعيين قابلة للتخمين'],
  ['session', 'تثبيت الجلسة', 'Session fixation', 'معرّف قبل الدخول لا يتغير، الكعكة بلا HttpOnly، مدة مفرطة، نقل المعرّف في الرابط'],
  ['jwt', 'رموز JWT', 'JSON Web Tokens', 'خوارزمية none، مفتاح عام يُستخدم كسر، انتهاء غائب، السر في المستودع'],
  ['oauth', 'أووث', 'OAuth', 'redirect_uri فضفاض، state غائب، رمز في السجل، نطاقات أوسع من الحاجة'],
  ['cors', 'مشاركة الأصل', 'CORS', 'أصل نجمي مع بيانات اعتماد، عكس الأصل بلا قائمة، ترويسات مكشوفة، طلب مسبق مهمل'],
  ['csp', 'سياسة المحتوى', 'Content Security Policy', 'unsafe-inline، unsafe-eval، غياب السياسة، تقارير لا تُراجع'],
  ['clickjacking', 'اختطاف النقرة', 'Clickjacking', 'غياب frame-ancestors، X-Frame-Options قديم فقط، صفحات حساسة قابلة للتضمين'],
  ['cookie', 'أعلام الكعكة', 'Cookie flags', 'Secure غائب، SameSite=None بلا ضرورة، نطاق أوسع من اللازم، مدة بلا دوران'],
  ['password-storage', 'تخزين كلمات السر', 'Password storage', 'تجزئة سريعة بلا ملح، MD5 أو SHA1، ملح ثابت، مقارنة غير ثابتة الزمن'],
  ['random', 'عشوائية ضعيفة', 'Insecure randomness', 'Math.random للأمان، بذرة ثابتة، رمز قصير، معرف جلسة قابل للتخمين'],
  ['tls', 'النقل الآمن', 'TLS verification', 'تعطيل التحقق، بروتوكول قديم، اسم مضيف غير مفحوص، شهادة تُقبل دائماً'],
  ['secrets', 'أسرار مكشوفة', 'Exposed secrets', 'مفاتيح في المصدر، سجلات، لقطات، ملفات مثال تُنسخ للإنتاج'],
  ['log-injection', 'حقن السجل', 'Log injection', 'إدخال في السطر، محارف تحكم، تزوير حدث، سر في الرسالة'],
  ['header-injection', 'حقن الترويسة', 'Header injection', 'سطر جديد في الترويسة، اسم من إدخال، قيمة بلا ترميز، Host موثوق خطأ'],
  ['prototype-pollution', 'تلويث النمط', 'Prototype pollution', 'دمج عميق مع مفاتيح، __proto__، constructor، نسخ بلا قائمة سماح'],
  ['redos', 'تعبير كارثي', 'ReDoS', 'تعبير متداخل على إدخال، غياب حد الطول، بدائل متشابهة، تنفيذ على المسار الساخن'],
  ['zip-slip', 'انزلاق الأرشيف', 'Zip slip', 'مسار داخل الأرشيف، .. بعد الفك، رابط، الكتابة خارج المجلد'],
  ['deserialization', 'إلغاء التسلسل', 'Deserialization', 'pickle، Java native، YAML غير الآمن، نوع يحدده المهاجم'],
  ['mass-assignment', 'إسناد جماعي', 'Mass assignment', 'ربط الجسم كله بالنموذج، حقول دور، حقول سعر، قائمة سماح غائبة'],
  ['rate-limit', 'حد المعدل', 'Rate limiting', 'تسجيل الدخول بلا حد، واجهة مكلفة، مفتاح الحد قابل للتزوير، التوزيع غير محسوب'],
  ['privilege', 'تصعيد الصلاحية', 'Privilege escalation', 'فحص دور في الواجهة فقط، فعل إداري بلا إعادة تحقق، وراثة صلاحية، معرّف دور من العميل'],
  ['supply-chain', 'سلسلة التوريد', 'Supply chain', 'سكربت تثبيت، حزمة بلا قفل، مشرف جديد، تنزيل أثناء البناء'],
  ['dependency-confusion', 'التباس التبعية', 'Dependency confusion', 'اسم داخلي على سجل عام، نطاق غير مثبت، توكن نشر واسع'],
  ['container-root', 'جذر الحاوية', 'Container root', 'USER غائب، صلاحيات زائدة، أداة بناء في الصورة النهائية، سر في الطبقة'],
  ['privileged-container', 'حاوية مميزة', 'Privileged container', 'privileged: true، capabilities واسعة، hostPID، تركيب دوكر سوكيت'],
  ['host-network', 'شبكة المضيف', 'Host network', 'hostNetwork، منافذ بلا حاجة، عزل شبكي غائب، سياسة بلا حد'],
  ['image-pin', 'تثبيت الصورة', 'Image pinning', 'وسم latest، غياب تجزئة، أساس غير موثوق، تحديث صامت'],
  ['cloud-metadata', 'بيانات التعريف السحابية', 'Cloud metadata', 'وصول للتطبيق إلى 169.254.169.254، دور واسع، وكيل مفتوح، عنوان من المستخدم'],
  ['iam-wildcard', 'صلاحية نجمية', 'Wildcard IAM', 'Action نجمة، Resource نجمة، سياسة مرفقة بالخطأ، مفتاح طويل العمر'],
  ['public-bucket', 'دلو عام', 'Public bucket', 'قائمة عامة، ACL موروث، سياسة Principal نجمة، كائنات حساسة'],
  ['open-sg', 'مجموعة أمن مفتوحة', 'Open security group', '0.0.0.0/0 على الإدارة، منفذ قاعدة بيانات، IPv6 المكافئ، وصف مضلل'],
  ['webhook', 'توقيع الويب هوك', 'Webhook signature', 'غياب التوقيع، مقارنة غير ثابتة، إعادة تشغيل، سر مشترك في المستودع'],
  ['timing', 'هجوم الزمن', 'Timing attack', 'مقارنة سر بـ ==، إرجاع مبكر، فرع يكشف الطول، سر قصير'],
  ['graphql-depth', 'عمق غراف', 'GraphQL depth', 'عمق بلا حد، تعقيد بلا كلفة، استعلام متداخل، مهلة غائبة'],
  ['graphql-introspection', 'استكشاف المخطط', 'GraphQL introspection', 'الاستكشاف في الإنتاج، حقول حساسة ظاهرة، اقتراحات أخطاء، بلا تحقق هوية'],
  ['websocket-origin', 'أصل المقبس', 'WebSocket origin', 'غياب فحص Origin، رمز في الرابط، إعادة اتصال بلا تدوير، رسائل بلا مخطط'],
  ['postmessage', 'رسائل النافذة', 'postMessage', 'هدف نجمي، غياب فحص الأصل، بيانات حساسة، مستمع بلا إزالة'],
  ['localstorage-token', 'رمز في التخزين المحلي', 'Token in localStorage', 'رمز وصول في localStorage، غياب تدوير، سكربت طرف ثالث، بقاء بعد الخروج'],
  ['file-upload', 'رفع الملفات', 'File upload', 'امتداد فقط، نوع يعلنه العميل، حجم بلا حد، تنفيذ من مجلد الرفع'],
  ['cache-poisoning', 'تسميم الذاكرة', 'Cache poisoning', 'مفتاح ذاكرة يضم ترويسة غير مثبتة، Vary ناقص، محتوى لمستخدم في ذاكرة عامة'],
  ['host-header', 'ترويسة المضيف', 'Host header', 'توليد روابط من Host، إعادة تعيين كلمة السر، ذاكرة بمفتاح المضيف، قائمة مضيفين فارغة'],
  ['email-injection', 'حقن البريد', 'Email header injection', 'سطر جديد في الموضوع، مستلم من إدخال، قالب HTML بلا تهريب، مرفقات من مسار'],
  ['payment', 'الثقة بالعميل في الدفع', 'Client-trusted payment', 'السعر من المتصفح، حالة الدفع من العميل، غياب مطابقة الإشعار، تكرار بلا مفتاح'],
  ['idempotency', 'غياب المفتاح التكراري', 'Missing idempotency', 'إنشاء مكرر عند إعادة المحاولة، خصم مزدوج، مفتاح غير مخزن، نافذة قصيرة'],
  ['replay', 'إعادة التشغيل', 'Replay', 'طلب موقّع بلا وقت، nonce غائب، نافذة واسعة، رمز يُعاد استخدامه'],
  ['backup-exposure', 'نسخ مكشوفة', 'Exposed backups', 'ملفات .bak، تفريغ قاعدة في الويب، أرشيف قديم، صلاحيات القراءة للجميع'],
  ['debug-endpoint', 'مسار تصحيح', 'Debug endpoint', 'لوحة في الإنتاج، تتبع أخطاء مفصل، مسار /debug، علم يبقى مفعلاً'],
  ['directory-listing', 'سرد المجلد', 'Directory listing', 'فهرسة مفتوحة، مجلد رفع، نسخ احتياطي ظاهر، رسالة تكشف الجذر'],
  ['ldap-injection', 'حقن LDAP', 'LDAP injection', 'مرشح مبني بالنص، محارف خاصة، حساب بحث واسع، مهلة غائبة'],
  ['xpath-injection', 'حقن XPath', 'XPath injection', 'تعبير من إدخال، عقد حساسة، تهريب غائب، خطأ يكشف الشجرة'],
  ['cron-injection', 'حقن الجدولة', 'Cron injection', 'سطر من المستخدم، صدفة، مستخدم التشغيل، مسار نسبي'],
  ['ansi-injection', 'حقن محارف التحكم', 'ANSI injection', 'سجل طرفية من إدخال، عنوان نافذة، إخفاء نص، واجهة إدارة'],
  ['prompt-injection', 'حقن التعليمات', 'Prompt injection', 'نص مستخدم داخل تعليمات، أداة بلا صلاحية، سر في السياق، ثقة بمخرج النموذج'],
  ['symlink', 'هجوم الرابط', 'Symlink attack', 'اتباع رابط في فك الضغط، سباق بين الفحص والفتح، ملف يملكه غيره، جذر غير مثبت'],
  ['toctou', 'سباق الفحص والاستخدام', 'TOCTOU', 'فحص الصلاحية ثم الفتح، ملف يتبدل، قفل غائب، مسار يُعاد حله'],
  ['integer-overflow', 'فيض العدد', 'Integer overflow', 'طول من الشبكة، جمع أحجام، تحويل إشارة، مؤشر بعد حساب'],
  ['format-string', 'سلسلة التنسيق', 'Format string', 'printf بإدخال، تسجيل بتنسيق المستخدم، وسيط ناقص، لغة تسمح بالتنسيق'],
  ['memory-safety', 'سلامة الذاكرة', 'Memory safety', 'نسخ بلا طول، استخدام بعد التحرير، مؤشر حر، حجم يحدده المهاجم'],
  ['use-after-free', 'استخدام بعد التحرير', 'Use after free', 'رد نداء بعد الإزالة، مؤشر مخزن، تحرير مزدوج، عمر غير واضح'],
  ['race-window', 'نافذة سباق', 'Race window', 'فحص ثم فعل، عداد بلا ذرة، ملف قفل ضعيف، حالة طلبين'],
  ['svg-script', 'سكربت داخل صورة', 'Scriptable SVG', 'SVG مرفوع يُعرض مباشرة، foreignObject، حدث، نوع المحتوى'],
  ['markdown-xss', 'حقن عبر ماركداون', 'Markdown XSS', 'HTML داخل الماركداون، رابط javascript، صورة بحمولة، عارض غير مقيّد'],
  ['subdomain-takeover', 'استيلاء على نطاق فرعي', 'Subdomain takeover', 'CNAME يتيم، خدمة غير مطالَب بها، سجل قديم، مراقبة غائبة'],
  ['ci-secret', 'سر في التكامل', 'CI secret leak', 'طباعة البيئة، سحب طلب من فرع خارجي، صلاحية الكتابة، قناع ناقص'],
  ['license-risk', 'مخاطر الترخيص', 'License risk', 'ترخيص غير معروف، نسخ بلا إسناد، عدوى GPL غير مقصودة، ملف ترخيص غائب'],
  ['insecure-redirect-chain', 'سلسلة تحويل', 'Redirect chain', 'قفزات بلا قائمة، بروتوكول يهبط، معامل يتراكم، حلقة'],
  ['sms-pumping', 'ضخ الرسائل', 'SMS pumping', 'إرسال بلا حد، رقم غير متحقق، كلفة غير مراقبة، إعادة بلا تهدئة'],
  ['cache-key', 'مفتاح ذاكرة خاطئ', 'Cache key confusion', 'مفتاح بلا هوية المستخدم، ترويسة غير مثبتة، محتوى خاص في عام'],
  ['ssrf-dns', 'إعادة ربط DNS', 'DNS rebinding', 'تحقق ثم اتصال، عنوان يتبدل، حظر بالاسم فقط، مهلة قصيرة غير كافية'],
  ['xml-bomb', 'قنبلة XML', 'XML bomb', 'كيانات متوسعة، حد حجم غائب، عمق، محلل افتراضي'],
  ['upload-type', 'نوع الملف المرفوع', 'Upload content type', 'الثقة بترويسة العميل، تعدد الامتداد، محتوى نشط، فحص سحري غائب'],
  ['admin-path', 'مسار إدارة مكشوف', 'Exposed admin path', 'مسار ثابت، بلا شبكة منفصلة، حساب افتراضي، تتبع غائب'],
  ['error-detail', 'تفاصيل الخطأ', 'Verbose errors', 'مكدس للمستخدم، استعلام في الرد، مسار داخلي، وضع التصحيح'],
  ['mixed-content', 'محتوى مختلط', 'Mixed content', 'صفحة https تحمّل http، نموذج غير آمن، ترقية ناقصة، سياسة غائبة'],
  ['dependency-typosquat', 'اسم حزمة مضلل', 'Typosquat dependency', 'اسم قريب من مشهور، مشرف مجهول، تنزيل مفاجئ، فحص غائب'],
  ['secret-in-log', 'سر في السجل', 'Secret in logs', 'رمز في الاستعلام المسجّل، جسم الطلب كاملاً، ترويسة Authorization، تتبع طويل'],
  ['weak-compare', 'مقارنة سر ضعيفة', 'Non-constant secret compare', 'فرق مبكر، طول مكشوف، فرع على البايت الأول، سر قصير']
]

const fixAr = ['لا تُضعف الضابط لإخفاء التنبيه', 'أبقِ الإصلاح في نقطة الثقة', 'إن لزم تغيير عقد فاعرضه ولا تطبّقه صامتاً']
const fixEn = ['Do not weaken a control to hide a warning', 'Keep the fix at the trust boundary', 'If the contract must change, show it and do not apply it silently']

export function securityAgents() {
  const known = new Set(topicPatternIds)
  for (const [id] of topics) {
    if (!known.has(id)) throw new Error(`موضوع بلا فاحص: ${id}`)
  }
  return topics.map(([id, ar, en, line]) => {
    const parts = line.split('، ').map((item) => item.trim()).filter(Boolean)
    const checklistAr = parts.length >= 3 ? parts : [line, `راجع حدود الثقة في ${ar}`, `راجع ماذا يحدث عند الإدخال الخبيث`, `راجع الاختبار الذي يثبت الضابط`]
    return {
      id: `sec.topic.${id}`,
      nameAr: ar,
      nameEn: en,
      domain: 'security',
      summaryAr: `مهارة ${ar}: تُختار ضمن سقف الوكلاء ولا تعمل وحدها كضمان. ${line}.`,
      summaryEn: `${en} skill. It is selected within the agent cap and is not a guarantee by itself.`,
      languages: [],
      frameworks: [],
      // XSS يقع أيضاً في القوالب (|safe، <%-، {{{ }}}) لا في الكود وحده.
      globs: id === 'xss'
        ? ['**/*.{js,jsx,ts,tsx,py,go,rs,java,php,rb,cs,sol,yml,yaml,tf,html,htm,jinja,jinja2,j2,ejs,hbs,handlebars,mustache,njk,vue}']
        : ['**/*.{js,jsx,ts,tsx,py,go,rs,java,php,rb,cs,sol,yml,yaml,tf}'],
      tools: ['list_files', 'read_file', 'search', 'report_finding'],
      keywords: id.split('-'),
      checklistAr,
      checklistEn: [
        `Look for ${en} where untrusted data crosses a trust boundary`,
        `Report a file and line for ${en} only after reading them`,
        `Name the missing ${en} control instead of a vague warning`,
        `If a fix for ${en} would change behavior, leave it as a suggestion`
      ],
      patterns: [topicPattern(id, en, ar)],
      fixPrinciplesAr: fixAr,
      fixPrinciplesEn: fixEn,
      priority: 34,
      core: false
    }
  })
}
