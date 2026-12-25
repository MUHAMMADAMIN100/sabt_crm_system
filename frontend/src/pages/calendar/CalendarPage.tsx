import { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { calendarApi, projectsApi, tasksApi, employeesApi, clientsApi } from '@/services/api.service'
import { samadClientsApi } from '@/services/samadClients.api'
import { useAuthStore } from '@/store/auth.store'
import { Modal } from '@/components/ui'
import { CollapsibleField } from '@/components/ui/CollapsibleField'
import { DatePicker } from '@/components/ui/DatePicker'
import { useTranslation } from '@/i18n'
import TaskForm from '@/components/tasks/TaskForm'
import { format, startOfMonth, endOfMonth, eachDayOfInterval, getDay, isSameDay, isToday, isSameMonth, subDays, addDays, startOfWeek, endOfWeek, addWeeks, subWeeks } from 'date-fns'
import { ru } from 'date-fns/locale'
import { ChevronLeft, ChevronRight, ChevronDown, Plus, X, User, Calendar as CalIcon, Flag, FolderKanban, Edit, Trash2, Lock, Briefcase, Globe, Check, Users as UsersIcon, ClipboardList, MapPin, Wallet, Phone, CalendarPlus } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { useUrlState } from '@/lib/urlState'
import { STATE_TONE } from '@/lib/salesStages'
import { clientBasesOf } from '@/lib/permissions'
import { isSalesMenuUser } from '@/components/layout/navItems'
import { useIsDesktop } from '@/components/sales/salesHooks'
import { LeadBaseContext, type LeadBase } from '@/components/sales/leadBase'
import { errorText, phoneHref } from '@/components/sales/leadUtils'
// Только тип: само окно итога грузится лениво (ниже).
import type { ResultLead } from '@/components/sales/ResultSheet'

// Окна менеджера продаж (25.12.2026) — грузятся только по нажатию.
const ResultSheet = lazy(() => import('@/components/sales/ResultSheet'))
const LeadPickerModal = lazy(() => import('@/components/sales/LeadPickerModal'))
const MeetingScheduleModal = lazy(() => import('@/components/sales/MeetingScheduleModal'))

// Светофорная палитра: 🟢 старт = успех, 🔴 финиш = закрытие/риск, 🟡 задача = в работе.
const TYPE_COLORS: Record<string, string> = {
  project_start: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-900/50',
  project_end:   'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-900/50',
  task:          'bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-400 border-surface-200 dark:border-surface-900/50',
  // Встреча с лидом — фиолетовая, как на «Сегодня», в «Клиентах» и в
  // карточке лида (STATE_TONE.meeting, 15.11.2026). Зелёной она путалась со
  // «Стартом проекта».
  client_meeting: `${STATE_TONE.meeting.badge} border-violet-200 dark:border-violet-800`,
  // 🟠 Повторный звонок клиенту — отдельная оранжевая отметка, чтобы менеджер
  // сразу видел: в этот день и час надо перезвонить.
  client_repeat_call: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300 border-orange-300 dark:border-orange-800',
  // 📸 Съёмка — оранжево-янтарная отметка, чтобы видеографы сразу видели день съёмки.
  shoot: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 border-amber-300 dark:border-amber-800',
}

/** Встреча — отдельный вид записи: своё время и место, поэтому в календаре
 *  она выделена цветом и значком, а не теряется среди задач. */
const MEETING_COLOR = 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300 border-primary-200 dark:border-primary-800'

/** Оплата клиента (решение владельца 12.10.2026): менеджер видит в календаре,
 *  когда клиент SMM-проекта должен заплатить. Цвет — по состоянию: ждём —
 *  акцентный, сегодня — янтарный, просрочена — красный, оплачена — серая и
 *  зачёркнута. Суммы в событии нет. */
const PAYMENT_COLORS: Record<string, string> = {
  wait:  'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300 border-primary-300 dark:border-primary-500 font-semibold',
  today: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 border-amber-300 dark:border-amber-600 font-semibold',
  late:  'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200 border-red-300 dark:border-red-700 font-semibold',
  paid:  'bg-transparent text-surface-500 dark:text-surface-400 border-surface-200 dark:border-surface-700 line-through',
}

/** Значок оплаты клиента: кошелёк, у оплаченной — зелёная галочка. */
function PayMark({ e, size }: { e: any; size: number }) {
  if (e.type !== 'client_payment') return null
  return e.payState === 'paid'
    ? <Check className="shrink-0 text-emerald-500" size={size} strokeWidth={3} />
    : <Wallet className="shrink-0" size={size} />
}

/** Цвет карточки события: встреча → свой, задача → по типу задачи. */
const eventColor = (e: any): string => {
  if (e.type === 'client_payment') return PAYMENT_COLORS[e.payState] || PAYMENT_COLORS.wait
  if (e.type === 'task' && e.kind === 'meeting') return MEETING_COLOR
  if (e.type === 'task' && e.scope) return SCOPE_COLORS[e.scope] || TYPE_COLORS.task
  return TYPE_COLORS[e.type] || 'bg-gray-100 text-gray-700'
}

// Scope чипы для задач — нужны для визуальной идентификации в календаре.
const SCOPE_COLORS: Record<string, string> = {
  personal: 'bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-400 border-surface-200 dark:border-surface-900/50',
  business: 'bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-400 border-surface-200 dark:border-surface-900/50',
  general:  'bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-400 border-surface-200 dark:border-surface-900/50',
}

const SCOPE_LABEL: Record<string, string> = {
  personal: '🔒 Личная',
  business: '💼 Для бизнеса',
  general:  '🌐 Общая',
}

type ScopeFilter = '' | 'personal' | 'business' | 'general'

/** Спокойные цвета менеджера продаж (решение владельца 25.12.2026: «ничего
 *  красного»): просроченная и сегодняшняя оплата выглядят как ожидаемая. */
const calmEventColor = (e: any): string =>
  e.type === 'client_payment' && (e.payState === 'late' || e.payState === 'today')
    ? PAYMENT_COLORS.wait
    : eventColor(e)

/** Прошло и не сделано (25.12.2026) — у менеджера такое событие бледнее.
 *  Событие без времени (полночь) считается прошедшим со следующего дня. */
export function isPastEvent(e: any, now: Date = new Date()): boolean {
  if (e.status === 'done' || e.payState === 'paid') return false
  const d = new Date(e.date)
  if (Number.isNaN(d.getTime())) return false
  if (d.getHours() === 0 && d.getMinutes() === 0) {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    return d.getTime() < start.getTime()
  }
  return d.getTime() < now.getTime()
}

/** Убирает служебную приставку из названия события клиента. */
const clientNameOf = (e: any): string =>
  String(e?.title || '').replace(/^(Встреча|Повторно позвонить):\s*/, '')

/** Тумблер «выполнено / не выполнено» — маленький круглый значок слева от
 *  названия события. Залитый зелёный, если задача done; иначе контурный,
 *  зеленеет при наведении. Рендерится внутри карточки-<button> события,
 *  поэтому оформлен как <span role="button"> (вложенный <button> невалиден). */
function TaskStatusToggle({ done, onToggle }: { done: boolean; onToggle: (e: React.SyntheticEvent) => void }) {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onToggle(e)
    }
  }
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={handleKeyDown}
      title={done ? 'Отметить как невыполненную' : 'Отметить как выполненную'}
      className={clsx(
        // after:-inset — увеличенная зона клика без изменения видимого кружка.
        'shrink-0 inline-flex items-center justify-center w-3.5 h-3.5 rounded-full border transition-colors relative after:absolute after:-inset-1.5 after:content-[\'\'] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500',
        done
          ? 'bg-green-500 border-green-500 text-white'
          : 'border-surface-300 dark:border-surface-600 text-transparent hover:border-green-500 hover:text-green-500',
      )}
    >
      <Check size={9} strokeWidth={3} />
    </span>
  )
}

export default function CalendarPage() {
  // Месяц/неделя, режим и фильтр «Тип» — в адресе с заменой шага (08.11.2026):
  // вернулись «Назад» из задачи или клиента — тот же месяц и тот же вид.
  // ?d=ГГГГ-ММ-ДД — опорный день (в месяце — его месяц, в неделе — его неделя);
  // сегодня в адрес не пишем.
  const [dParam, setDParam] = useUrlState<string>('d', '')
  const current = useMemo(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dParam)
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
      if (!Number.isNaN(d.getTime())) return d
    }
    return new Date()
  }, [dParam])
  const setCurrent = (next: Date) => setDParam(isToday(next) ? '' : format(next, 'yyyy-MM-dd'))
  const [selectedDay, setSelectedDay] = useState<Date | null>(null)
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [scopeParam, setScopeFilter] = useUrlState<ScopeFilter>('scope', '', ['', 'personal', 'business', 'general'])
  // Side modal для просмотра деталей задачи при клике на event.
  const [detailEventId, setDetailEventId] = useState<string | null>(null)
  // Карточка клиента прямо в календаре (клик по встрече).
  const [clientCardId, setClientCardId] = useState<string | null>(null)
  // База клиента (19.12.2026): сервер помечает встречи clientBase — клиент
  // Samad читается и правится через /samad-clients, у WeBrand всё как было.
  const [clientCardSamad, setClientCardSamad] = useState(false)
  // Edit-режим для founder: клик по своей задаче в календаре открывает
  // ту же FounderQuickTaskForm в режиме редактирования.
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null)
  // День, для которого открыт модал «все задачи дня» (клик по «+N ещё»).
  const [dayModalDate, setDayModalDate] = useState<Date | null>(null)
  // Час выбранного слота в недельном виде — для префилла времени задачи.
  const [selectedSlotHour, setSelectedSlotHour] = useState<number | null>(null)
  const { t } = useTranslation()
  const qc = useQueryClient()
  const user = useAuthStore(s => s.user)
  // Решение владельца 25.12.2026 (макет «Станет: календарь»): у менеджера
  // продаж календарь проще — по умолчанию неделя, без фильтра «Тип» и съёмок,
  // без красного; клик по встрече или звонку — панель «Выбрано» с «Записать
  // итог»; в шапке «Назначить встречу». У остальных ролей всё как было.
  const salesMenu = isSalesMenuUser(user)
  const isDesktop = useIsDesktop()
  // Режим календаря: месяц или неделя (с часовой сеткой).
  const [calView, setCalView] = useUrlState('view', salesMenu ? 'week' : 'month', ['month', 'week'] as const)
  const viewOptions: ReadonlyArray<readonly ['month' | 'week', string]> = salesMenu
    ? [['week', 'Неделя'], ['month', 'Месяц']]
    : [['month', 'Месяц'], ['week', 'Неделя']]
  // Выбранная встреча или звонок клиента (панель «Выбрано»).
  const [salesSel, setSalesSel] = useState<any | null>(null)
  // Окно «Записать итог» по выбранному событию.
  const [resultFor, setResultFor] = useState<{
    lead: ResultLead
    kind: 'meeting' | 'call'
    base: LeadBase
  } | null>(null)
  // «Назначить встречу»: сначала выбор клиента, потом дата и время.
  const [meetPick, setMeetPick] = useState(false)
  const [meetLead, setMeetLead] = useState<any | null>(null)
  const bases = user ? clientBasesOf(user as any) : { webrand: true, samad: false }
  const meetBase: LeadBase = !bases.webrand && bases.samad ? 'samad' : 'webrand'
  // Вторая роль тоже даёт управленческий уровень — зеркально RolesGuard бэка.
  const MANAGER_PLUS_ROLES = ['admin', 'founder', 'smm_director', 'dev_director']
  const isManagerPlus = MANAGER_PLUS_ROLES.includes(user?.role || '') || MANAGER_PLUS_ROLES.includes(user?.secondaryRole || '')
  // МП по продажам получают календарь как у основателя, но без типа «Общая».
  const isSalesManager = user?.role === 'sales_manager_smm' || user?.role === 'sales_manager_dev'
  // Проект-менеджер по разработке ведёт в календаре свои задачи: форма с
  // переключателем «Личная / Для бизнеса» (как у МП), без типа «Общая».
  const isPmDev = user?.role === 'pm_dev'
  const isFounderView = user?.role === 'founder'
    || isSalesManager || isPmDev
  // Роли, которые ведут в календаре СВОИ задачи: форма без типа «Общая»,
  // с выбором проекта и без пометки «от основателя».
  const ownTasksCreator = isSalesManager || isPmDev
  // «Общие» у этих ролей скрыты — по старой ссылке ?scope=general покажем «Все».
  // У менеджера продаж фильтра «Тип» нет (25.12.2026) — показываем всё.
  const scopeFilter: ScopeFilter = salesMenu ? '' : ownTasksCreator && scopeParam === 'general' ? '' : scopeParam
  // Рядовой сотрудник ведёт в календаре СВОЁ расписание: создаёт задачи и
  // встречи себе. Тип «Личная» зафиксирован, поэтому выбора исполнителя в
  // форме нет — раздавать работу коллегам из календаря по-прежнему могут
  // только руководители и менеджеры продаж.
  const isSelfOnlyCreator = !isManagerPlus && !isFounderView
  // Создавать может любой сотрудник: сервер это и так разрешает
  // (tasks.create есть у всех ролей), а интерфейс кнопку прятал.
  const canCreate = true

  // Диапазон загрузки событий зависит от режима: месяц или неделя.
  const periodStart = calView === 'week'
    ? startOfWeek(current, { weekStartsOn: 1 })
    : startOfMonth(current)
  const periodEnd = calView === 'week'
    ? endOfWeek(current, { weekStartsOn: 1 })
    : endOfMonth(current)
  const from = format(periodStart, 'yyyy-MM-dd')
  const to = format(periodEnd, 'yyyy-MM-dd')

  const { data: events } = useQuery({
    queryKey: ['calendar', from, to, scopeFilter],
    queryFn: () => calendarApi.events({
      from, to,
      ...(scopeFilter && { scope: scopeFilter }),
    }),
    // Смена месяца — прежняя сетка остаётся, пока не придёт новая.
    placeholderData: keepPreviousData,
  })
  const { data: projects } = useQuery({ queryKey: ['projects'], queryFn: () => projectsApi.list(), enabled: isManagerPlus || isFounderView })
  const { data: employees } = useQuery({ queryKey: ['employees'], queryFn: () => employeesApi.list(), enabled: isManagerPlus || isFounderView })

  const createTask = useMutation({
    mutationFn: tasksApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
      setShowTaskForm(false)
      toast.success(t('tasks.created'))
    },
    onError: () => toast.error(t('common.error')),
  })

  // Полная задача для prefill edit-формы (нужны assignees + scope).
  const { data: editingTaskFull } = useQuery({
    queryKey: ['task', editingTaskId],
    queryFn: () => tasksApi.get(editingTaskId!),
    enabled: !!editingTaskId,
  })

  // Сохранение из edit-формы founder
  const editTaskMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => tasksApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
      qc.invalidateQueries({ queryKey: ['task', editingTaskId] })
      // Принудительный refetch — карточка в календаре должна сразу
      // перекраситься в цвет нового типа задачи (scope), а не ждать
      // следующего визита. invalidate помечает stale, refetch тянет
      // данные немедленно.
      qc.refetchQueries({ queryKey: ['calendar'], type: 'active' })
      setEditingTaskId(null)
      toast.success('Изменения сохранены')
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || t('common.error')),
  })

  // Удаление задачи из edit-формы календаря
  const deleteTaskMut = useMutation({
    mutationFn: (id: string) => tasksApi.remove(id, 'Удалено из календаря'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
      setEditingTaskId(null)
      toast.success('Задача удалена')
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || t('common.error')),
  })

  // Подтверждение задачи на проверке — основатель/со-основатель видит её в
  // календаре и может одобрить прямо из drawer-а или из edit-модалки.
  const approveTaskMut = useMutation({
    mutationFn: (id: string) => tasksApi.approve(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
      qc.invalidateQueries({ queryKey: ['task', editingTaskId] })
      setEditingTaskId(null)
      setDetailEventId(null)
      toast.success('Задача подтверждена')
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || t('common.error')),
  })

  /** Статусы, при которых задача ждёт подтверждения основателем.
   *  Wave 11: 4-статусная модель — IN_PROGRESS и есть «ждёт». */
  const isApprovableStatus = (status?: string) =>
    !!status && status === 'in_progress'
  /** Может ли текущий пользователь подтверждать задачи. */
  const canApprove = ['founder', 'admin'].includes(user?.role || '')

  /** Может ли текущий пользователь переключать статус задачи одним кликом
   *  прямо на карточке события в календаре. Зеркалит серверные правила
   *  PATCH /tasks/:id (иначе тумблер будет упираться в 403). */
  const canToggleTask = (e: any) =>
    e.type === 'task' && !!e.taskId && (e.assigneeId === user?.id || e.createdById === user?.id || isManagerPlus)

  // Смена статуса задачи прямо из модалки на Календаре. Инвалидируем
  // все ключи где задача отображается — статус виден синхронно в Проекте,
  // на странице Задач, в Календаре и в карточке задачи.
  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      tasksApi.update(id, { status }),
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: ['calendar', from, to, scopeFilter] })
      const previous = qc.getQueryData(['calendar', from, to, scopeFilter])
      qc.setQueryData(['calendar', from, to, scopeFilter], (old: any[]) => {
        if (!Array.isArray(old)) return old
        return old.map((ev: any) =>
          ev.taskId === id
            ? { ...ev, status, progress: status === 'done' ? 100 : status === 'in_progress' ? 50 : 0 }
            : ev,
        )
      })
      return { previous }
    },
    onError: (err: any, _vars, ctx) => {
      qc.setQueryData(['calendar', from, to, scopeFilter], ctx?.previous)
      // Сообщение бэка важно: например «Загрузите результат работы…» —
      // без него исполнитель не поймёт, почему галочка «откатилась».
      toast.error(err?.response?.data?.message || 'Не удалось изменить статус')
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
      qc.invalidateQueries({ queryKey: ['task', editingTaskId] })
      qc.invalidateQueries({ queryKey: ['tasks-stats'] })
      qc.invalidateQueries({ queryKey: ['my-tasks'] })
      qc.invalidateQueries({ queryKey: ['project'] })
      toast.success('Статус обновлён')
    },
  })

  // Drag-and-drop: при сбросе задачи на другой день — обновляем deadline.
  const updateTask = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => tasksApi.update(id, data),
    onMutate: async ({ id, data }) => {
      // Оптимистично обновляем event в кеше — мгновенный visual feedback.
      await qc.cancelQueries({ queryKey: ['calendar'] })
      const previous = qc.getQueryData(['calendar', from, to, scopeFilter])
      qc.setQueryData(['calendar', from, to, scopeFilter], (old: any[]) => {
        if (!Array.isArray(old)) return old
        return old.map((e: any) =>
          e.taskId === id ? { ...e, date: data.deadline } : e,
        )
      })
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      qc.setQueryData(['calendar', from, to, scopeFilter], ctx?.previous)
      toast.error('Не удалось перенести задачу')
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
    },
  })

  // Перенос встречи клиента: меняем nextContactAt в карточке клиента.
  // База клиентов и KPI встреч обновятся; календарь — оптимистично.
  const moveMeeting = useMutation({
    mutationFn: ({ id, nextContactAt, samad }: { id: string; nextContactAt: string; samad?: boolean }) =>
      samad ? samadClientsApi.update(id, { nextContactAt }) : clientsApi.update(id, { nextContactAt }),
    onMutate: async ({ id, nextContactAt }) => {
      await qc.cancelQueries({ queryKey: ['calendar'] })
      const previous = qc.getQueryData(['calendar', from, to, scopeFilter])
      qc.setQueryData(['calendar', from, to, scopeFilter], (old: any[]) => {
        if (!Array.isArray(old)) return old
        return old.map((e: any) =>
          e.clientId === id ? { ...e, date: nextContactAt, startDate: nextContactAt } : e,
        )
      })
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      qc.setQueryData(['calendar', from, to, scopeFilter], ctx?.previous)
      toast.error('Не удалось перенести встречу')
    },
    onSuccess: (_saved, vars) => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      if (vars.samad) {
        qc.invalidateQueries({ queryKey: ['samad-clients'] })
      } else {
        qc.invalidateQueries({ queryKey: ['clients'] })
        qc.invalidateQueries({ queryKey: ['sales-kpi'] })
      }
      toast.success('Встреча перенесена')
    },
  })

  // Personal view: пользователь видит на календаре ТОЛЬКО свои задачи
  // (где он исполнитель или создатель). Без старт/конец проектов и без чужих
  // задач команды. См. оригинальный комментарий выше.
  const PERSONAL_VIEW_ROLES = [
    'founder', 'developer', 'videographer', 'smm_specialist',
    'video_editor', 'employee', 'sales_manager_smm', 'sales_manager_dev',
    // ПМ по разработке ведёт личный календарь: только свои задачи (где он
    // исполнитель или автор), без чужих задач команды.
    'pm_dev',
  ]
  // Руководитель разработки второй ролью (dev_director у Сабрины) видит
  // командный календарь, а не только личный: бэк уже отдаёт задачи и вехи
  // всех проектов направления. Основателя не трогаем — его личный вид
  // задуман (он тоже в обоих списках).
  const isPersonalView = PERSONAL_VIEW_ROLES.includes(user?.role || '') && user?.secondaryRole !== 'dev_director'

  const projectEvents = (events || []).filter((e: any) => {
    // Встречи и перезвоны по закрытым лидам (выиграно / проиграно) не
    // показываем — сервер их уже не отдаёт, это страховка для старого ответа
    // (SALES_SPEC §4, 15.11.2026).
    if ((e.type === 'client_meeting' || e.type === 'client_repeat_call') && (e.status === 'won' || e.status === 'lost')) return false
    if (isPersonalView) {
      // МП по продажам — встречи с клиентами из онбординга всегда показываем.
      if (e.type === 'client_meeting' || e.type === 'client_repeat_call') return true
      // Съёмки — общий график, показываем всем (видеографам в т.ч.), кроме
      // менеджера продаж (25.12.2026): ему съёмки не нужны.
      if (e.type === 'shoot') return !salesMenu
      // Оплаты клиентов: сервер отдаёт менеджеру только его проекты.
      if (e.type === 'client_payment') return true
      if (e.type !== 'task') return false
      return e.assigneeId === user?.id || e.createdById === user?.id
    }
    return e.type === 'project_start' || e.type === 'project_end' || e.type === 'task'
      || e.type === 'client_meeting' || e.type === 'client_repeat_call' || e.type === 'shoot'
      || e.type === 'client_payment'
  })

  const eventsForDay = (day: Date) =>
    projectEvents.filter((e: any) => isSameDay(new Date(e.date), day))

  // Цвет события: у менеджера — спокойный, прошедшее бледнее (25.12.2026).
  const colorOf = (e: any): string =>
    salesMenu ? clsx(calmEventColor(e), isPastEvent(e) && 'opacity-60') : eventColor(e)

  const monthStart = startOfMonth(current)
  const monthEnd = endOfMonth(current)
  const days = eachDayOfInterval({ start: monthStart, end: monthEnd })
  const startPad = (getDay(monthStart) + 6) % 7
  const endPad = (7 - ((getDay(monthEnd) + 6) % 7) - 1 + 7) % 7
  const prevDays = startPad > 0
    ? eachDayOfInterval({ start: subDays(monthStart, startPad), end: subDays(monthStart, 1) })
    : []
  const nextDays = endPad > 0
    ? eachDayOfInterval({ start: addDays(monthEnd, 1), end: addDays(monthEnd, endPad) })
    : []
  const gridDays = [...prevDays, ...days, ...nextDays]

  const weekDaysArr = t('calendar.weekDays')
  const weekDays = Array.isArray(weekDaysArr) ? weekDaysArr : ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

  const handleDayClick = (day: Date) => {
    if (!canCreate) return
    setSelectedDay(day)
    setSelectedSlotHour(null)
    setShowTaskForm(true)
  }

  // Клик по часовому слоту в недельном виде — создаём задачу на это время.
  const handleSlotClick = (day: Date, hour: number) => {
    if (!canCreate) return
    setSelectedDay(day)
    setSelectedSlotHour(hour)
    setShowTaskForm(true)
  }

  const navigate = useNavigate()
  // Открытие события: МП по СММ — переход на подробную страницу задачи;
  // своя задача founder'а → edit-форма; иначе → side drawer.
  const openEvent = (e: any) => {
    // Менеджер продаж (25.12.2026): встреча или звонок — панель «Выбрано».
    if (salesMenu && (e.type === 'client_meeting' || e.type === 'client_repeat_call') && e.clientId) {
      setSalesSel(e)
      return
    }
    if ((e.type === 'client_meeting' || e.type === 'client_repeat_call') && e.clientId) {
      // Карточка клиента прямо в календаре — без перехода на Базу клиентов.
      setClientCardId(e.clientId)
      setClientCardSamad(e.clientBase === 'samad')
      return
    }
    if (e.type === 'client_payment') {
      if (e.link) navigate(e.link)
      return
    }
    if (e.type === 'task') {
      if (user?.role === 'sales_manager_smm' && e.taskId) {
        navigate(`/tasks/${e.taskId}`)
        return
      }
      const isOwnTask = e.taskId && (e.createdById === user?.id || e.assigneeId === user?.id)
      // Свою задачу редактируют по клику и менеджерские роли (рук. СММ /
      // рук. видео), не только основатель и МП — CRUD своих задач.
      if ((isFounderView || isManagerPlus || isSelfOnlyCreator) && isOwnTask) setEditingTaskId(e.taskId)
      else setDetailEventId(e.id)
    } else if (e.link) {
      // Переход внутри CRM — через роутер: «Назад» возвращает в календарь
      // без перезагрузки всего приложения (08.11.2026).
      if (/^https?:\/\//.test(e.link)) window.location.href = e.link
      else navigate(e.link)
    }
  }

  // «Записать итог» и «Открыть карточку» из панели «Выбрано» (25.12.2026).
  const recordResult = (e: any, c: any) => {
    if (!isDesktop) setSalesSel(null)
    // Время встречи передаём окну: по нему оно понимает, что встреча
    // «сегодня или раньше», и не переписывает nextContactAt (25.12.2026).
    // Этап — этап лида, а не статус события календаря.
    const meetingAt: string | null = c?.nextContactAt ?? (e.type === 'client_meeting' ? e.date ?? null : null)
    setResultFor({
      lead: { id: e.clientId, name: c?.name || clientNameOf(e), status: c?.status || 'new', contactPhone: c?.contactPhone ?? null, nextContactAt: meetingAt },
      kind: e.type === 'client_meeting' ? 'meeting' : 'call',
      base: e.clientBase === 'samad' ? 'samad' : 'webrand',
    })
  }
  const openLeadCard = (e: any) => {
    setSalesSel(null)
    navigate(`${e.clientBase === 'samad' ? '/clients/samad' : '/clients'}?id=${e.clientId}`)
  }
  const afterResult = () => {
    setResultFor(null)
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }

  // Drag handlers — переносим задачу на другой день при drop.
  const [draggingEventId, setDraggingEventId] = useState<string | null>(null)
  const [dragOverDay, setDragOverDay] = useState<string | null>(null)

  const handleDragStart = (e: React.DragEvent, event: any) => {
    const canDrag = (event.type === 'task' && event.taskId)
      || (event.type === 'client_meeting' && event.clientId)
    if (!canDrag) {
      e.preventDefault()
      return
    }
    setDraggingEventId(event.id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', event.id)
  }
  const handleDragEnd = () => {
    setDraggingEventId(null)
    setDragOverDay(null)
  }
  const handleDayDragOver = (e: React.DragEvent, day: Date) => {
    if (!draggingEventId) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOverDay(format(day, 'yyyy-MM-dd'))
  }
  const handleDayDragLeave = (day: Date) => {
    if (dragOverDay === format(day, 'yyyy-MM-dd')) setDragOverDay(null)
  }
  const handleDayDrop = (e: React.DragEvent, day: Date) => {
    e.preventDefault()
    setDragOverDay(null)
    const eventId = e.dataTransfer.getData('text/plain')
    setDraggingEventId(null)
    if (!eventId) return
    const evt = projectEvents.find((ev: any) => ev.id === eventId)
    if (!evt) return
    const oldDate = new Date(evt.date)
    if (isSameDay(oldDate, day)) return
    // Сохраняем ВРЕМЯ — меняем только дату.
    const newDate = new Date(day)
    newDate.setHours(oldDate.getHours(), oldDate.getMinutes(), 0, 0)

    if (evt.type === 'client_meeting' && evt.clientId) {
      // Перенос встречи → пишем новую дату/время в карточку клиента
      // (nextContactAt). База клиентов и календарь обновятся.
      moveMeeting.mutate({ id: evt.clientId, nextContactAt: newDate.toISOString(), samad: evt.clientBase === 'samad' })
      return
    }
    if (evt.type === 'task' && evt.taskId) {
      updateTask.mutate({ id: evt.taskId, data: { deadline: newDate.toISOString() } })
    }
  }

  const detailEvent = detailEventId
    ? projectEvents.find((e: any) => e.id === detailEventId) || null
    : null

  // Дедлайн для формы создания: дата выбранного дня + час слота (если задан
  // через недельный вид). FounderQuickTaskForm разберёт дату и время.
  const createInitialDeadline = selectedDay
    ? (selectedSlotHour != null
        ? `${format(selectedDay, 'yyyy-MM-dd')}T${String(selectedSlotHour).padStart(2, '0')}:00`
        : format(selectedDay, 'yyyy-MM-dd'))
    : undefined

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="page-title">{t('calendar.title')}</h1>
        {/* На телефоне: первая строка — «Месяц/Неделя» и «Сегодня», вторая —
            месяц со стрелками во всю ширину. Раньше стрелки и название
            разъезжались по трём строкам. */}
        <div className="flex items-center gap-3 flex-wrap max-sm:w-full">
          {/* Переключатель режима: Месяц / Неделя */}
          <div className="flex gap-1 bg-surface-100 dark:bg-surface-700 p-1 rounded-full">
            {viewOptions.map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={calView === v}
                onClick={() => setCalView(v)}
                className={clsx(
                  'px-3 py-1.5 sm:py-1 text-xs font-semibold rounded-full transition-colors',
                  calView === v
                    ? 'bg-primary-600 text-white'
                    : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200',
                )}
              >{label}</button>
            ))}
          </div>
          <div className="flex items-center gap-3 max-sm:order-last max-sm:w-full">
          <button
            onClick={() => setCurrent(calView === 'week'
              ? subWeeks(current, 1)
              : new Date(current.getFullYear(), current.getMonth() - 1))}
            className="w-9 h-9 flex items-center justify-center rounded-full bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/30 transition-colors"
            aria-label="Назад"
          >
            <ChevronLeft size={16} />
          </button>
          {/* Заглавная только у месяца: «capitalize» делал «2026 Г.». */}
          <span className="text-sm font-semibold min-w-[140px] max-sm:min-w-0 max-sm:flex-1 text-center text-surface-900 dark:text-surface-100">
            {calView === 'week'
              ? `${format(periodStart, 'd MMM', { locale: ru })} – ${format(periodEnd, 'd MMM', { locale: ru })}`
              : (m => m.charAt(0).toUpperCase() + m.slice(1))(`${format(current, 'LLLL yyyy', { locale: ru })} г.`)}
          </span>
          <button
            onClick={() => setCurrent(calView === 'week'
              ? addWeeks(current, 1)
              : new Date(current.getFullYear(), current.getMonth() + 1))}
            className="w-9 h-9 flex items-center justify-center rounded-full bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/30 transition-colors"
            aria-label="Вперёд"
          >
            <ChevronRight size={16} />
          </button>
          </div>
          <button
            onClick={() => setCurrent(new Date())}
            className="max-sm:ml-auto px-4 py-1.5 text-sm font-semibold rounded-full bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/30 transition-colors"
          >
            Сегодня
          </button>
          {/* Менеджер продаж (25.12.2026): встречу назначают прямо отсюда. */}
          {salesMenu && (
            <button type="button" onClick={() => setMeetPick(true)} className="btn-primary min-h-[36px] max-sm:min-h-[44px] max-sm:w-full">
              <CalendarPlus size={16} aria-hidden="true" /> Назначить встречу
            </button>
          )}
        </div>
      </div>

      {/* Фильтр по типу задачи: Личные / Бизнес / Общие.
          Заменил собой старый фильтр по проектам — для founder/co_founder
          именно эта классификация важна, не проекты. */}
      {!salesMenu && (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-surface-500 dark:text-surface-400 mr-1">Тип:</span>
        {[
          { value: '' as ScopeFilter, label: 'Все', icon: null },
          { value: 'personal' as ScopeFilter, label: 'Личные',     icon: <Lock size={11} /> },
          { value: 'business' as ScopeFilter, label: 'Для бизнеса', icon: <Briefcase size={11} /> },
          { value: 'general'  as ScopeFilter, label: 'Общие',      icon: <Globe size={11} /> },
        ].filter(opt => !ownTasksCreator || opt.value !== 'general').map(opt => (
          <button
            key={opt.value || 'all'}
            onClick={() => setScopeFilter(opt.value)}
            className={clsx(
              'inline-flex items-center gap-1 px-3 py-1.5 sm:py-1 rounded-full text-xs font-medium transition-colors',
              scopeFilter === opt.value
                ? 'bg-primary-600 text-white'
                : 'bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-600',
            )}
          >
            {opt.icon}{opt.label}
          </button>
        ))}
      </div>
      )}

      {/* У менеджера на компьютере справа — панель «Выбрано» (25.12.2026). */}
      <div className={clsx(salesMenu && isDesktop && 'grid grid-cols-[minmax(0,1fr)_320px] items-start gap-4')}>
      <div className="min-w-0 space-y-5">
      {calView === 'week' ? (salesMenu && !isDesktop ? (
        <SalesDayList
          weekStart={periodStart}
          current={current}
          events={projectEvents}
          colorOf={colorOf}
          onPickDay={setCurrent}
          onEventClick={openEvent}
          onAddTask={() => handleDayClick(current)}
        />
      ) : (
        <WeekView
          weekStart={periodStart}
          events={projectEvents}
          canCreate={canCreate}
          onSlotClick={handleSlotClick}
          onEventClick={openEvent}
          onMoveEvent={(evt, day, hour) => {
            if (!evt.taskId) return
            const oldDate = new Date(evt.date)
            const newDeadline = new Date(day)
            newDeadline.setHours(hour, oldDate.getMinutes() || 0, 0, 0)
            updateTask.mutate({ id: evt.taskId, data: { deadline: newDeadline.toISOString() } })
          }}
          canToggle={canToggleTask}
          onToggleStatus={(e) => statusMut.mutate({ id: e.taskId, status: e.status === 'done' ? 'in_progress' : 'done' })}
          colorOf={colorOf}
          calm={salesMenu}
        />
      )) : (
      <>
      {/* ─── DESKTOP: grid 7 columns (sm and up) ─────────────────── */}
      <div className="hidden sm:block">
        <div className="grid grid-cols-7 mb-2 px-1">
          {weekDays.map((d: string) => (
            <div key={d} className="text-xs font-medium text-surface-400 dark:text-surface-500 py-1">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-2">
          {gridDays.map(day => {
            const today = isToday(day)
            const inMonth = isSameMonth(day, current)
            const dayEvents = eventsForDay(day)
            const dayKey = format(day, 'yyyy-MM-dd')
            const isDropTarget = dragOverDay === dayKey
            return (
              <div
                key={day.toISOString()}
                onClick={() => handleDayClick(day)}
                onDragOver={(e) => handleDayDragOver(e, day)}
                onDragLeave={() => handleDayDragLeave(day)}
                onDrop={(e) => handleDayDrop(e, day)}
                className={clsx(
                  'min-h-[120px] rounded-2xl border p-3 transition-all group flex flex-col',
                  inMonth
                    ? 'bg-surface-50 dark:bg-surface-800 border-surface-200 dark:border-surface-700'
                    : 'bg-primary-50/40 dark:bg-primary-900/10 border-primary-100/60 dark:border-primary-900/30',
                  today && 'bg-primary-50 dark:bg-primary-900/20 border-primary-200 dark:border-primary-800',
                  canCreate && inMonth && 'cursor-pointer hover:border-primary-300 dark:hover:border-primary-700 hover:shadow-sm',
                  canCreate && !inMonth && 'cursor-pointer hover:bg-primary-50/70 dark:hover:bg-primary-900/20',
                  isDropTarget && 'ring-2 ring-primary-500 ring-offset-2 ring-offset-white dark:ring-offset-surface-900 scale-[1.02] shadow-lg',
                )}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={clsx(
                    'text-sm leading-none',
                    today
                      ? 'text-primary-600 dark:text-primary-400 font-bold'
                      : inMonth
                        ? 'text-surface-700 dark:text-surface-200 font-medium'
                        : 'text-surface-400 dark:text-surface-500',
                  )}>{format(day, 'd')}</span>
                  {/* Подпись нейтральная: в форме выбирается вид записи —
                      задача или встреча. */}
                  {canCreate && inMonth && (
                    <span className="flex items-center gap-0.5 text-[10px] text-primary-600 dark:text-primary-400 opacity-0 group-hover:opacity-100 transition-opacity font-medium" title="Кликните, чтобы создать задачу или встречу">
                      <Plus size={12} /> создать
                    </span>
                  )}
                </div>
                <div className="space-y-1 mt-1">
                  {/* Показываем ВСЕ события дня (без «+N ещё»). Ячейка
                      растягивается по высоте под содержимое. */}
                  {dayEvents.map((e: any) => {
                    const colorClass = colorOf(e)
                    // Перетаскивать можно задачи и встречи клиентов.
                    const isDraggable = (e.type === 'task' && !!e.taskId)
                      || (e.type === 'client_meeting' && !!e.clientId)
                    return (
                      <button
                        key={e.id}
                        type="button"
                        draggable={isDraggable}
                        onDragStart={(ev) => handleDragStart(ev, e)}
                        onDragEnd={handleDragEnd}
                        onClick={ev => { ev.stopPropagation(); openEvent(e) }}
                        title={e.title}
                        className={clsx(
                          'flex items-center gap-1 w-full text-left text-[11px] px-1.5 py-0.5 rounded border font-medium transition-opacity',
                          colorClass,
                          isDraggable && 'cursor-grab active:cursor-grabbing',
                          draggingEventId === e.id && 'opacity-40',
                          e.status === 'done' && 'opacity-60 line-through',
                        )}
                      >
                        {canToggleTask(e) && (
                          <TaskStatusToggle
                            done={e.status === 'done'}
                            onToggle={(ev) => {
                              ev.stopPropagation()
                              statusMut.mutate({ id: e.taskId, status: e.status === 'done' ? 'in_progress' : 'done' })
                            }}
                          />
                        )}
                        {(e.kind === 'meeting' || e.type === 'client_meeting') && <UsersIcon className="shrink-0" size={9} />}
                        <PayMark e={e} size={9} />
                        {e.scope === 'personal' && <Lock className="shrink-0" size={9} />}
                        <span className="truncate flex-1 min-w-0">{e.title}</span>
                        {/* Прогресс % — только для основателя/сооснователя. */}
                        {isFounderView && e.type === 'task' && typeof e.progress === 'number' && (
                          <span className={clsx(
                            'shrink-0 text-[9px] font-bold px-1 rounded',
                            e.progress >= 100
                              ? 'bg-green-500/20 text-green-700 dark:text-green-300'
                              : e.progress > 0
                                ? 'bg-surface-500/20 text-surface-700 dark:text-surface-300'
                                : 'bg-surface-400/20 text-surface-500 dark:text-surface-400',
                          )}>
                            {e.progress}%
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* ─── MOBILE: vertical day list (sm and below) ─────────────── */}
      <div className="sm:hidden card p-0 divide-y divide-surface-100 dark:divide-surface-700">
        {days.map(day => {
          const today = isToday(day)
          const dayEvents = eventsForDay(day)
          const dow = (getDay(day) + 6) % 7
          return (
            <div
              key={day.toISOString()}
              onClick={() => handleDayClick(day)}
              className={clsx(
                'flex items-stretch gap-3 p-3 transition-colors',
                canCreate && 'cursor-pointer active:bg-surface-50 dark:active:bg-surface-700/40',
              )}
            >
              <div className={clsx(
                'shrink-0 w-12 rounded-xl flex flex-col items-center justify-center text-center px-1 py-1.5',
                today
                  ? 'bg-primary-600 text-white shadow-sm'
                  : 'bg-surface-50 dark:bg-surface-700/40 text-surface-700 dark:text-surface-300',
              )}>
                <span className="text-lg font-bold leading-none">{format(day, 'd')}</span>
                <span className={clsx(
                  'text-[10px] uppercase mt-0.5',
                  today ? 'text-white/80' : 'text-surface-400 dark:text-surface-500',
                )}>
                  {weekDays[dow]}
                </span>
              </div>
              <div className="flex-1 flex items-center min-w-0">
                {dayEvents.length === 0 ? (
                  <span className="text-sm text-surface-400 dark:text-surface-500">—</span>
                ) : (
                  <div className="flex flex-col gap-1 w-full">
                    {dayEvents.map((e: any) => {
                      const colorClass = colorOf(e)
                      return (
                        <button
                          key={e.id}
                          type="button"
                          onClick={ev => { ev.stopPropagation(); openEvent(e) }}
                          className={clsx(
                            'flex items-center gap-1 text-left text-xs px-2 py-1 rounded border font-medium',
                            colorClass,
                            e.status === 'done' && 'opacity-60 line-through',
                          )}
                        >
                          {canToggleTask(e) && (
                            <TaskStatusToggle
                              done={e.status === 'done'}
                              onToggle={(ev) => {
                                ev.stopPropagation()
                                statusMut.mutate({ id: e.taskId, status: e.status === 'done' ? 'in_progress' : 'done' })
                              }}
                            />
                          )}
                          {(e.kind === 'meeting' || e.type === 'client_meeting') && <UsersIcon className="shrink-0" size={10} />}
                          <PayMark e={e} size={10} />
                          {e.scope === 'personal' && <Lock className="shrink-0" size={10} />}
                          <span className="truncate flex-1 min-w-0">{e.title}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      </>
      )}
      </div>
      {salesMenu && isDesktop && (
        <SalesEventPanel event={salesSel} onRecord={recordResult} onOpenCard={openLeadCard} onClose={() => setSalesSel(null)} />
      )}
      </div>

      {/* ─── Легенда ───────────────────────────────────────────────
          15.11.2026: значки вместо эмодзи; встреча с клиентом — фиолетовая
          (как на «Сегодня»); менеджеру продаж не показываем то, чего в его
          календаре не бывает («Общая», старт и конец проектов), зато
          показываем оплаты клиентов. */}
      {salesMenu ? <SalesLegend /> : (
      <div className="card p-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-xs font-semibold text-surface-700 dark:text-surface-200">Легенда:</span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-300 border-surface-200 dark:border-surface-700">
          <Lock size={11} /> Личная
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-300 border-surface-200 dark:border-surface-700">
          <Briefcase size={11} /> Для бизнеса
        </span>
        {!isSalesManager && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-300 border-surface-200 dark:border-surface-700">
            <Globe size={11} /> Общая
          </span>
        )}
        {!scopeFilter && !isSalesManager && (
          <>
            <span className="inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded border bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-900/50">
              Старт проекта
            </span>
            <span className="inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded border bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-900/50">
              Конец проекта
            </span>
          </>
        )}
        <span className={clsx('inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border', TYPE_COLORS.client_meeting)}>
          <UsersIcon size={11} /> Встреча с клиентом
        </span>
        <span className={clsx('inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border', TYPE_COLORS.client_repeat_call)}>
          <Phone size={11} /> Повторный звонок
        </span>
        {isSalesManager && (
          <span className={clsx('inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border', PAYMENT_COLORS.wait)}>
            <Wallet size={11} /> Оплата клиента
          </span>
        )}
        <span className="ml-auto text-[11px] text-surface-500 dark:text-surface-400">
          Задачи и встречи можно перетаскивать на другой день
        </span>
      </div>
      )}

      {/* Task create modal */}
      {canCreate && showTaskForm && (
        <Modal
          open={showTaskForm}
          onClose={() => setShowTaskForm(false)}
          title={`${ownTasksCreator || isSelfOnlyCreator ? 'Новая задача' : isFounderView ? 'Задача от основателя' : t('calendar.addTask')}${selectedDay ? ' — ' + format(selectedDay, 'dd.MM.yyyy') : ''}`}
          size="lg"
        >
          {isFounderView || isSelfOnlyCreator ? (
            <FounderQuickTaskForm
              employees={employees || []}
              loading={createTask.isPending}
              onClose={() => setShowTaskForm(false)}
              initialDeadline={createInitialDeadline}
              allowGeneral={!ownTasksCreator && !isSelfOnlyCreator}
              projects={ownTasksCreator ? (projects || []) : undefined}
              defaultScope={isPmDev || isSelfOnlyCreator ? 'personal' : undefined}
              lockScope={isSelfOnlyCreator}
              onSubmit={data => createTask.mutate({
                ...data,
                // deadline (дата+время) приходит из формы.
                // fromFounder — только для бизнес/общих задач основателя;
                // у МП по продажам и ПМ задачи не помечаются «от основателя».
                fromFounder: !ownTasksCreator && !isSelfOnlyCreator && data.scope !== 'personal',
              })}
            />
          ) : (
            <TaskForm
              onSubmit={data => createTask.mutate({
                ...data,
                startDate: selectedDay ? format(selectedDay, 'yyyy-MM-dd') : undefined,
              })}
              onClose={() => setShowTaskForm(false)}
              projects={projects || []}
              employees={employees || []}
              loading={createTask.isPending}
              initialDeadline={selectedDay ? format(selectedDay, 'yyyy-MM-dd') : undefined}
              isAdmin={isManagerPlus}
              currentUserId={user?.id}
            />
          )}
        </Modal>
      )}

      {/* Edit-модалка при клике на СВОЮ задачу: основатель, МП и менеджерские
          роли (рук. СММ / рук. видео). */}
      {(isFounderView || isManagerPlus || isSelfOnlyCreator) && editingTaskId && (
        <Modal
          open={!!editingTaskId}
          onClose={() => setEditingTaskId(null)}
          title={`Редактировать ${editingTaskFull?.kind === 'meeting' ? 'встречу' : 'задачу'}${editingTaskFull?.deadline ? ' — ' + format(new Date(editingTaskFull.deadline), 'dd.MM.yyyy') : ''}`}
          size="lg"
        >
          {!editingTaskFull ? (
            <div className="space-y-4 py-1 animate-pulse">
              <div className="h-5 w-28 rounded bg-surface-100 dark:bg-surface-700" />
              <div className="grid grid-cols-3 gap-2">
                <div className="h-16 rounded-xl bg-surface-100 dark:bg-surface-700" />
                <div className="h-16 rounded-xl bg-surface-100 dark:bg-surface-700" />
                <div className="h-16 rounded-xl bg-surface-100 dark:bg-surface-700" />
              </div>
              <div className="h-9 rounded-xl bg-surface-100 dark:bg-surface-700" />
              <div className="h-20 rounded-xl bg-surface-100 dark:bg-surface-700" />
              <div className="grid grid-cols-2 gap-2">
                <div className="h-9 rounded-xl bg-surface-100 dark:bg-surface-700" />
                <div className="h-9 rounded-xl bg-surface-100 dark:bg-surface-700" />
              </div>
              <div className="h-9 rounded-xl bg-surface-100 dark:bg-surface-700" />
            </div>
          ) : (
            <>
            {editingTaskFull.createdAt && (
              <div className="text-[11px] text-surface-400 dark:text-surface-500 -mt-2 mb-2">
                🕐 Создана: {format(new Date(editingTaskFull.createdAt), 'dd.MM.yyyy HH:mm', { locale: ru })}
              </div>
            )}
            {/* Статус задачи — селектор. Меняется здесь → инвалидируются
                кеши Проекта/Задач/Календаря, и статус виден везде. */}
            {editingTaskFull.status && (
              <div className={clsx(
                'rounded-xl px-3 py-2 flex items-center gap-3 mb-3 text-sm',
                ['done', 'approved', 'published'].includes(editingTaskFull.status)
                  ? 'bg-green-50 dark:bg-green-900/20'
                  : isApprovableStatus(editingTaskFull.status)
                    ? 'bg-surface-50 dark:bg-surface-900/20'
                    : 'bg-surface-50 dark:bg-surface-700/40',
              )}>
                <label className="text-xs font-semibold text-surface-600 dark:text-surface-300 shrink-0">
                  Статус
                </label>
                <select
                  value={editingTaskFull.status}
                  onChange={(e) => statusMut.mutate({ id: editingTaskFull.id, status: e.target.value })}
                  disabled={statusMut.isPending}
                  className="text-sm bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-md px-2 py-1 flex-1 min-w-0"
                >
                  <option value="new">Новая</option>
                  <option value="in_progress">В работе</option>
                  <option value="done">Готово</option>
                  <option value="cancelled">Отмена</option>
                </select>
                {canApprove && isApprovableStatus(editingTaskFull.status) && (
                  <button
                    type="button"
                    onClick={() => approveTaskMut.mutate(editingTaskFull.id)}
                    disabled={approveTaskMut.isPending}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-semibold disabled:opacity-60 shrink-0"
                  >
                    {approveTaskMut.isPending ? '...' : 'Подтвердить'}
                  </button>
                )}
              </div>
            )}
            <FounderQuickTaskForm
              employees={employees || []}
              loading={editTaskMut.isPending || deleteTaskMut.isPending}
              onClose={() => setEditingTaskId(null)}
              initialDeadline={editingTaskFull.deadline || undefined}
              allowGeneral={!ownTasksCreator && !isSelfOnlyCreator}
              projects={ownTasksCreator ? (projects || []) : undefined}
              // Смену scope backend разрешает только основателю, со-основателю
              // и МП по продажам. ПМ и рядовому сотруднику тип менять
              // нельзя — блокируем в форме, чтобы не ловить отказ сервера.
              lockScope={isPmDev || isSelfOnlyCreator}
              // Удаляют автор и руководство, не исполнитель (28.11.2026).
              onDelete={(isManagerPlus || isPmDev || editingTaskFull.createdById === user?.id) ? () => {
                const what = editingTaskFull.kind === 'meeting' ? 'встречу' : 'задачу'
                if (confirm(`Удалить ${what}?`)) deleteTaskMut.mutate(editingTaskFull.id)
              } : undefined}
              initial={{
                id: editingTaskFull.id,
                title: editingTaskFull.title,
                description: editingTaskFull.description || undefined,
                scope: (editingTaskFull.scope || 'business') as any,
                priority: editingTaskFull.priority || 'medium',
                assigneeIds: Array.isArray(editingTaskFull.assignees) && editingTaskFull.assignees.length > 0
                  ? editingTaskFull.assignees.map((a: any) => a.userId || a.user?.id).filter(Boolean)
                  : (editingTaskFull.assigneeId ? [editingTaskFull.assigneeId] : []),
                subtasks: Array.isArray(editingTaskFull.acceptanceCriteria)
                  ? editingTaskFull.acceptanceCriteria
                  : [],
                projectId: editingTaskFull.projectId || undefined,
                kind: (editingTaskFull.kind || 'task') as any,
                location: editingTaskFull.location || undefined,
              }}
              onSubmit={data => editTaskMut.mutate({
                id: editingTaskFull.id,
                data: {
                  title: data.title,
                  description: data.description,
                  priority: data.priority,
                  // scope теперь редактируемый — отправляем всегда.
                  scope: data.scope,
                  // Вид записи и место: без них правка встречи не сохранялась
                  // (менялось всё, кроме места, и «встреча» тихо превращалась
                  // в задачу при следующем открытии).
                  kind: data.kind,
                  location: data.kind === 'meeting' ? (data.location ?? null) : null,
                  acceptanceCriteria: data.acceptanceCriteria,
                  // Дедлайн (дата + время) из формы.
                  deadline: data.deadline,
                  // Исполнители — только для business; для personal/general
                  // отправляем пустой массив чтобы backend очистил.
                  assigneeIds: data.scope === 'business' ? (data.assigneeIds || []) : [],
                  assigneeId: data.scope === 'business' ? data.assigneeId : null,
                  // Проект — только в формах МП и ПМ (у основателя поля нет —
                  // тогда projectId не трогаем). Для не-бизнес задач отвязываем.
                  projectId: !ownTasksCreator
                    ? undefined
                    : (data.scope === 'business' ? (data.projectId || null) : null),
                },
              })}
            />
            </>
          )}
        </Modal>
      )}

      {/* Side drawer с деталями задачи */}
      <TaskDetailDrawer
        event={detailEvent}
        onClose={() => setDetailEventId(null)}
        onDelete={async () => {
          if (!detailEvent?.taskId) return
          if (!confirm(`Удалить ${detailEvent.kind === 'meeting' ? 'встречу' : 'задачу'}?`)) return
          try {
            await tasksApi.remove(detailEvent.taskId, 'Удалено из календаря')
            qc.invalidateQueries({ queryKey: ['calendar'] })
            qc.invalidateQueries({ queryKey: ['tasks'] })
            toast.success('Задача удалена')
            setDetailEventId(null)
          } catch {
            toast.error(t('common.error'))
          }
        }}
        onApprove={
          canApprove && detailEvent?.taskId && isApprovableStatus(detailEvent.status)
            ? () => approveTaskMut.mutate(detailEvent.taskId)
            : undefined
        }
        approving={approveTaskMut.isPending}
        canChangeStatus={
          !!detailEvent?.taskId &&
          (detailEvent.assigneeId === user?.id || detailEvent.createdById === user?.id || isManagerPlus)
        }
        onStatusChange={(status: string) => {
          if (detailEvent?.taskId) statusMut.mutate({ id: detailEvent.taskId, status })
        }}
        changingStatus={statusMut.isPending}
      />

      {/* Модал «все задачи дня» — открывается по клику на «+N ещё». */}
      {dayModalDate && (
        <Modal
          open
          onClose={() => setDayModalDate(null)}
          title={`Задачи на ${format(dayModalDate, 'd MMMM', { locale: ru })}`}
          size="md"
        >
          <div className="space-y-1.5">
            {eventsForDay(dayModalDate).map((e: any) => {
              const colorClass = colorOf(e)
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => { setDayModalDate(null); openEvent(e) }}
                  className={clsx(
                    'flex items-center gap-2 w-full text-left text-sm px-3 py-2 rounded-lg border font-medium',
                    colorClass,
                    e.status === 'done' && 'opacity-60 line-through',
                  )}
                >
                  {canToggleTask(e) && (
                    <TaskStatusToggle
                      done={e.status === 'done'}
                      onToggle={(ev) => {
                        ev.stopPropagation()
                        statusMut.mutate({ id: e.taskId, status: e.status === 'done' ? 'in_progress' : 'done' })
                      }}
                    />
                  )}
                  {(e.kind === 'meeting' || e.type === 'client_meeting') && <UsersIcon className="shrink-0" size={12} />}
                  <PayMark e={e} size={12} />
                  {e.scope === 'personal' && <Lock size={12} className="shrink-0" />}
                  <span className="flex-1 min-w-0 truncate">{e.title}</span>
                  {e.type === 'task' && typeof e.progress === 'number' && (
                    <span className="shrink-0 text-[10px] font-bold">{e.progress}%</span>
                  )}
                </button>
              )
            })}
          </div>
        </Modal>
      )}

      {/* Карточка клиента прямо в календаре (клик по встрече). */}
      {clientCardId && (
        <ClientCardModal
          clientId={clientCardId}
          samad={clientCardSamad}
          onClose={() => setClientCardId(null)}
          onOpenFull={() => {
            const id = clientCardId
            setClientCardId(null)
            navigate(`${clientCardSamad ? '/clients/samad' : '/clients'}?id=${id}`)
          }}
        />
      )}

      {/* Менеджер продаж (25.12.2026): на телефоне панель «Выбрано» — окном. */}
      {salesMenu && !isDesktop && salesSel && (
        <Modal open onClose={() => setSalesSel(null)} title={salesSel.type === 'client_meeting' ? 'Встреча с клиентом' : 'Звонок клиенту'} size="md">
          <SalesEventDetails key={salesSel.id} event={salesSel} onRecord={recordResult} onOpenCard={openLeadCard} />
        </Modal>
      )}
      {resultFor && (
        <Suspense fallback={null}>
          <LeadBaseContext.Provider value={resultFor.base}>
            <ResultSheet
              lead={resultFor.lead}
              base={resultFor.base}
              initialKind={resultFor.kind}
              onClose={afterResult}
              // onDone приходит в самом конце (после «Передать в работу»):
              // здесь только обновляем данные, окно закрывает onClose.
              onDone={() => { qc.invalidateQueries({ queryKey: ['calendar'] }); setSalesSel(null) }}
            />
          </LeadBaseContext.Provider>
        </Suspense>
      )}
      {meetPick && (
        <Suspense fallback={null}>
          <LeadBaseContext.Provider value={meetBase}>
            <LeadPickerModal
              open
              title="С кем встреча?"
              onClose={() => setMeetPick(false)}
              onPick={lead => { setMeetPick(false); setMeetLead(lead) }}
            />
          </LeadBaseContext.Provider>
        </Suspense>
      )}
      {meetLead && (
        <Suspense fallback={null}>
          <LeadBaseContext.Provider value={meetBase}>
            <MeetingScheduleModal
              lead={meetLead}
              onClose={() => { setMeetLead(null); qc.invalidateQueries({ queryKey: ['calendar'] }) }}
            />
          </LeadBaseContext.Provider>
        </Suspense>
      )}
    </div>
  )
}

// ─── Календарь менеджера продаж (решение владельца 25.12.2026) ─────────
/** Панель «Выбрано» справа: что за дело, клиент, время, телефон, кто ведёт
 *  и два действия. Пока ничего не выбрано — короткая подсказка. */
function SalesEventPanel({ event, onRecord, onOpenCard, onClose }: {
  event: any | null
  onRecord: (e: any, c: any) => void
  onOpenCard: (e: any) => void
  onClose: () => void
}) {
  return (
    <aside aria-label="Выбрано" className="space-y-3">
      {event && (
        <div className="card p-4">
          <SalesEventDetails key={event.id} event={event} onRecord={onRecord} onOpenCard={onOpenCard} onClose={onClose} />
        </div>
      )}
      <p className="px-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
        Нажмите на встречу или звонок — здесь появятся подробности. Нажмите на свободное время — добавите задачу или встречу. Встречу и задачу можно перетащить на другой день.
      </p>
    </aside>
  )
}

function SalesEventDetails({ event: e, onRecord, onOpenCard, onClose }: {
  event: any
  onRecord: (e: any, c: any) => void
  onOpenCard: (e: any) => void
  onClose?: () => void
}) {
  const samad = e.clientBase === 'samad'
  const { data: c, isLoading, isError, error } = useQuery({
    queryKey: samad ? ['samad-clients', 'calendar-card', e.clientId] : ['client', e.clientId],
    queryFn: () => (samad ? samadClientsApi.get(e.clientId) : clientsApi.get(e.clientId)) as Promise<any>,
  })
  const meeting = e.type === 'client_meeting'
  const d = new Date(e.date)
  const when = `${isToday(d) ? 'Сегодня' : format(d, 'EEEEEE, d MMMM', { locale: ru })}, ${format(d, 'HH:mm')}`
  const name = c?.name || clientNameOf(e)
  const phone: string | null = c?.contactPhone || null
  const owner: string | null = c?.owner?.name || e.assigneeName || null
  const note: string | null = e.description || c?.nextStep || null
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 dark:text-surface-400">
          {meeting ? <UsersIcon size={14} aria-hidden="true" /> : <Phone size={14} aria-hidden="true" />}
          {meeting ? 'Встреча с клиентом' : 'Звонок клиенту'}
        </span>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Закрыть" className="ml-auto -mr-1 flex h-8 w-8 max-lg:h-11 max-lg:w-11 items-center justify-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-700 dark:hover:text-surface-200">
            <X size={16} />
          </button>
        )}
      </div>
      <div>
        <h3 className="text-lg font-bold leading-snug text-surface-900 dark:text-surface-100">{name}</h3>
        <p className="text-sm text-surface-500 dark:text-surface-400">{when}</p>
      </div>
      <ul className="space-y-1.5 text-sm text-surface-700 dark:text-surface-200">
        {c?.address && (
          <li className="flex gap-2"><MapPin size={15} className="mt-0.5 shrink-0 text-surface-400" aria-hidden="true" />{c.address}</li>
        )}
        {phone && (
          <li className="flex gap-2">
            <Phone size={15} className="mt-0.5 shrink-0 text-surface-400" aria-hidden="true" />
            <a href={phoneHref(phone)} className="text-primary-600 hover:underline dark:text-primary-300">{phone}</a>
          </li>
        )}
        {owner && (
          <li className="flex gap-2"><User size={15} className="mt-0.5 shrink-0 text-surface-400" aria-hidden="true" />Ведёт {owner}</li>
        )}
      </ul>
      {note && <p className="rounded-lg bg-surface-100 p-3 text-sm text-surface-700 dark:bg-surface-700/50 dark:text-surface-200">{note}</p>}
      {isLoading && <p className="text-xs text-surface-400">Загрузка…</p>}
      {isError && (
        <p role="alert" className="rounded-lg bg-surface-100 p-3 text-sm text-surface-700 dark:bg-surface-700/50 dark:text-surface-200">
          Не удалось открыть клиента: {errorText(error, 'попробуйте ещё раз')}
        </p>
      )}
      <div className="space-y-2 pt-1">
        <button type="button" onClick={() => onRecord(e, c)} disabled={isLoading || isError} className="btn-primary min-h-[40px] w-full max-lg:min-h-[48px]">Записать итог</button>
        <button type="button" onClick={() => onOpenCard(e)} className="btn-secondary min-h-[40px] w-full max-lg:min-h-[48px]">Открыть карточку</button>
      </div>
    </div>
  )
}

/** Телефон, вид «Неделя»: полоса дней и дела выбранного дня по времени. */
function SalesDayList({ weekStart, current, events, colorOf, onPickDay, onEventClick, onAddTask }: {
  weekStart: Date
  current: Date
  events: any[]
  colorOf: (e: any) => string
  onPickDay: (d: Date) => void
  onEventClick: (e: any) => void
  onAddTask: () => void
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const dayEvents = events
    .filter((e: any) => isSameDay(new Date(e.date), current))
    .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime())
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Дни недели" className="grid grid-cols-7 gap-1">
        {days.map(d => {
          const sel = isSameDay(d, current)
          return (
            <button
              key={d.toISOString()}
              type="button"
              aria-pressed={sel}
              aria-label={format(d, 'EEEE, d MMMM', { locale: ru })}
              onClick={() => onPickDay(d)}
              className={clsx(
                'flex min-h-[52px] flex-col items-center justify-center rounded-xl text-xs transition-colors',
                sel
                  ? 'bg-primary-600 text-white'
                  : isToday(d)
                    ? 'bg-surface-100 text-surface-900 dark:bg-surface-700 dark:text-white'
                    : 'text-surface-500 dark:text-surface-400',
              )}
            >
              <span>{format(d, 'EEEEEE', { locale: ru })}</span>
              <span className="text-base font-semibold tabular-nums">{format(d, 'd')}</span>
            </button>
          )
        })}
      </div>
      {dayEvents.length === 0 ? (
        <p className="card p-6 text-center text-sm text-surface-500 dark:text-surface-400">На этот день дел нет.</p>
      ) : (
        <ul className="space-y-2">
          {dayEvents.map((e: any) => {
            const d = new Date(e.date)
            const allDay = d.getHours() === 0 && d.getMinutes() === 0
            return (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => onEventClick(e)}
                  className={clsx('flex min-h-[56px] w-full items-center gap-3 rounded-xl border px-3 py-2 text-left', colorOf(e))}
                >
                  <span className="w-12 shrink-0 text-sm font-semibold tabular-nums">{allDay ? 'день' : format(d, 'HH:mm')}</span>
                  {(e.kind === 'meeting' || e.type === 'client_meeting') && <UsersIcon className="shrink-0" size={14} aria-hidden="true" />}
                  {e.type === 'client_repeat_call' && <Phone className="shrink-0" size={14} aria-hidden="true" />}
                  <PayMark e={e} size={14} />
                  <span className={clsx('min-w-0 flex-1 truncate text-sm font-medium', e.status === 'done' && 'line-through')}>{e.title}</span>
                  {e.status === 'done' && (<><Check size={15} className="shrink-0 text-emerald-500" aria-hidden="true" /><span className="sr-only">Сделано</span></>)}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <button type="button" onClick={onAddTask} className="btn-ghost min-h-[44px] w-full">
        <Plus size={16} aria-hidden="true" /> Задача на этот день
      </button>
    </div>
  )
}

/** Легенда менеджера — одной строкой, без «Личная / Для бизнеса». */
function SalesLegend() {
  const item = (cls: string, label: string) => (
    <span className="inline-flex items-center gap-1.5 text-xs text-surface-600 dark:text-surface-300">
      <span className={clsx('inline-block h-3 w-3 rounded-sm border', cls)} aria-hidden="true" />
      {label}
    </span>
  )
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1">
      {item(TYPE_COLORS.client_meeting, 'Встреча с клиентом')}
      {item(TYPE_COLORS.client_repeat_call, 'Звонок клиенту')}
      {item(PAYMENT_COLORS.wait, 'Оплата клиента')}
      {item(TYPE_COLORS.task, 'Моя задача')}
    </div>
  )
}

// ─── Карточка клиента в календаре (по клику на встречу) ──────────────
function ClientCardModal({ clientId, samad = false, onClose, onOpenFull }: {
  clientId: string
  /** Клиент базы Samad (19.12.2026) — читаем через /samad-clients/:id. */
  samad?: boolean
  onClose: () => void
  onOpenFull: () => void
}) {
  const { data: c, isLoading } = useQuery({
    queryKey: samad ? ['samad-clients', 'calendar-card', clientId] : ['client', clientId],
    queryFn: () => (samad ? samadClientsApi.get(clientId) : clientsApi.get(clientId)) as Promise<any>,
  })

  const STATUS_LABELS: Record<string, string> = {
    new: 'Новый', waiting: 'Ожидание ответа', negotiating: 'В переговорах',
    proposal: 'Предложение', won: 'Клиент', lost: 'Отказ', on_hold: 'На паузе',
    unknown: 'Неизвестно',
  }
  const row = (label: string, value: any) => value ? (
    <div className="flex gap-3 py-1.5 border-b border-surface-100 dark:border-surface-700/60 last:border-0">
      <span className="text-xs text-surface-400 dark:text-surface-500 w-32 shrink-0">{label}</span>
      <span className="text-sm text-surface-800 dark:text-surface-200 flex-1 break-words">{value}</span>
    </div>
  ) : null

  return (
    <Modal open onClose={onClose} title="Карточка клиента" size="md">
      {isLoading ? (
        <p className="text-sm text-surface-400 py-6 text-center">Загрузка…</p>
      ) : !c ? (
        <p className="text-sm text-surface-400 py-6 text-center">Клиент не найден</p>
      ) : (
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-2">{c.name}</h3>
          {row('Сфера', c.sphere)}
          {row('Адрес', c.address)}
          {row('ЛПР', c.contactPerson)}
          {row('Телефон', c.contactPhone)}
          {row('Instagram', c.contactInstagram)}
          {row('Email', c.contactEmail)}
          {row('Статус', STATUS_LABELS[c.status] || c.status)}
          {row('Потенциал', c.dealPotential ? `${Number(c.dealPotential).toLocaleString('ru-RU')} сомони` : null)}
          {row('Встреча', c.nextContactAt ? format(new Date(c.nextContactAt), 'd MMMM yyyy, HH:mm', { locale: ru }) : null)}
          {row('Следующий шаг', c.nextStep)}
          <div className="flex justify-end gap-2 pt-4">
            <button type="button" onClick={onClose} className="btn-secondary text-sm">Закрыть</button>
            <button type="button" onClick={onOpenFull} className="btn-primary text-sm">{samad ? 'Открыть в Базе Samad' : 'Открыть в Базе клиентов'}</button>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ─── Недельный вид с часовой сеткой ──────────────────────────────────
/** Видимый диапазон часов недельного вида. События вне диапазона
 *  «прижимаются» к крайнему часу, чтобы не теряться. */
const WEEK_HOURS = Array.from({ length: 14 }, (_, i) => i + 8) // 8:00..21:00
const WK_MIN = 8
const WK_MAX = 21

function WeekView({
  weekStart, events, canCreate, onSlotClick, onEventClick, onMoveEvent, canToggle, onToggleStatus,
  colorOf: colorOfProp, calm = false,
}: {
  weekStart: Date
  events: any[]
  canCreate: boolean
  onSlotClick: (day: Date, hour: number) => void
  onEventClick: (e: any) => void
  /** Перетаскивание задачи в конкретный день+час. Меняет полную дату дедлайна. */
  onMoveEvent?: (event: any, day: Date, hour: number) => void
  /** Может ли пользователь переключать статус этого события одним кликом. */
  canToggle?: (e: any) => boolean
  /** Переключить статус задачи (done ↔ in_progress). */
  onToggleStatus?: (e: any) => void
  /** Цвет события (у менеджера продаж — спокойный, 25.12.2026). */
  colorOf?: (e: any) => string
  /** Спокойный вид менеджера: линия «сейчас» без красного, подписи по-русски. */
  calm?: boolean
}) {
  const colorOf = colorOfProp || eventColor
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const slotHour = (e: any) => {
    const h = new Date(e.date).getHours()
    return Math.min(WK_MAX, Math.max(WK_MIN, h))
  }
  const cols = { gridTemplateColumns: '60px repeat(7, minmax(0, 1fr))' }

  // События «весь день» (без времени или в полночь) — выносим в шапку,
  // чтобы не съедали часовой слот.
  const allDay = events.filter(e => {
    const d = new Date(e.date)
    return d.getHours() === 0 && d.getMinutes() === 0
  })
  const timed = events.filter(e => {
    const d = new Date(e.date)
    return !(d.getHours() === 0 && d.getMinutes() === 0)
  })

  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [hoverKey, setHoverKey] = useState<string | null>(null)

  // Маркер «сейчас» — рендерится прямо внутри ячейки сегодня × текущий час
  // (см. ниже в map-е по часам). Здесь только tick раз в минуту, чтобы
  // компонент перерендеривался и маркер двигался.
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  const nowHour = now.getHours()
  const nowMinute = now.getMinutes()
  const nowInRange = nowHour >= WK_MIN && nowHour <= WK_MAX

  const onDragStart = (ev: React.DragEvent, e: any) => {
    if (!onMoveEvent || e.type !== 'task' || !e.taskId) { ev.preventDefault(); return }
    setDraggingId(e.id)
    ev.dataTransfer.effectAllowed = 'move'
    ev.dataTransfer.setData('text/plain', e.id)
  }
  const onDragOverCell = (ev: React.DragEvent, key: string) => {
    if (!draggingId) return
    ev.preventDefault()
    ev.dataTransfer.dropEffect = 'move'
    setHoverKey(key)
  }
  const onDropCell = (ev: React.DragEvent, day: Date, hour: number) => {
    ev.preventDefault()
    setHoverKey(null)
    const id = ev.dataTransfer.getData('text/plain') || draggingId
    setDraggingId(null)
    if (!id) return
    const e = events.find((x: any) => x.id === id)
    if (e && onMoveEvent) onMoveEvent(e, day, hour)
  }

  return (
    <div className="card p-0 overflow-x-auto">
      <div className="min-w-[720px]">
        {/* Заголовок — день недели + число (как в референсе) */}
        <div className="grid border-b border-surface-200 dark:border-surface-700 sticky top-0 z-10 bg-surface-50 dark:bg-surface-900" style={cols}>
          <div className="text-[10px] text-surface-400 dark:text-surface-500 px-2 py-2 uppercase tracking-wide flex items-end justify-end">
            {calm ? '' : 'GMT+5'}
          </div>
          {days.map(d => {
            const today = isToday(d)
            return (
              <div
                key={d.toISOString()}
                className={clsx(
                  'text-center py-2 border-l border-surface-100 dark:border-surface-700',
                  today && 'bg-primary-50 dark:bg-primary-900/20',
                )}
              >
                <div className="text-[10px] text-surface-400 dark:text-surface-500 uppercase tracking-wide">
                  {format(d, 'EEE', { locale: ru })}
                </div>
                <div className={clsx(
                  'text-base font-semibold tabular-nums',
                  today ? 'text-primary-600 dark:text-primary-400' : 'text-surface-700 dark:text-surface-200',
                )}>{format(d, 'd')}</div>
              </div>
            )
          })}
        </div>

        {/* Строка «весь день» */}
        <div className="grid border-b border-surface-100 dark:border-surface-700 bg-surface-50/40 dark:bg-surface-800/30" style={cols}>
          <div className="text-[10px] text-surface-400 dark:text-surface-500 px-2 py-1.5 text-right select-none">
            {calm ? 'весь день' : 'All-day'}
          </div>
          {days.map(d => {
            const cellEvents = allDay.filter((e: any) => isSameDay(new Date(e.date), d))
            return (
              <div
                key={d.toISOString()}
                className="border-l border-surface-100 dark:border-surface-700 min-h-[28px] p-1 space-y-0.5"
              >
                {cellEvents.map((e: any) => {
                  const colorClass = colorOf(e)
                  return (
                    <button
                      key={e.id}
                      type="button"
                      onClick={ev => { ev.stopPropagation(); onEventClick(e) }}
                      title={e.title}
                      className={clsx(
                        'flex items-center gap-1 w-full text-left text-[11px] px-1.5 py-0.5 rounded border font-medium',
                        colorClass,
                        e.status === 'done' && 'opacity-60 line-through',
                      )}
                    >
                      {canToggle?.(e) && (
                        <TaskStatusToggle
                          done={e.status === 'done'}
                          onToggle={(ev) => { ev.stopPropagation(); onToggleStatus?.(e) }}
                        />
                      )}
                      {(e.kind === 'meeting' || e.type === 'client_meeting') && <UsersIcon className="shrink-0" size={9} />}
                      <PayMark e={e} size={9} />
                      {e.scope === 'personal' && <Lock size={9} className="shrink-0" />}
                      <span className="truncate flex-1 min-w-0">{e.title}</span>
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>

        {/* Часовые строки. Маркер «сейчас» добавляется внутри
            конкретной ячейки сегодня × текущий час — позиционируется
            процентами от высоты ячейки, поэтому корректен при любой
            высоте строки (даже если в ячейке десятки событий). */}
        <div>
        {WEEK_HOURS.map(h => (
          <div
            key={h}
            className="grid border-b border-surface-50 dark:border-surface-800"
            style={cols}
          >
            <div className="text-[10px] text-surface-400 dark:text-surface-500 text-right pr-2 py-1 select-none tabular-nums">
              {String(h).padStart(2, '0')}:00
            </div>
            {days.map(d => {
              const cellEvents = timed.filter(
                (e: any) => isSameDay(new Date(e.date), d) && slotHour(e) === h,
              )
              const key = `${format(d, 'yyyy-MM-dd')}-${h}`
              const isHover = hoverKey === key
              const showNowLine = nowInRange && isSameDay(d, now) && h === nowHour
              return (
                <div
                  key={d.toISOString()}
                  onClick={() => canCreate && onSlotClick(d, h)}
                  onDragOver={(ev) => onDragOverCell(ev, key)}
                  onDragLeave={() => { if (isHover) setHoverKey(null) }}
                  onDrop={(ev) => onDropCell(ev, d, h)}
                  className={clsx(
                    'relative border-l border-surface-100 dark:border-surface-700 min-h-[44px] p-1 space-y-1 transition-colors',
                    canCreate && 'cursor-pointer hover:bg-primary-50/40 dark:hover:bg-primary-900/10',
                    isHover && 'bg-primary-100/60 dark:bg-primary-900/30 ring-2 ring-primary-400 ring-inset',
                  )}
                >
                  {showNowLine && (
                    <div
                      className="absolute inset-x-0 pointer-events-none z-20"
                      style={{ top: `${(nowMinute / 60) * 100}%` }}
                    >
                      <div className="relative">
                        <div className={clsx('absolute -left-1.5 -top-1.5 w-3 h-3 rounded-full shadow-md', calm ? 'bg-primary-500' : 'bg-red-500')} />
                        <div className={clsx('h-[2px]', calm ? 'bg-primary-500' : 'bg-red-500')} />
                      </div>
                    </div>
                  )}
                  {cellEvents.map((e: any) => {
                    const colorClass = colorOf(e)
                    const eventTime = format(new Date(e.date), 'HH:mm')
                    const draggable = !!onMoveEvent && e.type === 'task' && !!e.taskId
                    return (
                      <button
                        key={e.id}
                        type="button"
                        draggable={draggable}
                        onDragStart={(ev) => onDragStart(ev, e)}
                        onDragEnd={() => { setDraggingId(null); setHoverKey(null) }}
                        onClick={ev => { ev.stopPropagation(); onEventClick(e) }}
                        title={`${eventTime} · ${e.title}`}
                        className={clsx(
                          'flex items-center gap-1 w-full text-left text-[11px] px-1.5 py-0.5 rounded border font-medium',
                          colorClass,
                          draggable && 'cursor-grab active:cursor-grabbing',
                          draggingId === e.id && 'opacity-50',
                          e.status === 'done' && 'opacity-60 line-through',
                        )}
                      >
                        {canToggle?.(e) && (
                          <TaskStatusToggle
                            done={e.status === 'done'}
                            onToggle={(ev) => { ev.stopPropagation(); onToggleStatus?.(e) }}
                          />
                        )}
                        {(e.kind === 'meeting' || e.type === 'client_meeting') && <UsersIcon className="shrink-0" size={9} />}
                        <PayMark e={e} size={9} />
                        {e.scope === 'personal' && <Lock size={9} className="shrink-0" />}
                        <span className="text-[10px] tabular-nums opacity-70 shrink-0">{eventTime}</span>
                        <span className="truncate flex-1 min-w-0">{e.title}</span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        ))}
        </div>{/* end relative wrapper */}
      </div>
    </div>
  )
}

/** Форма «Задача от основателя» — поддерживает 3 scope и режим редактирования.
 *
 *  - personal: только для founder, никаких уведомлений
 *  - business: выбор НЕСКОЛЬКИХ исполнителей через чипы, каждому 3-канальное
 *    уведомление от backend (in-app + email + telegram)
 *  - general: assignees не выбираются, backend разошлёт всем активным
 *    сотрудникам по трём каналам
 *
 *  В edit-режиме (initial задан) scope зафиксирован — менять нельзя
 *  (иначе ретроспективно разошлёт уведомления).
 */
function FounderQuickTaskForm({
  employees, loading, onClose, onSubmit, onDelete, initial, initialDeadline,
  allowGeneral = true, projects, defaultScope, lockScope = false,
}: {
  employees: any[]
  loading: boolean
  onClose: () => void
  onSubmit: (data: any) => void
  onDelete?: () => void
  initial?: {
    id: string
    title?: string
    description?: string
    scope?: 'personal' | 'business' | 'general'
    priority?: 'low' | 'medium' | 'high' | 'critical'
    assigneeIds?: string[]
    subtasks?: Array<{ id: string; text: string; done: boolean; assigneeId?: string }>
    projectId?: string
    kind?: 'task' | 'meeting'
    location?: string
  }
  // Дедлайн для префилла: полный ISO (режим правки) либо дата YYYY-MM-DD
  // выбранного дня календаря (режим создания).
  initialDeadline?: string
  // Доступен ли тип «Общая». У МП по продажам — только личная/бизнес.
  allowGeneral?: boolean
  // Список доступных проектов. Если передан — в форме появляется выбор
  // проекта (для бизнес-задач). Не передаётся форме основателя.
  projects?: any[]
  /** Тип задачи по умолчанию при СОЗДАНИИ (у ПМ — «Личная»). */
  defaultScope?: 'personal' | 'business'
  /** Запретить смену типа задачи (правка задачи ролью, которой backend
   *  смену scope всё равно не разрешит). */
  lockScope?: boolean
}) {
  const isEdit = !!initial
  // Текущий пользователь — нужен для опции «Я сам» в списке исполнителей.
  const currentUser = useAuthStore(s => s.user)
  // defaultScope — с какого типа открывается ФОРМА СОЗДАНИЯ. Проект-менеджер
  // заводит календарь прежде всего под свои задачи, поэтому у него сразу
  // «Личная»; у остальных по-прежнему «Для бизнеса».
  const initialScope = initial?.scope || defaultScope || 'business'
  const [scope, setScope] = useState<'personal' | 'business' | 'general'>(
    !allowGeneral && initialScope === 'general' ? 'business' : initialScope,
  )
  const [title, setTitle] = useState(initial?.title || '')
  const [description, setDescription] = useState(initial?.description || '')
  const [selectedIds, setSelectedIds] = useState<string[]>(initial?.assigneeIds || [])
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'critical'>(initial?.priority || 'medium')
  const [search, setSearch] = useState('')
  // Дропдаун исполнителей — закрыт по умолчанию, открывается по клику.
  const [pickerOpen, setPickerOpen] = useState(false)
  // Подзадачи — список пунктов внутри задачи, у каждой свой исполнитель.
  const [subtasks, setSubtasks] = useState<Array<{ id: string; text: string; done: boolean; assigneeId?: string }>>(
    initial?.subtasks || [],
  )
  const [newSubtask, setNewSubtask] = useState('')
  const [newSubtaskAssignee, setNewSubtaskAssignee] = useState('')
  // Проект задачи (для бизнес-задач). Список приходит пропом projects.
  const [projectId, setProjectId] = useState<string>(initial?.projectId || '')
  // Дата + время дедлайна. Из initialDeadline: полный ISO → дата+время,
  // короткая дата (YYYY-MM-DD) → дата + время по умолчанию 12:00.
  const initDeadline = useMemo(() => {
    // Дедлайн обязателен — если форма открыта без предзаполненной даты
    // (создание без выбранного дня), подставляем сегодняшнюю дату.
    if (!initialDeadline) return { date: format(new Date(), 'yyyy-MM-dd'), time: '12:00' }
    if (initialDeadline.includes('T')) {
      const dt = new Date(initialDeadline)
      if (!isNaN(dt.getTime())) {
        return { date: format(dt, 'yyyy-MM-dd'), time: format(dt, 'HH:mm') }
      }
    }
    return { date: initialDeadline.slice(0, 10), time: '12:00' }
  }, [initialDeadline])
  const [deadlineDate, setDeadlineDate] = useState(initDeadline.date)
  const [deadlineTime, setDeadlineTime] = useState(initDeadline.time)
  // Вид записи: рабочая задача или встреча. У встречи спрашиваем место и
  // иначе называем поля («Когда» вместо «Дедлайн»).
  const [kind, setKind] = useState<'task' | 'meeting'>(initial?.kind || 'task')
  const [location, setLocation] = useState(initial?.location || '')
  const isMeeting = kind === 'meeting'

  const eligibleEmployees = useMemo(
    () => (employees || []).filter((emp: any) => emp.user?.id),
    [employees],
  )
  const filteredEmployees = useMemo(() => {
    if (!search.trim()) return eligibleEmployees
    const q = search.trim().toLowerCase()
    return eligibleEmployees.filter((emp: any) =>
      (emp.fullName || '').toLowerCase().includes(q) ||
      (emp.position || '').toLowerCase().includes(q),
    )
  }, [eligibleEmployees, search])

  const toggleAssignee = (uid: string) => {
    setSelectedIds(prev => prev.includes(uid) ? prev.filter(x => x !== uid) : [...prev, uid])
  }

  const addSubtask = () => {
    const text = newSubtask.trim()
    if (!text) return
    setSubtasks(prev => [...prev, {
      id: crypto.randomUUID(), text, done: false,
      assigneeId: newSubtaskAssignee || undefined,
    }])
    setNewSubtask('')
    setNewSubtaskAssignee('')
  }
  const removeSubtask = (id: string) => setSubtasks(prev => prev.filter(s => s.id !== id))
  const setSubtaskAssignee = (id: string, assigneeId: string) =>
    setSubtasks(prev => prev.map(s => s.id === id ? { ...s, assigneeId: assigneeId || undefined } : s))
  const empName = (uid?: string) =>
    uid ? (eligibleEmployees.find((e: any) => e.user?.id === uid)?.fullName || '') : ''

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) { toast.error(isMeeting ? 'Укажите название встречи' : 'Укажите название задачи'); return }
    // «Для бизнеса» без участника — можно: сервер запишет задачу на того,
    // кто её создал, и её позже передадут сотруднику.
    if (!deadlineDate) {
      toast.error(isMeeting ? 'Укажите дату и время встречи' : 'Укажите дедлайн задачи')
      return
    }
    onSubmit({
      scope,
      kind,
      location: isMeeting ? (location.trim() || undefined) : undefined,
      title: title.trim(),
      description: description.trim() || undefined,
      priority,
      // personal — без исполнителей (backend сам выставит создателя).
      // general — без исполнителей (backend разошлёт всем).
      // business — массив выбранных.
      assigneeId: scope === 'business' && selectedIds[0] ? selectedIds[0] : undefined,
      assigneeIds: scope === 'business' ? selectedIds : undefined,
      // Проект — только у бизнес-задач (личная задача проекта не имеет).
      projectId: scope === 'business' ? (projectId || undefined) : undefined,
      // Подзадачи сохраняем в acceptanceCriteria задачи.
      acceptanceCriteria: subtasks,
      // Дедлайн: дата + время. Собираем в локальном времени и переводим
      // в ISO, чтобы часы корректно отображались (часовой пояс Душанбе).
      deadline: deadlineDate
        ? new Date(`${deadlineDate}T${deadlineTime || '12:00'}`).toISOString()
        : undefined,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Вид записи. Встреча — это про «во сколько и где», задача — про
          «что сделать к сроку»; от вида зависят подписи полей, значок в
          календаре и текст напоминаний в Telegram. */}
      <div>
        <label className="label">Что создаём *</label>
        <div className="grid grid-cols-2 gap-2">
          {[
            { v: 'task' as const, icon: <ClipboardList size={14} />, label: 'Задача', hint: 'Сделать к сроку' },
            { v: 'meeting' as const, icon: <UsersIcon size={14} />, label: 'Встреча', hint: 'Время и место' },
          ].map(opt => (
            <button
              key={opt.v}
              type="button"
              onClick={() => setKind(opt.v)}
              className={clsx(
                'flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition-all',
                kind === opt.v
                  ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300'
                  : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-400 hover:border-surface-300 dark:hover:border-surface-600',
              )}
            >
              {opt.icon}
              <span className="text-sm font-medium">{opt.label}</span>
              <span className="text-[10px] text-surface-400 dark:text-surface-500">{opt.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Селектор типа задачи — редактируемый при создании. При правке он
          блокируется тем, кому backend всё равно не даст сменить тип (ПМ):
          иначе клик по «Личная/Общая» очищал список исполнителей, а сам тип
          не менялся — задача тихо теряла исполнителя. */}
      <div>
        <label className="label">Тип задачи *</label>
        <div className={clsx('grid gap-2', allowGeneral ? 'grid-cols-3' : 'grid-cols-2')}>
          {[
            { v: 'personal' as const, icon: <Lock size={14} />,      label: 'Личная',      hint: 'Только для меня' },
            { v: 'business' as const, icon: <Briefcase size={14} />, label: 'Для бизнеса', hint: 'Выбранным сотрудникам' },
            { v: 'general'  as const, icon: <Globe size={14} />,     label: 'Общая',       hint: 'Для всей команды' },
          ].filter(opt => allowGeneral || opt.v !== 'general').map(opt => (
            <button
              key={opt.v}
              type="button"
              disabled={lockScope}
              title={lockScope ? 'Тип задачи менять нельзя' : undefined}
              onClick={() => { if (!lockScope) setScope(opt.v) }}
              className={clsx(
                'flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition-all',
                scope === opt.v
                  ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300'
                  : 'border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-400',
                lockScope
                  ? 'opacity-60 cursor-not-allowed'
                  : scope !== opt.v && 'hover:border-surface-300 dark:hover:border-surface-600',
              )}
            >
              {opt.icon}
              <span className="text-sm font-medium">{opt.label}</span>
              <span className="text-[10px] text-surface-400 dark:text-surface-500">{opt.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="label">{isMeeting ? 'Название встречи *' : 'Название задачи *'}</label>
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          className="input"
          placeholder={isMeeting ? 'С кем и о чём встреча?' : 'Что нужно сделать?'}
          autoFocus
        />
      </div>
      <CollapsibleField
        label="Описание"
        defaultOpen={!!description}
        hint={description ? 'заполнено' : ''}
      >
        <textarea
          value={description}
          onChange={e => setDescription(e.target.value)}
          className="input min-h-[80px] resize-y"
          placeholder="Детали, контекст (необязательно)"
        />
      </CollapsibleField>

      {/* Проект задачи — только для бизнес-задач и если список передан */}
      {scope === 'business' && projects && projects.length > 0 && (
        <CollapsibleField
          label="Проект"
          defaultOpen={!!projectId}
          hint={projectId
            ? (projects.find((p: any) => p.id === projectId)?.name || 'выбран')
            : 'необязательно'}
        >
          <select
            value={projectId}
            onChange={e => setProjectId(e.target.value)}
            className="input"
          >
            <option value="">— Без проекта —</option>
            {projects.map((p: any) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </CollapsibleField>
      )}

      {/* Multi-select исполнителей — дропдаун (только business) */}
      {scope === 'business' && (
        <CollapsibleField
          label="Исполнители"
          defaultOpen={selectedIds.length > 0}
          badge={selectedIds.length || undefined}
          hint={selectedIds.length ? '' : 'получат in-app, email, Telegram'}
        >
          {/* Чипы выбранных */}
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {selectedIds.map(uid => {
                const emp = eligibleEmployees.find((e: any) => e.user?.id === uid)
                return (
                  <span
                    key={uid}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs"
                  >
                    {emp?.fullName || uid.slice(0, 8)}
                    <button type="button" onClick={() => toggleAssignee(uid)} className="hover:text-red-500">×</button>
                  </span>
                )
              })}
            </div>
          )}
          {/* Кнопка-селект: клик открывает список */}
          <button
            type="button"
            onClick={() => setPickerOpen(o => !o)}
            className="input flex items-center justify-between w-full text-left"
          >
            <span className={selectedIds.length ? '' : 'text-surface-400'}>
              {selectedIds.length
                ? `Выбрано: ${selectedIds.length}`
                : 'Выберите исполнителей'}
            </span>
            <ChevronDown size={16} className={clsx('transition-transform', pickerOpen && 'rotate-180')} />
          </button>
          {pickerOpen && (
            <div className="mt-2 border border-surface-200 dark:border-surface-700 rounded-xl overflow-hidden">
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Поиск по имени или должности..."
                className="input border-0 border-b border-surface-100 dark:border-surface-700 rounded-none"
                autoFocus
              />
              <div className="max-h-48 overflow-y-auto divide-y divide-surface-100 dark:divide-surface-700">
                {/* «Я сам» — спецпункт сверху списка. Бизнес-задача, но
                    исполнитель = текущий пользователь. Доступно всем
                    ролям. */}
                {currentUser?.id && !search.trim() && (() => {
                  const checked = selectedIds.includes(currentUser.id)
                  return (
                    <label
                      className={clsx(
                        'flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors',
                        checked
                          ? 'bg-primary-100 dark:bg-primary-900/30'
                          : 'bg-primary-50/40 dark:bg-primary-900/10 hover:bg-primary-50 dark:hover:bg-primary-900/20',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAssignee(currentUser.id)}
                        className="rounded"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-primary-700 dark:text-primary-300">👤 Я сам</div>
                        <div className="text-[11px] text-primary-500/80 dark:text-primary-400/80">
                          Поставить задачу самому себе
                        </div>
                      </div>
                    </label>
                  )
                })()}
                {filteredEmployees.length === 0 ? (
                  <div className="p-3 text-xs text-surface-400 text-center">Никого не найдено</div>
                ) : filteredEmployees
                  // Исключаем себя из общего списка — мы уже наверху «Я сам».
                  .filter((emp: any) => emp.user?.id !== currentUser?.id)
                  .map((emp: any) => {
                  const checked = selectedIds.includes(emp.user.id)
                  return (
                    <label
                      key={emp.user.id}
                      className={clsx(
                        'flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors',
                        checked ? 'bg-primary-50 dark:bg-primary-900/20' : 'hover:bg-surface-50 dark:hover:bg-surface-700/30',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAssignee(emp.user.id)}
                        className="rounded"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium truncate">{emp.fullName}</div>
                        {emp.position && <div className="text-[11px] text-surface-400 truncate">{emp.position}</div>}
                      </div>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
        </CollapsibleField>
      )}

      {/* Подсказка для general */}
      {scope === 'general' && (
        <div className="rounded-xl border border-surface-200 dark:border-surface-700/50 bg-surface-50 dark:bg-surface-900/20 p-3">
          <p className="text-xs text-surface-800 dark:text-surface-300">
            🌐 <strong>Общая задача:</strong> уведомление получат <strong>все активные сотрудники</strong> компании
            по 3 каналам: in-app, email и Telegram. Задача будет видна всем в их календаре.
          </p>
        </div>
      )}

      {/* Подзадачи — у каждой свой исполнитель */}
      <CollapsibleField
        label="Подзадачи"
        defaultOpen={subtasks.length > 0}
        badge={subtasks.length || undefined}
      >
        {subtasks.length > 0 && (
          <div className="space-y-1.5 mb-2">
            {subtasks.map((s, idx) => (
              <div key={s.id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-700/40">
                <span className="text-xs text-surface-400 w-5 shrink-0">{idx + 1}.</span>
                <span className="text-sm flex-1 min-w-0 truncate">{s.text}</span>
                {/* Исполнитель подзадачи — не показываем для личных задач. */}
                {scope !== 'personal' && (
                  <select
                    value={s.assigneeId || ''}
                    onChange={e => setSubtaskAssignee(s.id, e.target.value)}
                    className="text-sm bg-surface-100 dark:bg-surface-700/60 border border-surface-200 dark:border-surface-600 rounded px-1.5 py-1 max-w-[140px] shrink-0"
                    title={s.assigneeId ? `Исполнитель: ${empName(s.assigneeId)}` : 'Без исполнителя'}
                  >
                    <option value="">— исполнитель —</option>
                    {eligibleEmployees.map((emp: any) => (
                      <option key={emp.user.id} value={emp.user.id}>{emp.fullName}</option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => removeSubtask(s.id)}
                  title="Удалить подзадачу"
                  className="p-1 rounded-md text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 shrink-0 transition-colors"
                ><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-2 flex-wrap">
          <input
            type="text"
            value={newSubtask}
            onChange={e => setNewSubtask(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSubtask() } }}
            placeholder="Добавить подзадачу..."
            className="input flex-1 min-w-[160px]"
          />
          {scope !== 'personal' && (
            <select
              value={newSubtaskAssignee}
              onChange={e => setNewSubtaskAssignee(e.target.value)}
              className="input w-auto shrink-0"
              title="Исполнитель новой подзадачи"
            >
              <option value="">— исполнитель —</option>
              {eligibleEmployees.map((emp: any) => (
                <option key={emp.user.id} value={emp.user.id}>{emp.fullName}</option>
              ))}
            </select>
          )}
          <button type="button" onClick={addSubtask} className="btn-secondary px-3 shrink-0">
            <Plus size={15} />
          </button>
        </div>
      </CollapsibleField>

      {/* Дедлайн — дата и время (часы). Дату — через наш DatePicker;
          время оставляем native (он терпимый), только стилизован. */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label">{isMeeting ? 'Дата встречи *' : 'Дата дедлайна *'}</label>
          <DatePicker value={deadlineDate} onChange={setDeadlineDate} />
        </div>
        <div>
          <label className="label">{isMeeting ? 'Время начала' : 'Время'}</label>
          <input
            type="time"
            value={deadlineTime}
            onChange={e => setDeadlineTime(e.target.value)}
            className="input"
          />
        </div>
      </div>

      {/* Место — только у встречи: адрес, «Zoom», «офис, 2 этаж».
          Попадает в карточку календаря и в напоминание в Telegram. */}
      {isMeeting && (
        <div>
          <label className="label">Место</label>
          <input
            value={location}
            onChange={e => setLocation(e.target.value)}
            className="input"
            placeholder="Офис, Zoom, адрес…"
            maxLength={300}
          />
        </div>
      )}

      <div>
        <label className="label">Приоритет *</label>
        <select
          value={priority}
          onChange={e => setPriority(e.target.value as any)}
          className="input"
        >
          <option value="low">Низкий</option>
          <option value="medium">Средний</option>
          <option value="high">Высокий</option>
          <option value="critical">Критический</option>
        </select>
      </div>

      <div className="flex gap-2 justify-end pt-2">
        {isEdit && onDelete && (
          <button
            type="button"
            onClick={onDelete}
            disabled={loading}
            className="btn-secondary text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 mr-auto"
          >
            <Trash2 size={15} /> Удалить
          </button>
        )}
        <button type="button" onClick={onClose} disabled={loading} className="btn-secondary">
          Отмена
        </button>
        <button type="submit" disabled={loading} className="btn-primary min-w-[140px] justify-center">
          {loading
            ? (isEdit ? 'Сохраняю...' : 'Создаю...')
            : isEdit
              ? 'Сохранить изменения'
              // Подпись под смысл действия: «Сохранить заметку» на встрече
              // читалось как ошибка, а на личной задаче — как будто это
              // вовсе не задача. Сотрудник заводит себе именно задачу.
              : isMeeting ? 'Создать встречу'
                : scope === 'personal' ? 'Создать задачу' : scope === 'general' ? 'Разослать всей команде' : 'Отправить задачу'}
        </button>
      </div>
    </form>
  )
}

/** Side drawer справа с подробной информацией о задаче.
 *  Появляется с анимированным скольжением. ESC и клик по overlay закрывают.
 *  Заменяет переход на `/tasks/:id` для быстрого просмотра. */
/** Цвет статуса задачи для крупного баннера в drawer-е. Wave 11 — 4 значения. */
const STATUS_BANNER_COLORS: Record<string, string> = {
  new:         'bg-surface-100 text-surface-700 dark:bg-surface-800 dark:text-surface-200',
  in_progress: 'bg-surface-100 text-surface-700 dark:bg-surface-900/30 dark:text-surface-400',
  done:        'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  cancelled:   'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
}

function TaskDetailDrawer({
  event,
  onClose,
  onDelete,
  onApprove,
  approving,
  canChangeStatus,
  onStatusChange,
  changingStatus,
}: {
  event: any | null
  onClose: () => void
  onDelete: () => void
  onApprove?: () => void
  approving?: boolean
  canChangeStatus?: boolean
  onStatusChange?: (status: string) => void
  changingStatus?: boolean
}) {
  const isOpen = !!event
  const previousActive = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!isOpen) return
    previousActive.current = document.activeElement as HTMLElement
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previousActive.current?.focus()
    }
  }, [isOpen, onClose])

  if (!event) return null

  const priorityLabels: Record<string, string> = {
    low: 'Низкий', medium: 'Средний', high: 'Высокий', critical: 'Критический',
  }
  const priorityColors: Record<string, string> = {
    low: 'text-surface-600 bg-surface-50 dark:bg-surface-900/30',
    medium: 'text-surface-600 bg-surface-50 dark:bg-surface-900/30',
    high: 'text-surface-600 bg-surface-50 dark:bg-surface-900/30',
    critical: 'text-red-600 bg-red-50 dark:bg-red-900/30',
  }
  // Wave 11: 4-статусная модель.
  const statusLabels: Record<string, string> = {
    new: 'Новая', in_progress: 'В работе', done: 'Готово', cancelled: 'Отмена',
  }

  return (
    <>
      {/* Overlay — сильный блюр + затемнение чтобы остальное размылось
          и фокус оставался на drawer'е. */}
      <div
        onClick={onClose}
        className={clsx(
          'fixed inset-0 z-[100] bg-black/70 transition-opacity duration-300',
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none',
        )}
        style={{ WebkitBackdropFilter: 'blur(10px)', backdropFilter: 'blur(10px)' }}
      />
      {/* Drawer справа — flex column для корректной работы footer'а
          на узких лаптопах. Ширина адаптивная по breakpoint'ам. */}
      <aside
        role="dialog"
        aria-modal="true"
        className={clsx(
          'fixed top-0 right-0 z-[110] h-full bg-surface-50 dark:bg-surface-900 shadow-2xl border-l border-surface-200 dark:border-surface-700',
          'w-full sm:w-[440px] lg:w-[520px] xl:w-[600px]',
          'flex flex-col',
          'transform transition-transform duration-300 ease-[cubic-bezier(0.4,0,0.2,1)]',
          isOpen ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        {/* Header — фиксирован сверху естественным flex'ом */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-surface-100 dark:border-surface-700 bg-surface-50 dark:bg-surface-900">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            {/* Встреча — первым бейджем: это главное, что отличает её от
                обычной задачи, вместе с местом ниже. */}
            {event.kind === 'meeting' && (
              <span className={clsx(
                'inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border whitespace-nowrap',
                MEETING_COLOR,
              )}>
                <UsersIcon size={10} /> Встреча
              </span>
            )}
            <span className={clsx(
              'inline-flex items-center text-[10px] font-medium px-2 py-0.5 rounded-full border whitespace-nowrap',
              SCOPE_COLORS[event.scope] || 'bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-300',
            )}>
              {SCOPE_LABEL[event.scope] || event.scope}
            </span>
            {event.fromFounder && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-surface-100 dark:bg-surface-900/30 text-surface-700 dark:text-surface-400 whitespace-nowrap">
                👑 От основателя
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors shrink-0"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body — растягивается и скроллится; footer не перекрывает контент */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 min-h-0">
          {/* Большой статус-баннер: с одного взгляда видно, в каком состоянии задача. */}
          {event.type === 'task' && event.status && (
            <div className={clsx(
              'rounded-xl px-4 py-3 flex items-center gap-3 flex-wrap',
              STATUS_BANNER_COLORS[event.status] || 'bg-surface-100 text-surface-700 dark:bg-surface-700 dark:text-surface-200',
            )}>
              {canChangeStatus && onStatusChange ? (
                <label className="flex items-center gap-2 text-sm font-semibold">
                  Статус
                  <select
                    value={event.status}
                    onChange={(e) => onStatusChange(e.target.value)}
                    disabled={changingStatus}
                    className="text-sm font-medium bg-white/70 dark:bg-surface-800 border border-black/10 dark:border-surface-700 rounded-md px-2 py-1 disabled:opacity-60"
                  >
                    <option value="new">Новая</option>
                    <option value="in_progress">В работе</option>
                    <option value="done">Готово</option>
                    <option value="cancelled">Отмена</option>
                  </select>
                </label>
              ) : (
                <span className="text-sm font-semibold">
                  {statusLabels[event.status] || event.status}
                </span>
              )}
              {onApprove && (
                <button
                  onClick={onApprove}
                  disabled={approving}
                  className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {approving ? 'Подтверждение…' : '✅ Подтвердить выполнение'}
                </button>
              )}
            </div>
          )}

          <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100">{event.title}</h2>

          {event.description && (
            <p className="text-sm text-surface-600 dark:text-surface-400 whitespace-pre-wrap leading-relaxed">
              {event.description}
            </p>
          )}

          <div className="grid grid-cols-1 gap-2">
            {event.priority && (
              <DetailRow icon={<Flag size={14} />} label="Приоритет">
                <span className={clsx('inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full', priorityColors[event.priority] || 'bg-surface-100')}>
                  {priorityLabels[event.priority] || event.priority}
                </span>
              </DetailRow>
            )}
            {event.status && (
              <DetailRow icon={<Edit size={14} />} label="Статус">
                <span className="text-sm text-surface-700 dark:text-surface-300">
                  {statusLabels[event.status] || event.status}
                </span>
              </DetailRow>
            )}
            {event.date && (
              <DetailRow icon={<CalIcon size={14} />} label="Дедлайн">
                <span className="text-sm text-surface-700 dark:text-surface-300">
                  {format(new Date(event.date), 'd MMMM yyyy, HH:mm', { locale: ru })}
                </span>
              </DetailRow>
            )}
            {event.createdAt && (
              <DetailRow icon={<CalIcon size={14} />} label="Создана">
                <span className="text-sm text-surface-700 dark:text-surface-300">
                  {format(new Date(event.createdAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
                </span>
              </DetailRow>
            )}
            {event.assigneeName && (
              <DetailRow icon={<User size={14} />} label="Исполнитель">
                <span className="text-sm text-surface-700 dark:text-surface-300">{event.assigneeName}</span>
              </DetailRow>
            )}
            {event.projectName && (
              <DetailRow icon={<FolderKanban size={14} />} label="Проект">
                <span className="text-sm text-surface-700 dark:text-surface-300">{event.projectName}</span>
              </DetailRow>
            )}
            {event.location && (
              <DetailRow icon={<MapPin size={14} />} label="Место">
                <span className="text-sm text-surface-700 dark:text-surface-300">{event.location}</span>
              </DetailRow>
            )}
          </div>
        </div>

        {/* Footer actions — естественный flex bottom без absolute */}
        <div className="shrink-0 px-5 py-3 border-t border-surface-100 dark:border-surface-700 bg-surface-50 dark:bg-surface-900 flex gap-2">
          {event.taskId && (
            <a
              href={`/tasks/${event.taskId}`}
              className="btn-secondary flex-1 justify-center text-sm"
            >
              Открыть полностью
            </a>
          )}
          <button onClick={onDelete} className="btn-secondary text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20" title="Удалить">
            <Trash2 size={15} />
          </button>
        </div>
      </aside>
    </>
  )
}

function DetailRow({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-surface-50 dark:bg-surface-800/50">
      <span className="text-surface-400 dark:text-surface-500 shrink-0">{icon}</span>
      <span className="text-xs text-surface-500 dark:text-surface-400 min-w-[80px]">{label}</span>
      <span className="flex-1 min-w-0">{children}</span>
    </div>
  )
}
