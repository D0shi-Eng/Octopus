/** عناوين المزوّدين ونماذجهم الموثّقة. العنوان قابل للتعديل من الإعدادات. */

import type { ProviderPreset } from './types'

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'local-rules', labelAr: 'المحرك المحلي', labelEn: 'Local rules', kind: 'local-rules',
    baseUrl: '', defaultModel: 'rules', models: ['rules'], keyOptional: true,
    docsAr: 'قواعد على الجهاز. لا يستدعي نموذجاً ولا يرسل الشيفرة.',
    docsEn: 'On-device rules. No model call and no code leaves the machine.'
  },
  {
    id: 'openai', labelAr: 'أوبن إيه آي', labelEn: 'OpenAI', kind: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-6.1-sol',
    models: ['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
    docsAr: 'واجهة المحادثة المتوافقة مع أوبن إيه آي. الاسم في القائمة لا يعني أن الحساب يقبله حتى يُسأل المزوّد.',
    docsEn: 'OpenAI-compatible chat API. A listed name is not accepted until the account is asked.'
  },
  {
    id: 'anthropic', labelAr: 'أنثروبيك', labelEn: 'Anthropic', kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-5-5',
    models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-fable-5-1', 'claude-sonnet-5', 'claude-opus-5', 'claude-sonnet-4-6', 'claude-opus-4-8', 'claude-haiku-4-5-20251001'],
    docsAr: 'واجهة الرسائل الخاصة بأنثروبيك. الاسم في القائمة لا يعني أن الحساب يقبله حتى يُسأل المزوّد.',
    docsEn: 'Anthropic Messages API. A listed name is not accepted until the account is asked.'
  },
  {
    id: 'deepseek', labelAr: 'ديب سيك', labelEn: 'DeepSeek', kind: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com', defaultModel: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-v4-flash'],
    docsAr: 'نقطة متوافقة مع أوبن إيه آي.',
    docsEn: 'OpenAI-compatible endpoint.'
  },
  {
    id: 'xai', labelAr: 'جروك', labelEn: 'xAI Grok', kind: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1', defaultModel: 'grok-4.7',
    models: ['grok-4.7', 'grok-4.6', 'grok-4.5'],
    docsAr: 'واجهة xAI المتوافقة مع أوبن إيه آي.',
    docsEn: 'xAI OpenAI-compatible API.'
  },
  {
    id: 'gemini', labelAr: 'جيميناي', labelEn: 'Google Gemini', kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-3.8-flash',
    models: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview'],
    docsAr: 'واجهة التوليد من جوجل.',
    docsEn: 'Google Generative Language API.'
  },
  {
    id: 'qwen', labelAr: 'كوين', labelEn: 'Qwen', kind: 'openai-compatible',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', defaultModel: 'qwen3.8-max',
    models: ['qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-plus', 'qwen3.7-flash', 'qwen3.6-plus', 'qwen3.5-plus'],
    docsAr: 'داش سكوب بالوضع المتوافق. للصين بدّل العنوان إلى dashscope.aliyuncs.com.',
    docsEn: 'DashScope compatible mode. For China, switch the base URL to dashscope.aliyuncs.com.'
  },
  {
    id: 'zai', labelAr: 'زي إيه آي', labelEn: 'Z.ai GLM', kind: 'openai-compatible',
    baseUrl: 'https://api.z.ai/api/paas/v4', defaultModel: 'glm-4.6',
    models: ['glm-5.2', 'glm-5.1', 'glm-5', 'glm-4.7', 'glm-4.6'],
    docsAr: 'واجهة GLM. يمكن استبدال العنوان بنقطة Zhipu عند الحاجة.',
    docsEn: 'GLM API. The base URL can be switched to a Zhipu endpoint when needed.'
  },
  {
    id: 'ollama', labelAr: 'أولاما', labelEn: 'Ollama', kind: 'openai-compatible',
    // النماذج المحلية تُكتشف من الخادم نفسه (provider:probe)؛ لا قائمة ثابتة تفترض نماذج غير مسحوبة.
    baseUrl: 'http://127.0.0.1:11434/v1', defaultModel: '',
    models: [], keyOptional: true,
    docsAr: 'نموذج محلي عبر أولاما. يجب أن يكون الاسم مسحوبًا على الجهاز، والمفتاح اختياري.',
    docsEn: 'A local Ollama model. The tag must already be pulled. The key is optional.'
  },
  {
    id: 'openai-local', labelAr: 'نقطة محلية متوافقة', labelEn: 'OpenAI-compatible local', kind: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:1234/v1', defaultModel: '',
    models: [], keyOptional: true,
    docsAr: 'أي خادم محلي متوافق مثل إل إم ستوديو. اكتب معرّف النموذج الذي يعلنه الخادم.',
    docsEn: 'Any local compatible server, such as LM Studio. Type the model id the server advertises.'
  }
]

export function presetById(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((item) => item.id === id)
}
