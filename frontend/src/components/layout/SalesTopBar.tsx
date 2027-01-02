// Короткое меню менеджера продаж на телефоне (решение владельца 25.12.2026).
//
// Внизу у менеджера только «Сегодня · Клиенты · + · Директ · Календарь» —
// шторки «Ещё» больше нет. То, что жило в ней и нужно каждый день, —
// уведомления, профиль, рабочая смена и «Выйти» — переехало в тонкую
// полосу сверху: маленький неяркий колокольчик и аватар. По аватару
// открывается шторка: профиль, смена, выход.
//
// NotifBell — тот же колокольчик в подвале бокового меню на компьютере.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { Bell, LogOut, X } from 'lucide-react'
import clsx from 'clsx'
import { useAuthStore } from '@/store/auth.store'
import { getUserPositionLabel } from '@/lib/permissions'
import { Avatar } from '@/components/ui'
import { useHistoryOverlay } from '@/lib/navMemory'
import ShiftButton from './ShiftButton'
import { isSalesMenuUser, useNotifUnread } from './navItems'

/** Колокольчик уведомлений: неяркий, число — нейтральное, без красного
 *  (владелец 25.12.2026: «кнопка маленькая, не так уведомление большое»).
 *  big — 44×44 для пальца на телефоне; иначе 32×32 в подвале меню. */
export function NotifBell({ count, big, onClick, className, replace }: {
  count: number; big?: boolean; onClick?: () => void; className?: string
  /** Из открытой шторки — заменить её шаг истории (как SheetLink в BottomNav). */
  replace?: boolean
}) {
  return (
    <NavLink
      to="/notifications"
      onClick={onClick}
      replace={replace}
      title="Уведомления"
      aria-label={count > 0 ? `Уведомления: ${count} новых` : 'Уведомления'}
      className={({ isActive }) => clsx(
        'relative shrink-0 flex items-center justify-center rounded-lg transition-colors',
        big ? 'w-11 h-11' : 'w-8 h-8',
        isActive
          ? 'text-[rgb(var(--sidebar-fg))] bg-white/[.08]'
          : 'text-[rgb(var(--sidebar-fg-dim))] hover:text-[rgb(var(--sidebar-fg))] hover:bg-white/5',
        className,
      )}
    >
      <Bell size={big ? 19 : 16} aria-hidden />
      {count > 0 && (
        <span aria-hidden className={clsx(
          'absolute min-w-[16px] h-4 px-1 rounded-full bg-surface-700 text-surface-100 text-[11px] leading-none font-semibold flex items-center justify-center',
          big ? 'top-1.5 right-1' : '-top-1 -right-1',
        )}>
          {count > 99 ? '99+' : count}
        </span>
      )}
    </NavLink>
  )
}

/** Полоса сверху на телефоне — только у менеджера с коротким меню. */
export default function SalesTopBar() {
  const user = useAuthStore(s => s.user)
  const logout = useAuthStore(s => s.logout)
  const location = useLocation()
  const unread = useNotifUnread()
  const [open, setOpen] = useState(false)
  // Шторка — шаг истории, как «Ещё» и «+»: системный «Назад» её закрывает.
  useHistoryOverlay('account', open ? '1' : null, v => setOpen(v === '1'))
  useEffect(() => { setOpen(false) }, [location.pathname])
  // Доступность (проверка 25.12.2026): при открытии фокус на «Закрыть»,
  // при закрытии — обратно на аватар; Escape закрывает шторку.
  const avatarBtn = useRef<HTMLButtonElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) {
      closeBtn.current?.focus()
      const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
      document.addEventListener('keydown', onKey)
      wasOpen.current = true
      return () => document.removeEventListener('keydown', onKey)
    }
    if (wasOpen.current) { wasOpen.current = false; avatarBtn.current?.focus() }
  }, [open])

  if (!user || user.vacation || !isSalesMenuUser(user)) return null

  return (
    <>
      <header className="lg:hidden shrink-0 flex items-center gap-1 h-12 pl-4 pr-1 bg-[rgb(var(--sidebar-bg))] border-b border-white/[.07]">
        <span className="flex items-baseline gap-0.5 select-none" aria-hidden>
          <span className="text-lg font-extrabold tracking-tight text-[rgb(var(--sidebar-fg))]" style={{ fontFamily: "'Arial Black', Arial, sans-serif" }}>sabt</span>
          <span className="text-lg font-extrabold tracking-tight text-[rgb(var(--sidebar-fg-dim))]" style={{ fontFamily: "'Arial Black', Arial, sans-serif" }}>.</span>
        </span>
        <span className="flex-1" />
        <NotifBell count={unread} big />
        <button
          ref={avatarBtn}
          type="button"
          onClick={() => setOpen(v => !v)}
          aria-label="Профиль, смена и выход"
          aria-expanded={open}
          aria-haspopup="dialog"
          className="w-11 h-11 shrink-0 rounded-lg flex items-center justify-center hover:bg-white/5"
        >
          <Avatar name={user.name} src={user.avatar} size={30} zoomable={false} />
        </button>
      </header>

      {open && createPortal(
        <div className="lg:hidden fixed inset-0 z-40" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <div role="dialog" aria-modal="true" aria-label="Профиль"
            className="absolute inset-x-0 bottom-0 rounded-t-[20px] bg-white dark:bg-surface-900 pb-[max(16px,env(safe-area-inset-bottom))]"
            onClick={e => e.stopPropagation()}>
            <div className="w-9 h-[5px] rounded-full bg-surface-300 dark:bg-surface-600 mx-auto my-2.5" />
            <div className="flex items-center px-4 pb-2">
              <b className="text-[15px] font-bold text-surface-900 dark:text-surface-100">Профиль</b>
              <button ref={closeBtn} type="button" onClick={() => setOpen(false)} aria-label="Закрыть"
                className="ml-auto -mr-1 w-11 h-11 rounded-xl bg-surface-100 dark:bg-surface-800 text-surface-500 flex items-center justify-center">
                <X size={17} aria-hidden />
              </button>
            </div>
            <div className="px-3 pb-1 space-y-2">
              <NavLink to="/profile" replace onClick={() => setOpen(false)}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-surface-200 bg-surface-50 p-2 dark:border-surface-700 dark:bg-surface-800">
                <Avatar name={user.name} src={user.avatar} size={36} zoomable={false} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[14px] font-semibold text-surface-900 dark:text-surface-100">{user.name}</b>
                  <span className="block truncate text-[12px] text-surface-500 dark:text-surface-400">{getUserPositionLabel(user)}</span>
                </span>
                <span aria-hidden className="pr-1 text-surface-300 dark:text-surface-600">›</span>
              </NavLink>
              {/* Рабочая смена — крупной кнопкой, как раньше в «Ещё». */}
              <ShiftButton variant="sheet" />
              <button type="button" onClick={() => { setOpen(false); logout() }}
                className="w-full min-h-[48px] rounded-xl flex items-center justify-center gap-2 text-[14px] font-semibold text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800">
                <LogOut size={16} aria-hidden />
                Выйти
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
