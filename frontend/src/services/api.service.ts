import api from '@/lib/api'
import { celebrateTask } from '@/lib/taskCelebration'
import type { ChainGoal, DeptKey, KrLevel } from '@/types/goals'
import type { CabinetTask, DelegationOptions, TaskFileItem, TaskResultItem } from '@/types/taskCabinet'

// ─── Auth ────────────────────────────────────────────────
export const authApi = {
  me: () => api.get('/auth/me').then(r => r.data),
  /** Смена своего пароля: текущий + новый (на сервере — минимум 8 символов,
   *  ChangePasswordDto). После смены сервер отзывает все сессии. */
  changePassword: (data: { oldPassword: string; newPassword: string }) => api.patch('/auth/change-password', data).then(r => r.data),
  sessions: (days = 7) => api.get('/auth/sessions', { params: { days } }).then(r => r.data),
  heartbeat: () => api.post('/auth/heartbeat').then(r => r.data),
  setTheme: (themeColor: string | null) => api.patch('/auth/theme', { themeColor }).then(r => r.data),
}

// ─── Telegram ────────────────────────────────────────────
/** Привязка Telegram к своему аккаунту (15.11.2026): сервер выдаёт
 *  одноразовую ссылку на бота (t.me/…?start=…), открываем её в новой
 *  вкладке — бот запоминает чат сотрудника для уведомлений. */
export const telegramApi = {
  linkCode: (): Promise<{ url: string; expiresAt: string }> =>
    api.post('/telegram/link-code').then(r => r.data),
}

// helper для multipart/form-data загрузки аватара
const avatarFormData = (file: File) => {
  const fd = new FormData()
  fd.append('avatar', file)
  return fd
}

// ─── Users ───────────────────────────────────────────────
export const usersApi = {
  list: (role?: string) => api.get('/users', { params: { role } }).then(r => r.data),
  get: (id: string) => api.get(`/users/${id}`).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/users/${id}`, data).then(r => r.data),
  toggleActive: (id: string) => api.patch(`/users/${id}/toggle-active`).then(r => r.data),
  block: (id: string, reason?: string) => api.patch(`/users/${id}/block`, { reason }).then(r => r.data),
  unblock: (id: string) => api.patch(`/users/${id}/unblock`).then(r => r.data),
  resetPassword: (id: string, newPassword?: string) => api.patch(`/users/${id}/reset-password`, { newPassword }).then(r => r.data),
  remove: (id: string) => api.delete(`/users/${id}`).then(r => r.data),
  cleanupOrphans: () => api.post('/users/cleanup-orphans').then(r => r.data),
  // Доступы сотрудников (персональные гранты поверх роли)
  accessCatalog: () => api.get('/users/access/catalog').then(r => r.data),
  listAccess: () => api.get('/users/access').then(r => r.data),
  // permissions — что выдать поверх роли, denied — что отнять из прав роли.
  setAccess: (id: string, permissions: string[], denied: string[] = []) =>
    api.patch(`/users/${id}/access`, { permissions, denied }).then(r => r.data),

  // Аватары — multipart/form-data загрузка картинки
  uploadMyAvatar: (file: File) =>
    api.patch('/users/me/avatar', avatarFormData(file), {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data),
  uploadAvatarFor: (userId: string, file: File) =>
    api.patch(`/users/${userId}/avatar`, avatarFormData(file), {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data),
}

// ─── Employees ───────────────────────────────────────────
export const employeesApi = {
  list: (params?: any) => api.get('/employees', { params }).then(r => r.data),
  get: (id: string) => api.get(`/employees/${id}`).then(r => r.data),
  create: (data: any) => api.post('/employees', data).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/employees/${id}`, data).then(r => r.data),
  remove: (id: string) => api.delete(`/employees/${id}`).then(r => r.data),
  toggleSubAdmin: (id: string) => api.patch(`/employees/${id}/toggle-sub-admin`).then(r => r.data),
  toggleStoryMaker: (id: string) => api.patch(`/employees/${id}/toggle-story-maker`).then(r => r.data),
  departments: () => api.get('/employees/departments').then(r => r.data),
  stats: () => api.get('/employees/stats').then(r => r.data),
}

// ─── Projects ────────────────────────────────────────────
export const projectsApi = {
  list: (params?: any) => api.get('/projects', { params }).then(r => r.data),
  get: (id: string) => api.get(`/projects/${id}`).then(r => r.data),
  create: (data: any) => api.post('/projects', data).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/projects/${id}`, data).then(r => r.data),
  archive: (id: string) => api.patch(`/projects/${id}/archive`).then(r => r.data),
  // Этап разработки (доска «Разработка», [10%]…[100%]).
  setDevStage: (id: string, devStage: number) => api.patch(`/projects/${id}/dev-stage`, { devStage }).then(r => r.data),
  // Архив историй сторисмейкера (не настоящий архив проекта).
  setStoriesArchived: (id: string, archived: boolean) =>
    api.patch(`/projects/${id}/stories-archive`, { archived }).then(r => r.data),
  // Проект на паузе (16.12.2026): серый, в общем календаре его нет.
  setPaused: (id: string, paused: boolean) =>
    api.patch(`/projects/${id}/pause`, { paused }).then(r => r.data),
  // Настройки месячного цикла SMM-проекта (Умный календарь): день старта +
  // норма за цикл (рилсы/посты). null у поля — сбросить.
  setSmmCycle: (id: string, data: { day?: number | null; normReels?: number | null; normPosts?: number | null; anchor?: string | null; storiesPerMonth?: number | null }) =>
    api.patch(`/projects/${id}/smm-cycle`, data).then(r => r.data),
  // Профиль клиента SMM-проекта: владелец, значимый день, начало сотрудничества, предпочтения, история подписчиков.
  getSmmProfile: (id: string) => api.get(`/projects/${id}/smm-profile`).then(r => r.data),
  setSmmProfile: (id: string, data: { ownerName?: string | null; keyDate?: string | null; keyDateNote?: string | null; collabSince?: string | null; preferences?: string | null; shootAddress?: string | null; shootMapUrl?: string | null; shootContact?: string | null; smmSpecialistIds?: string[]; videographerIds?: string[]; videoEditorIds?: string[]; designerIds?: string[]; metrics?: { ym: string; subs?: number | null; reach?: number | null; eng?: number | null; leads?: number | null }[] }) =>
    api.patch(`/projects/${id}/smm-profile`, data).then(r => r.data),
  sendPaymentRequest: (id: string, message?: string) =>
    api.post(`/projects/${id}/send-payment-request`, { message }).then(r => r.data),
  payments: (id: string) => api.get(`/projects/${id}/payments`).then(r => r.data),
  restore: (id: string) => api.patch(`/projects/${id}/restore`).then(r => r.data),
  remove: (id: string) => api.delete(`/projects/${id}`).then(r => r.data),
  stats: () => api.get('/projects/stats').then(r => r.data),
  // Схема нагрузки SMM: специалисты с их активными проектами + непривязанные.
  smmSpecialistLoad: () => api.get('/projects/smm-specialist-load').then(r => r.data),
  /** «Схема менеджеров»: менеджеры по продажам с их SMM-проектами. */
  smmManagerLoad: () => api.get('/projects/smm-manager-load').then(r => r.data),
  /** Ответственный менеджер SMM-проекта (null — снять). Назначает только владелец. */
  setSmmManager: (id: string, managerId: string | null) => api.patch(`/projects/${id}/smm-manager`, { managerId }).then(r => r.data),
  // SMM-бриф клиента
  saveBrief: (id: string, brief: any) => api.patch(`/projects/${id}/brief`, brief).then(r => r.data),
  clearBrief: (id: string) => api.delete(`/projects/${id}/brief`).then(r => r.data),
  briefShareLink: (id: string) => api.post(`/projects/${id}/brief/share-link`).then(r => r.data),
  // Доступы к аккаунтам клиента. Сервер отдаёт их руководителю СММ,
  // менеджеру по продажам этого проекта, SMM-специалисту проекта и
  // основателю — остальным вернётся 403. Пароль — отдельным запросом.
  clientAccess: (id: string) => api.get(`/projects/${id}/client-access`).then(r => r.data),
  clientAccessPassword: (id: string) => api.get(`/projects/${id}/client-access/password`).then(r => r.data),
  saveClientAccess: (id: string, data: { login: string; password?: string; note: string; pageUrl?: string }) =>
    api.patch(`/projects/${id}/client-access`, data).then(r => r.data),
}

/** Съёмка на панели продюсера. */
export interface ProducerShoot {
  id: string; date: string; time: string | null; projectName: string; title: string | null
  videographer: string | null; hasScript: boolean; done: boolean
  /** Где снимать: «Другое место» съёмки или адрес проекта; ссылка на карту. */
  address?: string | null; mapUrl?: string | null; contact?: string | null; smm?: string | null
}

/** Продюсер (29.10.2026): съёмки всех SMM-проектов — только посмотреть. */
export const producerApi = {
  shoots: (from: string, to: string) =>
    api.get('/producer/shoots', { params: { from, to } }).then(r => r.data as { from: string; to: string; items: ProducerShoot[] }),
}

/** Сценарий съёмки по ссылке из Telegram — без входа. */
export interface PublicScript {
  title: string | null; projectName: string | null
  /** О проекте (07.11.2026): куда ехать, кто встретит, у кого уточнять. */
  project?: {
    address: string | null; otherPlace: boolean; mapUrl: string | null
    /** Где снимаем (09.11.2026): студия, у клиента или другое место. */
    placeKind?: 'studio' | 'client' | 'other'
    contact: string | null; phone: string | null; pageUrl: string | null
    smm: string | null; preferences: string | null
  } | null
  shoot: { date: string | null; time: string | null; videographer: string | null } | null
  publishDate: string | null; script: string | null; updatedAt: string | null
}
export const publicScriptApi = {
  get: (token: string) => api.get(`/public/script/${token}`).then(r => r.data as PublicScript),
}

/** Публичные эндпоинты брифа (для клиентской ссылки без auth). */
export const publicBriefApi = {
  get: (token: string) => api.get(`/public/brief/${token}`).then(r => r.data),
  save: (token: string, brief: any) => api.patch(`/public/brief/${token}`, brief).then(r => r.data),
}

// ─── Tasks ───────────────────────────────────────────────
export const tasksApi = {
  list: (params?: any) => api.get('/tasks', { params }).then(r => r.data),
  get: (id: string) => api.get(`/tasks/${id}`).then(r => r.data),
  create: (data: any) => api.post('/tasks', data).then(r => r.data),
  // Статус задачи меняется из шести экранов, поэтому «Печать успеха»
  // запускается отсюда — из единственной точки, через которую проходят все.
  update: (id: string, data: any) => api.patch(`/tasks/${id}`, data).then(r => {
    if (data?.status === 'done') celebrateTask(id)
    return r.data
  }),
  remove: (id: string, reason?: string) =>
    api.delete(`/tasks/${id}`, { params: reason ? { reason } : undefined }).then(r => r.data),
  my: () => api.get('/tasks/my').then(r => r.data),
  /** Свои (личные) задачи для календаря кабинета — лёгкий список. */
  own: () => api.get('/tasks/own').then(r => r.data),
  /** Вкладка «Мне» раздела «Задачи»: поручения от руководства и от
   *  SMM-специалистов (17.11.2026). */
  fromManagement: (): Promise<CabinetTask[]> => api.get('/tasks/from-management').then(r => r.data),
  /** Вкладка «Я поставил»: задачи, которые поставил текущий пользователь. */
  assignedByMe: (): Promise<CabinetTask[]> => api.get('/tasks/assigned-by-me').then(r => r.data),
  /** Быстрая форма SMM-специалиста: кому можно поставить и в какие проекты.
   *  projectId — выбранный проект: его команда приходит первой (inTeam). */
  delegationOptions: (projectId?: string | null): Promise<DelegationOptions> =>
    api.get('/tasks/delegation/options', { params: projectId ? { projectId } : undefined }).then(r => r.data),
  /** Сколько сданных задач ждут моей проверки — число у пункта меню «Задачи». */
  reviewCount: (): Promise<{ count: number }> => api.get('/tasks/review-count').then(r => r.data),
  overdue: () => api.get('/tasks/overdue').then(r => r.data),
  stats: (projectId?: string) => api.get('/tasks/stats', { params: { projectId } }).then(r => r.data),
  approve: (id: string) => api.post(`/tasks/${id}/approve`).then(r => r.data),
  returnTask: (id: string, reason: string) => api.post(`/tasks/${id}/return`, { reason }).then(r => r.data),
  /** «Повторить прошлую неделю» в сетке «Задачи недели»: копии задач
   *  предыдущей недели на указанную. weekStart — понедельник целевой. */
  repeatWeek: (weekStart: string) =>
    api.post('/tasks/repeat-week', { weekStart }).then(r => r.data),
  bulk: (ids: string[], action: 'status' | 'delete' | 'assign', value?: string) =>
    api.post('/tasks/bulk', { ids, action, value }).then(r => {
      // Закрыли пачку — печать одна: двадцать подряд превратят награду
      // в раздражитель. Ключом берём первую задачу.
      if (action === 'status' && value === 'done' && ids.length) celebrateTask(ids[0])
      return r.data
    }),
  // Multi-assignee: получить состав исполнителей и пометить свою часть готовой
  assignees: (id: string) => api.get(`/tasks/${id}/assignees`).then(r => r.data),
  // Свою задачу человек чаще всего закрывает именно этой кнопкой, а идёт она
  // мимо update. Печать ставим только когда задача закрыта ЦЕЛИКОМ: если
  // остались другие исполнители, работа ещё не закончена.
  markMyPartDone: (id: string, note?: string) =>
    api.post(`/tasks/${id}/my-part-done`, { note }).then(r => {
      // allDone говорит только о том, что все исполнители отметились. У
      // отменённой задачи бэкенд намеренно не ставит done — поздравлять там
      // не с чем, поэтому смотрим на реальный статус.
      if (r.data?.allDone && r.data?.task?.status === 'done') celebrateTask(id)
      return r.data
    }),
}

// ─── Task Checklists ──────────────────────────────────────
export const taskChecklistApi = {
  list: (taskId: string) => api.get(`/tasks/${taskId}/checklist`).then(r => r.data),
  create: (taskId: string, text: string) => api.post(`/tasks/${taskId}/checklist`, { text }).then(r => r.data),
  toggle: (taskId: string, id: string) => api.patch(`/tasks/${taskId}/checklist/${id}/toggle`).then(r => r.data),
  update: (taskId: string, id: string, text: string) => api.patch(`/tasks/${taskId}/checklist/${id}`, { text }).then(r => r.data),
  remove: (taskId: string, id: string) => api.delete(`/tasks/${taskId}/checklist/${id}`).then(r => r.data),
}

// ─── Task Results ─────────────────────────────────────────
export const taskResultsApi = {
  list: (taskId: string): Promise<TaskResultItem[]> => api.get(`/tasks/${taskId}/results`).then(r => r.data),
  create: (taskId: string, data: { type: string; content: string; fileName?: string; filePath?: string }) =>
    api.post(`/tasks/${taskId}/results`, data).then(r => r.data),
  remove: (taskId: string, id: string) => api.delete(`/tasks/${taskId}/results/${id}`).then(r => r.data),
}

// ─── Comments ────────────────────────────────────────────
export const commentsApi = {
  list: (taskId: string) => api.get(`/tasks/${taskId}/comments`).then(r => r.data),
  create: (taskId: string, message: string) => api.post(`/tasks/${taskId}/comments`, { message }).then(r => r.data),
  update: (taskId: string, id: string, message: string) => api.patch(`/tasks/${taskId}/comments/${id}`, { message }).then(r => r.data),
  remove: (taskId: string, id: string) => api.delete(`/tasks/${taskId}/comments/${id}`).then(r => r.data),
}

// ─── TimeTracker ─────────────────────────────────────────
export const timeTrackerApi = {
  my: (params?: any) => api.get('/time-tracker/my', { params }).then(r => r.data),
  byTask: (taskId: string) => api.get(`/time-tracker/task/${taskId}`).then(r => r.data),
  running: () => api.get('/time-tracker/running').then(r => r.data),
  start: (taskId: string) => api.post('/time-tracker/start', { taskId }).then(r => r.data),
  stop: () => api.post('/time-tracker/stop').then(r => r.data),
  log: (data: any) => api.post('/time-tracker/log', data).then(r => r.data),
  remove: (id: string) => api.delete(`/time-tracker/${id}`).then(r => r.data),
  summary: (employeeId: string, from: string, to: string) =>
    api.get(`/time-tracker/summary/${employeeId}`, { params: { from, to } }).then(r => r.data),
}

// ─── Notifications ───────────────────────────────────────
export const notificationsApi = {
  list: (unread?: boolean) => api.get('/notifications', { params: { unread } }).then(r => r.data),
  unreadCount: () => api.get('/notifications/unread-count').then(r => r.data),
  markRead: (id: string) => api.patch(`/notifications/${id}/read`).then(r => r.data),
  markAllRead: () => api.patch('/notifications/read-all').then(r => r.data),
  remove: (id: string) => api.delete(`/notifications/${id}`).then(r => r.data),
}

// ─── Reports ─────────────────────────────────────────────
export const reportsApi = {
  list: (params?: any) => api.get('/reports', { params }).then(r => r.data),
  my: () => api.get('/reports/my').then(r => r.data),
  get: (id: string) => api.get(`/reports/${id}`).then(r => r.data),
  create: (data: any) => api.post('/reports', data).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/reports/${id}`, data).then(r => r.data),
  remove: (id: string) => api.delete(`/reports/${id}`).then(r => r.data),
}

// ─── Analytics ───────────────────────────────────────────
export const analyticsApi = {
  dashboard: () => api.get('/analytics/dashboard').then(r => r.data),
  overview: () => api.get('/analytics/overview').then(r => r.data),
  projectsByStatus: () => api.get('/analytics/projects-by-status').then(r => r.data),
  tasksByStatus: () => api.get('/analytics/tasks-by-status').then(r => r.data),
  tasksByPriority: () => api.get('/analytics/tasks-by-priority').then(r => r.data),
  employeeActivity: (params?: any) => api.get('/analytics/employee-activity', { params }).then(r => r.data),
  hoursPerDay: (params?: any) => api.get('/analytics/hours-per-day', { params }).then(r => r.data),
  projectsPerformance: () => api.get('/analytics/projects-performance').then(r => r.data),
  employeeEfficiency: () => api.get('/analytics/employee-efficiency').then(r => r.data),
  employeeWorkload: () => api.get('/analytics/employee-workload').then(r => r.data),
  monthlyReport: (year: number, month: number) => api.get('/analytics/monthly-report', { params: { year, month } }).then(r => r.data),
  departmentStats: () => api.get('/analytics/department-stats').then(r => r.data),
  avgCompletion: () => api.get('/analytics/avg-completion').then(r => r.data),
  payroll: (params?: { from?: string; to?: string }) =>
    api.get('/analytics/payroll', { params }).then(r => r.data),
  sales: () => api.get('/analytics/sales').then(r => r.data),
  incomeExpense: (params?: { from?: string; to?: string; projectId?: string }) =>
    api.get('/analytics/income-expense', { params }).then(r => r.data),
  storiesGlobal: (from: string, to: string) =>
    api.get('/analytics/stories-global', { params: { from, to } }).then(r => r.data),
  reportProjects: (period: 'week' | 'month', projectId?: string) =>
    api.get('/analytics/report/projects', { params: { period, projectId } }).then(r => r.data),
  reportEmployees: (period: 'week' | 'month', employeeId?: string) =>
    api.get('/analytics/report/employees', { params: { period, employeeId } }).then(r => r.data),
  updateEmployeeSalary: (employeeId: string, salary: number) => api.patch(`/employees/${employeeId}`, { salary }).then(r => r.data),
}

// ─── Calendar ────────────────────────────────────────────
export const calendarApi = {
  events: (params: any) => api.get('/calendar/events', { params }).then(r => r.data),
}

// ─── Project ads (SMM "Важное") ──────────────────────────
export const projectAdsApi = {
  list: (projectId: string) => api.get(`/projects/${projectId}/ads`).then(r => r.data),
  create: (projectId: string, data: any) => api.post(`/projects/${projectId}/ads`, data).then(r => r.data),
  update: (projectId: string, id: string, data: any) => api.patch(`/projects/${projectId}/ads/${id}`, data).then(r => r.data),
  remove: (projectId: string, id: string) => api.delete(`/projects/${projectId}/ads/${id}`).then(r => r.data),
}

// ─── Project announcements ("Важное") ───────────────────
export const projectAnnouncementsApi = {
  list: (projectId: string) => api.get(`/projects/${projectId}/announcements`).then(r => r.data),
  create: (projectId: string, data: any) => api.post(`/projects/${projectId}/announcements`, data).then(r => r.data),
  remove: (projectId: string, id: string) => api.delete(`/projects/${projectId}/announcements/${id}`).then(r => r.data),
}

// ─── KPI (Wave 13: универсальный KPI всех сотрудников) ────
export const kpiApi = {
  /** KPI всех сотрудников (admin/founder/co_founder only). */
  all: (params?: { from?: string; to?: string }) => api.get('/kpi/all', { params }).then(r => r.data),
  /** KPI конкретного юзера. */
  user: (userId: string, params?: { from?: string; to?: string }) =>
    api.get(`/kpi/user/${userId}`, { params }).then(r => r.data),
  /** Детализация конкретной KPI-метрики — массив записей для модалки. */
  details: (userId: string, metric: string, params?: { from?: string; to?: string }) =>
    api.get(`/kpi/user/${userId}/details`, { params: { metric, ...params } }).then(r => r.data),
}

// ─── Clients (sales CRM) ─────────────────────────────────
export const clientsApi = {
  list: (params?: { search?: string; status?: string; interest?: string; sphere?: string; ownerId?: string; source?: string }) =>
    api.get('/clients', { params }).then(r => r.data),
  stats: () => api.get('/clients/stats').then(r => r.data),
  kpi: (params?: { from?: string; to?: string }) => api.get('/clients/kpi', { params }).then(r => r.data),
  /** KPI всех МП — для дашборда основателя (admin/founder/co_founder only). */
  kpiAll: (params?: { from?: string; to?: string }) => api.get('/clients/kpi/all', { params }).then(r => r.data),
  /** KPI конкретного МП по userId — для карточки/страницы сотрудника. */
  kpiOfUser: (userId: string, params?: { from?: string; to?: string }) =>
    api.get(`/clients/kpi/user/${userId}`, { params }).then(r => r.data),
  get: (id: string) => api.get(`/clients/${id}`).then(r => r.data),
  create: (data: any) => api.post('/clients', data).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/clients/${id}`, data).then(r => r.data),
  remove: (id: string) => api.delete(`/clients/${id}`).then(r => r.data),
  /** «Позвонить»: руководитель отмечает/снимает лидов для обзвона. */
  callRequest: (ids: string[], flag: boolean) =>
    api.post('/clients/call-request', { ids, flag }).then(r => r.data),
}

// ─── Stories ─────────────────────────────────────────────
export const storiesApi = {
  my: (from: string, to: string) => api.get('/stories/my', { params: { from, to } }).then(r => r.data),
  all: (from: string, to: string) => api.get('/stories', { params: { from, to } }).then(r => r.data),
  /** Сводка «кто делал сторис, кто нет» — страница «Проверка сторис». */
  check: (from: string, to: string) => api.get('/stories/check', { params: { from, to } }).then(r => r.data),
  /** Один день проверки: проекты с нормой и кто сколько выложил, специалисты и их проекты. */
  checkDay: (date: string) => api.get('/stories/check/day', { params: { date } }).then(r => r.data),
  upsert: (data: { projectId: string; date: string; storiesCount: number }) => api.post('/stories', data).then(r => r.data),
}

// ─── Рабочие смены ───────────────────────────────────────
export const workShiftsApi = {
  /** Моя смена: идёт ли сейчас и сколько наработано за сегодня. */
  my: () => api.get('/work-shifts/my').then(r => r.data),
  start: () => api.post('/work-shifts/start').then(r => r.data),
  stop: () => api.post('/work-shifts/stop').then(r => r.data),
  /** Перерыв. Причина решает, идёт ли время в часы: обед — до лимита,
   *  выезд по работе — целиком, личное — нет. */
  pause: (kind?: 'lunch' | 'work' | 'personal') => api.post('/work-shifts/pause', { kind }).then(r => r.data),
  /** «Забыл нажать»: просьба поправить начало или конец смены. */
  requestEdit: (body: { date?: string; field: 'start' | 'end'; time: string; note?: string }) =>
    api.post('/work-shifts/edit-request', body).then(r => r.data),
  myEdits: () => api.get('/work-shifts/my-edits').then(r => r.data),
  /** Очередь правок и решение по ним — руководству. */
  edits: () => api.get('/work-shifts/edits').then(r => r.data),
  decideEdit: (id: string, approve: boolean) => api.patch(`/work-shifts/edits/${id}`, { approve }).then(r => r.data),
  /** Личный график смены и настройки авто-штрафа. */
  schedules: () => api.get('/work-shifts/schedules').then(r => r.data),
  setSchedule: (userId: string, body: any) => api.patch(`/work-shifts/schedules/${userId}`, body).then(r => r.data),
  setCompanySchedule: (body: any) => api.patch('/work-shifts/schedules/company', body).then(r => r.data),
  resetSchedule: (userId: string, body: any) => api.delete(`/work-shifts/schedules/${userId}`, { data: body }).then(r => r.data),
  setShiftSettings: (body: any) => api.patch('/work-shifts/settings', body).then(r => r.data),
  /** «Приду позже»: предупредить заранее, чтобы опоздание не считалось. */
  createNotice: (body: { date: string; time: string; reason?: string }) =>
    api.post('/work-shifts/notices', body).then(r => r.data),
  myNotices: () => api.get('/work-shifts/my-notices').then(r => r.data),
  notices: () => api.get('/work-shifts/notices').then(r => r.data),
  decideNotice: (id: string, approve: boolean) =>
    api.patch(`/work-shifts/notices/${id}`, { approve }).then(r => r.data),
  /** Отгул, отпуск, больничный — ставит руководство. */
  setAbsence: (body: { employeeId: string; date: string; kind: 'dayoff' | 'vacation' | 'sick' | 'holiday'; note?: string }) =>
    api.post('/work-shifts/absence', body).then(r => r.data),
  removeAbsence: (employeeId: string, date: string) =>
    api.delete('/work-shifts/absence', { params: { employeeId, date } }).then(r => r.data),
  /** Сводка по команде (только руководству компании). */
  team: (date?: string) => api.get('/work-shifts/team', { params: date ? { date } : undefined }).then(r => r.data),
  /** Табель за месяц: часы по дням, итоги и отрезки смен. */
  month: (ym?: string) => api.get('/work-shifts/month', { params: ym ? { ym } : undefined }).then(r => r.data),
  /** Мой табель за месяц — для личного профиля. */
  myMonth: (ym?: string) => api.get('/work-shifts/my-month', { params: ym ? { ym } : undefined }).then(r => r.data),
}

// ─── Личные данные сотрудника ────────────────────────────
export const meApi = {
  /** Моя зарплата за месяц: только свои начисления и удержания. */
  salary: (ym?: string) => api.get('/me/salary', { params: ym ? { ym } : undefined }).then(r => r.data),
  /** Аналитика личного профиля (вариант Б, 17.10.2026) — только своя. */
  profileStats: (): Promise<ProfileStats> => api.get('/me/profile-stats').then(r => r.data),
}

export type ProfileGoal = {
  id: string; title: string
  /** null — отмечает сотрудник; иначе CRM считает сама. */
  metric: string | null; target: number | null
  done: boolean; value: number | null; reached: boolean
  /** «Компас компании» (16.11.2026): результат отдела или компании, на
   *  который работает цель, и цепочка наверх. Старый ответ — без полей. */
  keyResultId?: string | null
  keyResult?: ChainGoal['keyResult']
}
export type ProfileAchievement = { key: string; title: string; unlocked: boolean; progress?: { value: number; target: number } }
export type ProfileStats = { visible: false } | {
  visible: true
  today: string; ym: string; kind: 'smm' | 'production' | 'tasks'
  hireDate: string | null; tenureMonths: number
  level: { level: number; points: number; from: number; to: number }
  streak: { unit: 'days' | 'cards' | 'tasks'; current: number; best: number; shiftsNoLate: number }
  efficiency: {
    percent: number | null; prevYm: string; delta: number | null
    items: { key: string; label: string; value: number; target: number; percent: number }[]
  }
  bonus: { threshold: number; amount: number; percent: number | null }
  goals: ProfileGoal[]
  achievements: ProfileAchievement[]
}
export type GoalsOfUser = {
  ym: string; canEdit: boolean; max: number
  goals: ProfileGoal[]
  metrics: { key: string; label: string; unit: '%' | 'days' | 'shifts' | 'count' }[]
  /** На что может работать цель: результаты отдела сотрудника и компании
   *  за этот месяц («Компас компании»). */
  keyResults?: Array<{ id: string; title: string; level: KrLevel; department: DeptKey | null; departmentName: string | null }>
}

/** План продаж менеджеров (19.10.2026): сумму на месяц ставит основатель,
 *  «получено» — оплаты клиентов менеджера по «Финансам». */
export type SalesPlanRow = { id: string; name: string; avatar: string | null; role: string; plan: number | null; received: number }
export type SalesPlans = { ym: string; prevYm: string; managers: SalesPlanRow[]; total: { plan: number; received: number } }
/** Месяц истории плана: plan null — плана в тот месяц не было. */
export type SalesPlanHistoryRow = { ym: string; plan: number | null; received: number }
/** Добавлено в «Продажи, этап 2» (15.11.2026, SALES_SPEC §6): комиссия и
 *  история за 6 прошлых месяцев. Поля необязательные — старый ответ сервера
 *  без них тоже подходит. */
export type MySalesPlanExtra = {
  /** Процент от полученных оплат; null — комиссия не задана. */
  commissionPercent?: number | null
  /** = получено × процент / 100; null — комиссии нет. */
  commissionAmount?: number | null
  history?: SalesPlanHistoryRow[]
}
export type MySalesPlan = ({ ym: string; plan: null } | {
  ym: string; plan: number; received: number; day: number; daysInMonth: number; daysLeft: number
}) & MySalesPlanExtra
export const salesPlanApi = {
  list: (ym: string): Promise<SalesPlans> => api.get('/sales-plans', { params: { ym } }).then(r => r.data),
  set: (userId: string, ym: string, amount: number | null): Promise<SalesPlans> =>
    api.put(`/sales-plans/${userId}`, { ym, amount }).then(r => r.data),
  copy: (ym: string): Promise<SalesPlans> => api.post('/sales-plans/copy', { ym }).then(r => r.data),
  mine: (): Promise<MySalesPlan> => api.get('/me/sales-plan').then(r => r.data),
}

/** Цели месяца: ставят руководитель направления и основатель. */
export const goalsApi = {
  ofUser: (userId: string, ym?: string): Promise<GoalsOfUser> =>
    api.get(`/goals/user/${userId}`, { params: ym ? { ym } : undefined }).then(r => r.data),
  create: (data: { userId: string; ym?: string; title: string; metric?: string | null; target?: number | null; keyResultId?: string | null }): Promise<GoalsOfUser> =>
    api.post('/goals', data).then(r => r.data),
  update: (id: string, data: { title?: string; metric?: string | null; target?: number | null; done?: boolean; keyResultId?: string | null }) =>
    api.patch(`/goals/${id}`, data).then(r => r.data),
  remove: (id: string): Promise<GoalsOfUser> => api.delete(`/goals/${id}`).then(r => r.data),
}

// ─── Files ───────────────────────────────────────────────
export const filesApi = {
  byProject: (projectId: string) => api.get(`/files/project/${projectId}`).then(r => r.data),
  byTask: (taskId: string): Promise<TaskFileItem[]> => api.get(`/files/task/${taskId}`).then(r => r.data),
  upload: (file: File, projectId?: string, taskId?: string) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post('/files/upload', fd, { params: { projectId, taskId }, headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
  },
  remove: (id: string) => api.delete(`/files/${id}`).then(r => r.data),
}

// ─── AI Assistant ────────────────────────────────────────
export const aiApi = {
  chat: (message: string, model?: string) => api.post('/ai/chat', { message, model }).then(r => r.data),
  models: () => api.get('/ai/models').then(r => r.data),
}

// ─── Activity Log ────────────────────────────────────────
export const activityLogApi = {
  list: (params?: { userId?: string; entity?: string; entityId?: string; limit?: number }) =>
    api.get('/activity-log', { params }).then(r => r.data),
  // Единая лента активности команды (общий журнал + финансы) — для основателя.
  team: (params?: { userId?: string; from?: string; to?: string; limit?: number; offset?: number }) =>
    api.get('/activity-log/team', { params }).then(r => r.data),
}

// ─── SMM Tariffs (Wave 1) ────────────────────────────────
export const smmTariffsApi = {
  list: (params?: { search?: string; isActive?: boolean }) =>
    api.get('/smm-tariffs', { params }).then(r => r.data),
  get: (id: string) => api.get(`/smm-tariffs/${id}`).then(r => r.data),
  create: (data: any) => api.post('/smm-tariffs', data).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/smm-tariffs/${id}`, data).then(r => r.data),
  toggleActive: (id: string) => api.patch(`/smm-tariffs/${id}/toggle-active`).then(r => r.data),
  clone: (id: string) => api.post(`/smm-tariffs/${id}/clone`).then(r => r.data),
  remove: (id: string) => api.delete(`/smm-tariffs/${id}`).then(r => r.data),
}

// ─── Content Plan (Wave 4) ───────────────────────────────
// ─── Транспорт по работе: заявки на возврат денег за проезд ─────────────
export const transportApi = {
  /** Мои заявки и итоги (ждёт оплаты / вернули в этом месяце). */
  my: () => api.get('/transport-requests/my').then(r => r.data),
  /** Проекты для выбора — свои первыми. */
  projects: () => api.get('/transport-requests/projects').then(r => r.data),
  /** Подать заявку. Фото чека (необязательно) едет тем же запросом и
   *  ложится в БД вместе с заявкой. */
  create: (data: { projectId: string; amount: number; date: string; note?: string }, receipt?: File | null) => {
    const fd = new FormData()
    fd.append('projectId', data.projectId)
    fd.append('amount', String(data.amount))
    fd.append('date', data.date)
    if (data.note) fd.append('note', data.note)
    if (receipt) fd.append('receipt', receipt)
    return api.post('/transport-requests', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
  },
  cancel: (id: string) => api.delete(`/transport-requests/${id}`).then(r => r.data),
  /** Владелец: ждут оплаты + решённые за месяц. */
  list: (ym?: string) => api.get('/transport-requests', { params: { ym } }).then(r => r.data),
  pay: (id: string, accountId: string) => api.post(`/transport-requests/${id}/pay`, { accountId }).then(r => r.data),
  reject: (id: string, reason: string) => api.post(`/transport-requests/${id}/reject`, { reason }).then(r => r.data),
}

// ─── «СММ → Контроль»: доволен ли клиент, свежий ли аккаунт, обязательное ──
export const smmControlApi = {
  /** Сводка за месяц по всем активным SMM-проектам. */
  list: (ym: string) => api.get('/smm-control', { params: { ym } }).then(r => r.data),
  /** Отметка: отзыв клиента, «на связи», «отчёт отправлен». */
  update: (projectId: string, data: {
    ym: string; mood?: 'good' | 'meh' | 'bad' | null; moodNote?: string | null; contact?: boolean; report?: boolean
    /** Реклама идёт / нет — состояние проекта, не месяца. */
    ads?: boolean
  }) => api.patch(`/smm-control/${projectId}`, data).then(r => r.data),
  /** Реклама проекта (09.12.2026): кампании с датами, суммой и отчётом. */
  ads: (projectId: string): Promise<SmmProjectAds> => api.get(`/smm-control/${projectId}/ads`).then(r => r.data),
  createAd: (projectId: string, data: { start: string; end: string; budget: number | string; spent?: number | string | null; result?: string | null }): Promise<SmmAdCampaign> =>
    api.post(`/smm-control/${projectId}/ads`, data).then(r => r.data),
  /** Правка: даты, сумма, отчёт или { stop: true } — остановить сегодня. */
  updateAd: (projectId: string, adId: string, data: { start?: string; end?: string; budget?: number | string; spent?: number | string | null; result?: string | null; stop?: boolean }): Promise<SmmAdCampaign> =>
    api.patch(`/smm-control/${projectId}/ads/${adId}`, data).then(r => r.data),
  removeAd: (projectId: string, adId: string) => api.delete(`/smm-control/${projectId}/ads/${adId}`).then(r => r.data),
  /** Отчёт по рекламе за месяц: кампании, которые шли в месяце. */
  adsReport: (ym: string): Promise<SmmAdsReport> => api.get('/smm-control/ads-report', { params: { ym } }).then(r => r.data),
}

/** Рекламная кампания проекта в «Контроле». Суммы и отчёт — только тем, кто ведёт проект. */
export type SmmAdCampaign = {
  id: string; start: string; end: string
  phase: 'planned' | 'running' | 'finished'
  /** Платит компания: сумма запуска входит в бюджет проекта. */
  companyPays: boolean
  budget?: number | null; spent?: number | null; result?: string | null
  reportedAt?: string | null; reportedBy?: string | null
}
export type SmmProjectAds = {
  projectId: string; name: string; today: string
  canEdit: boolean; seeMoney: boolean
  /** Старая отметка «реклама идёт» без дат и суммы. */
  legacy: { since: string | null } | null
  campaigns: SmmAdCampaign[]
  totals: { count: number; budget?: number | null; spent?: number | null }
}
export type SmmAdsReport = {
  ym: string; today: string
  /** all — руководство видит все проекты; mine — только те, что ведёт сам. */
  scope: 'all' | 'mine'
  items: Array<SmmAdCampaign & { projectId: string; project: string }>
  /** Старые отметки «реклама идёт» без дат и суммы (11.12.2026). */
  undated?: Array<{ projectId: string; project: string; since: string | null }>
  totals: { count: number; projects: number; budget: number | null; spent: number | null; noReport: number }
}

/** Оплата клиента для менеджера: проект, день и состояние — без сумм. */
export type ClientPayItem = {
  key: string; projectId: string; projectName: string
  /** День, в котором оплата стоит в календаре (срок; у полученной без срока — день получения). */
  date: string; dueDate: string | null; partNo: number
  state: 'late' | 'today' | 'wait' | 'paid'; paidAt: string | null
}
export type ClientPayProject = {
  visible: boolean; canLink?: boolean; today?: string
  client?: { id: string; name: string; by: 'manual' | 'name'; active: boolean } | null
  next?: ClientPayItem | null; lastPaid?: ClientPayItem | null
}

/** Деньги дня в календаре «Панели» менеджера — как в «Финансах → Планирование»:
 *  плановая оплата, поступление без плана или прогноз по тарифу. */
export type SalesCalPay = {
  key: string; clientId: string; name: string
  /** SMM-проект CRM клиента; у разработки — null. */
  projectId: string | null; direction: string | null
  /** ym — месяц, за который оплата. */
  /** null — сумму не показываем (нет finance.manage и клиент не свой, 15.11.2026). */
  date: string; ym: string; amount: number | null; partNo: number
  state: 'late' | 'today' | 'wait' | 'paid'
  source: 'plan' | 'tx' | 'forecast'
}

/** «Когда клиент должен заплатить»: сроки из «Финансов». Менеджер по
 *  продажам получает только своих клиентов. */
export const smmPaymentsApi = {
  /** Деньги в календаре «Панели» менеджера за [from, to]; просроченные — всегда. */
  calendar: (from: string, to: string): Promise<{ today: string; from: string; to: string; clients: number; items: SalesCalPay[]; money?: 'all' | 'own' | 'none' }> =>
    api.get('/smm-payments/calendar', { params: { from, to } }).then(r => r.data),
  project: (projectId: string): Promise<ClientPayProject> =>
    api.get(`/smm-payments/project/${projectId}`).then(r => r.data),
  /** Клиенты SMM из «Финансов» — для выбора в карточке проекта (владелец, админ). */
  financeClients: (): Promise<{ id: string; name: string; active: boolean }[]> =>
    api.get('/smm-payments/finance-clients').then(r => r.data),
  /** Связать проект с клиентом «Финансов»; null — вернуть поиск по названию. */
  link: (projectId: string, financeProjectId: string | null): Promise<ClientPayProject> =>
    api.patch(`/smm-payments/project/${projectId}/link`, { financeProjectId }).then(r => r.data),
  /** Колонка «Менеджер» в «Финансы → Доход → SMM»: кто берёт деньги у клиента. */
  financeManagers: (): Promise<FinanceManagers> =>
    api.get('/smm-payments/finance-managers').then(r => r.data),
  /** Связать клиента «Финансов» с SMM-проектом CRM; null — снять ручную связь. */
  linkClient: (financeProjectId: string, projectId: string | null): Promise<FinanceManagers> =>
    api.patch(`/smm-payments/finance-client/${financeProjectId}/project`, { projectId }).then(r => r.data),
  /** Менеджер клиента разработки («Доход → Разработка»); null — снять. */
  setClientManager: (financeProjectId: string, userId: string | null): Promise<FinanceManagers> =>
    api.patch(`/smm-payments/finance-client/${financeProjectId}/manager`, { userId }).then(r => r.data),
}

export type FinancePerson = { id: string; name: string; avatar: string | null }
/** Менеджеры клиентов «Финансов»: у клиента — проект CRM и его ответственный. */
export type FinanceManagers = {
  canAssign: boolean; canLink: boolean
  /** direct — менеджер хранится у клиента в «Финансах» (разработка, дизайн, обслуживание), без проекта CRM. */
  clients: { financeProjectId: string; project: { id: string; name: string } | null; by: 'manual' | 'name' | null; manager: FinancePerson | null; direct?: boolean }[]
  managers: FinancePerson[]
  /** hasClient — у проекта есть клиент SMM в «Финансах» (связь или то же название). */
  projects: { id: string; name: string; taken: boolean; hasClient?: boolean }[]
}

export const contentPlanApi = {
  list: (params?: any) => api.get('/content-plan', { params }).then(r => r.data),
  get: (id: string) => api.get(`/content-plan/${id}`).then(r => r.data),
  create: (data: any) => api.post('/content-plan', data).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/content-plan/${id}`, data).then(r => r.data),
  // Умный календарь: перенос даты / статус без побочных эффектов (не Доска).
  smartUpdate: (id: string, data: { publishDate?: string | null; status?: string; publishTime?: string | null; durationMin?: number | null; shootPlace?: string | null; tiktok?: boolean }) =>
    // Без id запрос не шлём (04.12.2026): раньше уходило «smart-item/undefined».
    id ? api.patch(`/content-plan/smart-item/${id}`, data).then(r => r.data) : Promise.reject(new Error('Нет записи контент-плана')),
  /** Авторасстановка: правила проекта + даты публикаций (itemId null — новая заготовка до нормы). */
  autoPlan: (projectId: string, data: { rules: object; reels: { itemId: string | null; date: string }[]; posts: { itemId: string | null; date: string }[] }) =>
    api.post(`/content-plan/auto-plan/${projectId}`, data).then(r => r.data),
  // Умный календарь: догенерировать заготовки под норму цикла (рилсы/посты).
  smartGenerate: (data: { projectId: string; reels: number; posts: number; addOnly?: boolean }) =>
    api.post('/content-plan/smart-generate', data).then(r => r.data),
  // Умный календарь: полностью очистить контент проекта (сброс).
  smartClear: (projectId: string) =>
    api.post('/content-plan/smart-clear', { projectId }).then(r => r.data),
  remove: (id: string) => api.delete(`/content-plan/${id}`).then(r => r.data),
  planFact: (projectId: string) => api.get(`/content-plan/plan-fact/${projectId}`).then(r => r.data),
  // Календарь производства СММ за диапазон дат: публикации + съёмки,
  // только SMM-проекты (у разработки свой календарь — на доске задач).
  /** projectId — только один проект (страница SMM-проекта); тогда в ответе
   *  colorIds — все активные проекты, чтобы цвета совпадали с календарём. */
  smmCalendar: (params?: { from?: string; to?: string; projectId?: string }) =>
    api.get('/content-plan/smm-calendar', { params }).then(r => r.data),
  // История задачи контент-плана: перенос, закрытие, отмена.
  /** «Мои задачи производства» — карточки, где я исполнитель (съёмка/монтаж/макет). */
  myWork: (from: string, to: string) => api.get('/content-plan/my-work', { params: { from, to } }).then(r => r.data),
  /** Своя карточка: отметка «готово» и/или перенос на день (YYYY-MM-DD). */
  myWorkUpdate: (id: string, patch: { done?: boolean; date?: string }) => api.patch(`/content-plan/my-work/${id}`, patch).then(r => r.data),
  /** Видеографы, кому можно передать съёмку, + кто сейчас основной. */
  shootAssignees: () => api.get('/content-plan/shoot-assignees').then(r => r.data),
  /** Назначить основного видеографа (за ним закрепляются новые съёмки). */
  setDefaultVideographer: (userId: string | null) =>
    api.patch('/content-plan/default-videographer', { userId }).then(r => r.data),
  /** Назначить исполнителя карточке подготовки (съёмка/монтаж/дизайн) — только руководство. */
  assignPrep: (id: string, userId: string | null) =>
    api.patch(`/content-plan/prep/${id}/assignee`, { userId }).then(r => r.data),
  /** Передать съёмку другому видеографу (null — оставить у себя). */
  reassignShoot: (id: string, userId: string | null) =>
    api.patch(`/content-plan/shoot/${id}/assignee`, { userId }).then(r => r.data),
  itemHistory: (id: string) => api.get(`/content-plan/item/${id}/history`).then(r => r.data),
  // Перенос съёмки в Умном календаре (legacy-таблица shoot_sessions).
  updateShootSession: (id: string, data: { date?: string | null; time?: string | null; location?: string | null; title?: string | null }) =>
    api.patch(`/content-plan/shoot-session/${id}`, data).then(r => r.data),
}

// ─── Project Launch Checklist (Wave 7) ───────────────────
export const launchApi = {
  get: (projectId: string) => api.get(`/projects/${projectId}/launch-checklist`).then(r => r.data),
  setItem: (projectId: string, item: string, value: boolean) =>
    api.patch(`/projects/${projectId}/launch-checklist`, { item, value }).then(r => r.data),
}

// ─── Teams (rotation/management — founder/co_founder only) ───────
export const teamsApi = {
  list: (includeInactive?: boolean) =>
    api.get('/teams', { params: { includeInactive: includeInactive ? 'true' : undefined } }).then(r => r.data),
  get: (id: string) => api.get(`/teams/${id}`).then(r => r.data),
  members: (id: string) => api.get(`/teams/${id}/members`).then(r => r.data),
  create: (data: any) => api.post('/teams', data).then(r => r.data),
  update: (id: string, data: any) => api.patch(`/teams/${id}`, data).then(r => r.data),
  remove: (id: string) => api.delete(`/teams/${id}`).then(r => r.data),
  setMembers: (id: string, userIds: string[]) =>
    api.patch(`/teams/${id}/members`, { userIds }).then(r => r.data),
  setUserTeam: (userId: string, teamId: string | null) =>
    api.patch(`/teams/user/${userId}`, { teamId }).then(r => r.data),
}

// ─── Finance (Founder/Co-founder only) ──────────────────
/** Пустая дата из стёртого поля — не отправляем: сервер подставит сегодня
 *  (или «без срока»), а не отвечает английской ошибкой валидации (14.11.2026). */
const dropEmptyDates = <T extends Record<string, any>>(d: T): T =>
  Object.fromEntries(Object.entries(d || {}).filter(([k, v]) => !(v === '' && /date/i.test(k)))) as T
export const financeApi = {
  // Дашборды / расчёты
  overview: (ym: string) => api.get('/finance/overview', { params: { ym } }).then(r => r.data),
  incomeDirections: (ym: string) => api.get('/finance/income/directions', { params: { ym } }).then(r => r.data),
  // График «Дохода»: направления по месяцам, факт и план (13.11.2026).
  incomeChart: (ym: string) => api.get('/finance/income/chart', { params: { ym } }).then(r => r.data),
  incomeDirectionDetail: (direction: string, ym: string, start?: string) =>
    api.get(`/finance/income/directions/${direction}`, { params: { ym, start } }).then(r => r.data),
  expenseSummary: (ym: string) => api.get('/finance/expense/summary', { params: { ym } }).then(r => r.data),
  expenseDetail: (kind: string, ym: string, start?: string) => api.get(`/finance/expense/detail/${kind}`, { params: { ym, start } }).then(r => r.data),
  // «3 месяца / 6 месяцев / 1 год» на «Расходе» и план «Прочего» (01.11.2026).
  expensePlan: (months: number) => api.get('/finance/expense/plan', { params: { months } }).then(r => r.data),
  expenseChart: (ym: string, period: number) => api.get('/finance/expense/chart', { params: { ym, period } }).then(r => r.data),
  otherPlan: () => api.get('/finance/expense/other-plan').then(r => r.data),
  setOtherPlan: (data: { ym: string; amount: number | null }) => api.post('/finance/expense/other-plan', data).then(r => r.data),
  accountsBalances: () => api.get('/finance/accounts/balances').then(r => r.data),
  /** Остаток на счетах на конец каждого дня месяца (только факт) — кривая в «Транзакциях». */
  balanceDays: (ym: string) => api.get('/finance/accounts/balance-days', { params: { ym } }).then(r => r.data),
  forecast: (params: { start: string; months: number; scenario: string }) => api.get('/finance/forecast', { params }).then(r => r.data),
  createForecastAdjustment: (data: any) => api.post('/finance/forecast/adjustments', data).then(r => r.data),
  updateForecastAdjustment: (id: string, data: any) => api.patch(`/finance/forecast/adjustments/${id}`, data).then(r => r.data),
  removeForecastAdjustment: (id: string) => api.delete(`/finance/forecast/adjustments/${id}`).then(r => r.data),
  /** Разбивка карточки по под-типам (мини-окно при наведении). */
  breakdown: (params: { ym: string; kind: string; id?: string; txType?: string }) =>
    api.get('/finance/breakdown', { params }).then(r => r.data),

  // Транзакции
  transactions: (params?: any) => api.get('/finance/transactions', { params }).then(r => r.data),
  createOperation: (data: any) => api.post('/finance/operations', data).then(r => r.data),
  updateTransaction: (id: string, data: any) => api.patch(`/finance/transactions/${id}`, data).then(r => r.data),
  removeTransaction: (id: string) => api.delete(`/finance/transactions/${id}`).then(r => r.data),
  // Снять расходы месяца по сотруднику/подписке одной транзакцией на бэке.
  removeMonthExpenses: (data: { ym: string; employeeId?: string; subscriptionId?: string; kind?: 'advance' | 'bonus' | 'salary' }) =>
    api.post('/finance/operations/remove-month', data).then(r => r.data),

  // Счета
  accounts: () => api.get('/finance/accounts').then(r => r.data),
  createAccount: (data: any) => api.post('/finance/accounts', data).then(r => r.data),
  updateAccount: (id: string, data: any) => api.patch(`/finance/accounts/${id}`, data).then(r => r.data),
  removeAccount: (id: string) => api.delete(`/finance/accounts/${id}`).then(r => r.data),

  // Категории
  categories: () => api.get('/finance/categories').then(r => r.data),
  createCategory: (data: any) => api.post('/finance/categories', data).then(r => r.data),
  updateCategory: (id: string, data: any) => api.patch(`/finance/categories/${id}`, data).then(r => r.data),
  removeCategory: (id: string) => api.delete(`/finance/categories/${id}`).then(r => r.data),

  // Проекты/клиенты
  projects: () => api.get('/finance/projects').then(r => r.data),
  createProject: (data: any) => api.post('/finance/projects', data).then(r => r.data),
  updateProject: (id: string, data: any) => api.patch(`/finance/projects/${id}`, data).then(r => r.data),
  /** Этапы проекта разработки — доработки со своим названием и суммой (03.12.2026). */
  addProjectStage: (id: string, data: { name: string; amount: number }) => api.post(`/finance/projects/${id}/stages`, data).then(r => r.data),
  updateProjectStage: (id: string, stageId: string, data: { name?: string; amount?: number }) => api.patch(`/finance/projects/${id}/stages/${stageId}`, data).then(r => r.data),
  removeProjectStage: (id: string, stageId: string) => api.delete(`/finance/projects/${id}/stages/${stageId}`).then(r => r.data),
  /** История изменений проекта — новые сверху (02.12.2026). */
  projectHistory: (id: string) => api.get(`/finance/projects/${id}/history`).then(r => r.data),
  removeProject: (id: string) => api.delete(`/finance/projects/${id}`).then(r => r.data),
  // Отменить все оплаты проекта (планы + операции) одной транзакцией на бэке.
  cancelProjectPayments: (id: string) => api.post(`/finance/projects/${id}/cancel-payments`, {}).then(r => r.data),

  // Сотрудники
  /** Опоздания за ДЕНЬ: кто опоздал и что с ним решено. */
  lateFines: (date?: string, amount?: number) => api.get('/finance/late-fines', { params: { date, amount } }).then(r => r.data),
  applyLateFines: (body: { date?: string; amount?: number; userIds?: string[] }) =>
    api.post('/finance/late-fines', body).then(r => r.data),
  forgiveLate: (body: { date?: string; userIds?: string[] }) =>
    api.post('/finance/late-fines/forgive', body).then(r => r.data),
  cancelLateFine: (date: string, userId: string) =>
    api.delete('/finance/late-fines', { params: { date, userId } }).then(r => r.data),
  employees: () => api.get('/finance/employees').then(r => r.data),
  createEmployee: (data: any) => api.post('/finance/employees', data).then(r => r.data),
  updateEmployee: (id: string, data: any) => api.patch(`/finance/employees/${id}`, data).then(r => r.data),
  removeEmployee: (id: string) => api.delete(`/finance/employees/${id}`).then(r => r.data),
  setEmployeeBonus: (id: string, data: { ym: string; amount: number }) => api.post(`/finance/employees/${id}/bonus`, data).then(r => r.data),
  // История оклада и выплат. scope='all' — вся доступная история.
  employeePayouts: (id: string, scope?: number | 'all') =>
    api.get(`/finance/employees/${id}/payouts`, {
      params: scope === 'all' ? { scope: 'all' } : scope ? { months: scope } : undefined,
    }).then(r => r.data),
  setEmployeeAdvance: (id: string, data: { ym: string; amount: number }) => api.post(`/finance/employees/${id}/advance`, data).then(r => r.data),
  setEmployeeFine: (id: string, data: { ym: string; amount: number }) => api.post(`/finance/employees/${id}/fine`, data).then(r => r.data),
  setEmployeeVacation: (id: string, data: { ym: string; amount: number }) => api.post(`/finance/employees/${id}/vacation`, data).then(r => r.data),
  // Журнал удержаний (штраф/отпускные): запись с датой/суммой/комментарием.
  addEmployeeDeduction: (id: string, data: { kind: 'fine' | 'vacation' | 'bonus'; ym: string; amount: number; date?: string; dateFrom?: string; dateTo?: string; note?: string }) => api.post(`/finance/employees/${id}/deduction`, data).then(r => r.data),
  updateEmployeeDeduction: (id: string, entryId: string, data: { kind: 'fine' | 'vacation' | 'bonus'; ym: string; note?: string }) => api.patch(`/finance/employees/${id}/deduction/${entryId}`, data).then(r => r.data),
  removeEmployeeDeduction: (id: string, entryId: string, params: { kind: 'fine' | 'vacation' | 'bonus'; ym: string }) => api.delete(`/finance/employees/${id}/deduction/${entryId}`, { params }).then(r => r.data),
  /** Отпуск «за свой счёт»: «Удержать» (amount — своя сумма) или «Не удерживать». */
  decideVacationHint: (id: string, data: { vacationId: string; ym: string; action: 'withhold' | 'dismiss'; amount?: number }) => api.post(`/finance/employees/${id}/vacation-hint`, data).then(r => r.data),
  /** Сколько отпуск стоит по месяцам — для карточки сотрудника. */
  vacationPreview: (params: { userId: string; from: string; until: string }) => api.get('/finance/vacation-preview', { params }).then(r => r.data as { linked: boolean; workdays: number; months: Array<{ ym: string; days: number; monthWorkdays: number; amount: number | null }> }),
  salaryPeriod: (ym?: string) => api.get('/finance/salary/period', { params: ym ? { ym } : undefined }).then(r => r.data),
  // Закрытие разрешено только после реальных выплат по всем сотрудникам.
  closeSalaryMonth: (ym: string) => api.post('/finance/salary/close-month', { ym }).then(r => r.data),
  reopenSalaryMonth: (ym: string) => api.post('/finance/salary/reopen-month', { ym }).then(r => r.data),
  /** Открыть месяц одного сотрудника для правок (деньги не двигаются). */
  unlockEmployeeMonth: (id: string, ym: string) => api.post(`/finance/employees/${id}/unlock-month`, { ym }).then(r => r.data),
  // Журнал активности финансов (кто/что/когда).
  activity: (limit = 50, offset = 0) => api.get('/finance/activity', { params: { limit, offset } }).then(r => r.data),

  // Инвентарь
  assets: () => api.get('/finance/assets').then(r => r.data),
  createAsset: (data: any) => api.post('/finance/assets', data).then(r => r.data),
  updateAsset: (id: string, data: any) => api.patch(`/finance/assets/${id}`, data).then(r => r.data),
  removeAsset: (id: string) => api.delete(`/finance/assets/${id}`).then(r => r.data),
  updatePlanned: (id: string, data: { amount?: number; dueDate?: string | null; stageId?: string | null }) => api.patch(`/finance/planned-payments/${id}`, data).then(r => r.data),

  // Аренда/подписки
  subscriptions: () => api.get('/finance/subscriptions').then(r => r.data),
  createSubscription: (data: any) => api.post('/finance/subscriptions', data).then(r => r.data),
  updateSubscription: (id: string, data: any) => api.patch(`/finance/subscriptions/${id}`, data).then(r => r.data),
  removeSubscription: (id: string) => api.delete(`/finance/subscriptions/${id}`).then(r => r.data),
  // Отметка «оплачено без операции» — балансы счетов не меняются.
  markSubPaid: (id: string, data: { ym?: string; date?: string }) => api.post(`/finance/subscriptions/${id}/mark-paid`, data).then(r => r.data),
  unmarkSubPaid: (id: string, data: { ym?: string }) => api.post(`/finance/subscriptions/${id}/unmark-paid`, data).then(r => r.data),

  // Долги
  debts: () => api.get('/finance/debts').then(r => r.data),
  createDebt: (data: any) => api.post('/finance/debts', data).then(r => r.data),
  updateDebt: (id: string, data: any) => api.patch(`/finance/debts/${id}`, data).then(r => r.data),
  removeDebt: (id: string) => api.delete(`/finance/debts/${id}`).then(r => r.data),
  regenerateDebtSchedule: (id: string) => api.post(`/finance/debts/${id}/regenerate-schedule`, {}).then(r => r.data),
  /** «Отдать» по долгу — любая сумма, сегодня или задним числом (31.10.2026). */
  payDebt: (id: string, data: { amount: number; accountId: string; date?: string; comment?: string }) =>
    api.post(`/finance/debts/${id}/pay`, data).then(r => r.data),
  cancelDebtPayment: (id: string, txId: string) => api.delete(`/finance/debts/${id}/payments/${txId}`).then(r => r.data),
  // Рассрочки сотрудников: таблица по месяцам, своя сумма месяца, платежи вручную.
  installments: () => api.get('/finance/installments').then(r => r.data),
  /** Платежи по рассрочкам на месяц — для календаря «Планирование». */
  installmentsCalendar: (ym: string) => api.get('/finance/installments/calendar', { params: { ym } }).then(r => r.data),
  createInstallment: (data: any) => api.post('/finance/installments', data).then(r => r.data),
  updateInstallment: (id: string, data: any) => api.patch(`/finance/installments/${id}`, data).then(r => r.data),
  removeInstallment: (id: string) => api.delete(`/finance/installments/${id}`).then(r => r.data),
  setInstallmentMonth: (id: string, data: { ym: string; amount?: number | null }) => api.post(`/finance/installments/${id}/month`, data).then(r => r.data),
  /** Перенести дату платежа месяца («платит отдельно»); date: null — вернуть число. */
  setInstallmentDue: (id: string, data: { ym: string; date: string | null }) => api.post(`/finance/installments/${id}/due`, data).then(r => r.data),
  addInstallmentPayment: (id: string, data: { amount: number; date?: string; note?: string; accountId: string; ym?: string }) => api.post(`/finance/installments/${id}/payments`, data).then(r => r.data),
  /** «Удержано из зарплаты» за месяц: on=false — снять отметку. */
  setInstallmentMark: (id: string, data: { ym: string; on: boolean }) => api.post(`/finance/installments/${id}/mark`, data).then(r => r.data),
  removeInstallmentPayment: (id: string, paymentId: string) => api.delete(`/finance/installments/${id}/payments/${paymentId}`).then(r => r.data),

  // Планируемые оплаты (SMM части 1/2, матрицы Development/Design, график долгов)
  plannedPayments: (params?: any) => api.get('/finance/planned-payments', { params }).then(r => r.data),
  createPlanned: (data: any) => api.post('/finance/planned-payments', dropEmptyDates(data)).then(r => r.data),
  receivePlanned: (id: string, data: any) => api.post(`/finance/planned-payments/${id}/receive`, dropEmptyDates(data)).then(r => r.data),
  unreceivePlanned: (id: string) => api.post(`/finance/planned-payments/${id}/unreceive`, {}).then(r => r.data),
  removePlanned: (id: string) => api.delete(`/finance/planned-payments/${id}`).then(r => r.data),
  payNow: (data: any) => api.post('/finance/planned-payments/pay-now', dropEmptyDates(data)).then(r => r.data),
  /** Оплата SMM вперёд на несколько месяцев со скидкой (17.12.2026). */
  prepaySmm: (data: { projectId: string; startYm: string; months: number; amount: number; accountId: string; date?: string }) =>
    api.post('/finance/planned-payments/prepay', dropEmptyDates(data)).then(r => r.data),

  // Резервная копия / сброс
  exportAll: () => api.get('/finance/backup/export').then(r => r.data),
  /** Финансовый отчёт в Excel: вся история, 13 листов (06.11.2026). */
  downloadReport: (): Promise<Blob> =>
    api.get('/finance/export/report', { responseType: 'blob', timeout: 180_000 }).then(r => r.data as Blob),
  importAll: (data: any) => api.post('/finance/backup/import', data).then(r => r.data),
  resetAll: () => api.post('/finance/reset', {}).then(r => r.data),

  // Снимки данных (автобэкап кроном + ручные)
  backups: () => api.get('/finance/backups').then(r => r.data),
  createBackup: () => api.post('/finance/backups', {}).then(r => r.data),
  getBackup: (id: string) => api.get(`/finance/backups/${id}`).then(r => r.data),
  restoreBackup: (id: string) => api.post(`/finance/backups/${id}/restore`, {}).then(r => r.data),
}

// ─── Risk Analytics (Wave 5) ─────────────────────────────
export const riskApi = {
  planFact: (projectId: string) => api.get(`/risk-analytics/plan-fact/${projectId}`).then(r => r.data),
  workloadEmployees: (employeeId?: string) =>
    api.get('/risk-analytics/workload/employees', { params: { employeeId } }).then(r => r.data),
  workloadPm: (pmId?: string) =>
    api.get('/risk-analytics/workload/pm', { params: { pmId } }).then(r => r.data),
  projectRisks: () => api.get('/risk-analytics/risks/projects').then(r => r.data),
  projectRiskDetail: (id: string) => api.get(`/risk-analytics/risks/projects/${id}`).then(r => r.data),
  employeeRisks: () => api.get('/risk-analytics/risks/employees').then(r => r.data),
  employeeRiskDetail: (id: string) => api.get(`/risk-analytics/risks/employees/${id}`).then(r => r.data),
}

/** Справочники организатора съёмок: клиенты / модели / места (полный CRUD).
 *  kind: 'clients' | 'models' | 'places'. Доступ — грант organizer.directory. */
export const organizerApi = {
  list: (kind: string, search?: string) =>
    api.get(`/organizer-directory/${kind}`, { params: { search } }).then(r => r.data),
  create: (kind: string, data: any) =>
    api.post(`/organizer-directory/${kind}`, data).then(r => r.data),
  update: (kind: string, id: string, data: any) =>
    api.patch(`/organizer-directory/${kind}/${id}`, data).then(r => r.data),
  remove: (kind: string, id: string) =>
    api.delete(`/organizer-directory/${kind}/${id}`).then(r => r.data),
  // Фото модели — multipart/form-data. Возвращает { filename }, которое
  // затем сохраняется в поле photo при создании/обновлении записи.
  uploadPhoto: (file: File) => {
    const fd = new FormData()
    fd.append('photo', file)
    return api.post('/organizer-directory/models/photo', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data as { filename: string })
  },
}

/** Личные заметки («Заметки» сторисмейкера). Бэк всегда скоупит по
 *  владельцу из JWT — API возвращает и меняет только СВОИ заметки. */
export const notesApi = {
  list: () => api.get('/my-notes').then(r => r.data),
  create: (data: { text: string; date?: string | null }) =>
    api.post('/my-notes', data).then(r => r.data),
  update: (id: string, data: { text?: string; date?: string | null; done?: boolean }) =>
    api.patch(`/my-notes/${id}`, data).then(r => r.data),
  remove: (id: string) => api.delete(`/my-notes/${id}`).then(r => r.data),
}

// ─── Dev Tracker (канбан «Доска разработки») ─────────────────────────
/** Канбан-доска задач команды разработки (Jira/Notion-стиль).
 *  Типы DevTask/DevTaskComment живут в @/pages/dev-board/devBoardTypes. */

/** Точка CFD-потока: GET /dev-tracker/kpi/flow?days=30. */
export interface DevTrackerFlowPoint {
  day: string
  backlog: number
  todo: number
  in_progress: number
  testing: number
  done: number
}

/** Компактное превью задачи для unfurl в Markdown: GET /dev-tracker/preview/:id. */
export interface DevTrackerPreview {
  id: string
  title: string
  status: string
  priority: string
  assignee: { id: string; name: string } | null
  deadline: string | null
  project: { id: string; name: string } | null
  subtasksDone: number
  subtasksCount: number
}

/** Отчёт для руководства: GET /dev-tracker/reports.
 *  Бэк-агент делает endpoint параллельно — поля сверх контракта трактуем
 *  как опциональные, страница обязана graceful degrade (пусто → EmptyState,
 *  404 → тост, ничего не падает). */
export interface DevTrackerReportStats {
  created: number
  done: number
  doneOnTime: number
  overdue: number
  blocked: number
  open: number
  /** Может отсутствовать, пока бэк не считает SLA — карточку тогда прячем. */
  slaBreached?: number | null
}

export interface DevTrackerReportBlocker {
  id: string
  title: string
  reason?: string | null
  assignee?: string | { id?: string; name?: string | null } | null
  status?: string | null
}

export interface DevTrackerReportMember {
  assigneeId?: string
  name?: string | null
  total?: number
  done?: number
  doneOnTime?: number
  overdue?: number
}

export interface DevTrackerReportVelocityPoint {
  week?: string
  points?: number
  count?: number
}

export interface DevTrackerReport {
  title: string
  period?: string | null
  stats?: DevTrackerReportStats | null
  blockers?: DevTrackerReportBlocker[] | null
  members?: DevTrackerReportMember[] | null
  velocity?: DevTrackerReportVelocityPoint[] | null
  markdown?: string | null
}

/** Параметры GET /dev-tracker/reports: type=week&days=7(+projectId?) |
 *  type=sprint&sprintId= | type=project&projectId=. */
export interface DevTrackerReportQuery {
  type: 'week' | 'sprint' | 'project'
  days?: number
  sprintId?: string
  projectId?: string
}

export const devTrackerApi = {
  /** Список задач доски. projectId — фильтр по проекту «Разработка»
   *  (используется вкладкой «Задачи» на странице проекта).
   *  tags — фильтр по тегам (ANY-совпадение), отправляется как `tags=a,b`.
   *  opts.blocked — только заблокированные (`?blocked=true`).
   *  opts.sprint — фильтр по спринту (`?sprint=`).
   *  Совместимость: `list(projectId)` и `list(undefined, tags)` работают как раньше. */
  list: (
    projectId?: string,
    tags?: string[],
    opts?: { blocked?: boolean; sprint?: string } | boolean,
    sprintParam?: string,
  ) => {
    const params: Record<string, string> = {}
    if (projectId) params.projectId = projectId
    if (tags?.length) params.tags = tags.join(',')
    let blocked: boolean | undefined
    let sprint: string | undefined
    if (typeof opts === 'boolean') {
      blocked = opts
    } else if (opts && typeof opts === 'object') {
      blocked = opts.blocked
      sprint = opts.sprint
    }
    if (typeof sprintParam === 'string' && sprintParam) sprint = sprintParam
    // blocked отправляем только как ?blocked=true — иначе бэк без поддержки
    // флага мог бы отфильтровать всё в пусто.
    if (blocked) params.blocked = 'true'
    if (sprint) params.sprint = sprint
    return api.get('/dev-tracker', { params: Object.keys(params).length ? params : undefined }).then(r => r.data)
  },
  kpi: () => api.get('/dev-tracker/kpi').then(r => r.data),
  /** CFD-поток по 6 статусам за N дней. Бэка может ещё не быть — вызывающий
   *  код обязан graceful degrade (retry:false, пустой массив → EmptyState). */
  getFlow: (days = 30): Promise<DevTrackerFlowPoint[]> =>
    api.get('/dev-tracker/kpi/flow', { params: { days } }).then(r => r.data),
  /** Компактное превью задачи для unfurl ссылок /dev-board/task/:id в Markdown. */
  getPreview: (id: string): Promise<DevTrackerPreview> =>
    api.get(`/dev-tracker/preview/${id}`).then(r => r.data),
  /** Отчёт для руководства: GET /dev-tracker/reports?type=week&days=7 |
   *  type=sprint&sprintId= | type=project&projectId=. Бэк может быть ещё не
   *  готов — вызывающий код обязан graceful degrade (тост, ничего не падает). */
  getReports: (params: DevTrackerReportQuery, signal?: AbortSignal): Promise<DevTrackerReport> =>
    api.get('/dev-tracker/reports', { params, signal }).then(r => r.data),
  /** Вебхуки доски (UI — WebhooksModal в DevBoardPage). События — строго
   *  из DEV_WEBHOOK_EVENTS (task.created/moved/done/commented), иначе 400. */
  getWebhooks: (): Promise<any[]> => api.get('/dev-tracker/webhooks').then(r => r.data),
  createWebhook: (data: any): Promise<any> => api.post('/dev-tracker/webhooks', data).then(r => r.data),
  deleteWebhook: (id: string): Promise<any> => api.delete(`/dev-tracker/webhooks/${id}`).then(r => r.data),
  testWebhook: (id: string): Promise<any> => api.post(`/dev-tracker/webhooks/${id}/test`, {}).then(r => r.data),
  getDeliveries: (id: string, params?: any): Promise<any[]> =>
    api.get(`/dev-tracker/webhooks/${id}/deliveries`, { params }).then(r => r.data),
  /** Спринты доски (UI — в DevBoardPage, здесь только API). */
  getSprints: (params?: any): Promise<any[]> =>
    api.get('/dev-tracker/sprints', { params }).then(r => r.data),
  /** Исполнители для селектов доски: скоупнутый список активных dev-ролей.
   *  GET /users требует employees.view (у PM — 403), поэтому доска ходит
   *  сюда первым, usersApi.list — fallback. */
  assignees: (): Promise<{ id: string; name: string; role?: string; avatar?: string | null; avatarUrl?: string | null }[]> =>
    api.get('/dev-tracker/assignees').then(r => r.data),
  completeSprint: (id: string, moveTo?: string | null): Promise<any> =>
    api.post(`/dev-tracker/sprints/${id}/complete`, moveTo !== undefined ? { moveTo } : {}).then(r => r.data),
  /** Разбор просрочки (bulk-переносы/переназначения). Body — по контракту бэка. */
  triageOverdue: (body: any): Promise<any> =>
    api.post('/dev-tracker/triage-overdue', body ?? {}).then(r => r.data),
  get: (id: string) => api.get(`/dev-tracker/${id}`).then(r => r.data),
  create: (data: {
    title: string
    description?: string
    status?: string
    priority?: string
    taskType?: string
    assigneeId?: string | null
    storyPoints?: number | null
    tags?: string[]
    deadline?: string | null
    /** Дата начала (timeline-вид), 'YYYY-MM-DD'. */
    startDate?: string | null
    parentTaskId?: string | null
    /** Привязка к проекту раздела «Разработка» (/dev/projects/:id). */
    projectId?: string | null
    /** Спринт доски (GET /dev-tracker/sprints). */
    sprintId?: string | null
    position?: number
    isBlocked?: boolean
    blockedReason?: string | null
    attachments?: string[] | null
  }) => api.post('/dev-tracker', data).then(r => r.data),
  update: (id: string, data: Partial<{
    title: string
    description: string | null
    status: string
    priority: string
    taskType: string
    assigneeId: string | null
    storyPoints: number | null
    tags: string[]
    deadline: string | null
    startDate: string | null
    parentTaskId: string | null
    projectId: string | null
    sprintId: string | null
    position: number
    attachments: string[] | null
    /** Блокер задачи (manage): флаг + причина. */
    isBlocked: boolean
    blockedReason: string | null
  }>) => api.patch(`/dev-tracker/${id}`, data).then(r => r.data),
  /** Блокер: исполнитель — в своей задаче, руководитель и ПМ — в любой. */
  setBlocked: (id: string, data: { isBlocked?: boolean; blockedReason?: string | null }) =>
    api.patch(`/dev-tracker/${id}/blocked`, data).then(r => r.data),
  move: (id: string, data: { status: string; position: number }) =>
    api.patch(`/dev-tracker/${id}/move`, data).then(r => r.data),
  // Массовые операции табличного вида (статус/приоритет/исполнитель/дедлайн/блокер/удаление).
  // assignee: value = UUID или '' (снять); deadline: value = 'YYYY-MM-DD' или '' (очистить).
  // blocked: value = 'true' / 'false' (+ blockedReason отдельным PATCH при нужде).
  bulk: (ids: string[], action: 'status' | 'priority' | 'delete' | 'assignee' | 'deadline' | 'blocked', value: string) =>
    api.post('/dev-tracker/bulk', { ids, action, value }).then(r => r.data),
  addComment: (id: string, text: string) =>
    api.post(`/dev-tracker/${id}/comments`, { text }).then(r => r.data),
  remove: (id: string) => api.delete(`/dev-tracker/${id}`).then(r => r.data),
  /** Клонирование задачи (деталка: кнопка «Клонировать»).
   *  withSubtasks — тянуть подзадачи в копию. */
  clone: (id: string, withSubtasks?: boolean) =>
    api.post(`/dev-tracker/${id}/clone`, withSubtasks !== undefined ? { withSubtasks } : {}).then(r => r.data),
}

