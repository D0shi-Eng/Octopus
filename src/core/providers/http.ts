/** طلب JSON مع تصنيف الحالة ومهلة الإلغاء. */

import { ProviderRequestError } from './errors'

export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal | undefined,
  fetchImpl: typeof fetch
): Promise<Response> {
  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal
    })
  } catch (error) {
    if (signal?.aborted) throw new ProviderRequestError('أُلغي الطلب', 0, false)
    throw new ProviderRequestError(error instanceof Error ? error.message : 'تعذّر الاتصال', 0, true)
  }
  if (response.status >= 300 && response.status < 400) {
    throw new ProviderRequestError('المزوّد أعاد توجيهاً ولم يُتبع حتى لا يغادر المفتاح المضيف', response.status, false)
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    const retryAfter = Number(response.headers.get('retry-after'))
    const retryable = response.status === 429 || response.status >= 500
    throw new ProviderRequestError(
      `رد المزوّد ${response.status}${detail ? `: ${detail.slice(0, 180)}` : ''}`,
      response.status,
      retryable,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null
    )
  }
  return response
}
