import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { MoreHorizontal, Plus, X, ClipboardCheck, FolderKanban, Image as ImageIcon,
  KanbanSquare, BarChart3, FileText, CalendarRange, Search, Wallet, TrendingUp, TrendingDown, Users,
  Building2, Package, Activity, Settings, Car, Network, Target, Megaphone, Code2, ChevronDown,
  UserPlus, PhoneCall, CalendarPlus, Castle, Contact } from 'lucide-react'
import clsx from 'clsx'
import { useAuthStore } from '@/store/auth.store'
import { canSeeSmmSection, canSeeDevSection, userCan, isDevLead, getRoleLabel, hasAnyRole, clientBasesOf } from '@/lib/permissions'
import { Avatar } from '@/components/ui'
import { tasksApi } from '@/services/api.service'
import { invalidateSales } from '@/lib/salesQueries'
import { LeadBaseContext, type LeadBase } from '@/components/sales/leadBase'
import type { LeadStatus } from '@/types/sales'
import { useNavItems, isSalesUser, isSalesMenuUser, useNotifUnread } from './navItems'
import { FOUNDER_SECTIONS, founderLinkVisible, founderSectionActive } from './founderMenu'
import { NotifBell } from './SalesTopBar'
import { GAME_SUBNAV, gameLinkVisible, useGameBiz } from '@/lib/game/gameNav'
import ShiftButton from './ShiftButton'
import { useHistoryOverlay } from '@/lib/navMemory'
import useNarrow from '@/hooks/useNarrow'

// Окна продаж для «+» менеджера (15.11.2026) — лениво: панель смонтирована
// у всех ролей, а эти окна нужны только продажам и только по нажатию.
const LeadCreateModal = lazy(() => import('@/components/sales/LeadCreateModal'))
const LeadPickerModal = lazy(() => import('@/components/sales/LeadPickerModal'))
const CallSheet = lazy(() => import('@/components/sales/CallSheet'))
// «Записать итог» менеджера (25.12.2026) — одно окно вместо шторки звонка.
const ResultSheet = lazy(() => import('@/components/sales/ResultSheet'))
const LeadDrawer = lazy(() => import('@/components/sales/LeadDrawer'))

type SalesFlow = 'lead' | 'pick-call' | 'pick-meet'

/** Сколько разделов стоит прямо на панели. Остальные уходят под «Ещё». */
const PINNED = 3

/**
 * Нижняя панель навигации для телефона (вариант Б2).
 * Три раздела, кнопка «Ещё» и центральная кнопка «плюс»: она всегда означает
 * «создать» и раскрывает веером доступные действия. Список действий зависит
 * от прав, поэтому кнопка не меняет смысл от раздела к разделу.
 *
 * Менеджер продаж (основной или второй ролью, 15.11.2026): «Сегодня ·
 * Клиенты · + · Директ · Ещё» (порядок задаёт navItems), «СММ» — в «Ещё»;
 * «+» открывает шторку «Новый лид / Записать звонок / Назначить встречу».
 *
 * Решение владельца 25.12.2026: у «чистого» менеджера (isSalesMenuUser) —
 * «Сегодня · Клиенты · + · Директ · Календарь», без «Ещё». Уведомления,
 * профиль, смена и «Выйти» — в полосе сверху (SalesTopBar).
 */
export default function BottomNav() {
  const user = useAuthStore(s => s.user)
  const logout = useAuthStore(s => s.logout)
  const navigate = useNavigate()
  const location = useLocation()
  const items = useNavItems()
  // Колокольчик основателя в шторке «Ещё» (02.01.2027) — тот же запрос, что у меню.
  const notifUnread = useNotifUnread()

  const [more, setMore] = useState(false)
  const [q, setQ] = useState('')
  const [fan, setFan] = useState(false)
  const [hidden, setHidden] = useState(false)
  const qc = useQueryClient()
  // Продажи: «+» — шторка из трёх действий вместо веера.
  const sales = isSalesUser(user) && userCan(user, 'clients.view')
  const [salesFlow, setSalesFlow] = useState<SalesFlow | null>(null)
  const [callLead, setCallLead] = useState<{ id: string; name: string; status: LeadStatus; contactPhone?: string | null; nextContactAt?: string | null } | null>(null)
  const [drawerLeadId, setDrawerLeadId] = useState<string | null>(null)
  // Шторка «+» закрывается (её шаг истории снимается), окно открывается сразу:
  // окна продаж своих шагов истории при открытии не добавляют.
  const startSales = (flow: SalesFlow) => { setFan(false); setSalesFlow(flow) }
  // Шторка «Ещё» и веер «+» — шаг истории (08.11.2026): системный «Назад»
  // закрывает их, а не уводит со страницы. Одна запись на обе: переключение
  // между ними заменяет шаг, а не копит.
  useHistoryOverlay('nav', more ? 'more' : fan ? 'fan' : null, v => { setMore(v === 'more'); setFan(v === 'fan') })
  // Действие из веера: другая страница — заменяет шаг веера; та же страница
  // (например «Отметить сторис» на «Панели») — сначала снимаем шаг, потом
  // меняем адрес, иначе осталась бы лишняя запись и «мёртвый» «Назад».
  const runAction = (to: string) => {
    if (fan && to.split('?')[0] === location.pathname) {
      window.addEventListener('popstate', () => navigate(to, { replace: true }), { once: true })
      setFan(false)
      return
    }
    const replace = fan
    setFan(false)
    navigate(to, { replace })
  }

  // Короткое меню менеджера (25.12.2026): все четыре раздела на панели, «Ещё» нет.
  const shortMenu = isSalesMenuUser(user)
  const pinnedCount = shortMenu ? 4 : PINNED
  const pinned = items.slice(0, pinnedCount)
  const rest = items.slice(pinnedCount)

  // Закрываем всё при переходе: иначе лист остаётся открытым над новой страницей.
  useEffect(() => {
    setMore(false); setFan(false); setQ('')
    setSalesFlow(null); setCallLead(null); setDrawerLeadId(null)
  }, [location.pathname])

  // Панель уезжает вниз при прокрутке вперёд и возвращается при прокрутке
  // назад — на маленьком экране это заметная прибавка полезной высоты.
  useEffect(() => {
    const main = document.querySelector('main')
    if (!main) return
    let last = main.scrollTop
    const onScroll = () => {
      const y = main.scrollTop
      if (Math.abs(y - last) > 8) {
        setHidden(y > last && y > 60)
        last = y
      }
    }
    main.addEventListener('scroll', onScroll, { passive: true })
    return () => main.removeEventListener('scroll', onScroll)
  }, [])

  // Панель видна только на узком экране (lg:hidden — до 992px). На
  // компьютере она смонтирована, но скрыта — запрос задач ей там не нужен
  // (15.11.2026).
  const narrow = useNarrow(992)
  // Красный кружок на «Задачах»: сколько поручений просрочено. Берём тот же
  // запрос, что и главная, поэтому лишнего обращения к серверу нет. Без
  // пункта «Задачи» (у основателя) не спрашиваем (02.01.2027).
  const hasTasksTab = items.some(i => i.to === '/tasks')
  const { data: myTasks } = useQuery({
    queryKey: ['my-tasks'],
    queryFn: tasksApi.my,
    enabled: !!user && narrow && hasTasksTab,
    staleTime: 60_000,
  })
  const overdue = useMemo(() => {
    const now = Date.now()
    return (Array.isArray(myTasks) ? myTasks : []).filter((t: any) =>
      t?.deadline && new Date(t.deadline).getTime() < now &&
      t.status !== 'done' && t.status !== 'cancelled').length
  }, [myTasks])

  // Действия веера — только те, что реально есть в системе и разрешены роли.
  const actions = useMemo(() => {
    const list: { key: string; label: string; hint?: string; icon: any; run: () => void }[] = []
    // Продажи — первыми: ради них «+» у менеджера и нажимают (15.11.2026).
    if (sales) {
      list.push({ key: 'lead', label: 'Новый лид', hint: 'Компания или человек', icon: UserPlus, run: () => startSales('lead') })
      // У менеджера (короткое меню) действие называется как в карточке — «Записать итог» (25.12.2026).
      list.push(shortMenu
        ? { key: 'call', label: 'Записать итог', hint: 'Звонок, встреча, письмо или КП — и следующий шаг', icon: PhoneCall, run: () => startSales('pick-call') }
        : { key: 'call', label: 'Записать звонок', hint: 'Итог разговора и следующий шаг', icon: PhoneCall, run: () => startSales('pick-call') })
      list.push({ key: 'meet', label: 'Назначить встречу', hint: 'Выберите лида — дату поставите в карточке', icon: CalendarPlus, run: () => startSales('pick-meet') })
    }
    // Окно «отметить сторис» (/?day=today) есть только в кабинете
    // СММ-специалиста — у остальных панель другая, и пункт никуда не вёл.
    if (user?.role === 'smm_specialist') {
      list.push({ key: 'story', label: 'Отметить сторис', icon: ImageIcon, run: () => runAction('/?day=today') })
    }
    // Форма создания есть не на всех страницах «Задач»: у руководителя
    // разработки — список с «+ Задача», у основателя и админа — «Выдать
    // задачу» в «Задачах недели». Остальным пункт не показываем: раньше он
    // вёл на страницу без формы, и кнопка будто не работала.
    if (userCan(user, 'tasks.create')) {
      const taskHref = isDevLead(user) ? '/tasks?new=1'
        : (user?.role === 'founder' || user?.role === 'admin') ? '/employees/week?issue=1' : null
      if (taskHref) list.push({ key: 'task', label: 'Новая задача', icon: ClipboardCheck, run: () => runAction(taskHref) })
    }
    if (canSeeSmmSection(user?.role, user?.secondaryRole) && userCan(user, 'projects.create')) {
      list.push({ key: 'project', label: 'Добавить проект', icon: FolderKanban, run: () => runAction('/smm/projects?new=1') })
    }
    return list
  }, [user, sales, navigate, fan, location.pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  const hasFan = actions.length > 0
  const tabCls = 'relative flex flex-col items-center gap-[3px] pt-1.5 pb-1 min-h-[44px] rounded-xl'

  // Подразделы «Разработки» для шторки «Ещё»: top-level пункта доски в меню
  // больше нет (один раздел в сайдбаре), а субменю панель не умеет —
  // иначе с телефона до доски/KPI/отчётов не добраться.
  const devLinks = useMemo(() => {
    if (!canSeeDevSection(user?.role, user?.secondaryRole)) return []
    // «Умного календаря» у разработки нет (14.10.2026): календарь — вид на доске.
    // «Проекты» — всем, кому открыт раздел, без права на доску: так же, как в
    // боковом меню и в гарде /dev/projects (15.11.2026; раньше здесь просили
    // dev-tracker.view, и на телефоне пункт пропадал).
    const list = [
      { to: '/dev-board', label: 'Доска', icon: KanbanSquare, perm: 'dev-tracker.view' as const },
      { to: '/dev/projects', label: 'Проекты', icon: FolderKanban, perm: null },
      { to: '/dev-board/kpi', label: 'KPI', icon: BarChart3, perm: 'dev-tracker.view' as const },
    ] as { to: string; label: string; icon: any; perm: 'dev-tracker.view' | 'dev-tracker.manage' | null }[]
    if (userCan(user, 'dev-tracker.manage')) {
      list.push({ to: '/dev-board/reports', label: 'Отчёты', icon: FileText, perm: 'dev-tracker.manage' })
    }
    return list.filter(l => !l.perm || userCan(user, l.perm))
  }, [user])

  // Подразделы «СММ» для шторки «Ещё»: на телефоне субменю нет, и до
  // «Сторисов», «Проектов» и «Контроля» иначе не добраться.
  const smmLinks = useMemo(() => {
    if (!canSeeSmmSection(user?.role, user?.secondaryRole)) return []
    return [
      { to: '/smm', label: 'Умный календарь', icon: CalendarRange },
      { to: '/smm/stories', label: 'Сторисы', icon: ImageIcon },
      { to: '/smm/projects', label: 'Проекты', icon: FolderKanban },
      { to: '/smm/control', label: 'Контроль', icon: ClipboardCheck },
    ]
  }, [user])

  // Подразделы Финансов для шторки «Ещё». На компьютере в них заходят
  // плитками с обзора, а на телефоне обзор — длинная простыня, и до
  // «Зарплаты» или «Транзакций» приходилось прокручивать её целиком.
  const financeLinks = useMemo(() => {
    if (!userCan(user, 'finance.manage')) return []
    return [
      { to: '/finance', label: 'Обзор', icon: Wallet },
      { to: '/finance/income', label: 'Доходы', icon: TrendingUp },
      { to: '/finance/expense', label: 'Расходы', icon: TrendingDown },
      { to: '/finance/planning', label: 'Планирование', icon: CalendarRange },
      { to: '/finance/transactions', label: 'Транзакции', icon: FileText },
      { to: '/finance/transport', label: 'Транспорт сотрудникам', icon: Car },
      { to: '/finance/expense/salary', label: 'Зарплата', icon: Users },
      { to: '/finance/expense/rent_subs', label: 'Аренда и подписки', icon: Building2 },
      { to: '/finance/expense/debts', label: 'Долги', icon: BarChart3 },
      { to: '/finance/inventory', label: 'Инвентарь', icon: Package },
      { to: '/finance/activity', label: 'Активность', icon: Activity },
      { to: '/finance/settings', label: 'Настройки финансов', icon: Settings },
    ]
  }, [user])

  // Подразделы «Сотрудников» (19.10.2026) — как у «СММ» и «Финансов».
  // Кому какой — как в боковом меню.
  const employeeLinks = useMemo(() => {
    if (!userCan(user, 'employees.view')) return []
    // Основная или вторая роль — как в гарде маршрутов (15.11.2026).
    const top = hasAnyRole(user?.role, user?.secondaryRole, ['founder', 'admin'])
    return [
      { to: '/employees', label: 'Все сотрудники', icon: Users, show: true },
      { to: '/employees/org', label: 'Оргструктура', icon: Network, show: true },
      { to: '/employees/week', label: 'Задачи недели', icon: CalendarRange, show: top },
      { to: '/employees/activity', label: 'Активность и смены', icon: Activity, show: top },
      { to: '/employees/sales-plan', label: 'План продаж', icon: Target, show: hasAnyRole(user?.role, user?.secondaryRole, ['founder']) },
      { to: '/employees/kpi', label: 'KPI', icon: BarChart3, show: top },
    ].filter(l => l.show)
  }, [user])

  // «База клиентов» (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §3): у кого обе
  // базы — группа «База WeBrand» / «База Samad», как подменю в боковом меню.
  // С одной базой группы нет — пункт обычный (navItems).
  const clientLinks = useMemo(() => {
    const b = clientBasesOf(user)
    if (!b.webrand || !b.samad) return []
    return [
      { to: '/clients', label: 'База WeBrand', icon: Contact },
      { to: '/clients/samad', label: 'База Samad', icon: Building2 },
    ]
  }, [user])

  // Подразделы «Игры» (04.12.2026) — как у «СММ» и «Финансов»: тот же список и те же
  // правила видимости, что в боковом меню (navItems.GAME_SUBNAV). v3: «Бизнесы» — и сотруднику
  // из команды бизнеса (gameBiz).
  const gameBiz = useGameBiz(user, location.pathname === '/game' || location.pathname.startsWith('/game/'))
  const gameLinks = useMemo(() => {
    if (!items.some(i => i.to === '/game')) return []
    return GAME_SUBNAV.filter(l => gameLinkVisible(l, user, { biz: gameBiz })).map(l => ({ to: l.to, label: l.label, icon: l.icon }))
  }, [user, items, gameBiz])

  // Поиск по шторке: разделов вместе с подразделами больше двадцати, и
  // пролистывать их глазами дольше, чем набрать два слога.
  const match = (label: string) => {
    const s = q.trim().toLowerCase()
    return !s || label.toLowerCase().includes(s)
  }
  // Шторка «Ещё» (вариант А, 05.11.2026): разделы с подразделами — группами,
  // которые раскрываются по нажатию; группа текущей страницы открыта сразу.
  // Раньше всё было раскрыто — 36 строк на пять экранов, а «СММ» и
  // «Разработка» стояли дважды: в «Разделах» и своей группой.
  const isDevRoute =
    location.pathname === '/dev' || location.pathname.startsWith('/dev/') ||
    location.pathname === '/dev-board' || location.pathname.startsWith('/dev-board/')
  const isOn = (root: string) => location.pathname === root || location.pathname.startsWith(root + '/')
  // Основателю — свои группы (02.01.2027, founderMenu.ts): Финансы · Сотрудники ·
  // СММ · Разработка · Управление · Продажи, как в боковом меню. «Игра» у него —
  // одной строкой в «Разделах»: у игры своё меню внутри.
  const founder = user?.role === 'founder'
  type SheetGroupDef = { key: string; title: string; icon: any; root: string; links: { to: string; label: string; icon: any; exact?: boolean; on?: boolean }[]; end: boolean; on: boolean }
  const founderGroups: SheetGroupDef[] = !founder ? [] : Object.entries(FOUNDER_SECTIONS).map(([root, sec]) => ({
    key: root, title: sec.label, icon: sec.icon, root, end: false, on: founderSectionActive(root, location.pathname),
    links: sec.links.filter(l => founderLinkVisible(user, l.to)).map(l => ({ to: l.to, label: l.label, icon: l.icon, exact: !!l.exact, on: !!l.activeOn?.(location.pathname) })),
  }))
  const groups: SheetGroupDef[] = (founder ? founderGroups : [
    { key: 'finance', title: 'Финансы', icon: Wallet, root: '/finance', links: financeLinks, end: true, on: isOn('/finance') },
    { key: 'employees', title: 'Сотрудники', icon: Users, root: '/employees', links: employeeLinks, end: true, on: isOn('/employees') },
    { key: 'clients', title: 'База клиентов', icon: Contact, root: '/clients', links: clientLinks, end: true, on: isOn('/clients') },
    { key: 'smm', title: 'СММ', icon: Megaphone, root: '/smm', links: smmLinks, end: true, on: isOn('/smm') },
    { key: 'dev', title: 'Разработка', icon: Code2, root: '/dev', links: devLinks, end: false, on: isDevRoute },
    { key: 'game', title: 'Игра', icon: Castle, root: '/game', links: gameLinks, end: true, on: isOn('/game') },
  ]).filter(g => g.links.length > 0)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (!more) return
    const cur = groups.find(g => g.on)
    setOpenGroups(cur ? { [cur.key]: true } : {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more])
  const searching = !!q.trim()
  const groupsF = groups
    .map(g => ({ ...g, shown: g.links.filter(l => match(l.label) || match(g.title)) }))
    .filter(g => g.shown.length > 0)
  // Корень раздела с группой в «Разделах» не повторяем.
  const groupRoots = new Set(groups.map(g => g.root))
  const restF = rest.filter(i => match(i.label) && !groupRoots.has(i.to))
  const nothingFound = searching && !restF.length && !groupsF.length

  // Кнопка создания стоит в средней колонке, поэтому разделы делятся на две
  // части: два слева от неё, остальное справа.
  const left = pinned.slice(0, 2)
  const right = pinned.slice(2)

  // Таб «Разработка» ведёт не только на /dev: запоминаем последний открытый
  // подраздел (доска/KPI/проекты/отчёты) и возвращаем туда; повторный тап
  // внутри раздела открывает шторку «Ещё» со всеми подразделами.
  useEffect(() => {
    if (isDevRoute) {
      try { localStorage.setItem('last-dev-route', location.pathname + location.search) } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])
  const openDevTab = () => {
    if (isDevRoute) { setFan(false); setMore(true); return }
    // Без запомненного подраздела — на /dev: DevIndex сам выберет доску или,
    // без права на неё, проекты (15.11.2026; раньше вело прямо на доску).
    let last = '/dev'
    try { last = localStorage.getItem('last-dev-route') || '/dev' } catch {}
    navigate(last)
  }

  const renderTab = (i: ReturnType<typeof useNavItems>[number]) => {
    if (i.to === '/dev') {
      return (
        <button key={i.to} type="button" onClick={openDevTab} aria-label="Разработка"
          className={clsx(tabCls, isDevRoute ? 'text-white' : 'text-white/45')}>
          {isDevRoute && <span className="absolute top-0.5 w-9 h-[26px] rounded-[9px] bg-primary-500/20" />}
          <span className="relative"><i.icon size={20} /></span>
          <span className="relative max-w-full truncate px-0.5 text-[11px] font-semibold">Разработка</span>
        </button>
      )
    }
    return (
    <NavLink key={i.to} to={i.to} end={i.exact}
      className={({ isActive }) => clsx(tabCls, isActive ? 'text-white' : 'text-white/45')}>
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute top-0.5 w-9 h-[26px] rounded-[9px] bg-primary-500/20" />}
          <span className="relative">
            <i.icon size={20} />
            {!!i.badge && (
              <span className="absolute -top-2 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-surface-900 text-[11px] leading-none font-extrabold flex items-center justify-center border-[1.5px] border-[rgb(var(--sidebar-bg))]">
                {i.badge > 9 ? '9+' : i.badge}
              </span>
            )}
            {/* Просрочка — красным; если справа уже число «ждут проверки»
                (17.11.2026), красное встаёт слева, чтобы не перекрывать. */}
            {i.to === '/tasks' && overdue > 0 && (
              <span className={clsx(
                'absolute -top-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[11px] leading-none font-extrabold flex items-center justify-center border-[1.5px] border-[rgb(var(--sidebar-bg))]',
                i.badge ? '-left-2.5' : '-right-2.5',
              )}>
                {overdue > 9 ? '9+' : overdue}
              </span>
            )}
          </span>
          <span className="relative max-w-full truncate px-0.5 text-[11px] font-semibold">{i.label.split(' ')[0]}</span>
        </>
      )}
    </NavLink>
    )
  }

  // «+» менеджера на странице «База Samad» работает с базой Samad (19.12.2026):
  // новый лид, звонок и встреча — там, где человек сейчас.
  const salesBase: LeadBase = isOn('/clients/samad') ? 'samad' : 'webrand'

  // В отпуске нижней панели нет: открыт только профиль (27.10.2026).
  if (user?.vacation) return null

  return (
    <>
      {/* Веер действий и лист «Ещё» — в портале, чтобы не зависеть от стилей страницы. */}
      {(fan || more) && createPortal(
        <div className="lg:hidden fixed inset-0 z-40" onClick={() => { setFan(false); setMore(false) }}>
          <div className="absolute inset-0 bg-black/50" />

          {/* Продажи: шторка снизу с крупными строками — в неё попадают
              пальцем не глядя, и у каждого действия есть подсказка. */}
          {fan && sales && (
            <div role="dialog" aria-label="Создать" className="absolute inset-x-0 bottom-0 rounded-t-[20px] bg-white dark:bg-surface-900 pb-[max(16px,env(safe-area-inset-bottom))]"
              onClick={e => e.stopPropagation()}>
              <div className="w-9 h-[5px] rounded-full bg-surface-300 dark:bg-surface-600 mx-auto my-2.5" />
              <div className="flex items-center px-4 pb-1">
                <b className="text-[15px] font-bold text-surface-900 dark:text-surface-100">Создать</b>
                <button type="button" onClick={() => setFan(false)} aria-label="Закрыть"
                  className="ml-auto -mr-1 w-11 h-11 rounded-xl bg-surface-100 dark:bg-surface-800 text-surface-500 flex items-center justify-center"><X size={17} /></button>
              </div>
              <div className="px-2 pb-1">
                {actions.map(a => (
                  <button key={a.key} type="button" onClick={() => a.run()}
                    className="w-full flex items-center gap-3 rounded-xl px-3 min-h-[60px] text-left hover:bg-surface-50 dark:hover:bg-surface-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                    <span className="w-10 h-10 rounded-xl shrink-0 bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-300 flex items-center justify-center">
                      <a.icon size={19} />
                    </span>
                    <span className="min-w-0">
                      <b className="block text-[15px] font-semibold text-surface-900 dark:text-surface-100">{a.label}</b>
                      {a.hint && <span className="block text-[12.5px] text-surface-500 dark:text-surface-400">{a.hint}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {fan && !sales && (
            <div className="absolute left-0 right-0 bottom-[104px] flex flex-col items-center gap-2 px-4"
              onClick={e => e.stopPropagation()}>
              {actions.length === 0 && (
                <span className="text-[12.5px] text-white/70">Доступных действий нет</span>
              )}
              {actions.map(a => (
                <button key={a.key} onClick={() => a.run()}
                  className="flex items-center gap-2.5 rounded-xl bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 px-3.5 py-2.5 shadow-lg">
                  <a.icon size={16} className="text-primary-600 dark:text-primary-400" />
                  <b className="text-[12.5px] font-semibold text-surface-900 dark:text-surface-100">{a.label}</b>
                </button>
              ))}
            </div>
          )}

          {more && (
            <div className="absolute inset-x-0 bottom-0 rounded-t-[20px] bg-white dark:bg-surface-900 pb-[max(16px,env(safe-area-inset-bottom))] max-h-[78vh] overflow-y-auto"
              onClick={e => e.stopPropagation()}>
              <div className="w-9 h-[5px] rounded-full bg-surface-300 dark:bg-surface-600 mx-auto my-2.5" />
              <div className="flex items-center px-4 pb-2">
                <b className="text-[13px] font-bold text-surface-900 dark:text-surface-100">Ещё</b>
                <button type="button" onClick={() => setMore(false)} aria-label="Закрыть"
                  className="ml-auto -mr-1 w-10 h-10 rounded-xl bg-surface-100 dark:bg-surface-800 text-surface-500 flex items-center justify-center"><X size={17} /></button>
              </div>
              <div className="px-2 pb-1">
                {/* Профиль и «Выйти» — сверху: раньше они стояли после 36 строк. */}
                {!searching && (
                  <div className="mx-1 mb-2 flex items-center gap-3 rounded-2xl border border-surface-200 bg-surface-50 p-2 dark:border-surface-700 dark:bg-surface-800">
                    <NavLink to="/profile" onClick={() => setMore(false)} replace={more} className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={user?.name || ''} src={(user as any)?.avatar} size={36} />
                      <span className="min-w-0">
                        <b className="block truncate text-[14px] font-semibold text-surface-900 dark:text-surface-100">{user?.name || 'Профиль'}</b>
                        <span className="block truncate text-[11.5px] text-surface-500 dark:text-surface-400">{getRoleLabel(user?.role)}</span>
                      </span>
                    </NavLink>
                    {/* Уведомления основателя — колокольчик (02.01.2027): пункта в меню больше нет. */}
                    {founder && <NotifBell big count={notifUnread} onClick={() => setMore(false)} replace={more} />}
                    <button type="button" onClick={() => { setMore(false); logout() }}
                      className="min-h-[40px] shrink-0 rounded-xl px-3 text-[13px] font-semibold text-red-600 dark:text-red-400">
                      Выйти
                    </button>
                  </div>
                )}
                {/* Поиск: разделов с подразделами больше двадцати. Когда искать
                    нечего (у видеографа все разделы уже на панели) — не показываем. */}
                {(groups.length > 0 || rest.length > 0) && <div className="px-1 pb-2">
                  <label className="flex items-center gap-2.5 h-12 px-3 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800">
                    <Search size={17} className="text-surface-400 shrink-0" />
                    <span className="sr-only">Поиск по разделам</span>
                    <input value={q} onChange={e => setQ(e.target.value)} placeholder="Найти раздел"
                      className="flex-1 min-w-0 bg-transparent border-0 outline-none text-surface-900 dark:text-surface-100 placeholder:text-surface-400" />
                    {q && (
                      <button type="button" onClick={() => setQ('')} aria-label="Очистить поиск"
                        className="w-7 h-7 rounded-lg bg-surface-200 dark:bg-surface-700 text-surface-500 flex items-center justify-center shrink-0">
                        <X size={13} />
                      </button>
                    )}
                  </label>
                </div>}
                {/* Рабочая смена — крупной кнопкой: начало и конец дня
                    попадаются пальцем не глядя. */}
                {!searching && (
                  <div className="px-1 pb-2">
                    <ShiftButton variant="sheet" />
                  </div>
                )}
                {nothingFound && (
                  <p className="px-3 py-6 text-center text-[13.5px] text-surface-400">
                    Ничего не нашлось. Попробуйте короче — например, «зар» или «план».
                  </p>
                )}
                {/* Группы: при поиске раскрыты те, где нашлось совпадение. */}
                <div className="px-1">
                  {groupsF.map(g => {
                    const open = searching || !!openGroups[g.key]
                    return (
                      <div key={g.key}>
                        <button type="button" aria-expanded={open}
                          onClick={() => setOpenGroups(v => ({ ...v, [g.key]: !v[g.key] }))}
                          className={clsx('mb-1.5 flex min-h-[48px] w-full items-center gap-3 rounded-xl border bg-surface-50 px-3 text-surface-800 dark:bg-surface-800 dark:text-surface-200',
                            open ? 'border-surface-300 dark:border-surface-600' : 'border-surface-200 dark:border-surface-700')}>
                          <g.icon size={18} className={clsx('shrink-0', g.on ? 'text-primary-600 dark:text-primary-400' : 'text-surface-400')} />
                          <b className="flex-1 text-left text-[14px] font-semibold">{g.title}</b>
                          <span className="text-[12px] font-medium text-surface-400">{g.links.length}</span>
                          <ChevronDown size={16} className={clsx('shrink-0 text-surface-400 transition-transform', open && 'rotate-180')} />
                        </button>
                        {open && (
                          <div className="mb-2 ml-4 border-l border-surface-200 pl-2.5 dark:border-surface-700">
                            {g.shown.map(l => (
                              <SheetLink key={l.to} to={l.to} icon={l.icon} label={l.label} onGo={() => setMore(false)} end={l.exact ?? g.end} active={l.on} compact replace={more} />
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                {restF.length > 0 && <SheetGroup title="Разделы" />}
                {restF.map(i => (
                  <SheetLink key={i.to} to={i.to} icon={i.icon} label={i.label} onGo={() => setMore(false)} replace={more} />
                ))}
              </div>
            </div>
          )}
        </div>,
        document.body,
      )}

      <nav className={clsx(
        'lg:hidden fixed inset-x-0 bottom-0 z-30 grid items-end',
        hasFan ? 'grid-cols-5' : 'grid-cols-4',
        'px-2 pt-2 pb-[max(10px,env(safe-area-inset-bottom))]',
        'transition-transform duration-200',
        hidden && !more && !fan && 'translate-y-full',
      )}>
        {/* Фон вынесен в подложку: вырез делается маской, а маска на самой
            панели обрезала бы и кнопку, и подписи. Вырез прозрачный, поэтому
            подкрашивать его под фон страницы не нужно. */}
        <span aria-hidden className="absolute inset-0 bg-[rgb(var(--sidebar-bg))] border-t border-white/[.07]"
          style={hasFan ? {
            WebkitMaskImage: 'radial-gradient(circle 32px at 50% 0, transparent 31px, #000 32px)',
            maskImage: 'radial-gradient(circle 32px at 50% 0, transparent 31px, #000 32px)',
          } : undefined} />
        {left.map(renderTab)}

        {/* Создавать нечего (видеограф, дизайнер и т. п.) — «+» не показываем:
            раньше он открывал только «Доступных действий нет». */}
        {hasFan && (
          <button type="button" onClick={() => { setMore(false); setFan(v => !v) }} title="Создать" aria-label="Создать" aria-expanded={fan}
            className={clsx('relative justify-self-center w-[52px] h-[52px] -mt-7 rounded-full bg-primary-600 text-white',
              'flex items-center justify-center shadow-lg shadow-primary-600/40 transition-transform',
              fan && 'rotate-45')}>
            <Plus size={24} strokeWidth={2.2} />
          </button>
        )}

        {right.map(renderTab)}

        {!shortMenu && (
          <button type="button" onClick={() => { setFan(false); setMore(v => !v) }} aria-expanded={more} aria-label="Ещё разделы"
            className={clsx(tabCls, more ? 'text-white' : 'text-white/45')}>
            {more && <span className="absolute top-0.5 w-9 h-[26px] rounded-[9px] bg-primary-500/20" />}
            <span className="relative">
              <MoreHorizontal size={20} />
              {/* Новые уведомления основателя — точкой: колокольчик внутри «Ещё». */}
              {founder && notifUnread > 0 && (
                <span aria-hidden className="absolute -top-1 -right-1.5 w-2.5 h-2.5 rounded-full bg-white border-2 border-[rgb(var(--sidebar-bg))]" />
              )}
            </span>
            <span className="relative max-w-full truncate px-0.5 text-[11px] font-semibold">Ещё</span>
          </button>
        )}
      </nav>

      {/* Окна действий «+» менеджера продаж. Каждое — в своей границе
          Suspense: подгрузка одного не прячет уже открытое другое. */}
      <LeadBaseContext.Provider value={salesBase}>
      {salesFlow === 'lead' && (
        <Suspense fallback={null}>
          <LeadCreateModal open onClose={() => setSalesFlow(null)} onCreated={() => invalidateSales(qc)} />
        </Suspense>
      )}
      {(salesFlow === 'pick-call' || salesFlow === 'pick-meet') && (
        <Suspense fallback={null}>
          <LeadPickerModal open title={salesFlow === 'pick-call' ? (shortMenu ? 'С каким клиентом?' : 'Кому вы звонили?') : 'С кем встреча?'}
            onClose={() => setSalesFlow(null)}
            onPick={lead => {
              const flow = salesFlow
              setSalesFlow(null)
              // Звонок — сразу шторка итога; встреча — карточка лида, где
              // ставят дату и время.
              if (flow === 'pick-call') setCallLead({ id: lead.id, name: lead.name, status: lead.status, contactPhone: lead.contactPhone, nextContactAt: lead.nextContactAt ?? null })
              else setDrawerLeadId(lead.id)
            }} />
        </Suspense>
      )}
      {callLead && (
        <Suspense fallback={null}>
          {shortMenu
            ? <ResultSheet lead={callLead} initialKind="call" onClose={() => setCallLead(null)} onDone={() => invalidateSales(qc)} />
            : <CallSheet lead={callLead} onClose={() => setCallLead(null)} onSaved={() => invalidateSales(qc)} />}
        </Suspense>
      )}
      {drawerLeadId && (
        <Suspense fallback={null}>
          <LeadDrawer leadId={drawerLeadId} onClose={() => setDrawerLeadId(null)} />
        </Suspense>
      )}
      </LeadBaseContext.Provider>
    </>
  )
}

/** Заголовок группы в шторке «Ещё». */
function SheetGroup({ title }: { title: string }) {
  return (
    <div className="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-surface-400 dark:text-surface-500">
      {title}
    </div>
  )
}

/** Строка-ссылка в шторке. Высота 48 — по ней попадают пальцем не целясь;
 *  текущий раздел подсвечен, иначе в списке из двадцати пунктов не понять,
 *  где ты находишься. */
function SheetLink({ to, icon: Icon, label, onGo, end, compact, replace, active }: {
  to: string; icon: any; label: string; onGo: () => void; end?: boolean
  /** Подсветить и на связанных страницах (карточка сотрудника → «Все сотрудники»). */
  active?: boolean
  /** Переход из открытой шторки заменяет её шаг в истории. */
  replace?: boolean
  /** Подпункт раскрытой группы — строка ниже и без стрелки. */
  compact?: boolean
}) {
  return (
    <NavLink to={to} end={end} onClick={onGo} replace={replace}
      className={({ isActive }) => clsx(
        'flex items-center gap-3 px-3 rounded-xl', compact ? 'min-h-[42px]' : 'min-h-[48px]',
        isActive || active
          ? 'bg-primary-50 dark:bg-primary-500/10 text-primary-700 dark:text-primary-300'
          : 'text-surface-800 dark:text-surface-200',
      )}>
      {({ isActive }) => (
        <>
          <Icon size={compact ? 16 : 18} className={clsx('shrink-0', isActive || active ? 'text-primary-600 dark:text-primary-400' : 'text-surface-400')} />
          <b className={clsx('flex-1', compact ? 'text-[13.5px] font-medium' : 'text-[14px] font-semibold')}>{label}</b>
          {!compact && <span className="text-surface-300 dark:text-surface-600">›</span>}
        </>
      )}
    </NavLink>
  )
}
