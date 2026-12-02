/** شريحة المحادثة: الأدوار، والتركيز على نتيجة، والنموذج والجهد، والإرسال بقفل يمنع التداخل. */

import { useRef, useState } from 'react'
import type { AppSettings } from '@shared/settings'
import { errorText, type SessionContext } from './session'

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
  source?: 'local' | 'model'
  included?: number
  omitted?: number
}

export type ChatEffort = 'low' | 'medium' | 'high' | 'max'

export interface ChatSlice {
  chatTurns: ChatTurn[]
  chatFocus: string | null
  chatBusy: boolean
  chatModel: string
  chatEffort: ChatEffort
  setChatModel: (model: string) => void
  setChatEffort: (effort: ChatEffort) => void
  setChatTurns: (turns: ChatTurn[]) => void
  setChatFocus: (fingerprint: string | null) => void
  sendChat: (text: string) => Promise<void>
  askAbout: (fingerprint: string) => void
}

export function useChatSlice(session: SessionContext, settings: AppSettings): ChatSlice {
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([])
  const [chatFocus, setChatFocus] = useState<string | null>(null)
  const [chatBusy, setChatBusy] = useState(false)
  const [chatModel, setChatModel] = useState('')
  const [chatEffort, setChatEffort] = useState<ChatEffort>('medium')
  const lock = useRef(false)

  return {
    chatTurns, chatFocus, chatBusy, chatModel, chatEffort, setChatModel, setChatEffort, setChatTurns, setChatFocus,
    sendChat: async (text) => {
      const content = text.trim()
      if (!content || lock.current || !window.octopus) return
      lock.current = true
      const next = [...chatTurns, { role: 'user' as const, content }]
      setChatTurns(next)
      setChatBusy(true)
      const refs = (session.report?.findings ?? []).map((finding) => ({
        fingerprint: finding.fingerprint,
        severity: finding.severity,
        file: finding.file ?? '',
        line: finding.line ?? null,
        ruleId: finding.ruleId,
        title: finding.title,
        safePatch: Boolean(finding.safePatch)
      }))
      const started = session.generation.current
      try {
        const answer = await window.octopus.askChat(next.map(({ role, content: body }) => ({ role, content: body })), refs, chatFocus, chatModel || settings.roles.analyze.model, chatEffort, session.project)
        if (session.generation.current !== started) return
        setChatTurns([...next, { role: 'assistant', content: answer.text, source: answer.source, included: answer.included, omitted: answer.omitted }])
      } catch (caught) {
        if (session.generation.current === started) setChatTurns([...next, { role: 'assistant', content: errorText(caught, 'تعذّرت المحادثة'), source: 'local' }])
      } finally {
        lock.current = false
        setChatBusy(false)
      }
    },
    askAbout: (fingerprint) => {
      setChatFocus(fingerprint)
      session.setView('chat')
    }
  }
}
