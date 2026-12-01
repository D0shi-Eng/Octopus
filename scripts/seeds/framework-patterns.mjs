/** رمز مميز لكل إطار واهتمام. التعبير يبحث عن الرمز نفسه لا عن جملة مشتركة. */

const tokens = {
  react: ['dangerouslySetInnerHTML', 'componentDidCatch', 'useMemo'],
  vue: ['v-html', 'onErrorCaptured', 'v-once'],
  angular: ['bypassSecurityTrust', 'ErrorHandler', 'trackBy'],
  svelte: ['{@html}', 'onMount', 'use:'],
  nextjs: ['dangerouslySetInnerHTML', 'getServerSideProps', 'next/dynamic'],
  nuxt: ['v-html', 'useAsyncData', 'lazy:'],
  express: ['res.send(', 'express.Router', 'compression('],
  nestjs: ['@Body()', 'ExceptionFilter', 'CacheInterceptor'],
  django: ['mark_safe(', 'transaction.atomic', 'select_related('],
  flask: ['render_template_string(', 'teardown_appcontext', 'cache.cached'],
  fastapi: ['HTMLResponse', 'BackgroundTasks', 'response_model'],
  spring: ['@RequestBody', '@Transactional', '@Cacheable'],
  rails: ['html_safe', 'rescue_from', 'includes('],
  laravel: ['{!!', 'DB::transaction', 'with('],
  gin: ['ctx.Data(', 'gin.Recovery', 'gin.Logger'],
  actix: ['HttpResponse::Ok', 'wrap(middleware', 'web::Json'],
  aspnet: ['Html.Raw', 'UseExceptionHandler', 'ResponseCache'],
  flutter: ['HtmlWidget', 'FlutterError', 'RepaintBoundary'],
  electron: ['nodeIntegration', 'sandbox:', 'webContents'],
  tauri: ['shell.open', 'capabilities', 'invoke('],
  docker: ['USER root', 'HEALTHCHECK', 'latest'],
  kubernetes: ['privileged:', 'livenessProbe', 'resources:'],
  terraform: ['0.0.0.0/0', 'lifecycle {', 'count ='],
  'github-actions': ['pull_request_target', 'timeout-minutes', 'cache:'],
  nginx: ['autoindex on', 'proxy_pass', 'gzip '],
  postgres: ['GRANT ALL', 'BEGIN', 'SELECT *'],
  mysql: ['GRANT ALL', 'START TRANSACTION', 'SELECT *'],
  mongodb: ['$where', 'retryWrites', 'hint('],
  redis: ['KEYS ', 'retryStrategy', 'pipeline('],
  graphql: ['introspection', 'formatError', 'complexity'],
  grpc: ['Insecure', 'deadline', 'MaxRecvMsgSize'],
  kafka: ['enable.auto.commit', 'retries', 'batch.size'],
  aws: ['0.0.0.0/0', 'lifecycle', '*'],
  gcp: ['allUsers', 'retry', 'cdn'],
  azure: ['0.0.0.0/0', 'retry', 'sku'],
  ansible: ['become: true', 'ignore_errors:', 'loop:']
}

export function frameworkPattern(frameworkId, concern, nameEn, nameAr) {
  const row = tokens[frameworkId]
  if (!row) throw new Error(`لا رموز لإطار ${frameworkId}`)
  const index = concern === 'security' ? 0 : concern === 'reliability' ? 1 : 2
  const token = row[index]
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return {
    id: `fw.${frameworkId}.${concern}`,
    regex: escaped,
    severity: 'info',
    confidence: 'low',
    titleAr: `رمز ${concern === 'security' ? 'أمن' : concern === 'reliability' ? 'متانة' : 'أداء'} لـ${nameAr}: ${token}`,
    titleEn: `${nameEn} ${concern} token: ${token}`,
    explanationAr: `وُجد الرمز الخاص بهذا الاهتمام في ملف الإطار. هذا تطابق نصي لا حكم استغلال.`,
    explanationEn: `The concern-specific token appeared in a framework file. This is a text match, not an exploit verdict.`,
    suggestionAr: 'اقرأ السطر وقرر إن كان الرمز مقصوداً.',
    suggestionEn: 'Read the line and decide whether the token is intentional.'
  }
}
