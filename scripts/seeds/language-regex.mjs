/**
 * أنماط كل اهتمام مكتوبة لكل عائلة لغات على حدة.
 * لغة بلا نمط مناسب تبقى وكيل قائمة فحص للنموذج فقط، بدل نمط عام لا ينطبق عليها.
 */

export const FAMILY = {
  javascript: 'js', typescript: 'js', python: 'py', go: 'go',
  java: 'jvm', kotlin: 'jvm', scala: 'jvm', groovy: 'jvm',
  csharp: 'cs', fsharp: 'cs', vbnet: 'cs',
  ruby: 'rb', php: 'php', rust: 'rs', c: 'c', cpp: 'c', objc: 'c',
  bash: 'sh', powershell: 'ps'
}

const SELECT_ALL = String.raw`\bSELECT\s+\*\s+FROM\b`
const EMPTY_CATCH = String.raw`catch\s*(?:\([^)]*\))?\s*\{\s*\}`

export const REGEX = {
  security: {
    js: String.raw`\beval\s*\(|\bnew\s+Function\s*\(|\.(?:inner|outer)HTML\s*=|dangerouslySetInnerHTML|child_process\.exec(?:Sync)?\s*\(`,
    py: String.raw`\b(?:eval|exec)\s*\(|pickle\.loads?\s*\(|\byaml\.load\s*\((?![^)]*SafeLoader)|shell\s*=\s*True|os\.system\s*\(`,
    go: String.raw`exec\.Command(?:Context)?\s*\((?:\s*\w+\s*,)?\s*"(?:sh|bash|cmd(?:\.exe)?)"|template\.HTML\s*\(`,
    jvm: String.raw`Runtime\.getRuntime\(\)\.exec\s*\(|new\s+ObjectInputStream\s*\(`,
    cs: String.raw`\bBinaryFormatter\b|Process\.Start\s*\(`,
    rb: String.raw`\beval\s*\(|Marshal\.load\s*\(|YAML\.load\s*\(`,
    php: String.raw`\beval\s*\(|\bunserialize\s*\(|\b(?:shell_exec|system|passthru)\s*\(`,
    rs: String.raw`\bunsafe\s*\{`,
    c: String.raw`\b(?:gets|strcpy|strcat|sprintf|system)\s*\(`,
    sh: String.raw`^\s*eval\s`,
    ps: String.raw`\bInvoke-Expression\b|(?:^|[|;]\s*)iex\s`
  },
  bugs: {
    js: String.raw`\bparseInt\s*\([^,()]*\)`,
    py: String.raw`^\s*except\s*:|def\s+\w+\([^)]*=\s*(?:\[\]|\{\}|set\(\))`,
    jvm: String.raw`[=!]=\s*"[^"]*"|"[^"]*"\s*[=!]=`,
    c: String.raw`\bif\s*\(\s*\w+\s*=\s*[^=]`
  },
  performance: {
    js: String.raw`JSON\.parse\s*\(\s*JSON\.stringify\s*\(|${SELECT_ALL}`,
    py: String.raw`${SELECT_ALL}|\.objects\.all\(\)`,
    go: SELECT_ALL, jvm: SELECT_ALL, cs: SELECT_ALL, rb: SELECT_ALL, php: SELECT_ALL
  },
  concurrency: {
    js: String.raw`\bsetInterval\s*\(`,
    py: String.raw`threading\.Thread\s*\(`,
    go: String.raw`\bgo\s+func\s*\(`,
    rs: String.raw`tokio::spawn|thread::spawn`,
    jvm: String.raw`new\s+Thread\s*\(`,
    cs: String.raw`new\s+Thread\s*\(|Task\.Run\s*\(`
  },
  testing: {
    js: String.raw`\b(?:it|test|describe)\.(?:skip|only)\s*\(|\bx(?:it|describe)\s*\(`,
    py: String.raw`@pytest\.mark\.skip|@unittest\.skip`,
    go: String.raw`\bt\.Skip(?:f|Now)?\s*\(`,
    jvm: String.raw`@(?:Disabled|Ignore)\b`,
    cs: String.raw`\[Ignore\b|Skip\s*=\s*"`,
    php: String.raw`markTestSkipped\s*\(`,
    rs: String.raw`#\[ignore\]`
  },
  reliability: {
    js: String.raw`rejectUnauthorized\s*:\s*false|\btimeout\s*:\s*0\b`,
    py: String.raw`verify\s*=\s*False|timeout\s*=\s*None`,
    go: String.raw`InsecureSkipVerify\s*:\s*true`,
    jvm: String.raw`ALLOW_ALL_HOSTNAME_VERIFIER|TrustAllCerts`,
    cs: String.raw`ServerCertificate(?:Custom)?ValidationCallback\s*\+?=`,
    php: String.raw`CURLOPT_SSL_VERIFYPEER\s*,\s*(?:false|0)`,
    rb: String.raw`VERIFY_NONE`
  },
  errors: {
    js: String.raw`${EMPTY_CATCH}|\.catch\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)`,
    py: String.raw`except(?:\s+[\w.]+)?(?:\s+as\s+\w+)?\s*:\s*pass\b`,
    go: String.raw`,\s*_\s*:?=\s*[\w.]+\(`,
    jvm: EMPTY_CATCH, cs: EMPTY_CATCH, php: EMPTY_CATCH,
    rs: String.raw`\.unwrap\(\)`
  },
  data: {
    js: String.raw`parseFloat\s*\([^)]*(?:price|amount|total|cost)`,
    py: String.raw`datetime\.utcnow\s*\(|float\s*\([^)]*(?:price|amount|total|cost)`,
    jvm: String.raw`\bdouble\s+\w*(?:price|amount|total|cost)`,
    cs: String.raw`\bdouble\s+\w*(?:Price|Amount|Total|Cost)|DateTime\.Now\b`
  }
}

/** نمط اللغة لهذا الاهتمام أو null. */
export function regexFor(concern, langId) {
  const regex = REGEX[concern]?.[FAMILY[langId]] ?? null
  if (regex) new RegExp(regex)
  return regex
}
