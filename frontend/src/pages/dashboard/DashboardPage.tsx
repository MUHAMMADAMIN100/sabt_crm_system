import { useQuery } from '@tanstack/react-query'
import { useMemo, lazy, Suspense } from 'react'
import { analyticsApi, tasksApi, projectsApi, storiesApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { useTranslation } from '@/i18n'
import { StatCard, PageLoader, StatusBadge, PriorityBadge, ProgressBar, Avatar } from '@/components/ui'
import { FolderKanban, CheckSquare, Users, Clock, AlertTriangle, TrendingDown } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { format, startOfMonth } from 'date-fns'
import { isTaskOverdue } from '@/lib/taskStatus'
import { useChartColors } from '@/lib/theme'
import { isDevDirector, hasAnyRole, canSeeDevSection } from '@/lib/permissions'
import { isDevProjectType } from '@/lib/projectType'
import { storiesDailyTarget } from '@/pages/smm/smmShared'

const FounderDashboard = lazy(() => import('./components/FounderDashboard'))
const PMDashboard = lazy(() => import('./components/PMDashboard'))

// Менеджер по продажам: экран «Сегодня» — дела по лидам, оплаты клиентов,
// свои задачи, план и KPI (Продажи, этап 2, 15.11.2026).
const SalesManagerDashboard = lazy(() => import('./components/SalesManagerDashboard'))
// Кабинет команды разработки: производственные карточки доски и обычные
// поручения — ДВУМЯ отдельными блоками, чтобы одно не терялось в другом.
const MyDevCards = lazy(() => import('./components/MyDevCards'))
const MyPlainTasks = lazy(() => import('./components/MyPlainTasks'))
const StorymakerDashboard = lazy(() => import('./components/StorymakerDashboard'))
// Кабинет SMM-специалиста: главные задачи из контент-плана + отметка сторис за день.
const SmmSpecialistDashboard = lazy(() => import('./components/SmmSpecialistDashboard'))
const TransportCard = lazy(() => import('@/components/transport/TransportCard'))
const ProductionDashboard = lazy(() => import('./components/ProductionDashboard'))
const ProducerDashboard = lazy(() => import('./components/ProducerDashboard'))
/** KPI команды разработки — кабинет руководителя направления. */
const DevTeamKpiWidget = lazy(() => import('@/components/kpi/DevTeamKpiWidget'))
// Круговая по статусам — лениво: recharts нужна только руководству (08.11.2026).
const TasksByStatusPie = lazy(() => import('./components/TasksByStatusPie'))


// ── Helpers for story dot colors ──────────────────────────────────
function storyDotColor(index: number, count: number, target: number) {
  if (index > count) return 'bg-surface-200 dark:bg-surface-600'
  if (count >= target) return 'bg-green-500'
  const pct = target > 0 ? count / target : 0
  if (pct >= 0.5) return 'bg-surface-400'
  return 'bg-surface-400'
}

function projectDailyTarget(project: any): number { return storiesDailyTarget(project) }

// ── Stories widget ────────────────────────────────────────────────
function StoriesWidget({ myProjects, todayStoryMap, monthTotalActual, monthTotalExpected, monthPct, daysElapsed }: {
  myProjects: any[]
  todayStoryMap: Record<string, number>
  monthTotalActual: number
  monthTotalExpected: number
  monthPct: number
  daysElapsed: number
}) {
  const todayDone = myProjects.filter(p => (todayStoryMap[p.id] || 0) >= projectDailyTarget(p)).length
  const allDoneToday = myProjects.length > 0 && todayDone === myProjects.length

  return (
    <div className="card animate-fade-up">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-surface-900 dark:text-surface-100 text-sm">Истории сегодня</h3>
        {myProjects.length > 0 && (
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
            allDoneToday
              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
              : 'bg-surface-100 text-surface-500 dark:bg-surface-700 dark:text-surface-400'
          }`}>
            {todayDone}/{myProjects.length} проектов
          </span>
        )}
      </div>

      {myProjects.length === 0 ? (
        <p className="text-xs text-surface-400 dark:text-surface-500 text-center py-3">Нет активных проектов</p>
      ) : (
        <div className="space-y-2">
          {myProjects.map((project: any) => {
            const count = todayStoryMap[project.id] || 0
            const target = projectDailyTarget(project)
            const done = count >= target
            return (
              <div key={project.id} className="flex items-center gap-2 group">
                <div
                  className="w-2 h-2 rounded-full shrink-0 transition-transform duration-150 group-hover:scale-125"
                  style={{ backgroundColor: project.color || '#18181b' }}
                />
                <p className="text-xs font-medium text-surface-800 dark:text-surface-200 flex-1 truncate">
                  {project.name}
                </p>
                {/* dots = project's daily target */}
                <div className="flex gap-1 shrink-0">
                  {Array.from({ length: target }, (_, idx) => idx + 1).map(i => (
                    <div
                      key={i}
                      className={`w-3.5 h-3.5 rounded-full transition-all duration-300 ${storyDotColor(i, count, target)}`}
                    />
                  ))}
                </div>
                {/* Status */}
                {done ? (
                  <span className="text-[10px] font-bold text-green-600 dark:text-green-400 shrink-0 w-7 text-right">✓</span>
                ) : (
                  <span className={`text-[10px] font-semibold shrink-0 w-8 text-right ${
                    count === 0 ? 'text-red-500 dark:text-red-400' : 'text-surface-600 dark:text-surface-400'
                  }`}>{count}/{target}</span>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Monthly summary */}
      {myProjects.length > 0 && (
        <div className="mt-3 pt-3 border-t border-surface-100 dark:border-surface-700 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-surface-400 dark:text-surface-500">За месяц</span>
            <div className="flex items-center gap-1.5">
              <span className={`text-xs font-bold ${
                monthPct >= 80 ? 'text-green-600 dark:text-green-400'
                : monthPct >= 50 ? 'text-surface-600 dark:text-surface-400'
                : 'text-red-500 dark:text-red-400'
              }`}>{monthPct}%</span>
              <span className="text-xs text-surface-500 dark:text-surface-400">
                {monthTotalActual}/{monthTotalExpected}
              </span>
            </div>
          </div>
          <ProgressBar value={monthPct} />
          <p className="text-[10px] text-surface-400 dark:text-surface-500">
            {daysElapsed} {daysElapsed === 1 ? 'день' : daysElapsed < 5 ? 'дня' : 'дней'} •{' '}
            {myProjects.length} {myProjects.length === 1 ? 'проект' : myProjects.length < 5 ? 'проекта' : 'проектов'} •{' '}
            план по проекту
          </p>
        </div>
      )}
    </div>
  )
}

// Кабинет выбирается по ОСНОВНОЙ роли. Здесь только выбор и хуки, которые
// нужны каждой ветке; запросы общей («старой») панели — в LegacyDashboard
// (15.11.2026). Раньше они шли после ранних return, и когда ветка менялась
// без перезагрузки (например, сняли флаг «сторисмейкер» — me:changed по
// сокету), React падал: «Rendered more/fewer hooks than during the previous
// render».
function DashboardContent() {
  const user = useAuthStore(s => s.user)
  const role = user?.role || 'employee'
  const isFounderView = ['admin', 'founder'].includes(role)
  // Руководитель видеографии работает как производственник: у него съёмки,
  // а не сводка РМ — панель и меню такие же, как у дизайнера (решение
  // владельца, 18.09.2026). Сводка РМ остаётся у руководителя SMM.
  const isPMView = role === 'smm_director'
  // Руководитель разработки второй ролью поверх МП: тот же продажный дашборд
  // плюс KPI команды направления сверху.
  const isDevDirectorView = isDevDirector(user)
  const navigate = useNavigate()
  // Команда разработки — разработчики и проект-менеджер по разработке.
  const isDevTeam = role === 'developer' || role === 'pm_dev'
  // designer слита с video_editor «Монтажёр-дизайнер» (18.11.2026).
  const isWorkerView = ['smm_specialist', 'video_editor', 'developer', 'videographer', 'targetologist', 'employee'].includes(role)
  // «Сегодня» менеджера продаж — по основной роли; по второй — если основная
  // роль своего кабинета не имеет и иначе попала бы на общую панель
  // (руководитель или ПМ разработки со второй ролью МП, 15.11.2026): меню
  // продаж у них по второй роли тоже, и «Сегодня» не должно вести в пустоту.
  const SALES_ROLES = ['sales_manager_smm', 'sales_manager_dev']
  const isLegacyRole = !isFounderView && !isPMView && role !== 'producer' && !user?.isStoryMaker && !isWorkerView
  const isSalesView = SALES_ROLES.includes(role)
    || (isLegacyRole && hasAnyRole(role, user?.secondaryRole, SALES_ROLES))
  const isManagerPlus = ['admin', 'founder', 'smm_director'].includes(role)
  const isAdmin = ['admin', 'founder'].includes(role)
  // «Транспорт по работе» — SMM-специалист и видеограф (05.10.2026): строка
  // над панелью, сама панель не меняется.
  const TRANSPORT_ROLES = ['smm_specialist', 'videographer']
  const canAskTransport = TRANSPORT_ROLES.includes(role) || TRANSPORT_ROLES.includes(user?.secondaryRole || '')

  // Role-specific dashboards
  if (isFounderView) {
    return (
      <div className="space-y-6">
        <Suspense fallback={<PageLoader />}>
          <FounderDashboard />
        </Suspense>
      </div>
    )
  }

  if (isPMView) {
    return (
      <div className="space-y-6">
        <Suspense fallback={<PageLoader />}>
          <PMDashboard />
        </Suspense>
      </div>
    )
  }

  if (isSalesView) {
    return (
      <div className="space-y-6">
        {/* Руководителю направления — KPI его команды первым блоком: сразу
            видно, кто чем занят и на каком этапе задачи. Ниже остаётся его
            собственная панель менеджера по продажам. */}
        {isDevDirectorView && (
          <Suspense fallback={null}>
            <DevTeamKpiWidget onCreateTask={uid => navigate(`/tasks?new=1&assignee=${uid}`)} />
          </Suspense>
        )}
        {/* ПМ разработки со второй ролью МП — его карточки этапов остаются. */}
        {isDevTeam && (
          <Suspense fallback={null}>
            <MyDevCards />
          </Suspense>
        )}
        <Suspense fallback={<PageLoader />}>
          <SalesManagerDashboard />
        </Suspense>
      </div>
    )
  }

  // Продюсер — только календарь съёмок: всё остальное приходит в Telegram.
  if (role === 'producer') {
    return (
      <Suspense fallback={<PageLoader />}>
        <ProducerDashboard />
      </Suspense>
    )
  }

  // Сторисмейкер (флаг на карточке сотрудника) — оперативная сводка по сторис
  // всех SMM-проектов, а не карточки доски. Проверяем ДО isWorkerView.
  // SMM-специалист с флагом — в своём кабинете ниже (28.11.2026): сводка
  // сторис заменяла ему публикации дня, задачи и окно «Отметить сторис».
  if (user?.isStoryMaker && role !== 'smm_specialist') {
    // Сторисмейкер из производства (27.11.2026): у видеографа или
    // монтажёра-дизайнера с этим флагом сводка сторис заменяла весь кабинет,
    // и назначенные лично ему съёмки, монтаж и макеты было негде открыть и
    // отметить. Сводка остаётся первой, кабинет производства — под ней.
    const storyProduction = ['videographer', 'video_editor']
      .some(r => r === role || r === user?.secondaryRole)
    return (
      <div className="space-y-6">
        {canAskTransport && (
          <Suspense fallback={null}>
            <TransportCard />
          </Suspense>
        )}
        <Suspense fallback={<PageLoader />}>
          <StorymakerDashboard />
        </Suspense>
        {storyProduction && (
          <Suspense fallback={<PageLoader />}>
            <ProductionDashboard />
          </Suspense>
        )}
      </div>
    )
  }

  if (isWorkerView) {
    const isSmmSpecialist = role === 'smm_specialist'
    // Производство (видеограф / монтажёр-дизайнер) — карточки, назначенные
    // лично. Вторую роль тоже учитываем: «Видеограф / Монтажёр-дизайнер» —
    // обычная связка, и тогда в одном списке и съёмки, и монтаж, и макеты.
    const PROD_ROLES = ['videographer', 'video_editor']
    const isProduction = PROD_ROLES.includes(role) || PROD_ROLES.includes(user?.secondaryRole || '')
    return (
      <div className="space-y-6">
        {canAskTransport && (
          <Suspense fallback={null}>
            <TransportCard />
          </Suspense>
        )}
        {/* Сторисмейкер-SMM-специалист: сводка сторис первой, кабинет под ней. */}
        {isSmmSpecialist && user?.isStoryMaker && (
          <Suspense fallback={<PageLoader />}>
            <StorymakerDashboard />
          </Suspense>
        )}
        {/* SMM-специалист: главные задачи из контент-плана + отметка сторис за день. */}
        {isSmmSpecialist && (
          <Suspense fallback={<PageLoader />}>
            <SmmSpecialistDashboard />
          </Suspense>
        )}
        {/* Видеограф / монтажёр-дизайнер: съёмки, монтаж и макеты — свои. */}
        {isProduction && (
          <Suspense fallback={<PageLoader />}>
            <ProductionDashboard />
          </Suspense>
        )}
        {/* Разработчику — его карточки этапов с доски «Разработка». */}
        {isDevTeam && (
          <Suspense fallback={null}>
            <MyDevCards />
          </Suspense>
        )}
        {/* Свои задачи у кабинетов с календарём живут в дне календаря. */}
        <Suspense fallback={null}>
          <MyPlainTasks hidePersonal={isSmmSpecialist || isProduction} emptyHint={!isSmmSpecialist && !isProduction && !isDevTeam} />
        </Suspense>
      </div>
    )
  }

  return <LegacyDashboard isDevTeam={isDevTeam} isManagerPlus={isManagerPlus} isAdmin={isAdmin} />
}

/** Общая панель — для ролей без своего кабинета (руководитель и
 *  проект-менеджер разработки, проверяющий сторис без доступа к проверке и
 *  т. п.). Отдельный компонент, чтобы его хуки не зависели от ранних return
 *  в DashboardContent (15.11.2026). */
function LegacyDashboard({ isDevTeam, isManagerPlus, isAdmin }: {
  isDevTeam: boolean
  isManagerPlus: boolean
  isAdmin: boolean
}) {
  const user = useAuthStore(s => s.user)
  const { t } = useTranslation()
  const navigate = useNavigate()
  // Палитра графиков следует персональному цвету системы.
  const PIE_COLORS = useChartColors()
  // 27.11.2026: руководителю и проект-менеджеру разработки сторис не нужны —
  // их ведёт только СММ; блок «Истории сегодня» и его запросы не для них.
  const showStories = !isAdmin && !['dev_director', 'pm_dev'].includes(user?.role || '')
  // Проект разработки открываем его страницей в разделе «Разработка».
  const seesDev = canSeeDevSection(user?.role, user?.secondaryRole)
  const projectLink = (p: any) => (seesDev && isDevProjectType(p?.projectType) ? `/dev/projects/${p.id}` : `/projects/${p.id}`)

  const { data: overview, isLoading } = useQuery({
    queryKey: ['analytics-overview'],
    queryFn: analyticsApi.overview,
    enabled: isManagerPlus,
  })

  const { data: myTasks } = useQuery({
    queryKey: ['my-tasks'],
    queryFn: tasksApi.my,
    enabled: !isAdmin,
  })

  const { data: projects } = useQuery({
    queryKey: ['projects', { status: 'in_progress' }],
    queryFn: () => projectsApi.list({ status: 'in_progress' }),
  })

  const { data: tasksByStatus } = useQuery({
    queryKey: ['tasks-by-status'],
    queryFn: analyticsApi.tasksByStatus,
    enabled: isManagerPlus,
  })


  const { data: allProjects } = useQuery({
    queryKey: ['projects-all'],
    queryFn: () => projectsApi.list(),
    enabled: isAdmin,
  })

  // ── Employee stories queries ──────────────────────────────────────
  const today = format(new Date(), 'yyyy-MM-dd')
  const monthStart = format(startOfMonth(new Date()), 'yyyy-MM-dd')

  const { data: todayStories } = useQuery({
    queryKey: ['stories-today', today],
    queryFn: () => storiesApi.my(today, today),
    enabled: showStories,
  })

  const { data: monthStories } = useQuery({
    queryKey: ['stories-month', monthStart, today],
    queryFn: () => storiesApi.my(monthStart, today),
    enabled: showStories,
  })

  const { data: allProjectsList } = useQuery({
    queryKey: ['projects'],
    queryFn: () => projectsApi.list(),
    enabled: showStories,
  })

  // ── Employee story analytics (hooks must be before any early return) ──
  // Завершённые проекты тоже остаются — нужны для отметок задним числом
  // и аналитики. Скрываем только архивные.
  // Сторисмейкер видит ВСЕ активные SMM-проекты компании, а не только свои —
  // его работа покрывает истории по всему продакшну.
  const myProjects = useMemo(() => {
    const all = (allProjectsList || []).filter((p: any) => !p.isArchived)
    if (user?.isStoryMaker) {
      return all.filter((p: any) => (p.projectType || 'SMM') === 'SMM')
    }
    // Мой проект = я в members ИЛИ я менеджер проекта.
    return all.filter((p: any) =>
      p.members?.some((m: any) => m.id === user?.id) ||
      p.managerId === user?.id ||
      p.manager?.id === user?.id,
    )
  }, [allProjectsList, user])

  const todayStoryMap = useMemo(() => {
    const map: Record<string, number> = {}
    ;(todayStories || []).forEach((s: any) => {
      map[s.projectId] = (map[s.projectId] || 0) + (s.storiesCount || s.count || 0)
    })
    return map
  }, [todayStories])

  const monthTotalActual = useMemo(() =>
    (monthStories || []).reduce((sum: number, s: any) => sum + (s.storiesCount || s.count || 0), 0),
    [monthStories])

  // ── Early return after all hooks ──────────────────────────────────
  if (isLoading && isManagerPlus) return <PageLoader />

  const urgentTasks = myTasks?.filter((t: any) =>
    t.deadline && new Date(t.deadline) < new Date(Date.now() + 86400000 * 2) && t.status !== 'done'
  ) || []

  const overdueTasks = myTasks?.filter((t: any) =>
    t.deadline && new Date(t.deadline) < new Date() && t.status !== 'done' && t.status !== 'cancelled'
  ) || []

  const daysElapsed = new Date().getDate()
  // Sum of (per-project storiesPerDay) × daysElapsed
  const monthTotalExpected = myProjects.reduce((sum: number, p: any) =>
    sum + projectDailyTarget(p) * daysElapsed, 0)
  const monthPct = monthTotalExpected > 0 ? Math.min(100, Math.round((monthTotalActual / monthTotalExpected) * 100)) : 0

  // Admin stats
  const projectsByStatus = allProjects ? {
    planning: allProjects.filter((p: any) => p.status === 'planning').length,
    in_progress: allProjects.filter((p: any) => p.status === 'in_progress').length,
    completed: allProjects.filter((p: any) => p.status === 'completed').length,
    on_hold: allProjects.filter((p: any) => p.status === 'on_hold').length,
  } : null

  return (
    <div className="space-y-6">
      {/* Проект-менеджер по разработке: его карточки этапов. Обычные задачи
          у него ниже своим блоком «Мои задачи» — дубля не делаем. */}
      {isDevTeam && (
        <Suspense fallback={null}>
          <MyDevCards />
        </Suspense>
      )}

      {/* Руководителю разработки — KPI его команды первым блоком (27.11.2026:
          раньше блок был только у того, кто ещё и менеджер продаж). */}
      {isDevDirector(user) && (
        <Suspense fallback={null}>
          <DevTeamKpiWidget onCreateTask={uid => navigate(`/tasks?new=1&assignee=${uid}`)} />
        </Suspense>
      )}

      {isManagerPlus && overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title={t('dashboard.activeProjectsCount')} value={overview.activeProjects} icon={FolderKanban} color="bg-primary-600" sub={`${t('common.from')} ${overview.totalProjects} ${t('common.total')}`} />
          <StatCard title={t('dashboard.totalTasks')} value={overview.totalTasks} icon={CheckSquare} color="bg-green-500" sub={`${overview.completionRate}% ${t('common.completed')}`} />
          <StatCard title={t('dashboard.employeesCount')} value={overview.totalEmployees} icon={Users} color="bg-surface-500" />
        </div>
      )}

      {/* Admin: project status breakdown */}
      {isAdmin && projectsByStatus && allProjects && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="card text-center cursor-pointer hover:shadow-md transition-shadow">
            <p className="text-3xl font-bold text-primary-600 dark:text-primary-400">{projectsByStatus.planning}</p>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">Планируется</p>
          </div>
          <div className="card text-center cursor-pointer hover:shadow-md transition-shadow">
            <p className="text-3xl font-bold text-green-600 dark:text-green-400">{projectsByStatus.in_progress}</p>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">В работе</p>
          </div>
          <div className="card text-center cursor-pointer hover:shadow-md transition-shadow">
            <p className="text-3xl font-bold text-surface-600 dark:text-surface-400">{projectsByStatus.completed}</p>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">Завершено</p>
          </div>
          <div className="card text-center cursor-pointer hover:shadow-md transition-shadow">
            <p className="text-3xl font-bold text-surface-600 dark:text-surface-400">{projectsByStatus.on_hold}</p>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">На паузе</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Admin: Active projects with progress */}
        {isAdmin && (
          <div className="lg:col-span-2 card">
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-title">Активные проекты</h2>
            </div>
            {!projects?.length ? (
              <p className="text-surface-500 dark:text-surface-400 text-sm py-8 text-center">Нет активных проектов</p>
            ) : (
              <div className="space-y-3">
                {projects.slice(0, 6).map((p: any) => (
                  <Link key={p.id} to={`/projects/${p.id}`} className="flex items-center gap-3 p-2 rounded-xl hover:bg-surface-50 dark:hover:bg-surface-700/50 transition-colors group">
                    {p.members?.length > 0 ? (
                      <div className="flex -space-x-2 shrink-0">
                        {p.members.slice(0, 3).map((m: any) => (
                          <div key={m.id} className="ring-2 ring-white dark:ring-surface-800 rounded-full">
                            <Avatar name={m.name} src={m.avatar} size={24} />
                          </div>
                        ))}
                        {p.members.length > 3 && (
                          <div className="w-6 h-6 rounded-full bg-surface-200 dark:bg-surface-600 ring-2 ring-white dark:ring-surface-800 flex items-center justify-center text-[9px] font-semibold text-surface-600 dark:text-surface-300 shrink-0">
                            +{p.members.length - 3}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color || '#18181b' }} />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-surface-900 dark:text-surface-100 truncate group-hover:text-primary-600 dark:group-hover:text-primary-400">{p.name}</p>
                      <ProgressBar value={p.progress} className="mt-1" />
                    </div>
                    <span className="text-xs font-semibold text-surface-600 dark:text-surface-300 shrink-0">{p.progress}%</span>
                    <span className="text-xs text-surface-400 dark:text-surface-500 shrink-0">
                      {p.tasks?.length || 0} задач
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Employee: My tasks */}
        {!isAdmin && (
          <div className="lg:col-span-2 card">
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-title">{t('dashboard.myTasks')}</h2>
              <Link to="/tasks?mine=true" className="text-sm text-primary-600 dark:text-primary-400 hover:underline">{t('common.viewAll')}</Link>
            </div>
            {!myTasks?.length ? (
              <p className="text-surface-500 dark:text-surface-400 text-sm py-8 text-center">{t('dashboard.noTasks')}</p>
            ) : (
              <div className="space-y-1">
                {myTasks.slice(0, 6).map((task: any) => (
                  <Link
                    key={task.id}
                    to={`/tasks/${task.id}`}
                    className="block p-3 rounded-xl hover:bg-surface-50 dark:hover:bg-surface-700/50 transition-colors group"
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <p className="text-sm font-medium text-surface-900 dark:text-surface-100 group-hover:text-primary-600 dark:group-hover:text-primary-400 leading-snug truncate">{task.title}</p>
                        {task.createdById && task.assigneeId && (task.createdById === task.assigneeId || task.createdBy?.name?.trim()) && (
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${
                            task.createdById === task.assigneeId
                              ? 'bg-surface-100 dark:bg-surface-700 text-surface-400 dark:text-surface-500'
                              : 'bg-surface-50 dark:bg-surface-900/30 text-surface-700 dark:text-surface-400'
                          }`}>
                            {task.createdById === task.assigneeId ? 'сам' : (task.createdBy?.name?.trim().split(' ')[0] ? `от ${task.createdBy.name.trim().split(' ')[0]}` : `от ${task.createdBy.name.trim().split(' ')[0]}`)}
                          </span>
                        )}
                      </div>
                      {task.deadline && (
                        <span className={`text-xs shrink-0 ${isTaskOverdue(task) ? 'text-red-500' : 'text-surface-400 dark:text-surface-500'}`}>
                          {format(new Date(task.deadline), 'dd.MM')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <PriorityBadge priority={task.priority} />
                      <StatusBadge status={task.status} />
                      {task.project?.name && (
                        <span className="text-xs text-surface-400 dark:text-surface-500 truncate">{task.project.name}</span>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-4">
          {/* Employee: Overdue tasks warning */}
          {!isAdmin && overdueTasks.length > 0 && (
            <div className="card border-red-100 dark:border-red-900/30 bg-red-50 dark:bg-red-900/10">
              <div className="flex items-center gap-2 mb-3">
                <TrendingDown size={16} className="text-red-500" />
                <h3 className="font-semibold text-red-800 dark:text-red-300 text-sm">Задачи отстают</h3>
              </div>
              <div className="space-y-2">
                {overdueTasks.slice(0, 4).map((ta: any) => (
                  <Link key={ta.id} to={`/tasks/${ta.id}`} className="flex items-center gap-2 p-2 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/20 transition-colors">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-red-700 dark:text-red-300 truncate">• {ta.title}</p>
                      {ta.deadline && <p className="text-[10px] text-red-500 dark:text-red-400">Дедлайн: {format(new Date(ta.deadline), 'dd.MM.yyyy')}</p>}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {urgentTasks.length > 0 && !isAdmin && (
            <div className="card border-surface-100 dark:border-surface-900/30 bg-surface-50 dark:bg-surface-900/10">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle size={16} className="text-surface-500" />
                <h3 className="font-semibold text-surface-800 dark:text-surface-300 text-sm">{t('dashboard.urgent')}</h3>
              </div>
              <div className="space-y-2">
                {urgentTasks.slice(0, 3).map((ta: any) => (
                  <Link key={ta.id} to={`/tasks/${ta.id}`} className="block text-sm text-surface-700 dark:text-surface-300 hover:underline truncate">
                    • {ta.title}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* ── Stories analytics ── */}
          {showStories && (
            <StoriesWidget
              myProjects={myProjects}
              todayStoryMap={todayStoryMap}
              monthTotalActual={monthTotalActual}
              monthTotalExpected={monthTotalExpected}
              monthPct={monthPct}
              daysElapsed={daysElapsed}
            />
          )}

          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-surface-900 dark:text-surface-100 text-sm">{t('dashboard.activeProjects')}</h3>
            </div>
            <div className="space-y-3">
              {projects?.slice(0, 4).map((p: any) => (
                <Link key={p.id} to={projectLink(p)} className="block hover:opacity-80">
                  <div className="flex items-center gap-2 mb-1">
                    {p.members?.length > 0 ? (
                      <div className="flex -space-x-1.5 shrink-0">
                        {p.members.slice(0, 2).map((m: any) => (
                          <div key={m.id} className="ring-1 ring-white dark:ring-surface-800 rounded-full">
                            <Avatar name={m.name} src={m.avatar} size={20} />
                          </div>
                        ))}
                        {p.members.length > 2 && (
                          <div className="w-5 h-5 rounded-full bg-surface-200 dark:bg-surface-600 ring-1 ring-white dark:ring-surface-800 flex items-center justify-center text-[8px] font-semibold text-surface-600 dark:text-surface-300 shrink-0">
                            +{p.members.length - 2}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color || '#18181b' }} />
                    )}
                    <span className="text-sm font-medium text-surface-800 dark:text-surface-200 truncate flex-1">{p.name}</span>
                    <span className="text-xs text-surface-500 dark:text-surface-400 shrink-0">{p.progress}%</span>
                  </div>
                  <ProgressBar value={p.progress} />
                </Link>
              ))}
              {!projects?.length && <p className="text-sm text-surface-400 dark:text-surface-500 text-center py-2">{t('common.noActiveProjects')}</p>}
            </div>
          </div>
        </div>
      </div>

      {isManagerPlus && tasksByStatus?.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="card">
              <h3 className="section-title mb-4">{t('dashboard.tasksByStatus')}</h3>
              {/* Заглушка той же высоты — пока грузится график, карточка не прыгает. */}
              <Suspense fallback={<div style={{ height: 160 }} aria-hidden />}>
                <TasksByStatusPie
                  data={tasksByStatus}
                  colors={PIE_COLORS}
                  labelOf={(n: string) => (t(`statuses.${n}`) !== `statuses.${n}` ? t(`statuses.${n}`) : n)}
                />
              </Suspense>
              <div className="flex flex-wrap gap-2 mt-2">
                {tasksByStatus.map((s: any, i: number) => (
                  <div key={s.status} className="flex items-center gap-1">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="text-xs text-surface-500 dark:text-surface-400">{t(`statuses.${s.status}`) !== `statuses.${s.status}` ? t(`statuses.${s.status}`) : s.status} ({s.count})</span>
                  </div>
                ))}
              </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Панель: ролевой дашборд без общей шапки и ленты сторис. */
export default function DashboardPage() {
  return <DashboardContent />
}
