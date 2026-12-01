/** يطبّق النموذج على الأدوار التي ما زالت على المزوّد نفسه. */

import type { AppSettings } from './settings'

export function applySharedModel(settings: AppSettings, model: string): AppSettings {
  const providerId = settings.providerId
  const next = { providerId, model }
  return {
    ...settings,
    model,
    roles: {
      analyze: settings.roles.analyze.providerId === providerId ? next : settings.roles.analyze,
      fix: settings.roles.fix.providerId === providerId ? { ...next } : settings.roles.fix,
      verify: settings.roles.verify.providerId === providerId ? { ...next } : settings.roles.verify
    }
  }
}

export function applyRoleModel(settings: AppSettings, role: 'analyze' | 'fix' | 'verify', model: string): AppSettings {
  const current = settings.roles[role]
  return {
    ...settings,
    model: role === 'analyze' && current.providerId === settings.providerId ? model : settings.model,
    roles: { ...settings.roles, [role]: { ...current, model } }
  }
}

export function useProvider(settings: AppSettings, providerId: string, model: string): AppSettings {
  const choice = { providerId, model }
  return {
    ...settings,
    providerId,
    model,
    roles: { analyze: choice, fix: { ...choice }, verify: { ...choice } }
  }
}
