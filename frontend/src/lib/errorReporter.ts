import api, { tokenStore } from '@/lib/api'
import { BUILD_ID } from '@/lib/persistCache'
import { isChunkLoadError } from '@/components/layout/PageErrorBoundary'

/**
 * Журнал ошибок CRM (03.12.2026): ошибки сайта уходят на сервер, там —
 * журнал для основателя и сообщение в Telegram о новой ошибке.
 *
 * Не шлём: шум (обрыв связи, расширения браузера, ResizeObserver), «вышла
 * новая версия» (её чинит перезагрузка), одну и ту же ошибку чаще раза в
 * 5 минут и ничего, пока человек не вошёл в CRM.
 */
const NOISE: RegExp[] = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  /Network Error/i,
  /Failed to fetch/i,
  /Load failed/i,
  /NetworkError when attempting/i,
  /timeout of \d+ms exceeded/i,
  /\b(AbortError|CanceledError|canceled)\b/i,
  /Request aborted/i,
  /chrome-extension:|moz-extension:|safari-extension:/i,
]

const DEDUPE_MS = 5 * 60_000
const sentAt = new Map<string, number>()
const recent: string[] = []

export function isReportNoise(message: string, stack?: string | null): boolean {
  const text = `${message || ''}\n${stack || ''}`
  return NOISE.some(re => re.test(text))
}

/** Последние ошибки этой вкладки — уходят в контекст отзыва. */
export function recentClientErrors(): string[] {
  return recent.slice(-5)
}

function messageOf(error: unknown): { message: string; stack: string | null; name: string } {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack || null, name: error.name || 'Error' }
  if (typeof error === 'string') return { message: error, stack: null, name: 'Error' }
  try { return { message: JSON.stringify(error)?.slice(0, 500) || 'Неизвестная ошибка', stack: null, name: 'Error' } }
  catch { return { message: 'Неизвестная ошибка', stack: null, name: 'Error' } }
}

/** Ошибка запроса к API (axios): 4xx — обычная работа, 5xx сервер пишет в
 *  журнал сам, без ответа — обрыв связи. С сайта такие не шлём. */
function isApiError(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as any).isAxiosError === true
}

export function reportError(error: unknown, extra: { kind?: string; meta?: Record<string, any> } = {}): void {
  try {
    if (isChunkLoadError(error) || isApiError(error)) return
    const { message, stack, name } = messageOf(error)
    if (!message || isReportNoise(message, stack)) return
    recent.push(message.slice(0, 300))
    if (recent.length > 20) recent.shift()
    if (!tokenStore.getAccess()) return
    const path = `${window.location.pathname}${window.location.search}`
    const key = `${message}|${window.location.pathname}`
    const now = Date.now()
    if ((sentAt.get(key) ?? 0) > now - DEDUPE_MS) return
    sentAt.set(key, now)
    void api.post('/crm-errors', {
      message: message.slice(0, 5000),
      stack: stack ? stack.slice(0, 20000) : undefined,
      kind: (extra.kind || name).slice(0, 40),
      path: path.slice(0, 1000),
      userAgent: navigator.userAgent.slice(0, 500),
      appVersion: String(BUILD_ID).slice(0, 64),
      meta: extra.meta,
    }).catch(() => {})
  } catch { /* журнал не должен ломать страницу */ }
}

let installed = false

/** Ловушки на всё окно: необработанные ошибки и отклонённые промисы. */
export function installErrorReporter(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', (e: ErrorEvent) => {
    // Ошибки загрузки картинок и скриптов приходят без error — не про код.
    if (!e.error && !e.message) return
    reportError(e.error ?? e.message, { kind: 'window.onerror' })
  })
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    reportError(e.reason, { kind: 'unhandledrejection' })
  })
}

/** Для тестов: сбросить память о уже отправленных ошибках. */
export function __resetErrorReporter(): void {
  sentAt.clear()
  recent.length = 0
}
