/** أطر مع ثلاث قوائم فحص لكل إطار: أمن، متانة، أداء. */
import { frameworkPattern } from './framework-patterns.mjs'

const frameworks = [
  ['react', 'رياكت', 'React', 'javascript', '**/*.{jsx,tsx}', 'useEffect,key,state'],
  ['vue', 'فيو', 'Vue', 'javascript', '**/*.{vue,js,ts}', 'v-html,watch,key'],
  ['angular', 'أنغولار', 'Angular', 'typescript', '**/*.{ts,html}', 'bypassSecurity,subscribe,ngIf'],
  ['svelte', 'سفيلت', 'Svelte', 'javascript', '**/*.svelte', '{@html},store,bind'],
  ['nextjs', 'نكست', 'Next.js', 'javascript', '**/*.{js,jsx,ts,tsx}', 'getServerSideProps,route,cookies'],
  ['nuxt', 'نكست فيو', 'Nuxt', 'javascript', '**/*.{vue,ts}', 'useAsyncData,route,nitro'],
  ['express', 'إكسبرس', 'Express', 'javascript', '**/*.{js,ts}', 'req,res,middleware'],
  ['nestjs', 'نست', 'NestJS', 'typescript', '**/*.ts', 'guard,pipe,dto'],
  ['django', 'جانغو', 'Django', 'python', '**/*.py', 'csrf,orm,settings'],
  ['flask', 'فلاسك', 'Flask', 'python', '**/*.py', 'request,session,render'],
  ['fastapi', 'فاست إيه بي آي', 'FastAPI', 'python', '**/*.py', 'Depends,pydantic,async'],
  ['spring', 'سبرينغ', 'Spring', 'java', '**/*.java', 'RequestMapping,Entity,Security'],
  ['rails', 'ريلز', 'Rails', 'ruby', '**/*.rb', 'strong_params,csrf,find'],
  ['laravel', 'لارافيل', 'Laravel', 'php', '**/*.php', 'Eloquent,csrf,request'],
  ['gin', 'جن', 'Gin', 'go', '**/*.go', 'Context,Bind,middleware'],
  ['actix', 'أكتيكس', 'Actix', 'rust', '**/*.rs', 'web::Data,extractor,middleware'],
  ['aspnet', 'إيه إس بي', 'ASP.NET', 'csharp', '**/*.cs', 'Authorize,ModelState,middleware'],
  ['flutter', 'فلتر', 'Flutter', 'dart', '**/*.dart', 'BuildContext,setState,async'],
  ['electron', 'إلكترون', 'Electron', 'javascript', '**/*.{js,ts}', 'ipc,shell,preload'],
  ['tauri', 'تاوري', 'Tauri', 'rust', '**/*.{rs,ts}', 'command,capability,ipc'],
  ['docker', 'دوكر', 'Docker', '', '**/Dockerfile*', 'FROM,USER,COPY'],
  ['kubernetes', 'كوبرنيتس', 'Kubernetes', '', '**/*.{yml,yaml}', 'privileged,hostPath,image'],
  ['terraform', 'تيرافورم', 'Terraform', '', '**/*.tf', 'cidr,public,secret'],
  ['github-actions', 'غيت هاب أكشنز', 'GitHub Actions', '', '**/.github/workflows/*.{yml,yaml}', 'pull_request_target,secret,permissions'],
  ['nginx', 'إنجن إكس', 'nginx', '', '**/nginx.conf', 'alias,proxy,ssl'],
  ['postgres', 'بوستغرس', 'PostgreSQL', 'sql', '**/*.sql', 'grant,index,transaction'],
  ['mysql', 'ماي إس كيو إل', 'MySQL', 'sql', '**/*.sql', 'grant,utf8,transaction'],
  ['mongodb', 'مونغو', 'MongoDB', 'javascript', '**/*.{js,ts}', 'operator,auth,index'],
  ['redis', 'ريديس', 'Redis', 'javascript', '**/*.{js,ts,py,go}', 'KEYS,auth,expire'],
  ['graphql', 'غراف كيو إل', 'GraphQL', 'graphql', '**/*.{graphql,gql,js,ts}', 'depth,resolver,auth'],
  ['grpc', 'جي آر بي سي', 'gRPC', 'protobuf', '**/*.{proto,go,ts}', 'deadline,auth,size'],
  ['kafka', 'كافكا', 'Kafka', 'java', '**/*.{java,go,ts}', 'commit,key,retry'],
  ['aws', 'أمازون', 'AWS', 'hcl', '**/*.{tf,yml,json}', 'iam,s3,0.0.0.0'],
  ['gcp', 'جوجل كلاود', 'Google Cloud', 'hcl', '**/*.{tf,yml}', 'iam,public,sa'],
  ['azure', 'أزور', 'Azure', 'hcl', '**/*.{tf,bicep,json}', 'nsg,public,identity'],
  ['ansible', 'أنسيبل', 'Ansible', '', '**/*.{yml,yaml}', 'become,no_log,command']
]

const concerns = [
  ['security', 'أمن', 'security', 68, (fw) => ({
    ar: [
      `راجع حدود الثقة في ${fw.ar}: من يصل إلى هذا المسار؟`,
      `راجع الأسرار والإعدادات الافتراضية الخطرة في ${fw.en}`,
      `راجع التحقق من الإدخال قبل أن يبلغ المخزن أو القالب`,
      `راجع الصلاحيات الزائدة في الأدوار أو الترويسات`
    ],
    en: [
      `Review the trust boundary in ${fw.en}: who can reach this path?`,
      `Review secrets and dangerous defaults in ${fw.en}`,
      `Review input checks before ${fw.en} stores or renders data`,
      `Review excess privileges in ${fw.en} roles or headers`
    ]
  })],
  ['reliability', 'متانة', 'reliability', 54, (fw) => ({
    ar: [
      `راجع الإلغاء والمهلة في نداءات ${fw.ar}`,
      `راجع إعادة المحاولة: متى تتوقف في ${fw.en}؟`,
      `راجع تنظيف الموارد عند فشل منتصف العملية`,
      `راجع السلوك عند إعادة تشغيل العملية أو تكرار الطلب`
    ],
    en: [
      `Review cancellation and timeouts on ${fw.en} calls`,
      `Review retries: when does ${fw.en} stop?`,
      `Review resource cleanup when ${fw.en} fails midway`,
      `Review behavior when the process restarts or the request is repeated`
    ]
  })],
  ['performance', 'أداء', 'performance', 46, (fw) => ({
    ar: [
      `راجع العمل المتكرر لكل طلب في ${fw.ar}`,
      `راجع الاستعلامات أو التصيير بلا حد في ${fw.en}`,
      `راجع الحمولة المنقولة كاملة بلا حاجة`,
      `راجع قفلاً أو حالة عامة على المسار الساخن`
    ],
    en: [
      `Review work repeated on every ${fw.en} request`,
      `Review unbounded queries or rendering in ${fw.en}`,
      `Review full payloads copied when a slice would do`,
      `Review a lock or global state on the ${fw.en} hot path`
    ]
  })]
]

const fixAr = ['لا تُعد هيكلة الإطار لإصلاح ملاحظة واحدة', 'أبقِ العقد الظاهر للمستخدم', 'إن لزم ترقية إصدار فاذكرها ولا تنفذها صامتاً']
const fixEn = ['Do not restructure the framework for one note', 'Keep the user-visible contract', 'If an upgrade is required, say so and do not apply it silently']

export function frameworkAgents() {
  return frameworks.flatMap(([id, ar, en, , glob, keywords]) =>
    concerns.map(([cid, nameAr, nameEn, priority, items]) => ({
      id: `fw.${id}.${cid}`,
      nameAr: `${nameAr} ${ar}`,
      nameEn: `${en} ${nameEn}`,
      domain: cid,
      summaryAr: `قائمة فحص ${nameAr} خاصة بـ${ar}، تُختار فقط عند ظهور الإطار.`,
      summaryEn: `${nameEn} checklist for ${en}, selected only when the framework is detected.`,
      languages: [],
      frameworks: [id],
      globs: [glob],
      tools: ['list_files', 'read_file', 'search', 'report_finding'],
      keywords: keywords.split(','),
      checklistAr: items({ ar, en }).ar,
      checklistEn: items({ ar, en }).en,
      patterns: [frameworkPattern(id, cid, en, ar)],
      fixPrinciplesAr: fixAr,
      fixPrinciplesEn: fixEn,
      priority,
      core: false
    }))
  )
}
