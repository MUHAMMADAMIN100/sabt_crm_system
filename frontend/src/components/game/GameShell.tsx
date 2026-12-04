/**
 * «Игра» v3.1 (05.12.2026, владелец: «ощущение настоящей игры — на весь экран, без меню и шапки CRM,
 * без прокрутки, под картой ничего»). Оболочка всех маршрутов /game/* вместо Layout CRM.
 *
 * Весь экран (fixed inset-0, 100dvh), страница не прокручивается. Сверху тонкая панель:
 * «← CRM», вкладки игры (GAME_SUBNAV + gameLinkVisible), слот сцены (GameStage кладёт туда формат,
 * свои кнопки и «на весь экран»), слот GameBar (монеты, сундук дня) и «Сообщить о проблеме».
 * На телефоне (< 768 px) сверху — «←» (в CRM) и слоты, снизу — вкладки 52 px + safe-area
 * (вкладки tab:true, остальные — в «Ещё»; один лишний пункт — сразу вкладкой; подпись — short, если есть).
 * Панель на телефоне не прокручивается вбок: формат и «На весь экран» — одной кнопкой (GameStage).
 * Уведомления в игре — тёмные, по центру (AppToaster в App.tsx).
 * Страница — в <main>: карта занимает всё место (flex-1), страницы без карты прокручиваются внутри main.
 * Сохраняет то же, что Layout: сокет, «жив» сессии, отпуск → профиль, баннер «Войти как»,
 * поздравления, смену пароля, границу ошибок и ленивые страницы. API для страниц — SHELL.md.
 */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, MoreHorizontal } from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { useSocket } from '@/hooks/useSocket'
import useNarrow from '@/hooks/useNarrow'
import { PageLoader } from '@/components/ui'
import PageErrorBoundary from '@/components/layout/PageErrorBoundary'
import ImpersonationBanner from '@/components/layout/ImpersonationBanner'
import { AppGlobalOverlays, useSessionHeartbeat } from '@/components/layout/Layout'
import FeedbackButton from '@/components/feedback/FeedbackButton'
import GameLink from '@/lib/game/GameLink'
import { GAME_SUBNAV, gameLinkActive, gameLinkVisible, useGameBiz, type GameNavLink } from '@/lib/game/gameNav'
import { GameShellContext } from './GameHud'
import '@/pages/game/game.css'
import './gameShell.css'

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500'
const tipOf = (t: string, d: string) => ({ 'data-tip-t': t, 'data-tip': d })

/** Вкладки телефона: tab:true; остальные — в «Ещё», а если лишний один — он тоже вкладка. */
export function splitPhoneTabs(links: GameNavLink[]): { tabs: GameNavLink[]; more: GameNavLink[] } {
  const tabs = links.filter(l => l.tab)
  const more = links.filter(l => !l.tab)
  return more.length === 1 ? { tabs: [...tabs, ...more], more: [] } : { tabs, more }
}

function useBodyLock() {
  useEffect(() => {
    const html = document.documentElement.style
    const body = document.body.style
    const prev = [html.overflow, html.overscrollBehavior, body.overflow, body.overscrollBehavior]
    html.overflow = 'hidden'; html.overscrollBehavior = 'none'
    body.overflow = 'hidden'; body.overscrollBehavior = 'none'
    return () => { [html.overflow, html.overscrollBehavior, body.overflow, body.overscrollBehavior] = prev }
  }, [])
}

function MoreMenu({ links, pathname }: { links: GameNavLink[]; pathname: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const on = links.some(l => gameLinkActive(l, pathname))
  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      setOpen(false)
      box.current?.querySelector<HTMLElement>('button')?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div ref={box} className="relative flex flex-1">
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(o => !o)}
        className={`g-shell-tab ${on ? 'is-on' : ''} ${FOCUS}`}>
        <MoreHorizontal size={20} aria-hidden="true" />
        <span>Ещё</span>
      </button>
      {open && (
        <ul className="g-shell-more">
          {links.map(l => {
            const Icon = l.icon
            const cur = gameLinkActive(l, pathname)
            return (
              <li key={l.to}>
                <GameLink to={l.to} aria-current={cur ? 'page' : undefined} className={`g-shell-more-item ${cur ? 'is-on' : ''} ${FOCUS}`}>
                  <Icon size={18} aria-hidden="true" />{l.label}
                </GameLink>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default function GameShell() {
  const user = useAuthStore(s => s.user)
  const authenticated = useAuthStore(s => s.authenticated)
  const onVacation = useAuthStore(s => !!s.user?.vacation)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const phone = useNarrow(767)
  useSocket(authenticated ? 'cookie' : null)
  useSessionHeartbeat(authenticated ? 'cookie' : null)
  useBodyLock()

  const [barEl, setBarEl] = useState<HTMLElement | null>(null)
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null)
  const ctx = useMemo(() => ({ barEl, stageEl }), [barEl, stageEl])

  const biz = useGameBiz(user, true)
  const links = useMemo(() => GAME_SUBNAV.filter(l => gameLinkVisible(l, user, { biz })), [user, biz])
  const { tabs, more } = useMemo(() => splitPhoneTabs(links), [links])
  const feedback = !!user && !user.impersonator

  // В отпуске открыт только профиль — как в Layout.
  if (onVacation) return <Navigate to="/profile" replace />

  return (
    <div className="game-root g-shell app-shell" data-phone={phone ? '' : undefined}>
      <ImpersonationBanner />
      <header className="g-shell-bar">
        <Link to="/" className={`g-shell-crm ${FOCUS}`} aria-label="Выйти в CRM" {...tipOf('← CRM', 'Вернуться в CRM.')}>
          <ArrowLeft size={18} aria-hidden="true" />
          {/* телефон: только стрелка (место панели — сцене), подпись — в подсказке */}
          {!phone && <span aria-hidden="true">CRM</span>}
        </Link>
        {!phone && (
          <nav aria-label="Разделы игры" className="g-shell-tabs">
            {links.map(l => {
              const Icon = l.icon
              const on = gameLinkActive(l, pathname)
              return (
                <GameLink key={l.to} to={l.to} aria-current={on ? 'page' : undefined} className={`g-shell-toptab ${on ? 'is-on' : ''} ${FOCUS}`}>
                  <Icon size={16} aria-hidden="true" />
                  <span>{l.label}</span>
                </GameLink>
              )
            })}
          </nav>
        )}
        <div className="g-shell-spacer" />
        <div ref={setStageEl} className="g-shell-stage" />
        <div ref={setBarEl} className="g-shell-slot" />
        {feedback && !phone && (
          <FeedbackButton variant="inline" className={`g-shell-iconbtn ${FOCUS}`} />
        )}
      </header>

      <main className="g-shell-main">
        <GameShellContext.Provider value={ctx}>
          <PageErrorBoundary resetKey={pathname} onHome={() => navigate('/')}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </PageErrorBoundary>
        </GameShellContext.Provider>
      </main>

      {phone && (tabs.length > 0 || feedback) && (
        <nav aria-label="Разделы игры" className="g-shell-bottom">
          {tabs.map(l => {
            const Icon = l.icon
            const on = gameLinkActive(l, pathname)
            return (
              <GameLink key={l.to} to={l.to} aria-current={on ? 'page' : undefined} aria-label={l.short ? l.label : undefined}
                className={`g-shell-tab ${on ? 'is-on' : ''} ${FOCUS}`}>
                <Icon size={20} aria-hidden="true" />
                <span>{l.short ?? l.label}</span>
              </GameLink>
            )
          })}
          {more.length > 0 && <MoreMenu links={more} pathname={pathname} />}
          {feedback && (
            <FeedbackButton variant="inline" label="Отзыв" className={`g-shell-tab ${FOCUS}`} />
          )}
        </nav>
      )}

      <AppGlobalOverlays feedback={false} />
    </div>
  )
}
