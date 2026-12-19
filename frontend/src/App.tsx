import React, { lazy, Suspense, useEffect, useRef } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/store/auth.store'
import Layout from '@/components/layout/Layout'
import { PageLoader } from '@/components/ui'
import PageErrorBoundary from '@/components/layout/PageErrorBoundary'
import { canAccessRoute, canSeeCeo, userCan } from '@/lib/permissions'
import toast, { Toaster } from 'react-hot-toast'
import useNarrow from '@/hooks/useNarrow'

const AuthPage          = lazy(() => import('@/pages/auth/AuthPage'))
const DashboardPage     = lazy(() => import('@/pages/dashboard/DashboardPage'))
const MyNotesPage       = lazy(() => import('@/pages/notes/MyNotesPage'))
// Раздел «Задачи»: исполнителю — кабинет поручений, руководителю
// направления — полный список задач его сферы (см. TasksRoute).
const TasksRoute = lazy(() => import('@/pages/tasks/TasksRoute'))
const TaskDetailPage    = lazy(() => import('@/pages/tasks/TaskDetailPage'))
const ProjectDetailPage = lazy(() => import('@/pages/projects/ProjectDetailPage'))
const SmmProjectsPage   = lazy(() => import('@/pages/smm/SmmProjectsPage'))
const SmmProjectPage    = lazy(() => import('@/pages/smm/SmmProjectPage'))
const SmmStoriesPage    = lazy(() => import('@/pages/smm/SmmStoriesPage'))
const SmmControlPage    = lazy(() => import('@/pages/smm/SmmControlPage'))
const StoriesCheckPage  = lazy(() => import('@/pages/stories/StoriesCheckPage'))
const EmployeesPage     = lazy(() => import('@/pages/employees/EmployeesPage'))
const EmployeeAccessPage = lazy(() => import('@/pages/access/EmployeeAccessPage'))
const EmployeeDetailPage = lazy(() => import('@/pages/employees/EmployeeDetailPage'))
// Подстраницы раздела «Сотрудники» (19.10.2026).
const EmployeesOrgPage = lazy(() => import('@/pages/employees/EmployeesSubPages').then(m => ({ default: m.EmployeesOrgPage })))
const EmployeesWeekPage = lazy(() => import('@/pages/employees/EmployeesSubPages').then(m => ({ default: m.EmployeesWeekPage })))
const EmployeesActivityPage = lazy(() => import('@/pages/employees/EmployeesSubPages').then(m => ({ default: m.EmployeesActivityPage })))
const SalesPlanPage = lazy(() => import('@/pages/employees/SalesPlanPage'))
const EmployeesKpiPage = lazy(() => import('@/pages/employees/EmployeesKpiPage'))
const CalendarPage      = lazy(() => import('@/pages/calendar/CalendarPage'))
const SmmPage           = lazy(() => import('@/pages/smm/SmmPage'))
// Раздел «Разработка» — свои страницы, отдельные от СММ (14.10.2026): раньше
// здесь открывались SMM-страницы, и у dev-проектов были рилсы и циклы.
const DevProjectsPage   = lazy(() => import('@/pages/dev/DevProjectsPage'))
const DevProjectPage    = lazy(() => import('@/pages/dev/DevProjectPage'))
// «Разработка» без подраздела: своего «умного календаря» у раздела нет
// (вариант Б) — календарь живёт видом «Календарь» на доске. Ведём на доску,
// а без права на неё — к проектам.
function DevIndex() {
  const user = useAuthStore(s => s.user)
  return <Navigate to={userCan(user, 'dev-tracker.view') ? '/dev-board' : '/dev/projects'} replace />
}
// Алиасы раздела «Разработка» вида /dev/board → /dev-board: сохраняют
// location.search, чтобы фильтр `?project=` не терялся при переходе.
function DevAlias({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={`${to}${search}`} replace />
}
// «Игра» без подраздела (04.12.2026, владелец: «проще»): основателю — карта бизнесов,
// остальным (и под «Войти как») — свой город. Главный город — /game/city.
function GameIndex() {
  const user = useAuthStore(s => s.user)
  return <Navigate to={canSeeCeo(user) ? '/game/world' : '/game/me'} replace />
}
const AnalyticsPage     = lazy(() => import('@/pages/analytics/AnalyticsPage'))
const NotificationsPage = lazy(() => import('@/pages/notifications/NotificationsPage'))
const ProfilePage       = lazy(() => import('@/pages/profile/ProfilePage'))
const ArchivePage       = lazy(() => import('@/pages/archive/ArchivePage'))
const FilesPage         = lazy(() => import('@/pages/files/FilesPage'))
const AiChatPage        = lazy(() => import('@/pages/ai/AiChatPage'))
const ClientsPage       = lazy(() => import('@/pages/clients/ClientsPage'))
const DirectPage        = lazy(() => import('@/pages/direct/DirectPage'))
// «Продажи» (15.11.2026): аналитика продаж, заявки от продаж, настройки норм
// и комиссии — руководство; руководителям направлений — только «Заявки».
const SalesPage         = lazy(() => import('@/pages/sales/SalesPage'))
// «Компас компании» (16.11.2026, docs/GOALS_SPEC.md §9): цели компании,
// отделов и сотрудников — открыт всем ролям; /compass/:dept — экран отдела.
const CompassPage       = lazy(() => import('@/pages/compass/CompassPage'))
const CompassDepartmentPage = lazy(() => import('@/pages/compass/DepartmentPage'))
// «Кабинет CEO» (28.11.2026, docs/CEO_SPEC.md): неделя, динамика, настройки —
// только основателю (canSeeCeo; «Войти как» страница отсекает сама).
const CeoPage           = lazy(() => import('@/pages/ceo/CeoPage'))
// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md) — только основателю
const SchemesPage       = lazy(() => import('@/pages/schemes/SchemesPage'))
// «Игра» (04.12.2026, docs/GAME_SPEC.md) — городок-стратегия поверх CRM; страницы ленивые.
const GameCityPage      = lazy(() => import('@/pages/game/GameCityPage'))
const GameMyTownPage    = lazy(() => import('@/pages/game/MyTownPage'))
const GameCeoTownPage   = lazy(() => import('@/pages/game/CeoTownPage'))
const GameTeamPage      = lazy(() => import('@/pages/game/TeamTownsPage'))
const GameWeekPage      = lazy(() => import('@/pages/game/WeekRecapPage'))
const GameWorldPage     = lazy(() => import('@/pages/game/WorldPage'))
const GameTownPage      = lazy(() => import('@/pages/game/TownPage'))
const GameRulesPage     = lazy(() => import('@/pages/game/RulesPage'))
// Оболочка игры на весь экран (v3.1) — вместо Layout CRM на /game/*.
const GameShell         = lazy(() => import('@/components/game/GameShell'))
// Отзывы сотрудников о CRM и журнал ошибок (03.12.2026) — только основатель.
const CrmFeedbackPage   = lazy(() => import('@/pages/crm-feedback/CrmFeedbackPage'))
// «Кастинг» (17.11.2026, docs/CASTING_SPEC.md §5): база актёров, блогеров и
// моделей; /casting/:id открывает карточку поверх списка.
const CastingPage       = lazy(() => import('@/pages/casting/CastingPage'))
const TariffsPage       = lazy(() => import('@/pages/tariffs/TariffsPage'))
const TestNewPage       = lazy(() => import('@/pages/test-new/TestNewPage'))
const RisksPage         = lazy(() => import('@/pages/risks/RisksPage'))
const SecurityLogPage   = lazy(() => import('@/pages/security/SecurityLogPage'))
// Fin System · WebRand — финансовый раздел (Обзор/Доход/Расход/Транзакции/Настройки)
const FinanceOverviewPage     = lazy(() => import('@/pages/finance/FinanceOverviewPage'))
const FinanceIncomePage       = lazy(() => import('@/pages/finance/FinanceIncomePage'))
const FinanceIncomeGroupPage  = lazy(() => import('@/pages/finance/FinanceIncomeGroupPage'))
const FinanceExpensePage      = lazy(() => import('@/pages/finance/FinanceExpensePage'))
const FinanceExpenseGroupPage = lazy(() => import('@/pages/finance/FinanceExpenseGroupPage'))
const FinancePlanningPage     = lazy(() => import('@/pages/finance/FinancePlanningPage'))
const FinanceTransactionsPage = lazy(() => import('@/pages/finance/FinanceTransactionsPage'))
const FinanceInventoryPage    = lazy(() => import('@/pages/finance/FinanceInventoryPage'))
const FinanceActivityPage     = lazy(() => import('@/pages/finance/FinanceActivityPage'))
const FinanceTransportPage    = lazy(() => import('@/pages/finance/FinanceTransportPage'))
const FinanceSettingsPage     = lazy(() => import('@/pages/finance/FinanceSettingsPage'))
const EmployeeSalaryPage      = lazy(() => import('@/pages/finance/EmployeeSalaryPage'))
const PublicBriefPage   = lazy(() => import('@/pages/public/PublicBriefPage'))
// Публичная политика конфиденциальности — нужна для Google Play и App Store,
// поэтому открывается без авторизации и вне Layout.
const PrivacyPolicyPage = lazy(() => import('@/pages/public/PrivacyPolicyPage'))
const PublicScriptPage  = lazy(() => import('@/pages/public/PublicScriptPage'))
// Каталог кастинга для клиентов — без входа, фирменный вид WeBrand Casting.
const PublicCastingPage = lazy(() => import('@/pages/public/PublicCastingPage'))
// «Доска разработки» — канбан dev-трекера (Jira/Notion-стиль).
const DevBoardPage      = lazy(() => import('@/pages/dev-board/DevBoardPage'))
const DevTaskDetailPage = lazy(() => import('@/pages/dev-board/DevTaskDetailPage'))
const DevBoardKpiPage   = lazy(() => import('@/pages/dev-board/DevBoardKpiPage'))
const DevBoardReportsPage = lazy(() => import('@/pages/dev-board/DevBoardReportsPage'))

function PrivateRoute({ children }: { children: React.ReactNode }) {
  // `authenticated` — это локальная подсказка. Реальная авторизация —
  // в httpOnly cookie на бэке. Если cookie протухла, /auth/me вернёт 401,
  // axios-interceptor выкинет на /auth.
  const authenticated = useAuthStore(s => s.authenticated)
  const user = useAuthStore(s => s.user)
  const fetchMe = useAuthStore(s => s.fetchMe)

  // Если authenticated=true но user пуст (F5 страницы или только что после
  // login) — сами тянем /auth/me. Раньше это делал Layout.useEffect, но
  // PrivateRoute блокирует рендер Layout до прихода user → был бы deadlock.
  //
  // Просим РОВНО ОДИН раз за попытку входа. Раньше в зависимостях был
  // loading: каждая неудача сбрасывала его в false, эффект срабатывал снова
  // и слал новый запрос — сервер отвечал 429, и шторм кормил сам себя.
  // Повторы с нарастающей паузой теперь целиком на стороне стора.
  const askedMe = useRef(false)
  useEffect(() => {
    if (!authenticated || user) { askedMe.current = false; return }
    if (askedMe.current) return
    askedMe.current = true
    fetchMe().catch(() => {})
  }, [authenticated, user, fetchMe])

  if (!authenticated) return <Navigate to="/auth" replace />
  // Пока fetchMe не вернул свежего user — показываем splash, чтобы не
  // мигало «чужое» содержимое (DashboardPage с дефолтной ролью employee
  // и админскими виджетами на 1 секунду).
  if (!user) return <PageLoader />
  return <>{children}</>
}

/** Главная. «Проверяющему сторис» показывать общую панель нечем — у роли
 *  нет ни задач, ни проектов, поэтому сразу ведём на его единственную
 *  страницу «Проверка сторис». Но только если она ему открыта: с запретом
 *  stories.view RoleGuard вернул бы его на «/», и адрес крутился бы по
 *  кругу «/» ↔ «/stories-check» (15.11.2026) — тогда показываем панель. */
function HomeRoute() {
  const user = useAuthStore(s => s.user)
  if (user?.role === 'stories_checker'
    && canAccessRoute(user.role, '/stories-check', user.secondaryRole, user.extraPermissions, user.deniedPermissions, user.isStoryMaker)) {
    return <Navigate to="/stories-check" replace />
  }
  return <DashboardPage />
}

/** Переход на главную с короткой подсказкой (28.11.2026): раньше старая
 *  ссылка или закрытый раздел молча переносили на главную. Один id — чтобы
 *  подсказка не дублировалась при повторном рендере. */
function HomeWithNotice({ message }: { message: string }) {
  useEffect(() => { toast(message, { id: 'route-notice' }) }, [message])
  return <Navigate to="/" replace />
}

function RoleGuard({ children }: { children: React.ReactNode }) {
  const role = useAuthStore(s => s.user?.role)
  const secondaryRole = useAuthStore(s => s.user?.secondaryRole)
  const extraPermissions = useAuthStore(s => s.user?.extraPermissions)
  const deniedPermissions = useAuthStore(s => s.user?.deniedPermissions)
  const isStoryMaker = useAuthStore(s => s.user?.isStoryMaker)
  const location = useLocation()
  // Strip query/hash, get pathname
  const path = location.pathname
  // Build canonical path: /projects/:id → /projects/abc treated as /projects/abc
  if (role && !canAccessRoute(role, path, secondaryRole, extraPermissions, deniedPermissions, isStoryMaker)) {
    return <HomeWithNotice message="У вас нет доступа к этому разделу" />
  }
  return <>{children}</>
}

const TOAST_STYLE: React.CSSProperties = { borderRadius: '12px', fontSize: '14px' }
/** Игра — тёмные, как её панели (то же — GAME_TOAST в GameStage). */
const GAME_TOAST_STYLE: React.CSSProperties = {
  ...TOAST_STYLE, background: 'rgb(var(--surf-800))', color: 'rgb(var(--surf-50))',
  border: '1px solid rgb(var(--surf-600))', boxShadow: '0 12px 32px rgba(0, 0, 0, .45)',
}

/**
 * Уведомления (Toaster из main.tsx). В CRM — справа сверху. В игре (/game/*, оболочка GameShell на весь
 * экран) — тёмные и по центру: на телефоне снизу над вкладками, на компьютере сверху под панелью —
 * не закрывают панель оболочки («Город / Схема / Список», «⤢», правку карты) и крестик листа GameSheet.
 */
export function AppToaster() {
  const { pathname } = useLocation()
  const phone = useNarrow(767)
  const game = pathname === '/game' || pathname.startsWith('/game/')
  if (!game) return <Toaster position="top-right" toastOptions={{ style: TOAST_STYLE }} />
  return (
    <Toaster position={phone ? 'bottom-center' : 'top-center'}
      containerStyle={phone ? { bottom: 'calc(60px + env(safe-area-inset-bottom))' } : { top: 'calc(60px + env(safe-area-inset-top))' }}
      toastOptions={{ style: GAME_TOAST_STYLE }} />
  )
}

export default function App() {
  const authenticated = useAuthStore(s => s.authenticated)

  return (
    // Верхняя граница ошибок (15.11.2026) — та же, что вокруг страницы в
    // Layout: чанк после деплоя лечит перезагрузкой (не чаще раза в 8 сек),
    // любую другую ошибку показывает экраном «Обновить страницу / На главную»
    // — раньше вместо него был вечный лоадер.
    <PageErrorBoundary fullScreen>
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/auth" element={authenticated ? <Navigate to="/" replace /> : <AuthPage />} />
        {/* Публичная страница брифа — без авторизации, по токену. */}
        <Route path="/public/brief/:token" element={<PublicBriefPage />} />
        {/* Сценарий съёмки по ссылке из Telegram продюсеру — без авторизации. */}
        <Route path="/public/script/:token" element={<PublicScriptPage />} />
        {/* Каталог кастинга для клиентов — без авторизации. */}
        <Route path="/public/casting" element={<PublicCastingPage />} />
        {/* Политика конфиденциальности — публичная, без авторизации. */}
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
        {/* «Игра» v3.1 (05.12.2026, владелец: «как настоящая игра — на весь экран»): все /game/* —
            в своей оболочке GameShell (без меню и шапки CRM), «← CRM» — выход. Гарды те же. */}
        <Route path="/game" element={<PrivateRoute><GameShell /></PrivateRoute>}>
          <Route index element={<RoleGuard><GameIndex /></RoleGuard>} />
          <Route path="city" element={<RoleGuard><GameCityPage /></RoleGuard>} />
          <Route path="me" element={<RoleGuard><GameMyTownPage /></RoleGuard>} />
          <Route path="ceo" element={<RoleGuard><GameCeoTownPage /></RoleGuard>} />
          <Route path="team" element={<RoleGuard><GameTeamPage /></RoleGuard>} />
          <Route path="week" element={<RoleGuard><GameWeekPage /></RoleGuard>} />
          <Route path="world" element={<RoleGuard><GameWorldPage /></RoleGuard>} />
          <Route path="town" element={<RoleGuard><GameTownPage /></RoleGuard>} />
          <Route path="town/:id" element={<RoleGuard><GameTownPage /></RoleGuard>} />
          <Route path="rules" element={<RoleGuard><GameRulesPage /></RoleGuard>} />
          <Route path="*" element={<HomeWithNotice message="Страница не найдена" />} />
        </Route>
        <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
          <Route index element={<HomeRoute />} />
          <Route path="my-notes" element={<RoleGuard><MyNotesPage /></RoleGuard>} />
          {/* Задачи от руководителя + детальная карточка задачи. Раньше этих
              маршрутов не было вовсе — ссылки из уведомлений (/tasks/:id)
              падали в «*» и уводили на дашборд. */}
          <Route path="tasks" element={<RoleGuard><TasksRoute /></RoleGuard>} />
          <Route path="tasks/:id" element={<RoleGuard><TaskDetailPage /></RoleGuard>} />
          <Route path="projects/:id" element={<RoleGuard><ProjectDetailPage /></RoleGuard>} />
          <Route path="employees" element={<RoleGuard><EmployeesPage /></RoleGuard>} />
          <Route path="employee-access" element={<RoleGuard><EmployeeAccessPage /></RoleGuard>} />
          <Route path="employees/org" element={<RoleGuard><EmployeesOrgPage /></RoleGuard>} />
          <Route path="employees/week" element={<RoleGuard><EmployeesWeekPage /></RoleGuard>} />
          <Route path="employees/activity" element={<RoleGuard><EmployeesActivityPage /></RoleGuard>} />
          <Route path="employees/sales-plan" element={<RoleGuard><SalesPlanPage /></RoleGuard>} />
          <Route path="employees/kpi" element={<RoleGuard><EmployeesKpiPage /></RoleGuard>} />
          <Route path="employees/:id" element={<RoleGuard><EmployeeDetailPage /></RoleGuard>} />
          <Route path="calendar" element={<RoleGuard><CalendarPage /></RoleGuard>} />
          <Route path="stories-check" element={<RoleGuard><StoriesCheckPage /></RoleGuard>} />
          <Route path="smm" element={<RoleGuard><SmmPage /></RoleGuard>} />
          <Route path="smm/stories" element={<RoleGuard><SmmStoriesPage /></RoleGuard>} />
          <Route path="smm/projects" element={<RoleGuard><SmmProjectsPage /></RoleGuard>} />
          <Route path="smm/control" element={<RoleGuard><SmmControlPage /></RoleGuard>} />
          <Route path="smm/projects/:id" element={<RoleGuard><SmmProjectPage /></RoleGuard>} />
          {/* Раздел «Разработка» — свои страницы проектов; календарь — вид на доске. */}
          <Route path="dev" element={<RoleGuard><DevIndex /></RoleGuard>} />
          <Route path="dev/projects" element={<RoleGuard><DevProjectsPage /></RoleGuard>} />
          <Route path="dev/projects/:id" element={<RoleGuard><DevProjectPage /></RoleGuard>} />
          {/* Алиасы «Разработки» на каноническую доску (сохраняют ?project=).
              Канонические остаются /dev-board*. Гард — тот же, что у /dev. */}
          <Route path="dev/board" element={<RoleGuard><DevAlias to="/dev-board" /></RoleGuard>} />
          <Route path="dev/kpi" element={<RoleGuard><DevAlias to="/dev-board/kpi" /></RoleGuard>} />
          <Route path="dev/reports" element={<RoleGuard><DevAlias to="/dev-board/reports" /></RoleGuard>} />
          {/* «Доска разработки» — канбан-трекер задач команды разработки. */}
          <Route path="dev-board" element={<RoleGuard><DevBoardPage /></RoleGuard>} />
          <Route path="dev-board/kpi" element={<RoleGuard><DevBoardKpiPage /></RoleGuard>} />
          <Route path="dev-board/reports" element={<RoleGuard><DevBoardReportsPage /></RoleGuard>} />
          <Route path="dev-board/task/:id" element={<RoleGuard><DevTaskDetailPage /></RoleGuard>} />
          <Route path="analytics" element={<RoleGuard><AnalyticsPage /></RoleGuard>} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="archive" element={<RoleGuard><ArchivePage /></RoleGuard>} />
          <Route path="files" element={<RoleGuard><FilesPage /></RoleGuard>} />
          <Route path="ai" element={<RoleGuard><AiChatPage /></RoleGuard>} />
          <Route path="clients" element={<RoleGuard><ClientsPage /></RoleGuard>} />
          {/* «База Samad» (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md) — та же страница со своей базой;
              пускает только право samad.clients (canAccessRoute). */}
          <Route path="clients/samad" element={<RoleGuard><ClientsPage base="samad" /></RoleGuard>} />
          {/* 19.12.2026: база несколько часов называлась «База Sabt» — старые ссылки (уведомления) ведём в «Базу Samad». */}
          <Route path="clients/sabt" element={<DevAlias to="/clients/samad" />} />
          <Route path="direct" element={<RoleGuard><DirectPage /></RoleGuard>} />
          {/* «Онбординг» убран (15.11.2026): этап лида — только status, доска
              живёт видом «Воронка» в «Клиентах». Старые ссылки ведут туда. */}
          <Route path="onboarding" element={<Navigate to="/clients?view=board" replace />} />
          <Route path="sales" element={<RoleGuard><SalesPage /></RoleGuard>} />
          <Route path="compass" element={<RoleGuard><CompassPage /></RoleGuard>} />
          <Route path="compass/:dept" element={<RoleGuard><CompassDepartmentPage /></RoleGuard>} />
          <Route path="ceo" element={<RoleGuard><CeoPage /></RoleGuard>} />
          <Route path="schemes" element={<RoleGuard><SchemesPage /></RoleGuard>} />
          <Route path="crm-feedback" element={<RoleGuard><CrmFeedbackPage /></RoleGuard>} />
          <Route path="crm-errors" element={<RoleGuard><CrmFeedbackPage /></RoleGuard>} />
          <Route path="casting" element={<RoleGuard><CastingPage /></RoleGuard>} />
          <Route path="casting/:id" element={<RoleGuard><CastingPage /></RoleGuard>} />
          <Route path="tariffs" element={<RoleGuard><TariffsPage /></RoleGuard>} />
          <Route path="test-new" element={<RoleGuard><TestNewPage /></RoleGuard>} />
          <Route path="risks" element={<RoleGuard><RisksPage /></RoleGuard>} />
          <Route path="security-log" element={<RoleGuard><SecurityLogPage /></RoleGuard>} />
          {/* «Активность команды» переехала вкладкой на страницу «Сотрудники»
              (19.09.2026). Старые ссылки и закладки ведут туда же. */}
          <Route path="team-activity" element={<Navigate to="/employees/activity" replace />} />
          <Route path="finance" element={<RoleGuard><FinanceOverviewPage /></RoleGuard>} />
          <Route path="finance/income" element={<RoleGuard><FinanceIncomePage /></RoleGuard>} />
          <Route path="finance/income/:direction" element={<RoleGuard><FinanceIncomeGroupPage /></RoleGuard>} />
          <Route path="finance/expense" element={<RoleGuard><FinanceExpensePage /></RoleGuard>} />
          <Route path="finance/expense/:kind" element={<RoleGuard><FinanceExpenseGroupPage /></RoleGuard>} />
          <Route path="finance/salary/:id" element={<RoleGuard><EmployeeSalaryPage /></RoleGuard>} />
          <Route path="finance/planning" element={<RoleGuard><FinancePlanningPage /></RoleGuard>} />
          <Route path="finance/transactions" element={<RoleGuard><FinanceTransactionsPage /></RoleGuard>} />
          <Route path="finance/inventory" element={<RoleGuard><FinanceInventoryPage /></RoleGuard>} />
          <Route path="finance/activity" element={<RoleGuard><FinanceActivityPage /></RoleGuard>} />
          <Route path="finance/transport" element={<RoleGuard><FinanceTransportPage /></RoleGuard>} />
          <Route path="finance/settings" element={<RoleGuard><FinanceSettingsPage /></RoleGuard>} />
        </Route>
        <Route path="*" element={authenticated ? <HomeWithNotice message="Страница не найдена" /> : <Navigate to="/" replace />} />
      </Routes>
    </Suspense>
    </PageErrorBoundary>
  )
}
