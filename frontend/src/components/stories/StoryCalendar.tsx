import { useState, useMemo, useCallback, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { storiesApi, projectsApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { useSocketConnected } from '@/lib/socketState'
import { storiesDailyTarget } from '@/pages/smm/smmShared'
import { Avatar } from '@/components/ui'
import { format, startOfMonth, endOfMonth, eachDayOfInterval, getDay, isToday } from 'date-fns'
import { ru } from 'date-fns/locale'
import { ChevronLeft, ChevronRight, ArrowLeft, Archive, Undo2 } from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'

interface StoryCalendarProps {
  employeeId?: string
  compact?: boolean
  adminAll?: boolean
  /** Режим сторисмейкера: хотя бы одна сторис за день — квадраты зелёные
   *  (без градаций «< половины / ≥ половины»). Руководительские виды
   *  (adminAll/employeeId) сохраняют градацию выполнения плана. */
  greenAnyProgress?: boolean
  /** Разрешить отмечать будущие дни (сторисмейкер может публиковать заранее).
   *  Не влияет на isReadonly — руководительские виды (adminAll/employeeId)
   *  остаются доступными только для просмотра. */
  allowFuture?: boolean
}

const FALLBACK_TARGET = 3 // used only if project has no smmData.storiesPerDay
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

/** Дневная норма на дату — единая формула (месячная норма / дни месяца), фолбэк storiesPerDay/3. */
function getDailyTarget(project: any, date: Date = new Date()): number {
  const t = storiesDailyTarget(project, date)
  return t > 0 ? t : (Number(project?.smmData?.storiesPerMonth) === 0 ? 0 : FALLBACK_TARGET)
}

export default function StoryCalendar({ employeeId, compact, adminAll, greenAnyProgress, allowFuture }: StoryCalendarProps) {
  const [current, setCurrent] = useState(new Date())
  const [selectedProject, setSelectedProject] = useState<any>(null)
  const [animMap, setAnimMap] = useState<Record<string, 'pop' | 'unpop'>>({})
  const user = useAuthStore(s => s.user)
  const qc = useQueryClient()
  // Track latest storiesCount per project+date to ignore stale mutation responses
  const latestCount = useRef<Record<string, number>>({})
  // Кто вправе отмечать — тот же список, что проверяет сервер. Раньше галочки
  // были кликабельны у всех, а сохранение отвечало 403: кнопка есть, толку нет.
  const STORY_WRITE_ROLES = ['admin', 'founder', 'smm_director', 'smm_specialist']
  const canWriteStories = [user?.role, user?.secondaryRole]
    .some(r => !!r && STORY_WRITE_ROLES.includes(r))
  const isReadonly = !!employeeId || !!adminAll || !canWriteStories
  // ВСЕ авторизованные видят все отметки команды — иначе:
  //  - менеджер не видит отметки участников (фикс был раньше)
  //  - участник не видит отметки менеджера (этот фикс — асимметрия)
  // Просмотр общий, редактирование своих — через employeeId на бэке.

  const from = format(startOfMonth(current), 'yyyy-MM-dd')
  const to = format(endOfMonth(current), 'yyyy-MM-dd')
  // Если открыт календарь конкретного employee — кэшируем под его id
  // (для удобства EmployeeDetailPage), иначе общий кэш 'all'.
  const userId = employeeId || user?.id || ''
  const cacheKey = employeeId ? userId : 'all'

  // Опрос — только пока нет связи с сервером (08.11.2026): при живом сокете
  // каждую отметку приносит событие stories:changed, и опрос был лишним.
  const live = useSocketConnected()
  const { data: stories } = useQuery({
    queryKey: ['stories', cacheKey, from, to],
    queryFn: () => storiesApi.all(from, to),
    refetchInterval: live ? false : 30_000,
  })

  const { data: projects } = useQuery({
    queryKey: ['projects'],
    queryFn: () => projectsApi.list(),
  })

  const upsertStory = useMutation({
    mutationFn: storiesApi.upsert,
    onMutate: async ({ projectId, date, storiesCount }: any) => {
      const dateKey = typeof date === 'string' ? date.split('T')[0] : date
      const trackKey = `${projectId}-${dateKey}`
      // Record latest intended count — used to discard stale responses
      latestCount.current[trackKey] = storiesCount

      await qc.cancelQueries({ queryKey: ['stories', cacheKey, from, to] })
      const previous = qc.getQueryData(['stories', cacheKey, from, to])

      qc.setQueryData(['stories', cacheKey, from, to], (old: any[]) => {
        if (!old) return old
        // Совпадение ищем И по сотруднику: раньше черновик переписывал ЧУЖУЮ
        // строку за тот же день, и после ответа сервера цифра прыгала.
        const mine = (s: any) => s.projectId === projectId
          && s.date?.split('T')[0] === dateKey && s.employeeId === userId
        if (old.some(mine)) return old.map((s: any) => (mine(s) ? { ...s, storiesCount } : s))
        return [...old, { projectId, date: dateKey, storiesCount, employeeId: userId, id: `temp-${Date.now()}` }]
      })
      return { previous, trackKey, storiesCount }
    },
    onError: (err: any, _vars: any, context: any) => {
      qc.setQueryData(['stories', cacheKey, from, to], context?.previous)
      // Сервер отказал (чужой проект, нет связи) — говорим почему (27.11.2026):
      // раньше отметка молча исчезала.
      const m = err?.response?.data?.message
      toast.error(typeof m === 'string' && m.trim() ? m : 'Сторис не сохранились — попробуйте ещё раз')
    },
    onSuccess: (serverData: any, _vars: any, context: any) => {
      const { trackKey, storiesCount } = context || {}
      // If a newer mutation already fired for this cell, ignore this stale response
      if (trackKey && latestCount.current[trackKey] !== storiesCount) return
      if (trackKey) delete latestCount.current[trackKey]

      qc.setQueryData(['stories', cacheKey, from, to], (old: any[]) => {
        if (!old || !serverData) return old
        const dateKey = serverData.date?.split('T')[0]
        return old.map((s: any) =>
          s.projectId === serverData.projectId && s.date?.split('T')[0] === dateKey
            && s.employeeId === serverData.employeeId
            ? { ...s, ...serverData }
            : s
        )
      })
    },
    // Сторис кормят ещё и «Сторисы», и карточку проекта — их ключ другой,
    // без этого отметка доезжала не на все экраны.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      qc.invalidateQueries({ queryKey: ['stories-check'] })
    },
  })

  const scopedProjects = useMemo(() => {
    // Завершённые проекты тоже остаются в календаре — нужно для истории
    // и аналитики. Скрываем только архивные.
    // Истории — это SMM-инструмент. Не-SMM проекты (веб-сайты, CRM,
    // дизайн) не имеют storiesPerDay плана — их в списке быть не должно,
    // иначе фронт показывает их с "0/3" и красными точками что вводит
    // founder в заблуждение.
    const base = (projects || []).filter((p: any) =>
      !p.isArchived && p.projectType === 'SMM',
    )
    // Admin all view sees all SMM projects
    if (adminAll) return base
    // Viewing a specific employee — show only projects they belong to
    if (employeeId) {
      return base.filter((p: any) =>
        p.members?.some((m: any) => m.id === employeeId) || p.managerId === employeeId,
      )
    }
    if (['admin', 'founder'].includes(user?.role || '')) return base
    // Флаг «сторисмейкер» на карточке сотрудника — видит все SMM-проекты и
    // может вносить отметки в любой. СММ-специалист тоже отвечает за сторис
    // (роль сторисмейкера упразднена) — видит все SMM-проекты.
    if (user?.isStoryMaker || user?.role === 'smm_specialist') return base
    // Everyone else (PM, SMM, designer, etc.): projects where they are member OR manager
    return base.filter((p: any) =>
      p.members?.some((m: any) => m.id === user?.id) || p.managerId === user?.id,
    )
  }, [projects, user, employeeId, adminAll])

  // Архив историй: проект больше не требует сторис (флаг storiesArchived,
  // НЕ настоящий архив проекта). Активный список и вкладка «Архив».
  const activeProjects = useMemo(
    () => scopedProjects.filter((p: any) => !p.storiesArchived), [scopedProjects])
  const storiesArchivedProjects = useMemo(
    () => scopedProjects.filter((p: any) => p.storiesArchived), [scopedProjects])
  const [archiveView, setArchiveView] = useState(false)
  // Кто может архивировать истории: сторисмейкер + руководитель SMM + топ.
  const canArchiveStories = !employeeId && (
    user?.isStoryMaker
    || ['smm_specialist', 'smm_director', 'admin', 'founder'].includes(user?.role || '')
    || ['smm_specialist', 'smm_director'].includes(user?.secondaryRole || '')
  )
  // По конкретному проекту (15.11.2026, так же проверяет сервер): руководство —
  // любой, остальные — только свой (менеджер, участник, назначенный специалист).
  const isStoriesMgmt = [user?.role, user?.secondaryRole].some(r => !!r && ['admin', 'founder', 'smm_director'].includes(r))
  const canArchiveProject = (p: any) => canArchiveStories && (isStoriesMgmt
    || p?.managerId === user?.id
    || !!p?.members?.some((m: any) => m.id === user?.id)
    || (Array.isArray(p?.smmData?.smmSpecialistIds) && p.smmData.smmSpecialistIds.includes(user?.id)))
  const archiveMut = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      projectsApi.setStoriesArchived(id, archived),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['projects'] })
      toast.success(v.archived ? 'Проект убран в архив историй' : 'Проект возвращён в работу')
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Не удалось сохранить'),
  })

  /** projectId → дата → сумма отметок из выбранного набора строк. */
  const buildMap = (src: any[]) => {
    const map: Record<string, Record<string, number>> = {}
    src.forEach((s: any) => {
      const dateKey = typeof s.date === 'string' ? s.date.split('T')[0] : format(new Date(s.date), 'yyyy-MM-dd')
      if (!map[s.projectId]) map[s.projectId] = {}
      map[s.projectId][dateKey] = (map[s.projectId][dateKey] || 0) + (s.storiesCount || s.count || 0)
    })
    return map
  }

  // Сумма ВСЕЙ команды — ею красится день: сторис делают вместе, и день
  // закрыт, когда норму выполнили сообща.
  const teamMap = useMemo(() => buildMap(stories || []), [stories])

  // Только СВОИ отметки — ими управляют галочки. Раньше в клетке стояла
  // сумма команды, а сохранялась она в личную строку: коллега отметил 5,
  // вы жали шестую — и в дне получалось 11. Теперь показываем и пишем одно
  // и то же. В обзоре руководителя (adminAll) по-прежнему сумма команды.
  const storyMap = useMemo(() => {
    if (adminAll) return teamMap
    const owner = employeeId || user?.id
    return buildMap((stories || []).filter((s: any) => s.employeeId === owner))
  }, [stories, employeeId, adminAll, teamMap, user?.id])

  // Build per-employee story map: projectId -> employeeId -> { name, avatar, total, byDate }
  const empStoryMap = useMemo(() => {
    if (!adminAll) return {}
    const map: Record<string, Record<string, { name: string; avatar?: string; total: number; byDate: Record<string, number> }>> = {}
    const src = stories || []
    src.forEach((s: any) => {
      const dateKey = typeof s.date === 'string' ? s.date.split('T')[0] : format(new Date(s.date), 'yyyy-MM-dd')
      const eid = s.employeeId
      if (!map[s.projectId]) map[s.projectId] = {}
      if (!map[s.projectId][eid]) map[s.projectId][eid] = { name: s.employee?.name || eid, avatar: s.employee?.avatar, total: 0, byDate: {} }
      const cnt = s.storiesCount || s.count || 0
      map[s.projectId][eid].total += cnt
      map[s.projectId][eid].byDate[dateKey] = (map[s.projectId][eid].byDate[dateKey] || 0) + cnt
    })
    return map
  }, [stories, adminAll])

  // Per-project total for current month
  const projectTotals = useMemo(() => {
    const totals: Record<string, number> = {}
    activeProjects.forEach((p: any) => {
      const pm = teamMap[p.id] || {}
      totals[p.id] = Object.values(pm).reduce((sum: number, c: any) => sum + c, 0)
    })
    return totals
  }, [activeProjects, teamMap])

  const monthStart = startOfMonth(current)
  const monthEnd = endOfMonth(current)
  const days = eachDayOfInterval({ start: monthStart, end: monthEnd })
  const startPad = (getDay(monthStart) + 6) % 7

  /** Видимый диапазон дней для конкретного проекта.
   *  Если проект начался посреди месяца — отрезаем дни до startDate,
   *  чтобы не рисовать пустые клетки за период, когда проекта ещё не было. */
  const projectDaysFor = (project: any) => {
    if (!project?.startDate) return { days, startPad }
    const projStart = new Date(project.startDate)
    // Проект стартовал в будущих месяцах или раньше текущего — без клампа.
    if (projStart <= monthStart) return { days, startPad }
    if (projStart > monthEnd) return { days: [], startPad: 0 }
    return {
      days: eachDayOfInterval({ start: projStart, end: monthEnd }),
      startPad: (getDay(projStart) + 6) % 7,
    }
  }

  /** Color a day by progress against the target. */
  const getDayColor = (count: number, date: Date, target: number) => {
    const past = date < new Date() && !isToday(date)
    const relevant = past || isToday(date)
    if (!relevant) return 'bg-surface-50 dark:bg-surface-700 text-surface-400'
    if (count === 0) return 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400'
    if (count >= target) return 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
    // Partially done — between 1 and target-1
    const pct = target > 0 ? count / target : 0
    if (pct >= 0.5) return 'bg-surface-100 dark:bg-surface-900/30 text-surface-700 dark:text-surface-400'
    return 'bg-surface-100 dark:bg-surface-900/30 text-surface-700 dark:text-surface-400'
  }

  const triggerAnim = useCallback((key: string, type: 'pop' | 'unpop') => {
    setAnimMap(prev => ({ ...prev, [key]: type }))
    setTimeout(() => setAnimMap(prev => {
      const next = { ...prev }
      delete next[key]
      return next
    }), 400)
  }, [])

  const handleCheck = (projectId: string, dateStr: string, checkboxIndex: number, currentCount: number, target: number) => {
    if (isReadonly) return
    const newCount = checkboxIndex > currentCount ? checkboxIndex : checkboxIndex - 1
    // animate all affected checkboxes
    for (let i = 1; i <= target; i++) {
      const key = `${dateStr}-${i}`
      const wasActive = i <= currentCount
      const willBeActive = i <= Math.max(0, newCount)
      if (wasActive !== willBeActive) {
        triggerAnim(key, willBeActive ? 'pop' : 'unpop')
      }
    }
    upsertStory.mutate({ projectId, date: dateStr, storiesCount: Math.max(0, newCount) })
  }

  /** Отметить ещё одну сторис сверх дневного плана (дневной лимит снят). */
  const handleAddExtra = (projectId: string, dateStr: string, currentCount: number) => {
    if (isReadonly) return
    upsertStory.mutate({ projectId, date: dateStr, storiesCount: currentCount + 1 })
  }

  /** Checkbox color: filled vs target. */
  const getCheckboxColor = (index: number, count: number, target: number) => {
    if (index > count) return 'bg-surface-200 dark:bg-surface-600'
    // Сторисмейкер: сделала хотя бы одну — уже зелёный (просьба Фарзоны/руководства).
    if (greenAnyProgress) return 'bg-green-500'
    if (count >= target) return 'bg-green-500'
    const pct = target > 0 ? count / target : 0
    if (pct >= 0.5) return 'bg-surface-400'
    return 'bg-surface-400'
  }

  // Project list view
  if (!selectedProject) {
    return (
      <div className={clsx('card', compact && 'p-3')}>
        <div className="flex items-center justify-between mb-3">
          <h3 className={clsx('font-semibold text-surface-900 dark:text-surface-100 tracking-tight', compact ? 'text-sm' : 'text-base')}>
            Истории
          </h3>
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Прошлый месяц" onClick={() => setCurrent(d => new Date(d.getFullYear(), d.getMonth() - 1))} className="p-2.5 -m-1 sm:p-1 sm:m-0 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg text-surface-400">
              <ChevronLeft size={15} />
            </button>
            <span className="text-xs font-medium text-surface-600 dark:text-surface-300 min-w-[90px] text-center capitalize">
              {format(current, 'LLL yyyy', { locale: ru })}
            </span>
            <button type="button" aria-label="Следующий месяц" onClick={() => setCurrent(d => new Date(d.getFullYear(), d.getMonth() + 1))} className="p-2.5 -m-1 sm:p-1 sm:m-0 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg text-surface-400">
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        {/* Вкладки «Активные / Архив» — архив историй сторисмейкера. */}
        {(canArchiveStories || storiesArchivedProjects.length > 0) && (
          <div className="flex gap-1.5 mb-3">
            <button onClick={() => setArchiveView(false)} className={clsx(
              'px-3 py-1 rounded-full text-xs font-medium transition-colors',
              !archiveView ? 'bg-primary-600 text-white' : 'bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-600',
            )}>Активные</button>
            <button onClick={() => setArchiveView(true)} className={clsx(
              'px-3 py-1 rounded-full text-xs font-medium transition-colors inline-flex items-center gap-1',
              archiveView ? 'bg-primary-600 text-white' : 'bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-600',
            )}><Archive size={11} /> Архив{storiesArchivedProjects.length > 0 ? ` (${storiesArchivedProjects.length})` : ''}</button>
          </div>
        )}

        {(archiveView ? storiesArchivedProjects : activeProjects).length === 0 ? (
          <p className="text-xs text-surface-400 dark:text-surface-500 text-center py-4">
            {archiveView ? 'Архив пуст' : 'Нет активных проектов'}
          </p>
        ) : (
          <div className="space-y-2">
            {(archiveView ? storiesArchivedProjects : activeProjects).map((project: any) => {
              const total = projectTotals[project.id] || 0
              // Список проектов отвечает на вопрос «закрыт ли день по проекту»,
              // поэтому здесь сумма команды, а не личные отметки.
              const pm = teamMap[project.id] || {}
              const daysWithStories = Object.values(pm).filter((c: any) => c > 0).length
              const todayKey = format(new Date(), 'yyyy-MM-dd')
              const todayCount = pm[todayKey] || 0
              const dailyTarget = getDailyTarget(project)
              const todayDone = todayCount >= dailyTarget
              return (
                <button
                  key={project.id}
                  onClick={() => setSelectedProject(project)}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-surface-50 dark:hover:bg-surface-700/50 transition-colors text-left"
                >
                  {/* Member avatars */}
                  {project.members?.length > 0 ? (
                    <div className="flex -space-x-2 shrink-0">
                      {project.members.slice(0, 3).map((m: any) => (
                        <div key={m.id} title={m.name} className="ring-2 ring-white dark:ring-surface-800 rounded-full shrink-0 cursor-default">
                          <Avatar name={m.name} src={m.avatar} size={24} />
                        </div>
                      ))}
                      {project.members.length > 3 && (
                        <div className="w-6 h-6 rounded-full bg-surface-200 dark:bg-surface-600 ring-2 ring-white dark:ring-surface-800 flex items-center justify-center text-[9px] font-semibold text-surface-600 dark:text-surface-300 shrink-0">
                          +{project.members.length - 3}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: project.color || '#18181b' }} />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-surface-900 dark:text-surface-100 truncate">{project.name}</p>
                    <p className="text-xs text-surface-400 dark:text-surface-500">{daysWithStories} дней • {total} историй</p>
                    {adminAll && empStoryMap[project.id] && Object.keys(empStoryMap[project.id]).length > 1 && (
                      <div className="flex flex-wrap gap-2 mt-1">
                        {Object.values(empStoryMap[project.id]).map((emp: any) => (
                          <div key={emp.name} className="flex items-center gap-1">
                            <Avatar name={emp.name} src={emp.avatar} size={14} />
                            <span className="text-[10px] text-surface-500 dark:text-surface-400">{emp.total}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!archiveView && (
                      <>
                        <div className="flex gap-1">
                          {Array.from({ length: dailyTarget }, (_, idx) => idx + 1).map(i => {
                            let dotColor: string
                            if (todayCount === 0) {
                              dotColor = 'bg-red-500'
                            } else if (i <= todayCount) {
                              if (greenAnyProgress || todayCount >= dailyTarget) dotColor = 'bg-green-500'
                              else if (todayCount / dailyTarget >= 0.5) dotColor = 'bg-surface-400'
                              else dotColor = 'bg-surface-400'
                            } else {
                              dotColor = 'bg-surface-300 dark:bg-surface-600'
                            }
                            return <div key={i} className={clsx('w-3 h-3 rounded-full transition-colors duration-300', dotColor)} />
                          })}
                        </div>
                        <span className="text-[9px] font-semibold text-surface-400 dark:text-surface-500 min-w-[26px] text-right">
                          {todayCount}/{dailyTarget}
                        </span>
                      </>
                    )}
                    {canArchiveProject(project) && (
                      // span[role=button]: вложенный <button> в <button> невалиден.
                      <span
                        role="button"
                        tabIndex={0}
                        title={archiveView ? 'Вернуть в работу' : 'Истории больше не нужны — в архив'}
                        onClick={(e) => {
                          e.stopPropagation()
                          archiveMut.mutate({ id: project.id, archived: !archiveView })
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault(); e.stopPropagation()
                            archiveMut.mutate({ id: project.id, archived: !archiveView })
                          }
                        }}
                        className={clsx(
                          'ml-1.5 p-1.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
                          archiveView
                            ? 'text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/30'
                            : 'text-surface-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20',
                        )}
                      >
                        {archiveView ? <Undo2 size={14} /> : <Archive size={14} />}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {/* Legend */}
        {greenAnyProgress ? (
          <div className="flex gap-3 text-[10px] mt-3 pt-3 border-t border-surface-100 dark:border-surface-700">
            <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-red-500" /><span className="text-surface-400 dark:text-surface-500">0 за сегодня</span></div>
            <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-green-500" /><span className="text-surface-400 dark:text-surface-500">есть истории</span></div>
          </div>
        ) : (
          <div className="flex gap-3 text-[10px] mt-3 pt-3 border-t border-surface-100 dark:border-surface-700">
            <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-surface-400" /><span className="text-surface-400 dark:text-surface-500">1</span></div>
            <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-surface-400" /><span className="text-surface-400 dark:text-surface-500">2</span></div>
            <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-green-500" /><span className="text-surface-400 dark:text-surface-500">3</span></div>
          </div>
        )}
      </div>
    )
  }

  // Project calendar view
  const projectStories = storyMap[selectedProject.id] || {}      // мои отметки — ими управляют галочки
  const projectTeam = teamMap[selectedProject.id] || {}          // сумма команды — ею красится день
  const dailyTarget = getDailyTarget(selectedProject, current)
  // Календарь стартует от project.startDate, если он внутри текущего месяца —
  // дни до старта проекта не рендерим (раньше там были пустые клетки).
  const { days: projectDays, startPad: projectPad } = projectDaysFor(selectedProject)
  const myTotalMonth = Object.values(projectStories).reduce((a: number, b: any) => a + b, 0)
  const teamTotalMonth = Object.values(projectTeam).reduce((a: number, b: any) => a + b, 0)

  return (
    <div className={clsx('card', compact && 'p-3')}>
      <div className="flex items-center gap-2 mb-3">
        <button onClick={() => setSelectedProject(null)} className="p-2.5 -m-1 sm:p-1 sm:m-0 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg text-surface-400">
          <ArrowLeft size={15} />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: selectedProject.color || '#18181b' }} />
            <h3 className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">{selectedProject.name}</h3>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 shrink-0">
              план: {dailyTarget}/день
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Прошлый месяц" onClick={() => setCurrent(d => new Date(d.getFullYear(), d.getMonth() - 1))} className="p-2.5 -m-1 sm:p-1 sm:m-0 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg text-surface-400">
            <ChevronLeft size={14} />
          </button>
          <span className="text-xs font-medium text-surface-600 dark:text-surface-300 capitalize">
            {format(current, 'LLL', { locale: ru })}
          </span>
          <button type="button" aria-label="Следующий месяц" onClick={() => setCurrent(d => new Date(d.getFullYear(), d.getMonth() + 1))} className="p-2.5 -m-1 sm:p-1 sm:m-0 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg text-surface-400">
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-0.5 mb-1">
        {WEEKDAYS.map(d => (
          <div key={d} className="text-center text-[9px] font-semibold text-surface-400 dark:text-surface-500 py-0.5">{d}</div>
        ))}
      </div>

      {/* Calendar days with 3 checkboxes */}
      {projectDays.length === 0 ? (
        <p className="text-xs text-surface-400 text-center py-6">
          Проект ещё не стартовал в этом месяце
        </p>
      ) : (
      <div className="grid grid-cols-7 gap-0.5">
        {Array.from({ length: projectPad }).map((_, i) => <div key={`pad-${i}`} />)}
        {projectDays.map(day => {
          const dateKey = format(day, 'yyyy-MM-dd')
          const count = projectStories[dateKey] || 0             // моё за день
          const teamCount = projectTeam[dateKey] || 0            // вместе с коллегами
          const past = day < new Date() && !isToday(day)
          const future = day > new Date() && !isToday(day)
          // allowFuture (сторисмейкер) снимает блокировку будущих дней —
          // остальные виды (руководительские/readonly) её сохраняют.
          const blockedFuture = future && !allowFuture

          return (
            <div
              key={day.toISOString()}
              className={clsx(
                'rounded-lg p-0.5 flex flex-col items-center gap-0.5',
                isToday(day) && 'ring-1 ring-primary-400',
                // Сегодня краснеет наравне с прошедшими днями: экран нужен,
                // чтобы видеть незакрытый день сегодня, а не завтра.
                (past || isToday(day)) && teamCount === 0 && 'bg-red-50 dark:bg-red-900/20',
                blockedFuture && 'opacity-50',
              )}
            >
              <span className={clsx('text-[9px] font-medium', isToday(day) ? 'text-primary-600 dark:text-primary-400' : 'text-surface-500 dark:text-surface-400')}>
                {format(day, 'd')}
              </span>
              {adminAll && empStoryMap[selectedProject.id] && (() => {
                const contributors = Object.values(empStoryMap[selectedProject.id]).filter((emp: any) => emp.byDate[dateKey] > 0)
                if (contributors.length <= 1) return null
                return (
                  <div className="flex -space-x-1 mb-0.5">
                    {contributors.map((emp: any) => (
                      <div key={emp.name} title={`${emp.name}: ${emp.byDate[dateKey]}`} className="ring-1 ring-white dark:ring-surface-800 rounded-full">
                        <Avatar name={emp.name} src={emp.avatar} size={10} />
                      </div>
                    ))}
                  </div>
                )
              })()}
              <div className="flex flex-wrap items-center justify-center gap-1">
                <div className={clsx('flex flex-wrap justify-center gap-1', dailyTarget > 4 && 'max-w-[52px]')}>
                  {Array.from({ length: dailyTarget }, (_, idx) => idx + 1).map(i => {
                    const animKey = `${dateKey}-${i}`
                    const animType = animMap[animKey]
                    return (
                      <button
                        key={i}
                        // При превышении плана чекбоксы инертны: клик по клетке
                        // «схлопывал» бы счёт (7 → 2). Убавление — кнопкой «−».
                        disabled={isReadonly || blockedFuture || count > dailyTarget}
                        onClick={() => !blockedFuture && count <= dailyTarget && handleCheck(selectedProject.id, dateKey, i, count, dailyTarget)}
                        className={clsx(
                          'w-4 h-4 rounded-sm transition-colors duration-200',
                          getCheckboxColor(i, count, dailyTarget),
                          i <= count && 'shadow-sm',
                          !isReadonly && !blockedFuture && count <= dailyTarget && 'hover:scale-125 cursor-pointer',
                          (isReadonly || blockedFuture || count > dailyTarget) && 'cursor-default',
                          animType === 'pop'   && 'story-checkbox-pop',
                          animType === 'unpop' && 'story-checkbox-unpop',
                        )}
                      />
                    )
                  })}
                </div>
                {/* Вклад коллег за этот день: галочки показывают только своё,
                    а день закрывается командой — без этой подписи было бы
                    непонятно, почему клетка не красная. */}
                {!adminAll && teamCount > count && (
                  <span title={`Всего по проекту за день: ${teamCount}`}
                    className="text-[9px] font-semibold text-surface-400 dark:text-surface-500 leading-none">
                    +{teamCount - count}
                  </span>
                )}
                {/* Больше плана — чекбоксов свыше dailyTarget не рисуем, показываем число. */}
                {count > dailyTarget && (
                  <span className="text-[9px] font-bold text-green-600 dark:text-green-400 leading-none">
                    {count}
                  </span>
                )}
                {/* Сверх плана: «+» добавляет, «−» убавляет по одной. */}
                {!isReadonly && !blockedFuture && count > dailyTarget && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      upsertStory.mutate({ projectId: selectedProject.id, date: dateKey, storiesCount: count - 1 })
                    }}
                    title="Убрать одну сторис"
                    className="w-4 h-4 rounded-sm bg-surface-200 dark:bg-surface-600 hover:bg-surface-300 dark:hover:bg-surface-500 flex items-center justify-center text-[10px] font-bold leading-none text-surface-600 dark:text-surface-300 cursor-pointer"
                  >
                    −
                  </button>
                )}
                {!isReadonly && !blockedFuture && count >= dailyTarget && count < 30 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleAddExtra(selectedProject.id, dateKey, count)
                    }}
                    title="Добавить ещё одну сторис сверх плана"
                    className="w-4 h-4 rounded-sm bg-surface-200 dark:bg-surface-600 hover:bg-surface-300 dark:hover:bg-surface-500 flex items-center justify-center text-[10px] font-bold leading-none text-surface-600 dark:text-surface-300 cursor-pointer"
                  >
                    +
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      )}

      {/* Month total */}
      <div className="flex items-center justify-between mt-3 pt-2 border-t border-surface-100 dark:border-surface-700 text-xs">
        <span className="text-surface-400 dark:text-surface-500">Итого за месяц</span>
        <span className="font-semibold text-surface-700 dark:text-surface-300">
          {Object.values(projectStories).reduce((s: number, c: any) => s + c, 0)} историй
          {!adminAll && teamTotalMonth > myTotalMonth && (
            <span className="font-normal text-surface-400 dark:text-surface-500"> · у команды {teamTotalMonth}</span>
          )}
        </span>
      </div>

      {/* Legend */}
      {greenAnyProgress ? (
        <div className="flex flex-wrap gap-3 text-[10px] mt-2">
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-red-400" /><span className="text-surface-400">0 (нет)</span></div>
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-green-500" /><span className="text-surface-400">есть истории · план {dailyTarget}/день</span></div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3 text-[10px] mt-2">
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-red-400" /><span className="text-surface-400">0 (нет)</span></div>
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-surface-400" /><span className="text-surface-400">&lt; половины</span></div>
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-surface-400" /><span className="text-surface-400">≥ половины</span></div>
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-green-500" /><span className="text-surface-400">план ({dailyTarget})</span></div>
        </div>
      )}

      {/* Per-employee breakdown (admin only, multi-member) */}
      {adminAll && empStoryMap[selectedProject.id] && Object.keys(empStoryMap[selectedProject.id]).length > 1 && (
        <div className="mt-3 pt-3 border-t border-surface-100 dark:border-surface-700 space-y-1.5">
          <p className="text-[10px] font-semibold text-surface-400 dark:text-surface-500 uppercase tracking-wide">По сотрудникам</p>
          {Object.values(empStoryMap[selectedProject.id]).sort((a: any, b: any) => b.total - a.total).map((emp: any) => (
            <div key={emp.name} className="flex items-center gap-2">
              <Avatar name={emp.name} src={emp.avatar} size={18} />
              <span className="text-xs text-surface-700 dark:text-surface-300 flex-1 truncate">{emp.name}</span>
              <span className="text-xs font-semibold text-surface-900 dark:text-surface-100">{emp.total}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
