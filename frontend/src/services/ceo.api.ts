import api, { tokenStore } from '@/lib/api'
import type {
  CeoCheckinBody, CeoOptionsView, CeoPlanBody, CeoPriorityPatch, CeoSettingsBody, CeoSettingsView,
  CeoTrendRange, CeoTrendView, CeoWeekView, CeoWidgetView,
} from '@/types/ceo'

/**
 * «Кабинет CEO» (28.11.2026). Договор — docs/CEO_SPEC.md §4.8 и types/ceo.ts.
 * Отдельный файл, как goals.api.ts: общий api.service.ts не трогаем.
 */
export const ceoKeys = {
  all: ['ceo'] as const,
  /** week — понедельник из адреса или 'current'. */
  week: (week: string) => ['ceo', 'week', week] as const,
  trend: (range: CeoTrendRange) => ['ceo', 'trend', range] as const,
  widget: ['ceo', 'widget'] as const,
  options: (weekStart: string) => ['ceo', 'options', weekStart] as const,
  settings: ['ceo', 'settings'] as const,
}

export const ceoApi = {
  week: (weekStart?: string) =>
    api.get<CeoWeekView>('/ceo/week', { params: weekStart ? { weekStart } : undefined }).then(r => r.data),
  savePlan: (body: CeoPlanBody) => api.put<CeoWeekView>('/ceo/week/plan', body).then(r => r.data),
  checkin: (body: CeoCheckinBody) => api.patch<CeoWeekView>('/ceo/week/checkin', body).then(r => r.data),
  submit: (weekStart: string) => api.post<CeoWeekView>('/ceo/week/submit', { weekStart }).then(r => r.data),
  carryOver: (weekStart: string) => api.post<CeoWeekView>('/ceo/week/carry-over', { weekStart }).then(r => r.data),
  patchPriority: (id: string, body: CeoPriorityPatch) =>
    api.patch<CeoWeekView>(`/ceo/priorities/${id}`, body).then(r => r.data),
  trend: (range: CeoTrendRange) => api.get<CeoTrendView>('/ceo/trend', { params: { range } }).then(r => r.data),
  widget: () => api.get<CeoWidgetView>('/ceo/widget').then(r => r.data),
  options: (weekStart: string) =>
    api.get<CeoOptionsView>('/ceo/options', { params: { weekStart } }).then(r => r.data),
  settings: () => api.get<CeoSettingsView>('/ceo/settings').then(r => r.data),
  saveSettings: (body: CeoSettingsBody) => api.put<CeoSettingsView>('/ceo/settings', body).then(r => r.data),

  /** Черновик при закрытии вкладки: axios не умеет keepalive, а обычный
   *  запрос браузер обрывает вместе со страницей. Ответ не нужен. */
  checkinOnLeave: (body: CeoCheckinBody) => {
    try {
      const base = (import.meta as any).env?.VITE_API_URL
      const url = base ? `${base}/api/ceo/week/checkin` : '/api/ceo/week/checkin'
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      const access = tokenStore.getAccess()
      if (access) headers.Authorization = `Bearer ${access}`
      void fetch(url, { method: 'PATCH', keepalive: true, credentials: 'include', headers, body: JSON.stringify(body) }).catch(() => {})
    } catch { /* вкладка закрывается — сделать больше нечего */ }
  },
}
