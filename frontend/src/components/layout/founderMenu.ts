// Меню основателя (решение владельца 02.01.2027, макет «Сейчас → Станет»):
// «Панель, Директ, Финансы, потом Сотрудники, потом СММ и Разработка; Компас,
// Кабинет CEO и Схемы бизнеса — в одно направление; клиентов — к продажам».
// Один список для бокового меню (Sidebar) и шторки «Ещё» на телефоне (BottomNav).
//
// Из меню основателя ушли (маршруты живы, ссылки из уведомлений работают):
// «Проверка сторис» (кнопка на странице «Сторисы»), «Заявки о CRM»
// (плавающая кнопка заявок), «Архив» (вкладки «Архив» на проектах СММ и
// разработки), «Файлы» (файлы — в задачах и проектах), «Уведомления»
// (колокольчик), «Оргструктура» (кнопка на «Все сотрудники»), «Тест новый»,
// «План продаж» и «SMM-тарифы» (вкладка «Настройки» в «Продажах»),
// «Транспорт», «Инвентарь», «Активность» финансов (шапка «Настроек финансов»;
// заявки на транспорт — строкой на «Обзоре», когда они есть), «Отчёты»
// разработки (кнопка на «KPI»). «Игра» — одной ссылкой в «Ещё»: у неё своё меню.
import {
  LayoutGrid, TrendingUp, TrendingDown, LineChart, ArrowLeftRight, SlidersHorizontal,
  Users, CalendarRange, Activity, BarChart3, ShieldCheck, Shield,
  ClipboardCheck, FolderKanban, Image as ImageIcon, Clapperboard, KanbanSquare,
  Compass, Gauge, Workflow, Contact, Building2, Wallet, Megaphone, Code2,
} from 'lucide-react'
import { canAccessRoute, canSeeCeo } from '@/lib/permissions'

export interface FounderLink {
  to: string
  label: string
  icon: any
  /** Подсвечивать только на самом адресе (без вложенных). */
  exact?: boolean
  /** Подсвечивать и на этих страницах (карточка сотрудника → «Все сотрудники»). */
  activeOn?: (pathname: string) => boolean
}

export interface FounderSection {
  label: string
  icon: any
  /** Раздел подсвечен и раскрыт на этих адресах и вложенных в них. */
  paths: string[]
  links: FounderLink[]
}

/** Адрес внутри base: сам base или вложенная страница. */
export const pathIn = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + '/')

/** Разделы на виду — ровно в этом порядке. */
export const FOUNDER_MAIN = ['/', '/direct', '/finance', '/employees', '/smm', '/dev', '/compass', '/sales']
/** Под кнопкой «Ещё». «Заметки» — только если у основателя стоит флаг
 *  «сторисмейкер» (иначе пункта нет вовсе), чтобы страница не потерялась. */
export const FOUNDER_MORE = ['/game', '/ai', '/my-notes']

const EMPLOYEE_SUBPAGES = ['/employees/week', '/employees/activity', '/employees/kpi', '/employees/sales-plan']

/** Разделы с подпунктами. Ключ — пункт меню (его адрес из navItems). */
export const FOUNDER_SECTIONS: Record<string, FounderSection> = {
  '/finance': {
    label: 'Финансы', icon: Wallet, paths: ['/finance'],
    links: [
      { to: '/finance', label: 'Обзор', icon: LayoutGrid, exact: true },
      { to: '/finance/income', label: 'Доход', icon: TrendingUp },
      { to: '/finance/expense', label: 'Расход', icon: TrendingDown, activeOn: p => pathIn(p, '/finance/salary') },
      { to: '/finance/planning', label: 'Планирование', icon: LineChart },
      { to: '/finance/transactions', label: 'Транзакции', icon: ArrowLeftRight },
      // Транспорт, инвентарь и активность открываются из шапки настроек.
      { to: '/finance/settings', label: 'Настройки', icon: SlidersHorizontal,
        activeOn: p => ['/finance/transport', '/finance/inventory', '/finance/activity'].some(b => pathIn(p, b)) },
    ],
  },
  '/employees': {
    label: 'Сотрудники', icon: Users, paths: ['/employees', '/employee-access', '/security-log'],
    links: [
      { to: '/employees', label: 'Все сотрудники', icon: Users, exact: true,
        activeOn: p => p.startsWith('/employees/') && !EMPLOYEE_SUBPAGES.some(b => pathIn(p, b)) },
      { to: '/employees/week', label: 'Задачи недели', icon: CalendarRange },
      { to: '/employees/activity', label: 'Активность и смены', icon: Activity },
      { to: '/employees/kpi', label: 'KPI', icon: BarChart3 },
      { to: '/employee-access', label: 'Доступы', icon: ShieldCheck },
      { to: '/security-log', label: 'Журнал безопасности', icon: Shield },
    ],
  },
  '/smm': {
    label: 'СММ', icon: Megaphone, paths: ['/smm', '/casting', '/stories-check'],
    links: [
      { to: '/smm/control', label: 'Контроль', icon: ClipboardCheck },
      { to: '/smm/projects', label: 'Проекты', icon: FolderKanban },
      { to: '/smm/stories', label: 'Сторисы', icon: ImageIcon, activeOn: p => pathIn(p, '/stories-check') },
      { to: '/casting', label: 'Кастинг', icon: Clapperboard },
      { to: '/smm', label: 'Умный календарь', icon: CalendarRange, exact: true },
    ],
  },
  '/dev': {
    label: 'Разработка', icon: Code2, paths: ['/dev', '/dev-board'],
    links: [
      { to: '/dev/projects', label: 'Проекты', icon: FolderKanban },
      { to: '/dev-board', label: 'Доска', icon: KanbanSquare, exact: true, activeOn: p => pathIn(p, '/dev-board/task') },
      // Отчёты — кнопкой на странице KPI.
      { to: '/dev-board/kpi', label: 'KPI и отчёты', icon: BarChart3, activeOn: p => pathIn(p, '/dev-board/reports') },
    ],
  },
  '/compass': {
    label: 'Управление', icon: Gauge, paths: ['/compass', '/ceo', '/schemes'],
    links: [
      { to: '/compass', label: 'Компас', icon: Compass },
      { to: '/ceo', label: 'Кабинет CEO', icon: Gauge },
      { to: '/schemes', label: 'Схемы бизнеса', icon: Workflow },
    ],
  },
  '/sales': {
    label: 'Продажи', icon: TrendingUp, paths: ['/sales', '/clients'],
    links: [
      { to: '/sales', label: 'Аналитика и заявки', icon: BarChart3 },
      { to: '/clients', label: 'Клиенты WeBrand', icon: Contact, exact: true,
        activeOn: p => p.startsWith('/clients/') && !pathIn(p, '/clients/samad') },
      { to: '/clients/samad', label: 'Клиенты Samad', icon: Building2 },
    ],
  },
}

type MenuUser = {
  role?: string | null; secondaryRole?: string | null
  extraPermissions?: string[] | null; deniedPermissions?: string[] | null
  isStoryMaker?: boolean | null; isActive?: boolean | null; isBlocked?: boolean | null; impersonator?: unknown
} | null | undefined

/** Виден ли подпункт: те же правила, что у самих страниц. Кабинет CEO и
 *  схемы — как их страницы (canSeeCeo), остальное — гард маршрутов, с
 *  персональными запретами (запрет базы Samad убирает «Клиенты Samad»). */
export function founderLinkVisible(user: MenuUser, to: string): boolean {
  if (!user?.role) return false
  if (to === '/ceo' || to === '/schemes') return canSeeCeo(user)
  return canAccessRoute(user.role as any, to, user.secondaryRole as any, user.extraPermissions, user.deniedPermissions, user.isStoryMaker)
}

/** Раздел основателя подсвечен: страница внутри одного из его адресов. */
export function founderSectionActive(key: string, pathname: string): boolean {
  return FOUNDER_SECTIONS[key]?.paths.some(b => pathIn(pathname, b)) ?? false
}
