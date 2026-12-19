import api from '@/lib/api'
import type {
  CallInput, LeadEvent, LeadListPage, LeadListParams, LeadStats, MeetingInput, SalesLead, SalesSettings,
} from '@/types/sales'

/**
 * «База клиентов Samad» (19.12.2026). Договор — docs/SAMAD_CLIENTS_SPEC.md §2:
 * те же тела и ответы, что у базы WeBrand (/clients/*, /sales/leads/:id/*),
 * только адреса /samad-clients/*. Направления, KPI, передачи в работу,
 * повестки и аналитики у базы Samad нет — таких методов здесь и нет.
 * Отдельный файл, как ceo.api.ts: общий api.service.ts не раздуваем.
 */

/** Ключи React Query базы Samad — свой корень, чтобы кэш не смешивался с
 *  базой WeBrand (там ['leads'], ['sales'], ['clients-stats']). */
export const samadClientsKeys = {
  all: ['samad-clients'] as const,
  /** Все лиды базы (список, доска, карточки) — для поиска в кэше. */
  leads: ['samad-clients', 'leads'] as const,
  list: (params: unknown) => ['samad-clients', 'leads', 'list', params] as const,
  boardAll: ['samad-clients', 'leads', 'board'] as const,
  board: (params: unknown) => ['samad-clients', 'leads', 'board', params] as const,
  lead: (id: string) => ['samad-clients', 'leads', 'one', id] as const,
  stats: ['samad-clients', 'stats'] as const,
  events: (leadId: string) => ['samad-clients', 'events', leadId] as const,
  owners: ['samad-clients', 'owners'] as const,
  settings: ['samad-clients', 'settings'] as const,
}

/** Кого можно сделать ответственным: основатель и все с правом samad.clients. */
export interface SamadOwner {
  id: string
  name: string
  avatar?: string | null
}

export const samadClientsApi = {
  /** Список с серверной пагинацией (как /clients/list). */
  page: (params: LeadListParams) =>
    api.get<LeadListPage>('/samad-clients/list', { params }).then(r => r.data),
  /** Все активные лиды для доски (как /clients/board). */
  board: (params?: { owner?: 'me' | 'all' | string; search?: string }) =>
    api.get<{ items: SalesLead[] }>('/samad-clients/board', { params }).then(r => r.data.items),
  stats: () => api.get<LeadStats>('/samad-clients/stats').then(r => r.data),
  owners: () => api.get<SamadOwner[]>('/samad-clients/owners').then(r => r.data),
  /** Только чтение (как /sales/settings). */
  settings: () => api.get<SalesSettings>('/samad-clients/settings').then(r => r.data),
  get: (id: string) => api.get<SalesLead>(`/samad-clients/${id}`).then(r => r.data),
  /** 409 { message:'duplicate', duplicates } — похожий уже есть; force — создать всё равно. */
  create: (data: Partial<SalesLead> & { force?: boolean }) =>
    api.post<SalesLead>('/samad-clients', data).then(r => r.data),
  update: (id: string, data: Partial<SalesLead>) =>
    api.patch<SalesLead>(`/samad-clients/${id}`, data).then(r => r.data),
  remove: (id: string) => api.delete(`/samad-clients/${id}`).then(r => r.data),
  claim: (id: string) => api.post<SalesLead>(`/samad-clients/${id}/claim`).then(r => r.data),
  callRequest: (ids: string[], flag: boolean) =>
    api.post('/samad-clients/call-request', { ids, flag }).then(r => r.data),

  // Карточка лида — как /sales/leads/:id/*.
  logCall: (leadId: string, data: CallInput) =>
    api.post<SalesLead>(`/samad-clients/leads/${leadId}/calls`, data).then(r => r.data),
  logEmail: (leadId: string, data: { comment?: string } = {}) =>
    api.post<SalesLead>(`/samad-clients/leads/${leadId}/emails`, data).then(r => r.data),
  meetingResult: (leadId: string, data: MeetingInput) =>
    api.post<SalesLead>(`/samad-clients/leads/${leadId}/meeting`, data).then(r => r.data),
  events: (leadId: string) =>
    api.get<LeadEvent[]>(`/samad-clients/leads/${leadId}/events`).then(r => r.data),
  comment: (leadId: string, text: string) =>
    api.post<LeadEvent>(`/samad-clients/leads/${leadId}/comments`, { text }).then(r => r.data),
}
