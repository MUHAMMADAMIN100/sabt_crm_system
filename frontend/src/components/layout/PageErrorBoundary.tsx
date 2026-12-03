import React from 'react'
import { reportError } from '@/lib/errorReporter'

/** Ошибка загрузки lazy-чанка: после выкладки браузер со старым index.html
 *  просит файл, которого уже нет. Chrome — «Failed to fetch dynamically
 *  imported module», Safari — «Importing a module script failed», Firefox —
 *  «error loading dynamically imported module» (добавлен 15.11.2026). */
export function isChunkLoadError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null
  if (!e) return false
  if (e.name === 'ChunkLoadError') return true
  const msg = String(e.message || e.name || '')
  return /Loading chunk \S+ failed/i.test(msg)
    || /Failed to fetch dynamically imported module/i.test(msg)
    || /error loading dynamically imported module/i.test(msg)
    || /Importing a module script failed/i.test(msg)
}

const RELOAD_KEY = '__chunkReloadTs'

/** Адрес чанка из текста ошибки (Chrome пишет его в сообщение). */
function chunkUrlFromError(error: unknown): string[] {
  const msg = String((error as { message?: string } | null)?.message || '')
  const m = msg.match(/https?:\/\/[^\s'"]+?\.(?:js|css)\b/)
  return m ? [m[0]] : []
}

/** Испорченный кеш браузера (17.11.2026): если во время выкладки браузер
 *  запросил файл, которого ещё/уже не было, Vercel отдавал вместо него
 *  index.html с заголовком «хранить год» — и обычная перезагрузка снова
 *  брала эту HTML-страницу из кеша («Вышла новая версия CRM» по кругу).
 *  Перекачиваем файлы /assets/ этой страницы мимо кеша (cache: 'reload'
 *  перезаписывает запись в HTTP-кеше), потом перезагружаемся. */
export async function purgeAssetCache(extra: string[] = []): Promise<void> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return
  const urls = new Set<string>(extra)
  try {
    for (const entry of performance.getEntriesByType('resource')) {
      const url = String(entry.name || '').split('#')[0]
      if (/\/assets\/[^/?]+\.(?:js|css)(?:\?|$)/.test(url)) urls.add(url)
    }
  } catch { /* нет Performance API — чистим только то, что знаем */ }
  const list = [...urls].slice(0, 120)
  const timeout = new Promise<void>(resolve => setTimeout(resolve, 6000))
  await Promise.race([
    Promise.all(list.map(u => fetch(u, { cache: 'reload', credentials: 'same-origin' }).catch(() => undefined))),
    timeout,
  ])
}

/** Ошибка загрузки чанка: чистим испорченный кеш и перезагружаемся (не чаще
 *  раза в 8 сек). Возвращает false, если перезагрузка уже была только что. */
export async function recoverFromChunkError(error?: unknown): Promise<boolean> {
  let last = 0
  try { last = Number(sessionStorage.getItem(RELOAD_KEY) || '0') } catch { /* ignore */ }
  if (Date.now() - last <= 8000) return false
  await purgeAssetCache(chunkUrlFromError(error))
  return reloadForChunkError()
}

/** Перезагрузка за свежим index.html — не чаще раза в 8 сек. Если сразу после
 *  перезагрузки снова та же ошибка, reload не помог: не зацикливаемся, а
 *  показываем экран с кнопкой. Возвращает true, если перезагрузка запущена. */
export function reloadForChunkError(): boolean {
  if (typeof window === 'undefined') return false
  let last = 0
  try { last = Number(sessionStorage.getItem(RELOAD_KEY) || '0') } catch { /* ignore */ }
  if (Date.now() - last <= 8000) return false
  try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())) } catch { /* ignore */ }
  window.location.reload()
  return true
}

/** Экран «что-то пошло не так» (15.11.2026). Раньше любая ошибка рендера
 *  давала вечный лоадер. Цвета — из темы (primary/surface), без индиго. */
export function ErrorScreen({ chunk, fullScreen, onHome }: {
  /** Не загрузилась новая версия страницы (чанк), а не ошибка в коде. */
  chunk?: boolean
  /** На весь экран (верхняя граница, без меню) или внутри страницы. */
  fullScreen?: boolean
  /** Переход на главную без перезагрузки (внутри Layout). */
  onHome?: () => void
}) {
  const [busy, setBusy] = React.useState(false)
  const reload = () => {
    try { sessionStorage.removeItem(RELOAD_KEY) } catch { /* ignore */ }
    setBusy(true)
    // Сначала перекачиваем файлы страницы мимо кеша — иначе перезагрузка
    // может снова взять испорченную копию.
    void purgeAssetCache().finally(() => window.location.reload())
  }
  const goHome = () => {
    // Уже на главной — переход ничего не сбросит, нужна перезагрузка.
    if (onHome && window.location.pathname !== '/') onHome()
    else window.location.assign('/')
  }
  return (
    <div
      role="alert"
      className={
        'flex flex-col items-center justify-center gap-3 p-6 text-center ' +
        (fullScreen ? 'min-h-screen bg-surface-50 dark:bg-surface-900' : 'min-h-[50vh]')
      }
    >
      <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100">
        {chunk ? 'Вышла новая версия CRM' : 'Не удалось показать страницу'}
      </h2>
      <p className="max-w-sm text-sm text-surface-500 dark:text-surface-400">
        {chunk
          ? 'Не удалось загрузить обновлённую версию страницы. Обновите её.'
          : 'Произошла ошибка. Обновите страницу или вернитесь на главную. Если повторится — сообщите администратору.'}
      </p>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={reload} disabled={busy} className="btn-primary">{busy ? 'Обновляем…' : 'Обновить страницу'}</button>
        <button type="button" onClick={goHome} className="btn-secondary">На главную</button>
      </div>
    </div>
  )
}

/** Граница ошибок (15.11.2026). Внутри Layout — вокруг <Outlet>: ошибка одной
 *  страницы не роняет меню, а переход на другой адрес (resetKey) снимает её.
 *  Наверху App — та же граница на весь экран. Ошибку загрузки чанка лечим
 *  перезагрузкой (не чаще раза в 8 сек), остальные показываем экраном. */
export default class PageErrorBoundary extends React.Component<
  { children: React.ReactNode; resetKey?: string; fullScreen?: boolean; onHome?: () => void },
  { error: Error | null; key?: string }
> {
  state = { error: null as Error | null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  static getDerivedStateFromProps(
    props: { resetKey?: string },
    state: { error: Error | null; key?: string },
  ) {
    // Сменился адрес — пробуем показать новую страницу заново.
    if (props.resetKey !== state.key) return { error: null, key: props.resetKey }
    return null
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isChunkLoadError(error)) {
      void recoverFromChunkError(error)
      return
    }
    // eslint-disable-next-line no-console
    console.error('[PageErrorBoundary]', error, info?.componentStack)
    // Журнал ошибок CRM (03.12.2026): упавшая страница — основателю.
    reportError(error, { kind: 'react', meta: { componentStack: String(info?.componentStack || '').slice(0, 3000) } })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return <ErrorScreen chunk={isChunkLoadError(error)} fullScreen={this.props.fullScreen} onHome={this.props.onHome} />
  }
}
