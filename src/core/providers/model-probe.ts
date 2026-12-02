/** يسأل المزوّد عن النماذج التي يقبلها الحساب. ظهور الاسم في القائمة الثابتة ليس قبولاً. */

export interface ModelProbe {
  listed: string[]
  accepted: string[]
  rejected: string[]
  /** كل ما أعلنه الخادم فعلاً. للمزوّدات المحلية هو القائمة نفسها. */
  discovered?: string[]
  error?: string
}

export async function probeModels(options: {
  kind: string
  baseUrl: string
  apiKey: string
  listed: string[]
  fetchImpl?: typeof fetch
}): Promise<ModelProbe> {
  const listed = options.listed.filter((item) => item.trim().length > 0)
  if (options.kind === 'local-rules') return { listed, accepted: listed.length ? listed : ['rules'], rejected: [] }
  const fetchImpl = options.fetchImpl ?? fetch
  try {
    const ids = await listIds(options.kind, options.baseUrl.replace(/\/$/, ''), options.apiKey, fetchImpl)
    const known = new Set(ids)
    // بلا قائمة ثابتة (Ollama ونقاط محلية): المقبول هو ما يعلنه الخادم.
    if (listed.length === 0) return { listed: ids, accepted: ids, rejected: [], discovered: ids }
    const accepted = listed.filter((item) => known.has(item))
    const rejected = listed.filter((item) => !known.has(item))
    return { listed, accepted, rejected, discovered: ids }
  } catch (error) {
    return { listed, accepted: [], rejected: listed, error: error instanceof Error ? error.message : 'تعذّر سؤال المزوّد' }
  }
}

async function listIds(kind: string, baseUrl: string, apiKey: string, fetchImpl: typeof fetch): Promise<string[]> {
  if (kind === 'anthropic') {
    const response = await fetchImpl(`${baseUrl}/v1/models`, {
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
    })
    if (!response.ok) throw new Error(`رد المزوّد ${response.status}`)
    const body = await response.json() as { data?: Array<{ id?: string }> }
    return (body.data ?? []).map((item) => item.id ?? '').filter(Boolean)
  }
  if (kind === 'gemini') {
    const response = await fetchImpl(`${baseUrl}/models?key=${encodeURIComponent(apiKey)}`)
    if (!response.ok) throw new Error(`رد المزوّد ${response.status}`)
    const body = await response.json() as { models?: Array<{ name?: string }> }
    return (body.models ?? []).map((item) => (item.name ?? '').replace(/^models\//, '')).filter(Boolean)
  }
  const response = await fetchImpl(`${baseUrl}/models`, { headers: { authorization: `Bearer ${apiKey}` } })
  if (!response.ok) throw new Error(`رد المزوّد ${response.status}`)
  const body = await response.json() as { data?: Array<{ id?: string }> }
  return (body.data ?? []).map((item) => item.id ?? '').filter(Boolean)
}
