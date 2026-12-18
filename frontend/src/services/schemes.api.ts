import api, { tokenStore } from '@/lib/api'
import type { SavedBoard, SchemeTask, SchemeTaskBody, SchemesBoardResponse, SchemesData } from '@/types/schemes'

/**
 * «Схемы бизнеса» (18.12.2026). Договор — docs/SCHEMES_SPEC.md §3 и types/schemes.ts.
 * Отдельный файл, как ceo.api.ts: общий api.service.ts не трогаем.
 */
export const schemesKeys = {
  all: ['schemes'] as const,
  board: ['schemes', 'board'] as const,
  data: (ym: string) => ['schemes', 'data', ym] as const,
  tasks: ['schemes', 'tasks'] as const,
}

export const schemesApi = {
  getBoard: () => api.get<SchemesBoardResponse>('/schemes/board').then(r => r.data),
  saveBoard: (board: SavedBoard) =>
    api.put<{ updatedAt: string }>('/schemes/board', { board }).then(r => r.data),
  getData: (ym: string) => api.get<SchemesData>('/schemes/data', { params: { ym } }).then(r => r.data),
  getTasks: () => api.get<SchemeTask[]>('/schemes/tasks').then(r => r.data),
  createTask: (body: SchemeTaskBody) => api.post<SchemeTask>('/schemes/tasks', body).then(r => r.data),

  /** Доска при закрытии вкладки: axios не умеет keepalive, а обычный запрос браузер обрывает
   *  вместе со страницей. keepalive берёт до 64 КБ — больше отправляем обычным запросом. Ответ не нужен. */
  saveBoardOnLeave: (board: SavedBoard) => {
    try {
      const base = (import.meta as any).env?.VITE_API_URL
      const url = base ? `${base}/api/schemes/board` : '/api/schemes/board'
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      const access = tokenStore.getAccess()
      if (access) headers.Authorization = `Bearer ${access}`
      const body = JSON.stringify({ board })
      const small = new TextEncoder().encode(body).length < 60_000   // байты: кириллица — по 2 байта
      void fetch(url, { method: 'PUT', keepalive: small, credentials: 'include', headers, body }).catch(() => {})
    } catch { /* вкладка закрывается — сделать больше нечего */ }
  },
}

/** Текст ошибки сервера для тоста (§3.4: 400 — русский message). Английское и пустое — '' (покажем своё). */
export function serverMessage(e: unknown): string {
  const raw = (e as any)?.response?.data?.message
  const m = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.filter(Boolean).join('\n') : ''
  return /[а-яё]/i.test(m) ? m : ''
}
