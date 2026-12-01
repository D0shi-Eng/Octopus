/** يقارن الإصدار بخلاصة يحدّدها OCTOPUS_UPDATE_URL. لا ينزّل ولا يشغّل ملفاً. */

export interface UpdateCheck {
  state: 'disabled' | 'current' | 'available' | 'failed'
  detail: string
}

export async function checkUpdateFeed(current: string, feedUrl: string | undefined, fetchImpl: typeof fetch = fetch): Promise<UpdateCheck> {
  const url = feedUrl?.trim()
  if (!url) return { state: 'disabled', detail: 'لا عنوان تحديث. التوقيع والنشر العام غير مفعّلين.' }
  try {
    const response = await fetchImpl(new URL('latest.json', url.endsWith('/') ? url : `${url}/`).toString())
    if (!response.ok) return { state: 'failed', detail: `رد الخلاصة ${response.status}` }
    const body = await response.json() as { version?: unknown }
    const version = typeof body.version === 'string' ? body.version : ''
    if (!version) return { state: 'failed', detail: 'الخلاصة بلا إصدار' }
    if (version === current) return { state: 'current', detail: version }
    return { state: 'available', detail: version }
  } catch (error) {
    return { state: 'failed', detail: error instanceof Error ? error.message : 'تعذّر قراءة الخلاصة' }
  }
}
