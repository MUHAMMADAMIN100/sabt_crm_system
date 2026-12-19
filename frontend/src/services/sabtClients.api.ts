import api from '@/lib/api'
import type {
  CallInput, LeadEvent, LeadListPage, LeadListParams, LeadStats, MeetingInput, SalesLead, SalesSettings,
} from '@/types/sales'

/**
 * «База клиентов Sabt» (19.12.2026). Договор — docs/SABT_CLIENTS_SPEC.md §2:
 * те же тела и ответы, что у базы WeBrand (/clients/*, /sales/leads/:id/*),
 * только адреса /sabt-clients/*. Направления, KPI, передачи в работу,
 * повестки и аналитики у базы Sabt нет — таких методов здесь и нет.
 * Отдельный файл, как ceo.api.ts: общий api.service.ts не раздуваем.
 */

/** Ключи React Query базы Sabt — свой корень, чтобы кэш не смешивался с
 *  базой WeBrand (там ['leads'], ['sales'], ['clients-stats']). */
export const sabtClientsKeys = {
  all: ['sabt-clients'] as const,
  /** Все лиды базы (список, доска, карточки) — для поиска в кэше. */
  leads: ['sabt-clients', 'leads'] as const,
  list: (params: unknown) => ['sabt-clients', 'leads', 'list', params] as const,
  boardAll: ['sabt-clients', 'leads', 'board'] as const,
  board: (params: unknown) => ['sabt-clients', 'leads', 'board', params] as const,
  lead: (id: string) => ['sabt-clients', 'leads', 'one', id] as const,
  stats: ['sabt-clients', 'stats'] as const,
  events: (leadId: string) => ['sabt-clients', 'events', leadId] as const,
  owners: ['sabt-clients', 'owners'] as const,
  settings: ['sabt-clients', 'settings'] as const,
}

/** Кого можно сделать ответственным: основатель и все с правом sabt.clients. */
export interface SabtOwner {
  id: string
  name: string
  avatar?: string | null
}

export const sabtClientsApi = {
  /** Список с серверной пагинацией (как /clients/list). */
  page: (params: LeadListParams) =>
    api.get<LeadListPage>('/sabt-clients/list', { params }).then(r => r.data),
  /** Все активные лиды для доски (как /clients/board). */
  board: (params?: { owner?: 'me' | 'all' | string; search?: string }) =>
    api.get<{ items: SalesLead[] }>('/sabt-clients/board', { params }).then(r => r.data.items),
  stats: () => api.get<LeadStats>('/sabt-clients/stats').then(r => r.data),
  owners: () => api.get<SabtOwner[]>('/sabt-clients/owners').then(r => r.data),
  /** Только чтение (как /sales/settings). */
  settings: () => api.get<SalesSettings>('/sabt-clients/settings').then(r => r.data),
  get: (id: string) => api.get<SalesLead>(`/sabt-clients/${id}`).then(r => r.data),
  /** 409 { message:'duplicate', duplicates } — похожий уже есть; force — создать всё равно. */
  create: (data: Partial<SalesLead> & { force?: boolean }) =>
    api.post<SalesLead>('/sabt-clients', data).then(r => r.data),
  update: (id: string, data: Partial<SalesLead>) =>
    api.patch<SalesLead>(`/sabt-clients/${id}`, data).then(r => r.data),
  remove: (id: string) => api.delete(`/sabt-clients/${id}`).then(r => r.data),
  claim: (id: string) => api.post<SalesLead>(`/sabt-clients/${id}/claim`).then(r => r.data),
  callRequest: (ids: string[], flag: boolean) =>
    api.post('/sabt-clients/call-request', { ids, flag }).then(r => r.data),

  // Карточка лида — как /sales/leads/:id/*.
  logCall: (leadId: string, data: CallInput) =>
    api.post<SalesLead>(`/sabt-clients/leads/${leadId}/calls`, data).then(r => r.data),
  logEmail: (leadId: string, data: { comment?: string } = {}) =>
    api.post<SalesLead>(`/sabt-clients/leads/${leadId}/emails`, data).then(r => r.data),
  meetingResult: (leadId: string, data: MeetingInput) =>
    api.post<SalesLead>(`/sabt-clients/leads/${leadId}/meeting`, data).then(r => r.data),
  events: (leadId: string) =>
    api.get<LeadEvent[]>(`/sabt-clients/leads/${leadId}/events`).then(r => r.data),
  comment: (leadId: string, text: string) =>
    api.post<LeadEvent>(`/sabt-clients/leads/${leadId}/comments`, { text }).then(r => r.data),
}
