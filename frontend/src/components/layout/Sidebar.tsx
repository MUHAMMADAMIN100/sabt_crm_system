import { NavLink, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useAuthStore } from '@/store/auth.store'
import { useTranslation } from '@/i18n'
import { hasPermissionAny, getUserPositionLabel, canSeeProjectStories, canManageAccess, canSeeSmmSection, userCan, isDevDirector, hasAnyRole, type Permission } from '@/lib/permissions'
import { Avatar } from '@/components/ui'
import {
  LayoutDashboard, FolderKanban, CheckSquare, Users, Calendar,
  FileText, BarChart3, Archive, X, Sparkles, Contact, Tag, ShieldAlert, UserPlus,
  Shield, ShieldCheck, LogOut, RotateCcw, Trello, Image as ImageIcon,
  Wallet, ChevronDown, ChevronLeft, ChevronRight, LayoutGrid, TrendingUp, TrendingDown, ArrowLeftRight, SlidersHorizontal, MoreHorizontal, CalendarRange,
  Package, PersonStanding, MapPin, ClipboardList, StickyNote, ClipboardCheck, LineChart, Megaphone,
  Activity, KanbanSquare, Car, Network, Target, Building2,
} from 'lucide-react'
import clsx from 'clsx'
import { useNavItems, isSalesMenuUser, useNotifUnread } from './navItems'
import { NotifBell } from './SalesTopBar'
import { GAME_SUBNAV, gameLinkActive, gameLinkVisible, useGameBiz } from '@/lib/game/gameNav'
import { FOUNDER_MAIN, FOUNDER_MORE, FOUNDER_SECTIONS, founderLinkVisible, founderSectionActive, pathIn } from './founderMenu'
import ShiftButton from './ShiftButton'

/** Подпункты раздела «Финансы» (Fin System · WebRand). */
const FINANCE_SUBNAV = [
  { to: '/finance', label: 'Обзор', icon: LayoutGrid, exact: true },
  { to: '/finance/income', label: 'Доход', icon: TrendingUp },
  { to: '/finance/expense', label: 'Расход', icon: TrendingDown },
  { to: '/finance/planning', label: 'Планирование', icon: LineChart },
  { to: '/finance/transactions', label: 'Транзакции', icon: ArrowLeftRight },
  { to: '/finance/transport', label: 'Транспорт', icon: Car },
  { to: '/finance/inventory', label: 'Инвентарь', icon: Package },
  { to: '/finance/activity', label: 'Активность', icon: RotateCcw },
  { to: '/finance/settings', label: 'Настройки', icon: SlidersHorizontal },
]

/** Подпункт раскрывающегося раздела («СММ», «Разработка»).
 *  perm — опциональный грант: без него подпункт виден всем, у кого виден
 *  сам раздел (как раньше); с ним — только через userCan(user, perm). */
interface SubNavItem {
  to: string
  label: string
  icon: any
  exact?: boolean
  perm?: 'dev-tracker.view' | 'dev-tracker.manage' | 'clients.view' | 'samad.clients'
  /** Только для этих ролей (основная или вторая роль, 15.11.2026). */
  roles?: string[]
  /** Своё правило видимости (подменю «Игры»: экраны основателя, «Мой город» или «Бизнесы»
   *  сотрудника — если он в команде бизнеса, ctx.gameBiz). */
  show?: (user: ReturnType<typeof useAuthStore.getState>['user'], ctx: { gameBiz: boolean }) => boolean
  /** Активен и на этих путях (город бизнеса /game/town/:id → «Бизнесы»). */
  activeOn?: (pathname: string) => boolean
}

/** Подпункты раздела «СММ». */
const SMM_SUBNAV: SubNavItem[] = [
  { to: '/smm', label: 'Умный календарь', icon: CalendarRange, exact: true },
  { to: '/smm/stories', label: 'Сторисы', icon: ImageIcon },
  { to: '/smm/projects', label: 'Проекты', icon: FolderKanban },
  { to: '/smm/control', label: 'Контроль', icon: ClipboardCheck },
]

/** Подпункты раздела «Разработка»: доска/KPI — по view, проекты — всем из
 *  раздела, отчёты — по manage. Трекерные маршруты (/dev-board*) живут под
 *  ним же, отдельного top-level пункта «Доска разработки» больше нет.
 *  «Умного календаря» у раздела нет (вариант Б, 14.10.2026): это был
 *  контент-план СММ; календарь разработки — вид «Календарь» на доске. */
const DEV_SUBNAV: SubNavItem[] = [
  { to: '/dev-board', label: 'Доска', icon: KanbanSquare, exact: true, perm: 'dev-tracker.view' },
  { to: '/dev/projects', label: 'Проекты', icon: FolderKanban },
  { to: '/dev-board/kpi', label: 'KPI', icon: BarChart3, perm: 'dev-tracker.view' },
  { to: '/dev-board/reports', label: 'Отчёты', icon: FileText, perm: 'dev-tracker.manage' },
]

/** Подпункты раздела «Сотрудники» (решение владельца 19.10.2026): виды,
 *  которые раньше переключались значками на одной странице, план продаж и
 *  KPI — отдельными страницами, как у «СММ» и «Финансов». */
const EMPLOYEES_SUBNAV: SubNavItem[] = [
  { to: '/employees', label: 'Все сотрудники', icon: Users, exact: true },
  { to: '/employees/org', label: 'Оргструктура', icon: Network },
  { to: '/employees/week', label: 'Задачи недели', icon: CalendarRange, roles: ['founder', 'admin'] },
  { to: '/employees/activity', label: 'Активность и смены', icon: Activity, roles: ['founder', 'admin'] },
  { to: '/employees/sales-plan', label: 'План продаж', icon: Target, roles: ['founder'] },
  { to: '/employees/kpi', label: 'KPI', icon: BarChart3, roles: ['founder', 'admin'] },
]

/** Подпункты «Базы клиентов» (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §3):
 *  каждая база — по своему праву. Раскрывается, только когда видны обе
 *  (SECTION_NEEDS_TWO); с одной базой пункт обычный — его даёт navItems. */
const CLIENTS_SUBNAV: SubNavItem[] = [
  { to: '/clients', label: 'База WeBrand', icon: Contact, exact: true, perm: 'clients.view' },
  { to: '/clients/samad', label: 'База Samad', icon: Building2, perm: 'samad.clients' },
]

/** Подпункты «Игры» (04.12.2026): список и видимость — общие с шторкой «Ещё»
 *  на телефоне и вкладками на страницах игры (lib/game/gameNav). */
const GAME_SECTION: SubNavItem[] = GAME_SUBNAV.map(l => ({
  to: l.to, label: l.label, icon: l.icon, exact: true, show: (user, ctx) => gameLinkVisible(l, user, { biz: ctx.gameBiz }),
  activeOn: l.activePrefix ? (p: string) => gameLinkActive(l, p) : undefined,
}))

/** Раскрывающиеся разделы с подпунктами: путь пункта меню → его подменю.
 *  «СММ», «Разработка», «Сотрудники» и «Игра» рендерятся одним и тем же блоком. */
const SECTION_SUBNAV: Record<string, SubNavItem[]> = {
  '/smm': SMM_SUBNAV,
  '/dev': DEV_SUBNAV,
  '/employees': EMPLOYEES_SUBNAV,
  '/game': GAME_SECTION,
  '/clients': CLIENTS_SUBNAV,
}

/** Подменю основателя (02.01.2027, founderMenu.ts): свои «Финансы», «Сотрудники»,
 *  «СММ», «Разработка», «Управление» и «Продажи». Подпункт виден по правилам
 *  своей страницы (founderLinkVisible). «Игра» у основателя — одна ссылка в «Ещё»:
 *  у игры своё меню внутри (GameShell). */
const FOUNDER_SUBNAV: Record<string, SubNavItem[]> = Object.fromEntries(
  Object.entries(FOUNDER_SECTIONS).map(([key, sec]) => [key, sec.links.map(l => ({
    to: l.to, label: l.label, icon: l.icon, exact: l.exact, activeOn: l.activeOn,
    show: (user: ReturnType<typeof useAuthStore.getState>['user']) => founderLinkVisible(user, l.to),
  }))]),
)

/** Разделы, которые раскрываются, только если видно больше одного подпункта;
 *  иначе — обычная ссылка, как раньше (у кого одна база клиентов). */
const SECTION_NEEDS_TWO = new Set<string>(['/clients'])

interface SidebarProps { open: boolean; onClose: () => void; onToggle: () => void }

/** Тёмный сайдбар в корпоративном стиле (по референсу GRANT CHINA). Фон —
 *  из темы, белый текст, активный пункт и раскрытый раздел — сплошная
 *  заливка primary из темы (15.11.2026: раньше у разделов был зашитый
 *  индиго #696bdc, не менявшийся с темой), без декоративных точек.
 *  Пользовательский блок внизу — компактный, с быстрыми действиями. */
export default function Sidebar({ open: pinnedOpen, onClose, onToggle }: SidebarProps) {
  const user = useAuthStore(s => s.user)
  const logout = useAuthStore(s => s.logout)
  const { t } = useTranslation()
  const location = useLocation()
  // Наведение временно разворачивает свёрнутый сайдбар (накрывает контент, не сдвигая его),
  // уход мышью — сворачивает обратно. Если закреплён открытым (pinnedOpen) — всегда развёрнут.
  const [hovered, setHovered] = useState(false)
  const open = pinnedOpen || hovered
  // Меню основателя — своё (02.01.2027): разделы и подменю из founderMenu.ts.
  // В отпуске у всех один «Профиль» (navItems) — и у основателя тоже.
  const isFounder = user?.role === 'founder' && !user?.vacation
  const sections = isFounder ? FOUNDER_SUBNAV : SECTION_SUBNAV
  const financeActive = location.pathname === '/finance' || location.pathname.startsWith('/finance/')
  const [financeOpen, setFinanceOpen] = useState(financeActive)
  // Раскрытость разделов с подменю («СММ», «Разработка») — по одному флагу
  // на раздел; изначально раскрыт тот, внутри которого находится страница.
  // Раздел считается активным внутри своего base; «Разработка» (/dev)
  // покрывает и трекерные маршруты /dev-board* (иначе на доске/KPI/отчётах
  // раздел не подсвечен и не раскрыт). openSections-инит подхватит сам.
  const sectionActive = (base: string) => {
    if (isFounder && FOUNDER_SECTIONS[base]) return founderSectionActive(base, location.pathname)
    if (location.pathname === base || location.pathname.startsWith(base + '/')) return true
    if (base === '/dev' && (location.pathname === '/dev-board' || location.pathname.startsWith('/dev-board/'))) return true
    return false
  }
  // «Бизнесы» в подменю «Игры» у сотрудника из команды бизнеса (v3, 05.12.2026)
  const gameBiz = useGameBiz(user, sectionActive('/game'))
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.keys(sections).map(base => [base, sectionActive(base)])))
  const toggleSection = (base: string) => setOpenSections(prev => ({ ...prev, [base]: !prev[base] }))
  // Пришли внутрь раздела не через меню (ссылка со страницы) — раздел раскрывается сам
  // (04.12.2026: «Игра» — на любом /game/*), свёрнутый вручную остальной список не трогаем.
  useEffect(() => {
    Object.keys(sections).forEach(base => {
      if (sectionActive(base)) setOpenSections(prev => (prev[base] ? prev : { ...prev, [base]: true }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])
  // «Ещё» — свёрнутая нижняя группа навбара (только у основателя). Страница
  // из «Ещё» (Игра, ИИ-помощник) — группа раскрыта, иначе пункт не виден.
  const moreActive = isFounder && FOUNDER_MORE.some(b => pathIn(location.pathname, b))
  const [moreOpen, setMoreOpen] = useState(moreActive)
  useEffect(() => { if (moreActive) setMoreOpen(true) }, [moreActive])

  const handleNavClick = () => {
    if (window.innerWidth < 993) onClose()
  }

  const role = user?.role
  const secondaryRole = user?.secondaryRole

  // Пункты и правила видимости — из общего модуля (их же берёт нижняя панель).
  const filtered = useNavItems()
  // Короткое меню менеджера продаж (решение владельца 25.12.2026): четыре
  // раздела, «Клиенты» без подменю баз (переключатель WeBrand | Samad — на
  // самой странице), уведомления — колокольчик в строке профиля.
  const salesMenu = isSalesMenuUser(user)
  const notifUnread = useNotifUnread()

  // Навбар основателя (решение владельца 02.01.2027): восемь разделов на виду —
  // Панель, Директ, Финансы, Сотрудники, СММ, Разработка, Управление, Продажи;
  // под «Ещё» — Игра и ИИ-помощник. Прочие роли видят полный список без изменений.
  const coreItems = isFounder ? filtered.filter(i => FOUNDER_MAIN.includes(i.to)) : filtered
  const moreItems = isFounder ? filtered.filter(i => FOUNDER_MORE.includes(i.to)) : []
  // Список для рендера: у основателя вставляем маркер «Ещё» и (если раскрыто)
  // остальные пункты; у прочих ролей — просто отфильтрованный список.
  const renderList: any[] = !isFounder
    ? filtered
    : [
        ...coreItems,
        ...(moreItems.length > 0 ? [{ to: '__more__' }] : []),
        ...(moreOpen ? moreItems : []),
      ]

  return (
    <aside
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={clsx(
        'fixed left-0 top-0 z-40 flex flex-col h-full',
        'transition-[width] duration-200 ease-out',
        // Фон сайдбара — отдельная переменная из роли «Фон» (НЕ «Текст»):
        // всегда тёмная панель, смена цвета текста её не трогает.
        'bg-[rgb(var(--sidebar-bg))] text-surface-200',
        'border-r border-black/40',
        'overflow-hidden',
        open ? 'w-[260px]' : 'w-0 lg:w-[72px]',
        // На телефоне закрытое меню шириной 0, но его кнопки оставались
        // доступны с клавиатуры и экранному диктору — прячем целиком.
        !open && 'max-lg:invisible',
      )}
    >
      {/* Логотип. Открытое состояние — wordmark, свёрнутое — крупная S */}
      <div className="flex items-center justify-between h-[68px] px-4 shrink-0 overflow-hidden border-b border-white/5">
        <div className="flex items-center min-w-0 flex-1">
          {open ? (
            <div className="flex items-baseline gap-0.5 select-none">
              <span className="text-2xl font-extrabold tracking-tight text-[rgb(var(--sidebar-fg))]" style={{ fontFamily: "'Arial Black', Arial, sans-serif" }}>
                sabt
              </span>
              <span className="text-2xl font-extrabold tracking-tight text-[rgb(var(--sidebar-fg-dim))]" style={{ fontFamily: "'Arial Black', Arial, sans-serif" }}>
                .
              </span>
            </div>
          ) : (
            <div className="hidden lg:flex w-full justify-center">
              <span className="text-3xl font-black leading-none select-none text-[rgb(var(--sidebar-fg))]" style={{ fontFamily: "'Arial Black', Arial, sans-serif" }}>
                S
              </span>
            </div>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label="Закрыть меню" className="lg:hidden p-2 rounded-lg hover:bg-surface-50/10 transition-colors shrink-0">
          <X size={18} className="text-white/70" />
        </button>
      </div>

      {/* Навигация */}
      <nav className="flex-1 p-3 overflow-y-auto overflow-x-hidden">
        <ul className="space-y-1">
          {renderList.map(item => {
            // «Ещё» — кнопка-переключатель нижней группы (только у основателя).
            if (item.to === '__more__') {
              return (
                <li key="__more__">
                  <button
                    type="button"
                    onClick={() => setMoreOpen(v => !v)}
                    className={clsx(
                      'group relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                      'text-[rgb(var(--sidebar-fg-dim))] hover:bg-surface-50/5 hover:text-[rgb(var(--sidebar-fg))]',
                      !open && 'lg:justify-center lg:px-2 lg:gap-0',
                    )}
                    title={!open ? (moreOpen ? 'Свернуть' : 'Ещё') : undefined}
                  >
                    <MoreHorizontal size={18} className="shrink-0" />
                    <span className={clsx(
                      'truncate transition-all duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] overflow-hidden whitespace-nowrap',
                      open ? 'max-w-[200px] opacity-100' : 'max-w-0 opacity-0',
                    )}>
                      {moreOpen ? 'Свернуть' : 'Ещё'}
                    </span>
                    {open && (
                      <ChevronDown size={15} className={clsx('ml-auto shrink-0 transition-transform', moreOpen && 'rotate-180')} />
                    )}
                  </button>
                </li>
              )
            }
            // «Финансы» — раскрывающийся раздел с подпунктами (Fin System).
            // У основателя — общим блоком ниже, со своими шестью подпунктами.
            if (item.to === '/finance' && !isFounder) {
              return (
                <li key={item.to}>
                  <button
                    type="button"
                    onClick={() => (open ? setFinanceOpen(v => !v) : handleNavClick())}
                    className={clsx(
                      'group relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                      financeActive
                        ? 'bg-primary-600 text-white shadow-sm'
                        : 'text-[rgb(var(--sidebar-fg-dim))] hover:bg-surface-50/5 hover:text-[rgb(var(--sidebar-fg))]',
                      !open && 'lg:justify-center lg:px-2 lg:gap-0',
                    )}
                    title={!open ? item.label : undefined}
                  >
                    <item.icon size={18} className="shrink-0" />
                    <span className={clsx(
                      'truncate transition-all duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] overflow-hidden whitespace-nowrap',
                      open ? 'max-w-[200px] opacity-100' : 'max-w-0 opacity-0',
                    )}>
                      {item.label}
                    </span>
                    {open && (
                      <ChevronDown size={15} className={clsx('ml-auto shrink-0 transition-transform', financeOpen && 'rotate-180')} />
                    )}
                  </button>
                  {open && financeOpen && (
                    <ul className="mt-1 ml-3 pl-3 border-l border-white/10 space-y-0.5">
                      {FINANCE_SUBNAV.map(sub => (
                        <li key={sub.to}>
                          <NavLink
                            to={sub.to}
                            end={sub.exact}
                            onClick={handleNavClick}
                            className={({ isActive }) =>
                              clsx(
                                'group/finance flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-[13px] font-medium transition-colors',
                                isActive
                                  ? 'bg-primary-500/90 text-white'
                                  : 'text-[rgb(var(--sidebar-fg-dim))] hover:bg-surface-50/5 hover:text-[rgb(var(--sidebar-fg))]',
                              )
                            }
                          >
                            {({ isActive }) => <>
                              <span className={clsx(
                                'grid h-7 w-7 shrink-0 place-items-center rounded-[9px] border transition-colors',
                                isActive
                                  ? 'border-white/15 bg-white/[.15]'
                                  : 'border-white/[.06] bg-white/[.035] group-hover/finance:border-white/10 group-hover/finance:bg-white/[.07]',
                              )}>
                                <sub.icon size={14} strokeWidth={1.75} />
                              </span>
                              <span className="truncate">{sub.label}</span>
                            </>}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            }
            // «СММ» / «Разработка» / «Сотрудники» / «Игра» / «База клиентов» —
            // раскрывающиеся разделы с подпунктами. Один блок на все.
            const subs = (salesMenu && item.to === '/clients' ? undefined : sections[item.to])?.filter(sub => (!sub.perm || userCan(user, sub.perm)) && (!sub.roles || hasAnyRole(role, secondaryRole, sub.roles)) && (!sub.show || sub.show(user, { gameBiz })))
            if (subs && (subs.length > 1 || !SECTION_NEEDS_TWO.has(item.to))) {
              const isSecActive = sectionActive(item.to)
              const isSecOpen = !!openSections[item.to]
              return (
                <li key={item.to}>
                  <button
                    type="button"
                    onClick={() => (open ? toggleSection(item.to) : handleNavClick())}
                    className={clsx(
                      'group relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                      isSecActive
                        ? 'bg-primary-600 text-white shadow-sm'
                        : 'text-[rgb(var(--sidebar-fg-dim))] hover:bg-surface-50/5 hover:text-[rgb(var(--sidebar-fg))]',
                      !open && 'lg:justify-center lg:px-2 lg:gap-0',
                    )}
                    title={!open ? item.label : undefined}
                  >
                    <item.icon size={18} className="shrink-0" />
                    <span className={clsx(
                      'truncate transition-all duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] overflow-hidden whitespace-nowrap',
                      open ? 'max-w-[200px] opacity-100' : 'max-w-0 opacity-0',
                    )}>
                      {item.label}
                    </span>
                    {open && (
                      <ChevronDown size={15} className={clsx('ml-auto shrink-0 transition-transform', isSecOpen && 'rotate-180')} />
                    )}
                  </button>
                  {open && isSecOpen && (
                    <ul className="mt-1 ml-3 pl-3 border-l border-white/10 space-y-0.5">
                      {subs.map(sub => (
                        <li key={sub.to}>
                          <NavLink
                            to={sub.to}
                            end={sub.exact}
                            onClick={handleNavClick}
                            className={({ isActive }) =>
                              clsx(
                                'group/smm flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-[13px] font-medium transition-colors',
                                isActive || sub.activeOn?.(location.pathname)
                                  ? 'bg-primary-500/90 text-white'
                                  : 'text-[rgb(var(--sidebar-fg-dim))] hover:bg-surface-50/5 hover:text-[rgb(var(--sidebar-fg))]',
                              )
                            }
                          >
                            {({ isActive }) => <>
                              <span className={clsx(
                                'grid h-7 w-7 shrink-0 place-items-center rounded-[9px] border transition-colors',
                                isActive || sub.activeOn?.(location.pathname)
                                  ? 'border-white/15 bg-white/[.15]'
                                  : 'border-white/[.06] bg-white/[.035] group-hover/smm:border-white/10 group-hover/smm:bg-white/[.07]',
                              )}>
                                <sub.icon size={14} strokeWidth={1.75} />
                              </span>
                              <span className="truncate">{sub.label}</span>
                            </>}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            }
            return (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.exact}
                onClick={handleNavClick}
                className={({ isActive }) =>
                  clsx(
                    'group relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                    // Активный пункт — заливка выбранным Primary-цветом
                    // темы (главный акцент перекрашивается вместе со всем).
                    isActive
                      ? 'bg-primary-600 text-white shadow-sm'
                      : 'text-[rgb(var(--sidebar-fg-dim))] hover:bg-surface-50/5 hover:text-[rgb(var(--sidebar-fg))]',
                    !open && 'lg:justify-center lg:px-2 lg:gap-0',
                  )
                }
                title={!open ? item.label : undefined}
              >
                <span className="relative shrink-0 flex">
                  <item.icon size={18} className="shrink-0" />
                  {/* Свёрнутое меню: число не помещается — точка на значке. */}
                  {!open && !!item.badge && (
                    <span className="hidden lg:block absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[rgb(var(--sidebar-fg))] border-2 border-[rgb(var(--sidebar-bg))]" />
                  )}
                </span>
                <span className={clsx(
                  'truncate transition-all duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] overflow-hidden whitespace-nowrap',
                  open ? 'max-w-[200px] opacity-100' : 'max-w-0 opacity-0',
                )}>
                  {item.label}
                </span>
                {open && !!item.badge && (
                  <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-[rgb(var(--sidebar-fg))] text-[rgb(var(--sidebar-bg))] text-[11px] font-bold flex items-center justify-center">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </NavLink>
            </li>
          )})}
        </ul>
      </nav>

      {/* Компактный пользовательский блок снизу с быстрыми действиями */}
      {user && (
        <div className="p-3 border-t border-white/5 shrink-0">
          {/* Рабочая смена — над карточкой сотрудника: начало и конец дня
              всегда под рукой, на любой странице. Основателю не видна. */}
          {user.vacation ? (
            // В отпуске смен нет — вместо кнопки смены подсказка, когда всё откроется.
            open && user.vacation.until && (
              <p className="mb-2.5 px-1.5 text-[11.5px] leading-snug text-[rgb(var(--sidebar-fg-dim))]">
                Остальные разделы откроются после отпуска — {new Date(Date.parse(user.vacation.until) + 86400000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}.
              </p>
            )
          ) : (
            <div className="mb-2.5">
              <ShiftButton variant="sidebar" collapsed={!open} />
            </div>
          )}
          <div className={clsx('flex items-center gap-2', !open && 'lg:flex-col')}>
            <NavLink
              to="/profile"
              onClick={handleNavClick}
              className="flex items-center gap-2 min-w-0 flex-1 p-1.5 rounded-lg hover:bg-surface-50/5 transition-colors"
            >
              <Avatar name={user.name} src={user.avatar} size={32} zoomable={false} />
              <div className={clsx(
                'min-w-0 transition-all duration-300 overflow-hidden',
                open ? 'max-w-[140px] opacity-100' : 'max-w-0 opacity-0',
              )}>
                <p className="text-xs font-semibold text-[rgb(var(--sidebar-fg))] truncate leading-tight">{user.name}</p>
                <p className="text-[11px] text-[rgb(var(--sidebar-fg-dim))] truncate leading-tight">
                  {getUserPositionLabel(user)}
                </p>
              </div>
            </NavLink>
            {/* Колокольчик менеджера (25.12.2026) и основателя (02.01.2027) — и в
                свёрнутом меню: пункта «Уведомления» у них нет. */}
            {(salesMenu || isFounder) && !user.vacation && <NotifBell count={notifUnread} onClick={handleNavClick} />}
            {open && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  title="Обновить"
                  aria-label="Обновить"
                  className="p-1.5 rounded-md text-surface-400 hover:text-white hover:bg-surface-50/5 transition-colors"
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => logout()}
                  title="Выйти"
                  aria-label="Выйти"
                  className="p-1.5 rounded-md text-surface-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  <LogOut size={14} />
                </button>
              </div>
            )}
          </div>
          {/* Свернуть/развернуть меню — заменяет кнопку из убранной верхней панели */}
          <button
            onClick={onToggle}
            title={!open ? 'Развернуть меню' : undefined}
            className={clsx(
              'mt-2 w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium bg-white/[0.05] hover:bg-white/10 text-[rgb(var(--sidebar-fg-dim))] hover:text-[rgb(var(--sidebar-fg))] transition-colors',
              !open && 'lg:justify-center lg:px-2 lg:gap-0',
            )}
          >
            {open ? <ChevronLeft size={18} className="shrink-0" /> : <ChevronRight size={18} className="shrink-0" />}
            <span className={clsx(
              'truncate transition-all duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] overflow-hidden whitespace-nowrap',
              open ? 'max-w-[200px] opacity-100' : 'max-w-0 opacity-0',
            )}>
              Свернуть меню
            </span>
          </button>
        </div>
      )}
    </aside>
  )
}
