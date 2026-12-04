/**
 * «Игра» (04.12.2026): ссылка между экранами игры — быстрее и плавнее обычной
 * (правила владельца «оптимизируй, чтобы быстрее работало»):
 * - при наведении, касании или фокусе заранее грузит данные экрана (react-query prefetch,
 *   свежие 60 с — повторно не спрашивает) и код страницы (тот же чанк, что у ленивого маршрута);
 * - переход — через View Transitions (gameTransition), если браузер умеет и человек не просил
 *   меньше движения; иначе это обычный <Link>.
 */
import { forwardRef } from 'react'
import { Link, useNavigate, type LinkProps } from 'react-router-dom'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { gameApi, gameKeys } from '@/services/game.api'
import { canViewTransition, gameTransition } from './gameMotion'

const STALE = 60_000

/** Данные экрана по адресу (только чтение — GET /game/…). */
function screenData(path: string): { key: readonly unknown[]; fn: unknown } | null {
  switch (path) {
    case '/game/city': return { key: gameKeys.city, fn: gameApi.city }
    case '/game/me': return { key: gameKeys.me, fn: gameApi.me }
    case '/game/rules': return { key: gameKeys.rules, fn: gameApi.rules }
    case '/game/ceo': return { key: gameKeys.ceo, fn: gameApi.ceo }
    case '/game/team': return { key: gameKeys.team, fn: gameApi.team }
    case '/game/world': return { key: gameKeys.world, fn: gameApi.world }
    default: return null
  }
}

/** Код страниц игры — те же модули, что грузят ленивые маршруты (Vite отдаст один чанк). */
const SCREEN_CODE: Record<string, () => Promise<unknown>> = {
  '/game/city': () => import('@/pages/game/GameCityPage'),
  '/game/me': () => import('@/pages/game/MyTownPage'),
  '/game/rules': () => import('@/pages/game/RulesPage'),
}
const codeWarm = new Set<string>()

/** Заранее подгрузить экран игры: данные (если устарели) и код страницы (один раз). */
export function prefetchGameScreen(qc: QueryClient, to: string): void {
  const path = (to.replace(/[?#].*$/, '').replace(/\/+$/, '')) || '/'
  const d = screenData(path)
  if (d && typeof d.fn === 'function') {
    void qc.prefetchQuery({ queryKey: d.key, queryFn: d.fn as () => Promise<unknown>, staleTime: STALE })
  }
  const load = SCREEN_CODE[path]
  if (load && !codeWarm.has(path)) {
    codeWarm.add(path)
    load().catch(() => codeWarm.delete(path))
  }
}

/** <Link> экрана игры: prefetch при наведении/фокусе + переход View Transitions. */
export const GameLink = forwardRef<HTMLAnchorElement, LinkProps>(function GameLink(
  { to, onClick, onPointerEnter, onFocus, replace, state, ...rest },
  ref,
) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const path = typeof to === 'string' ? to : (to.pathname ?? '')
  const warm = () => { if (path) prefetchGameScreen(qc, path) }
  return (
    <Link
      ref={ref}
      to={to}
      replace={replace}
      state={state}
      {...rest}
      onPointerEnter={(e) => { onPointerEnter?.(e); warm() }}
      onFocus={(e) => { onFocus?.(e); warm() }}
      onClick={(e) => {
        onClick?.(e)
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return
        if ((rest.target && rest.target !== '_self') || rest.reloadDocument || !canViewTransition()) return
        e.preventDefault()
        gameTransition(navigate)(to, { replace, state })
      }}
    />
  )
})

export default GameLink
