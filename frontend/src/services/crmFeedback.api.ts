import api from '@/lib/api'

/**
 * Журнал ошибок CRM и отзывы сотрудников (03.12.2026). Отдельный файл, как
 * ceo.api.ts: общий api.service.ts не трогаем.
 */
export type FeedbackKind = 'bug' | 'idea' | 'question'
export type FeedbackStatus = 'new' | 'accepted' | 'done' | 'rejected'

export interface FeedbackContext {
  path?: string | null
  search?: string | null
  title?: string | null
  heading?: string | null
  modal?: string | null
  openedAt?: string | null
  startedTypingAt?: string | null
  viewport?: { w: number; h: number } | null
  dpr?: number | null
  userAgent?: string | null
  buildId?: string | null
  recentPaths?: Array<{ path: string; title?: string | null; at?: string | null }>
  recentErrors?: string[]
}

export interface FeedbackItem {
  id: string
  userId?: string | null
  userName?: string | null
  userRole?: string | null
  kind: FeedbackKind
  text: string
  status: FeedbackStatus
  ownerNote?: string | null
  context?: FeedbackContext
  hasImage?: boolean
  createdAt: string
  updatedAt?: string
  resolvedAt?: string | null
}

export interface CrmErrorItem {
  id: string
  source: 'server' | 'client'
  kind: string
  message: string
  stack?: string | null
  path?: string | null
  method?: string | null
  status?: number | null
  userName?: string | null
  userAgent?: string | null
  appVersion?: string | null
  meta?: Record<string, any>
  count: number
  firstAt: string
  lastAt: string
  resolvedAt?: string | null
  notifiedAt?: string | null
}

export const crmKeys = {
  all: ['crm-care'] as const,
  counts: ['crm-care', 'counts'] as const,
  mine: ['crm-care', 'mine'] as const,
  feedback: (status: string) => ['crm-care', 'feedback', status] as const,
  errors: (status: string) => ['crm-care', 'errors', status] as const,
}

export const crmFeedbackApi = {
  create: (body: { text: string; kind: FeedbackKind; context: FeedbackContext; image?: string | null }) =>
    api.post<FeedbackItem>('/crm-feedback', body).then(r => r.data),
  mine: () => api.get<FeedbackItem[]>('/crm-feedback/mine').then(r => r.data),
  list: (status: string) =>
    api.get<FeedbackItem[]>('/crm-feedback', { params: status === 'all' ? undefined : { status } }).then(r => r.data),
  counts: () => api.get<{ feedbackNew: number; errorsOpen: number }>('/crm-feedback/counts').then(r => r.data),
  image: (id: string) => api.get<{ image: string }>(`/crm-feedback/${id}/image`).then(r => r.data.image),
  update: (id: string, body: { status?: FeedbackStatus; ownerNote?: string }) =>
    api.patch(`/crm-feedback/${id}`, body).then(r => r.data),
  errors: (status: string) => api.get<CrmErrorItem[]>('/crm-errors', { params: { status } }).then(r => r.data),
  resolveError: (id: string, resolved: boolean) => api.patch(`/crm-errors/${id}`, { resolved }).then(r => r.data),
}
