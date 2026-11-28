import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { notificationsApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { useTranslation } from '@/i18n'
import { PageLoader, EmptyState } from '@/components/ui'
import { Bell, CheckCheck, Trash2, AlertTriangle, Clock, TrendingDown, UserX, DollarSign, ClipboardList, Crown, UserPlus, UserMinus } from 'lucide-react'
import { format } from 'date-fns'
import { Link } from 'react-router-dom'
import clsx from 'clsx'

// Типы уведомлений которые являются "негативными" (только для основателя)
const NEGATIVE_TYPES = [
  'task_overdue',
  'deadline_approaching',
  'deadline_tomorrow',
  'task_returned',
  'inactivity_24h',
  'payment_reminder',
  'project_overdue',
  'daily_uncompleted',
]

const NOTIFICATION_ICONS: Record<string, any> = {
  task_overdue: TrendingDown,
  deadline_approaching: Clock,
  deadline_tomorrow: Clock,
  task_returned: AlertTriangle,
  inactivity_24h: UserX,
  payment_reminder: DollarSign,
  project_overdue: AlertTriangle,
  daily_uncompleted: ClipboardList,
  manager_assigned: Crown,
  manager_removed: UserX,
  project_assigned: UserPlus,
  member_removed: UserMinus,
  default: Bell,
}

const NOTIFICATION_COLORS: Record<string, string> = {
  task_overdue: 'text-red-500 bg-red-50 dark:bg-red-900/20',
  deadline_approaching: 'text-surface-500 bg-surface-50 dark:bg-surface-900/20',
  deadline_tomorrow: 'text-surface-500 bg-surface-50 dark:bg-surface-900/20',
  task_returned: 'text-surface-600 bg-surface-50 dark:bg-surface-900/20',
  inactivity_24h: 'text-gray-500 bg-gray-100 dark:bg-gray-800',
  payment_reminder: 'text-red-600 bg-red-50 dark:bg-red-900/20',
  project_overdue: 'text-red-600 bg-red-50 dark:bg-red-900/20',
  daily_uncompleted: 'text-red-600 bg-red-50 dark:bg-red-900/20',
  manager_assigned: 'text-surface-600 bg-surface-50 dark:bg-surface-900/20',
  manager_removed: 'text-gray-500 bg-gray-100 dark:bg-gray-800',
  project_assigned: 'text-primary-600 bg-primary-50 dark:bg-primary-900/20',
  member_removed: 'text-gray-500 bg-gray-100 dark:bg-gray-800',
  default: 'text-primary-600 bg-primary-50 dark:bg-primary-900/20',
}

export default function NotificationsPage() {
  const qc = useQueryClient()
  const { t } = useTranslation()
  const user = useAuthStore(s => s.user)
  // Основатель по умолчанию видит только критические; «Показать все» —
  // разовое переключение на этот заход, без сохранения (28.11.2026).
  const [showAll, setShowAll] = useState(false)
  const isFounder = user?.role === 'founder'
  const criticalOnly = isFounder && !showAll

  const { data: notifications, isLoading, isError, refetch } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.list(),
  })
  // Сколько всего непрочитанных — тот же запрос, что у числа в меню
  // (27.11.2026). Список показывает последние 50, а основателю — только
  // критические, поэтому по одному списку не понять, есть ли что сбрасывать.
  const { data: unreadData } = useQuery({
    queryKey: ['unread-count'],
    queryFn: notificationsApi.unreadCount,
    staleTime: 30_000,
  })
  const unreadTotal = Math.max(0, Number(typeof unreadData === 'number' ? unreadData : unreadData?.count) || 0)

  const markRead = useMutation({
    mutationFn: notificationsApi.markRead,
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: ['notifications'] })
      const previous = qc.getQueryData(['notifications'])
      qc.setQueryData(['notifications'], (old: any[]) => old?.map((n: any) => n.id === id ? { ...n, isRead: true } : n) ?? [])
      qc.setQueryData(['unread-count'], (old: any) => ({ count: Math.max(0, (Number(typeof old === 'number' ? old : old?.count) || 0) - 1) }))
      return { previous }
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['notifications'], context?.previous)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['unread-count'] })
    },
  })
  const markAll = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ['notifications'] })
      const previous = qc.getQueryData(['notifications'])
      qc.setQueryData(['notifications'], (old: any[]) => old?.map((n: any) => ({ ...n, isRead: true })) ?? [])
      qc.setQueryData(['unread-count'], { count: 0 })
      return { previous }
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['notifications'], context?.previous)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['unread-count'] })
    },
  })
  const remove = useMutation({
    mutationFn: notificationsApi.remove,
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: ['notifications'] })
      const previous = qc.getQueryData(['notifications'])
      const notif = (previous as any[])?.find((n: any) => n.id === id)
      qc.setQueryData(['notifications'], (old: any[]) => old?.filter((n: any) => n.id !== id) ?? [])
      if (notif && !notif.isRead) {
        qc.setQueryData(['unread-count'], (old: any) => ({ count: Math.max(0, (Number(typeof old === 'number' ? old : old?.count) || 0) - 1) }))
      }
      return { previous }
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['notifications'], context?.previous)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['unread-count'] })
    },
  })

  if (isLoading) return <PageLoader />
  // Ошибка загрузки — не «уведомлений нет» (27.11.2026).
  if (isError && !notifications) {
    return (
      <div className="space-y-5 max-w-2xl">
        <h1 className="page-title">{t('notifications.title')}</h1>
        <EmptyState
          title="Не удалось загрузить уведомления"
          description="Проверьте связь и попробуйте ещё раз."
          action={<button type="button" onClick={() => refetch()} className="btn-secondary min-h-[44px]">Повторить</button>}
        />
      </div>
    )
  }

  // Для основателя — только негативные уведомления
  const filtered = criticalOnly
    ? (notifications || []).filter((n: any) => NEGATIVE_TYPES.includes(n.type))
    : (notifications || [])
  // Непрочитанные, которых в списке не видно: у основателя — обычные (не
  // критические). Число у пункта меню считает и их, и без кнопки «Отметить
  // все» его было нечем убрать (27.11.2026).
  const shownUnread = filtered.filter((n: any) => !n.isRead).length
  const hiddenUnread = Math.max(0, unreadTotal - shownUnread)

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title">{t('notifications.title')}</h1>
          {isFounder && (
            <div className="text-xs text-surface-500 dark:text-surface-400 mt-0.5 flex flex-wrap items-center gap-x-1">
              {criticalOnly && <AlertTriangle size={11} className="shrink-0 text-surface-400" />}
              <span>
                {criticalOnly
                  ? `Показаны только критические уведомления${hiddenUnread > 0 ? ` · не прочитано обычных: ${hiddenUnread}` : ''}`
                  : 'Показаны все уведомления'}
              </span>
              <button type="button" onClick={() => setShowAll(v => !v)}
                className="min-h-[44px] px-1 text-primary-600 dark:text-primary-400 hover:underline">
                {criticalOnly ? 'Показать все' : 'Только критические'}
              </button>
            </div>
          )}
        </div>
        {(shownUnread > 0 || unreadTotal > 0) && (
          <button type="button" onClick={() => markAll.mutate(undefined)} className="btn-secondary shrink-0 whitespace-nowrap text-xs">
            <CheckCheck size={14} /> {t('notifications.markAllRead')}
          </button>
        )}
      </div>

      {!filtered.length ? (
        <EmptyState
          title={criticalOnly ? 'Нет критических уведомлений' : t('notifications.noNotifications')}
          description={criticalOnly ? 'Все проекты и задачи в порядке' : t('notifications.noNotificationsDesc')}
        />
      ) : (
        <div className="space-y-2">
          {filtered.map((n: any) => {
            const IconComp = NOTIFICATION_ICONS[n.type] || NOTIFICATION_ICONS.default
            const colorClass = NOTIFICATION_COLORS[n.type] || NOTIFICATION_COLORS.default
            const isNegative = NEGATIVE_TYPES.includes(n.type)
            return (
              <div
                key={n.id}
                className={clsx(
                  'card flex items-start gap-3 sm:gap-4 transition-colors',
                  !n.isRead && isNegative
                    ? 'border-red-200 dark:border-red-900/50 bg-red-50/30 dark:bg-red-900/10'
                    : !n.isRead
                    ? 'border-primary-100 dark:border-primary-900/50 bg-primary-50/30 dark:bg-primary-900/10'
                    : '',
                )}
              >
                <div className={clsx('w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0', colorClass)}>
                  <IconComp size={16} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className={clsx('text-sm font-medium', !n.isRead ? 'text-surface-900 dark:text-surface-100' : 'text-surface-600 dark:text-surface-400')}>
                    {n.title}
                  </p>
                  <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">{n.message}</p>
                  {/* «Перейти» и дата — одной строкой: на телефоне так меньше переносов. */}
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    {n.link && (
                      <Link to={n.link} className="-my-1.5 py-1.5 text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline">
                        Перейти →
                      </Link>
                    )}
                    <span className="text-xs text-surface-400 dark:text-surface-500">
                      {format(new Date(n.createdAt), 'dd.MM.yyyy HH:mm')}
                    </span>
                  </div>
                </div>
                {/* На телефоне кнопки столбиком — тексту остаётся больше места. */}
                <div className="-my-1 -mr-1 flex flex-col gap-1 shrink-0 sm:my-0 sm:mr-0 sm:flex-row">
                  {!n.isRead && (
                    <button type="button" onClick={() => markRead.mutate(n.id)} aria-label="Отметить прочитанным" title="Отметить прочитанным"
                      className="p-2.5 sm:p-1.5 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg">
                      <CheckCheck size={14} className="text-primary-600 dark:text-primary-400" />
                    </button>
                  )}
                  <button type="button" onClick={() => remove.mutate(n.id)} aria-label="Удалить" title="Удалить"
                    className="p-2.5 sm:p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-red-400">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
