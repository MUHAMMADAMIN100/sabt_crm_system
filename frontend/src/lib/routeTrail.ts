/**
 * Последние страницы, где был человек (03.12.2026) — уходят в контекст
 * отзыва о CRM, чтобы было понятно, откуда он пришёл. Только в памяти вкладки.
 */
export interface TrailItem { path: string; title?: string | null; at: string }

const trail: TrailItem[] = []

export function pushTrail(path: string, title?: string | null): void {
  const last = trail[trail.length - 1]
  if (last && last.path === path) return
  trail.push({ path: path.slice(0, 500), title: title ? title.slice(0, 200) : null, at: new Date().toISOString() })
  if (trail.length > 10) trail.shift()
}

export function routeTrail(): TrailItem[] {
  return trail.slice()
}
