import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { employeesApi, usersApi, financeApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { getRoleLabel, userCan } from '@/lib/permissions'
import { useTranslation } from '@/i18n'
import { PageLoader, EmptyState, Modal, Avatar, ConfirmDialog, Pagination } from '@/components/ui'
import { Plus, Search, Trash2, Edit, Mail, Phone, List, LayoutGrid, ShieldCheck, Send, Lock, Unlock, Ban, Key, Copy, Check, Camera, MoreHorizontal, LogIn, Network } from 'lucide-react'
import { startImpersonation } from '@/lib/impersonation'
import { useForm, Controller, useWatch } from 'react-hook-form'
import { DatePicker } from '@/components/ui/DatePicker'
import { CollapsibleField } from '@/components/ui/CollapsibleField'
import { format } from 'date-fns'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { useUrlState, useUrlFlag, useUrlNumber, usePatchUrl } from '@/lib/urlState'

export default function EmployeesPage() {
  // Поиск, должность, «В отпуске», вид и страница — в адресе с заменой шага
  // (08.11.2026): вернулись «Назад» из карточки — список как был.
  const patchUrl = usePatchUrl()
  const patchRef = useRef(patchUrl)
  patchRef.current = patchUrl
  const [urlQ] = useUrlState<string>('q', '')
  // Поле поиска — своё состояние, чтобы печаталось плавно; в адрес — через 300 мс.
  const [search, setSearch] = useState(urlQ)
  const lastQ = useRef(urlQ)
  useEffect(() => { if (urlQ !== lastQ.current) { lastQ.current = urlQ; setSearch(urlQ) } }, [urlQ])
  useEffect(() => {
    if (search === lastQ.current) return
    const tm = setTimeout(() => { lastQ.current = search; patchRef.current({ q: search || null }) }, 300)
    return () => clearTimeout(tm)
  }, [search])
  const [posRaw] = useUrlState<string>('pos', '')
  // «В отпуске · N» — кто сейчас в отпуске (27.10.2026).
  const [onlyVacation] = useUrlFlag('vac')
  // Оргструктура, Задачи недели, Активность, План продаж и KPI — свои
  // подстраницы раздела «Сотрудники» (решение владельца 19.10.2026); здесь
  // только список людей карточками или таблицей.
  const [view, setView] = useUrlState('view', 'cards', ['cards', 'table'] as const)
  const [pageRaw, setPage] = useUrlNumber('page', 1)
  const PAGE_SIZE = 16
  const [showCreate, setShowCreate] = useState(false)
  const [editEmp, setEditEmp] = useState<any>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [blockEmp, setBlockEmp] = useState<any>(null)
  const [blockReason, setBlockReason] = useState('')
  const [unblockId, setUnblockId] = useState<string | null>(null)
  /** id сотрудника, у которого открыто меню действий на карточке. Шесть
   *  кнопок в узкой колонке перекрывали имя, поэтому они спрятаны под «⋯». */
  const [actionsFor, setActionsFor] = useState<string | null>(null)
  const [resetPwdEmp, setResetPwdEmp] = useState<any>(null)
  const [customPwd, setCustomPwd] = useState('')
  /** Пароль, который видно один раз: после сброса (reset) или временный
   *  пароль нового сотрудника (created, 15.11.2026 — вместо общего пароля
   *  по умолчанию сервер выдаёт каждому свой). */
  const [resetResult, setResetResult] = useState<{ name: string; password: string; kind?: 'reset' | 'created' } | null>(null)
  const [pwdCopied, setPwdCopied] = useState(false)
  const user = useAuthStore(s => s.user)
  const canManage = user?.role === 'admin' || user?.role === 'founder'
  const isAdmin = canManage  // alias for backward compat
  const isFounderUser = user?.role === 'founder'
  // Удаляет только основатель, в том числе по второй роли (28.11.2026).
  const canDelete = isFounderUser || user?.secondaryRole === 'founder'
  const canEditEmployee = (emp: any) => {
    if (isFounderUser) return true
    // Admin cannot edit founder/co-founder employees
    const pos = emp.position?.toLowerCase() || ''
    const empRole = emp.user?.role || ''
    if (['founder'].includes(empRole) || pos === 'основатель' || pos === 'сооснователь') return false
    // Другого администратора и помощника администратора правит только
    // основатель (в том числе по второй роли) — сервер всё равно откажет
    // (27.11.2026). Свою карточку администратор правит сам.
    const isAdminCard = [emp.user?.role, emp.user?.secondaryRole].includes('admin') || !!emp.isSubAdmin
    if (isAdminCard && emp.userId !== user?.id && user?.secondaryRole !== 'founder') return false
    return canManage
  }
  // «Войти как» (13.11.2026): основатель — к любому, админ — к любому, кроме
  // основателя, сооснователя и другого администратора. То же правило
  // проверяет сервер (auth/impersonation.ts); здесь — только чтобы не
  // показывать кнопку, которая всё равно откажет.
  const canImpersonate = (emp: any) => {
    if (!user?.canImpersonate || user?.impersonator) return false
    if (!emp.userId || emp.userId === user.id) return false
    if (emp.user?.isBlocked || emp.user?.isActive === false) return false
    if (user.role === 'founder' || user.secondaryRole === 'founder') return true
    const pos = String(emp.position || '').trim().toLowerCase()
    const roles = [emp.user?.role, emp.user?.secondaryRole]
    if (roles.includes('founder') || roles.includes('admin') || emp.isSubAdmin) return false
    return !['основатель', 'сооснователь', 'администратор'].includes(pos)
  }
  const [enteringId, setEnteringId] = useState<string | null>(null)
  const loginAs = async (emp: any) => {
    if (enteringId) return
    setActionsFor(null)
    setEnteringId(emp.id)
    const tid = toast.loading(`Входим в кабинет: ${emp.fullName}…`)
    try {
      // При успехе страница перезагрузится уже кабинетом сотрудника.
      await startImpersonation({ userId: emp.userId, name: emp.fullName }, user?.name || '')
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Не удалось войти в кабинет сотрудника', { id: tid })
      setEnteringId(null)
    }
  }
  const qc = useQueryClient()
  const { t } = useTranslation()
  const navigate = useNavigate()

  const { data: allEmployees, isLoading } = useQuery({ queryKey: ['employees'], queryFn: () => employeesApi.list() })
  // Canonical list of positions — mirrors the edit form so the filter always
  // lists every role even if nobody currently holds it. Custom positions
  // entered through free-text elsewhere are merged in.
  const POSITION_CANON = [
    'Основатель',
    'Администратор',
    'Руководитель SMM',
    'SMM специалист',
    // «Монтажёр-дизайнер» (18.11.2026): «Дизайнер» и «Монтажёр» слиты.
    'Видеограф',
    'Монтажёр-дизайнер',
    'Продюсер',
    'Проверяющий сторис',
    'Менеджер продаж (СММ)',
    'Менеджер продаж (Разработка)',
    'Разработчик',
  ]
  const existingPositions = [...new Set(allEmployees?.map((e: any) => e.position).filter(Boolean) || [])] as string[]
  const allPositions = [
    ...POSITION_CANON,
    ...existingPositions.filter(p => !POSITION_CANON.includes(p)),
  ]

  // Должность из старой ссылки, которой больше нет, — «Все должности».
  const position = allPositions.includes(posRaw) ? posRaw : ''
  // Страницу сбрасываем в обработчиках фильтров, а не эффектом: эффект при
  // возврате «Назад» сбросил бы запомненную страницу.

  // Руководитель SMM видит только SMM-сотрудников в списке.
  const isSmmLead = user?.role === 'smm_director'
  const smmPositions = ['SMM специалист', 'Руководитель SMM']

  const employees = allEmployees?.filter((emp: any) => {
    if (isSmmLead && !smmPositions.includes(emp.position || '') && !['smm_specialist', 'smm_director'].includes(emp.user?.role || '')) return false
    const matchesSearch = !search || emp.fullName?.toLowerCase().includes(search.toLowerCase()) || emp.email?.toLowerCase().includes(search.toLowerCase()) || emp.position?.toLowerCase().includes(search.toLowerCase())
    const matchesPosition = !position || emp.position === position
    const matchesVacation = !onlyVacation || emp.status === 'vacation'
    return matchesSearch && matchesPosition && matchesVacation
  }) || []
  const vacationCount = (allEmployees || []).filter((emp: any) => emp.status === 'vacation').length

  // Страница из адреса — в пределах списка (старая ссылка, сотрудников стало меньше).
  const page = Math.min(Math.max(1, pageRaw), Math.max(1, Math.ceil(employees.length / PAGE_SIZE)))
  const pagedEmployees = employees.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const getTelegramUrl = (tg: string) => {
    const clean = tg.replace(/https?:\/\/(www\.)?t\.me\//g, '').replace(/^@/, '').trim()
    // Use tg:// deep link — opens the local Telegram app directly,
    // bypasses DNS issues if t.me is blocked (works in Tajikistan)
    return `tg://resolve?domain=${clean}`
  }

  const createMut = useMutation({
    mutationFn: employeesApi.create,
    // Окно закрываем только после успеха (27.11.2026): раньше оно закрывалось
    // сразу, и при ошибке (например, такой email уже есть) открывалось
    // заново пустым — всё введённое пропадало.
    onMutate: async (data: any) => {
      await qc.cancelQueries({ queryKey: ['employees'] })
      const previous = qc.getQueryData(['employees'])
      const tempEmp = { id: `temp-${Date.now()}`, ...data, status: 'active', isSubAdmin: false }
      qc.setQueryData(['employees'], (old: any[]) => old ? [...old, tempEmp] : [tempEmp])
      return { previous }
    },
    onError: (err: any, _vars: any, context: any) => {
      qc.setQueryData(['employees'], context?.previous)
      // Текст сервера показывает форма; общий — только когда его нет.
      if (!err?.response?.data?.message) toast.error(t('common.error'))
    },
    onSuccess: (data: any, vars: any) => {
      setShowCreate(false)
      qc.invalidateQueries({ queryKey: ['employees'] }); qc.invalidateQueries({ queryKey: ['users'] }); qc.invalidateQueries({ queryKey: ['analytics-dashboard'] }); toast.success(t('employees.added'))
      // Сервер создал учётную запись — показываем её временный пароль один
      // раз, с копированием (15.11.2026). Если аккаунт не создавался, поля нет.
      if (typeof data?.tempPassword === 'string' && data.tempPassword) {
        setPwdCopied(false)
        setResetResult({ name: data?.fullName || vars?.fullName || 'Сотрудник', password: data.tempPassword, kind: 'created' })
      }
    },
  })
  const updateMut = useMutation({
    mutationFn: ({ id, data }: any) => employeesApi.update(id, data),
    // Окно остаётся открытым до ответа сервера (27.11.2026): при отказе
    // правки не теряются, а причину показывает сама форма.
    onMutate: async ({ id: empId, data }: any) => {
      await qc.cancelQueries({ queryKey: ['employees'] })
      const previous = qc.getQueryData(['employees'])
      qc.setQueryData(['employees'], (old: any[]) => old?.map((e: any) => e.id === empId ? { ...e, ...data } : e) ?? [])
      return { previous }
    },
    onError: (err: any, _vars: any, context: any) => {
      qc.setQueryData(['employees'], context?.previous)
      // Текст сервера показывает форма; общий — только когда его нет.
      if (!err?.response?.data?.message) toast.error(t('common.error'))
    },
    onSuccess: (resp: any) => {
      setEditEmp(null)
      qc.invalidateQueries({ queryKey: ['employees'] })
      qc.invalidateQueries({ queryKey: ['users'] })
      if (resp?._warning) {
        toast(resp._warning, { icon: '⚠️', duration: 6000 })
      } else {
        toast.success(t('employees.saved'))
      }
    },
  })
  const deleteMut = useMutation({
    mutationFn: employeesApi.remove,
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: ['employees'] })
      const previous = qc.getQueryData(['employees'])
      qc.setQueryData(['employees'], (old: any[]) => old?.filter((e: any) => e.id !== id) ?? [])
      setDeleteId(null)
      return { previous }
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['employees'], context?.previous)
      toast.error(t('common.error'))
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] })
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['analytics-dashboard'] })
      toast.success(t('employees.deleted'))
    },
  })
  // Мутации toggleSubAdmin и toggleStoryMaker удалены вместе с их пунктами
  // меню (19.09.2026). Эндпоинты на сервере остались — если переключатели
  // понадобятся снова, вернуть можно без правок бэкенда.

  const blockMut = useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason?: string }) => usersApi.block(userId, reason),
    onMutate: async ({ userId }) => {
      await qc.cancelQueries({ queryKey: ['employees'] })
      const previous = qc.getQueryData(['employees'])
      qc.setQueryData(['employees'], (old: any[]) => old?.map((e: any) => e.userId === userId ? { ...e, user: { ...e.user, isBlocked: true } } : e) ?? [])
      setBlockEmp(null)
      setBlockReason('')
      return { previous }
    },
    onError: (e: any, _v, context: any) => {
      qc.setQueryData(['employees'], context?.previous)
      toast.error(e?.response?.data?.message || 'Не удалось заблокировать')
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] })
      qc.invalidateQueries({ queryKey: ['users'] })
      toast.success('Сотрудник заблокирован')
    },
  })

  const unblockMut = useMutation({
    mutationFn: (userId: string) => usersApi.unblock(userId),
    onMutate: async (userId: string) => {
      await qc.cancelQueries({ queryKey: ['employees'] })
      const previous = qc.getQueryData(['employees'])
      qc.setQueryData(['employees'], (old: any[]) => old?.map((e: any) => e.userId === userId ? { ...e, user: { ...e.user, isBlocked: false } } : e) ?? [])
      setUnblockId(null)
      return { previous }
    },
    onError: (_e, _v, context: any) => {
      qc.setQueryData(['employees'], context?.previous)
      toast.error('Не удалось разблокировать')
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] })
      qc.invalidateQueries({ queryKey: ['users'] })
      toast.success('Сотрудник разблокирован')
    },
  })

  const resetPwdMut = useMutation({
    mutationFn: ({ userId, password }: { userId: string; password?: string }) => usersApi.resetPassword(userId, password),
    onSuccess: (data: any, vars) => {
      const empName = resetPwdEmp?.fullName || 'Сотрудник'
      setResetResult({ name: empName, password: data.newPassword })
      setResetPwdEmp(null)
      setCustomPwd('')
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.message || 'Не удалось сбросить пароль')
    },
  })

  if (isLoading) return <PageLoader />

  const getInitials = (name: string) => name?.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase() || '?'

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="page-title">Все сотрудники</h1>
        <div className="flex gap-2">
          {/* Оргструктура (решение владельца 02.01.2027): у основателя пункта в
              меню нет — открывается отсюда. */}
          <Link to="/employees/org" className="btn-ghost inline-flex items-center gap-1.5 min-h-[40px]" title="Оргструктура">
            <Network size={16} aria-hidden="true" /> <span className="max-sm:sr-only">Оргструктура</span>
          </Link>
          <div className="flex gap-1 bg-surface-100 dark:bg-surface-700 p-1 rounded-xl">
            <button onClick={() => setView('cards')} title="Карточки" className={clsx('p-1.5 rounded-lg', view==='cards' ? 'bg-surface-50 dark:bg-surface-600 shadow-sm':'text-surface-500 dark:text-surface-400')}><LayoutGrid size={16}/></button>
            <button onClick={() => setView('table')} title="Таблица" className={clsx('p-1.5 rounded-lg', view==='table' ? 'bg-surface-50 dark:bg-surface-600 shadow-sm':'text-surface-500 dark:text-surface-400')}><List size={16}/></button>
          </div>
          {isAdmin && <button onClick={() => setShowCreate(true)} className="btn-primary"><Plus size={16} /> {t('employees.add')}</button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
          <input value={search} onChange={e => { setSearch(e.target.value); if (pageRaw !== 1) setPage(1) }} placeholder={t('employees.searchPlaceholder')} className="input pl-9" />
        </div>
        <select value={position} onChange={e => patchUrl({ pos: e.target.value || null, page: null })} className="input w-44">
          <option value="">Все должности</option>
          {allPositions.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        {(vacationCount > 0 || onlyVacation) && (
          <button type="button" onClick={() => patchUrl({ vac: onlyVacation ? null : '1', page: null })} aria-pressed={onlyVacation}
            className={clsx('h-10 px-3.5 rounded-xl border text-sm font-semibold transition-colors',
              onlyVacation
                ? 'border-amber-400/70 bg-amber-400/10 text-amber-600 dark:text-amber-300'
                : 'border-surface-200 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:border-amber-400/60')}>
            В отпуске · {vacationCount}
          </button>
        )}
      </div>

      {!employees?.length ? <EmptyState title={t('employees.noEmployees')} /> : view === 'cards' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {pagedEmployees.map((emp: any) => (
            <div key={emp.id} onClick={() => navigate(`/employees/${emp.id}`)} className={clsx('card group relative cursor-pointer hover:shadow-md transition-shadow flex flex-col h-full p-4', emp.status === 'vacation' && 'ring-1 ring-amber-400/60')}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar name={emp.fullName} src={emp.avatar} size={40} />
                  {/* min-w-0 + truncate: длинное ФИО не ломает сетку и не тянет
                      карточку в высоту — раньше под имя резервировались две
                      строки даже когда оно в одну. */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="font-semibold text-surface-900 dark:text-surface-100 truncate" title={emp.fullName}>{emp.fullName}</span>
                      {emp.isSubAdmin && <ShieldCheck size={13} className="text-primary-500 shrink-0" aria-label="Помощник администратора" />}
                      {emp.isStoryMaker && <Camera size={13} className="text-surface-500 shrink-0" aria-label="Сторисмейкер" />}
                    </div>
                    <p className="text-xs text-surface-500 dark:text-surface-400 truncate" title={`${emp.position || ''}${emp.user?.secondaryRole ? ` / ${getRoleLabel(emp.user.secondaryRole)}` : ''}`}>
                      {emp.position}{emp.user?.secondaryRole ? ` / ${getRoleLabel(emp.user.secondaryRole)}` : ''}
                    </p>
                  </div>
                </div>
                {/* Действия — под «⋯»: шесть иконок в узкой колонке
                    перекрывали имя и должность. Меню с подписями к тому же
                    понятнее, чем ряд одинаковых значков. */}
                {isAdmin && canEditEmployee(emp) && (
                  <div className="relative shrink-0" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setActionsFor(actionsFor === emp.id ? null : emp.id)}
                      title="Действия"
                      aria-label="Действия"
                      aria-expanded={actionsFor === emp.id}
                      className={clsx(
                        'p-1.5 rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-700 transition-all',
                        // На тач-устройствах наведения нет — там кнопка видна
                        // всегда; на десктопе проявляется при наведении.
                        actionsFor === emp.id
                          ? 'opacity-100'
                          : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100',
                      )}
                    >
                      <MoreHorizontal size={16} />
                    </button>
                    {actionsFor === emp.id && (
                      <>
                        {/* Подложка: клик мимо меню закрывает его. */}
                        <div className="fixed inset-0 z-20" onClick={() => setActionsFor(null)} />
                        <div className="absolute right-0 top-full mt-1 z-30 w-52 rounded-lg bg-white dark:bg-surface-800 shadow-lg ring-1 ring-surface-200 dark:ring-surface-700 py-1 text-sm">
                          {/* «Помощник админа» и «Сторисмейкер» убраны из меню
                              (решение владельца, 19.09.2026): роли задаются
                              должностью и «Доступами сотрудников», отдельные
                              переключатели только путали. */}
                          {canImpersonate(emp) && (
                            <>
                              <button
                                onClick={() => loginAs(emp)}
                                disabled={!!enteringId}
                                className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-surface-50 dark:hover:bg-surface-700/60 transition-colors disabled:opacity-60"
                              >
                                <LogIn size={14} className="text-primary-500" />
                                <span className="text-surface-700 dark:text-surface-200 font-medium">Войти как</span>
                              </button>
                              <div className="my-1 border-t border-surface-100 dark:border-surface-700" />
                            </>
                          )}
                          <button
                            onClick={() => { setResetPwdEmp(emp); setCustomPwd(''); setActionsFor(null) }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-surface-50 dark:hover:bg-surface-700/60 transition-colors"
                          >
                            <Key size={14} className="text-surface-400" />
                            <span className="text-surface-700 dark:text-surface-200">Сбросить пароль</span>
                          </button>
                          {emp.user?.isBlocked ? (
                            <button
                              onClick={() => { setUnblockId(emp.userId); setActionsFor(null) }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors"
                            >
                              <Unlock size={14} className="text-green-600" />
                              <span className="text-green-700 dark:text-green-400">Разблокировать</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => { setBlockEmp(emp); setActionsFor(null) }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-surface-50 dark:hover:bg-surface-700/60 transition-colors"
                            >
                              <Lock size={14} className="text-surface-400" />
                              <span className="text-surface-700 dark:text-surface-200">Заблокировать</span>
                            </button>
                          )}
                          <div className="my-1 border-t border-surface-100 dark:border-surface-700" />
                          <button
                            onClick={() => { setEditEmp(emp); setActionsFor(null) }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-surface-50 dark:hover:bg-surface-700/60 transition-colors"
                          >
                            <Edit size={14} className="text-surface-400" />
                            <span className="text-surface-700 dark:text-surface-200">Редактировать</span>
                          </button>
                          {canDelete && <button
                            onClick={() => { setDeleteId(emp.id); setActionsFor(null) }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                          >
                            <Trash2 size={14} className="text-red-500" />
                            <span className="text-red-600 dark:text-red-400">Удалить</span>
                          </button>}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 mt-auto pt-3 border-t border-surface-50 dark:border-surface-700">
                <div className="flex items-center gap-1.5 min-w-0">
                {emp.user?.isBlocked ? (
                  <span className="badge bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 flex items-center gap-1 shrink-0">
                    <Ban size={11} /> Заблокирован
                  </span>
                ) : (
                  <EmployeeStatusBadge emp={emp} className="shrink-0" />
                )}
                {/* Контакты — иконками: три строки текста превращались в
                    треть высоты карточки. Наведение показывает адрес,
                    клик открывает почту / звонок / чат. Держим их рядом со
                    статусом, иначе одинокая иконка висит посреди подвала. */}
                <div className="flex items-center gap-0.5" onClick={e => e.stopPropagation()}>
                  {emp.email && (
                    <a
                      href={`mailto:${emp.email}`}
                      title={emp.email}
                      aria-label={`Написать на ${emp.email}`}
                      className="-my-1 p-2 sm:my-0 sm:p-1.5 rounded-md text-surface-400 hover:text-primary-600 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
                    >
                      <Mail size={14} />
                    </a>
                  )}
                  {emp.phone && (
                    <a
                      href={`tel:${String(emp.phone).replace(/[^\d+]/g, '')}`}
                      title={emp.phone}
                      aria-label={`Позвонить ${emp.phone}`}
                      className="-my-1 p-2 sm:my-0 sm:p-1.5 rounded-md text-surface-400 hover:text-primary-600 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
                    >
                      <Phone size={14} />
                    </a>
                  )}
                  {emp.telegram && (
                    <a
                      href={getTelegramUrl(emp.telegram)}
                      target="_blank"
                      rel="noreferrer"
                      title={emp.telegram}
                      aria-label={`Telegram ${emp.telegram}`}
                      className="-my-1 p-2 sm:my-0 sm:p-1.5 rounded-md text-surface-400 hover:text-primary-600 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
                    >
                      <Send size={14} />
                    </a>
                  )}
                  {emp.instagram && (
                    <a
                      href={`https://instagram.com/${emp.instagram.replace('@','')}`}
                      target="_blank"
                      rel="noreferrer"
                      title={emp.instagram}
                      aria-label={`Instagram ${emp.instagram}`}
                      className="-my-1 p-2 sm:my-0 sm:p-1.5 rounded-md text-surface-400 hover:text-primary-600 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
                    >
                      <AtSignIcon />
                    </a>
                  )}
                </div>
                </div>
                <span className="text-xs text-surface-400 dark:text-surface-500 shrink-0">{format(new Date(emp.hireDate), 'dd.MM.yyyy')}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card p-0 overflow-x-auto" style={{ WebkitOverflowScrolling: 'touch' }}>
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-surface-100 dark:border-surface-700">
                <th className="text-left text-xs font-semibold text-surface-500 dark:text-surface-400 px-4 py-3">{t('employees.fullName')}</th>
                <th className="text-left text-xs font-semibold text-surface-500 dark:text-surface-400 px-4 py-3 hidden md:table-cell">{t('employees.position')}</th>
                <th className="text-left text-xs font-semibold text-surface-500 dark:text-surface-400 px-4 py-3 hidden lg:table-cell">{t('employees.department')}</th>
                <th className="text-left text-xs font-semibold text-surface-500 dark:text-surface-400 px-4 py-3 hidden lg:table-cell">Telegram</th>
                <th className="text-left text-xs font-semibold text-surface-500 dark:text-surface-400 px-4 py-3">{t('common.status')}</th>
                {isAdmin && <th className="text-right text-xs font-semibold text-surface-500 dark:text-surface-400 px-4 py-3 whitespace-nowrap">{t('common.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {pagedEmployees.map((emp: any) => (
                <tr key={emp.id} onClick={() => navigate(`/employees/${emp.id}`)} className="border-b border-surface-50 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-700/50 cursor-pointer">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Avatar name={emp.fullName} src={emp.user?.avatar || emp.avatar} size={32} />
                      <div>
                        <span className="text-sm font-medium text-surface-900 dark:text-surface-100">{emp.fullName}</span>
                        {emp.isSubAdmin && <ShieldCheck size={12} className="inline ml-1 text-primary-500" />}
                        {emp.isStoryMaker && <Camera size={12} className="inline ml-1 text-surface-500" aria-label="Сторисмейкер" />}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell text-sm text-surface-600 dark:text-surface-300">{emp.position}{emp.user?.secondaryRole ? ` / ${getRoleLabel(emp.user.secondaryRole)}` : ''}</td>
                  <td className="px-4 py-3 hidden lg:table-cell text-sm text-surface-500 dark:text-surface-400">{emp.department}</td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {emp.telegram && <a href={getTelegramUrl(emp.telegram)} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()} className="text-xs text-primary-500 hover:underline">{emp.telegram}</a>}
                  </td>
                  <td className="px-4 py-3">
                    {emp.user?.isBlocked ? (
                      <span className="badge bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 flex items-center gap-1 w-fit">
                        <Ban size={11} /> Заблокирован
                      </span>
                    ) : (
                      <EmployeeStatusBadge emp={emp} />
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 whitespace-nowrap" onClick={e=>e.stopPropagation()}>
                      <div className="flex gap-1 justify-end">
                        {canEditEmployee(emp) && (
                          <>
                            {canImpersonate(emp) && (
                              <button onClick={() => loginAs(emp)} disabled={!!enteringId} className="p-1.5 hover:bg-surface-50 dark:hover:bg-surface-900/20 rounded-lg text-primary-500 disabled:opacity-60" title="Войти как" aria-label={`Войти как ${emp.fullName}`}>
                                <LogIn size={14} />
                              </button>
                            )}
                            <button onClick={() => { setResetPwdEmp(emp); setCustomPwd('') }} className="p-1.5 hover:bg-surface-50 dark:hover:bg-surface-900/20 rounded-lg text-surface-500" title="Сбросить пароль">
                              <Key size={14} />
                            </button>
                            {emp.user?.isBlocked ? (
                              <button onClick={() => setUnblockId(emp.userId)} className="p-1.5 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg text-green-600" title="Разблокировать">
                                <Unlock size={14} />
                              </button>
                            ) : (
                              <button onClick={() => setBlockEmp(emp)} className="p-1.5 hover:bg-surface-50 dark:hover:bg-surface-900/20 rounded-lg text-surface-500" title="Заблокировать">
                                <Lock size={14} />
                              </button>
                            )}
                            <button onClick={() => setEditEmp(emp)} className="p-1.5 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg"><Edit size={14} className="text-surface-500" /></button>
                            {canDelete && <button onClick={() => setDeleteId(emp.id)} className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-red-400"><Trash2 size={14} /></button>}
                          </>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} total={employees.length} pageSize={PAGE_SIZE} onChange={setPage} />

      <EmployeeForm open={showCreate || !!editEmp} initial={editEmp}
        onClose={() => { setShowCreate(false); setEditEmp(null) }}
        onSubmit={data => editEmp ? updateMut.mutateAsync({ id: editEmp.id, data }) : createMut.mutateAsync(data as any)}
        loading={createMut.isPending || updateMut.isPending} />
      {/* Удаление необратимо — называем человека и говорим, что пропадёт (27.11.2026). */}
      <ConfirmDialog open={!!deleteId} onClose={() => setDeleteId(null)}
        onConfirm={() => deleteMut.mutate(deleteId!)} title="Удалить сотрудника?" danger
        message={`${allEmployees?.find((e: any) => e.id === deleteId)?.fullName || 'Сотрудник'}: учётная запись, комментарии, отчёты и учёт времени удалятся навсегда, а задачи останутся без исполнителя. Если человек просто ушёл — лучше «Заблокировать».`} />

      {/* Block modal */}
      <Modal open={!!blockEmp} onClose={() => { setBlockEmp(null); setBlockReason('') }} title="Заблокировать сотрудника" size="sm">
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-3 bg-surface-50 dark:bg-surface-900/20 rounded-xl">
            <Lock size={18} className="text-surface-500 shrink-0" />
            <p className="text-sm text-surface-800 dark:text-surface-300">
              <strong>{blockEmp?.fullName}</strong> не сможет войти в систему пока вы не разблокируете
            </p>
          </div>
          <div>
            <label className="label mb-1">Причина блокировки (необязательно)</label>
            <textarea
              value={blockReason}
              onChange={e => setBlockReason(e.target.value)}
              rows={3}
              placeholder="Например: нарушение дисциплины, увольнение, отпуск..."
              className="input w-full resize-none"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => { setBlockEmp(null); setBlockReason('') }} className="btn-secondary">Отмена</button>
            <button
              onClick={() => blockEmp?.userId && blockMut.mutate({ userId: blockEmp.userId, reason: blockReason || undefined })}
              disabled={!blockEmp?.userId || blockMut.isPending}
              className="flex items-center gap-2 px-4 py-2 bg-surface-500 hover:bg-surface-600 text-white rounded-xl text-sm font-medium disabled:opacity-50"
            >
              <Lock size={15} /> Заблокировать
            </button>
          </div>
        </div>
      </Modal>

      {/* Unblock confirm */}
      <ConfirmDialog
        open={!!unblockId}
        onClose={() => setUnblockId(null)}
        onConfirm={() => unblockId && unblockMut.mutate(unblockId)}
        title="Разблокировать сотрудника?"
        message="Сотрудник снова сможет войти в систему."
      />

      {/* Reset password modal */}
      <Modal open={!!resetPwdEmp} onClose={() => { setResetPwdEmp(null); setCustomPwd('') }} title="Сбросить пароль" size="sm">
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-3 bg-surface-50 dark:bg-surface-900/20 rounded-xl">
            <Key size={18} className="text-surface-500 shrink-0" />
            <p className="text-sm text-surface-800 dark:text-surface-300">
              Сбросить пароль для <strong>{resetPwdEmp?.fullName}</strong>?<br/>
              <span className="text-xs">Старый пароль перестанет работать</span>
            </p>
          </div>
          <div>
            <label className="label mb-1">Новый пароль (или оставьте пустым для авто-генерации)</label>
            <input
              type="text"
              value={customPwd}
              onChange={e => setCustomPwd(e.target.value)}
              placeholder="Случайный пароль будет сгенерирован"
              className="input w-full"
              minLength={8}
            />
            <p className="text-[10px] text-surface-400 mt-1">Минимум 8 символов</p>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => { setResetPwdEmp(null); setCustomPwd('') }} className="btn-secondary">Отмена</button>
            <button
              onClick={() => resetPwdEmp?.userId && resetPwdMut.mutate({ userId: resetPwdEmp.userId, password: customPwd || undefined })}
              disabled={!resetPwdEmp?.userId || resetPwdMut.isPending || (customPwd.length > 0 && customPwd.length < 8)}
              className="flex items-center gap-2 px-4 py-2 bg-surface-500 hover:bg-surface-600 text-white rounded-xl text-sm font-medium disabled:opacity-50"
            >
              <Key size={15} /> Сбросить
            </button>
          </div>
        </div>
      </Modal>

      {/* Reset result modal — shows the new password */}
      <Modal open={!!resetResult} onClose={() => { setResetResult(null); setPwdCopied(false) }}
        title={resetResult?.kind === 'created' ? 'Сотрудник добавлен' : 'Пароль изменён'} size="sm"
        closeOnBackdropClick={false}>
        {resetResult && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-green-50 dark:bg-green-900/20 rounded-xl">
              <Check size={18} className="text-green-500 shrink-0" />
              <p className="text-sm text-green-800 dark:text-green-300">
                {resetResult.kind === 'created' ? 'Временный пароль для входа' : 'Новый пароль'} для <strong>{resetResult.name}</strong>:
              </p>
            </div>
            <div className="bg-surface-100 dark:bg-surface-800 rounded-xl p-4 border-2 border-dashed border-primary-300 dark:border-primary-700">
              <div className="flex items-center justify-between gap-3">
                <code className="text-lg font-mono font-bold text-primary-700 dark:text-primary-300 select-all break-all">{resetResult.password}</code>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(resetResult.password)
                    setPwdCopied(true)
                    setTimeout(() => setPwdCopied(false), 2000)
                  }}
                  className="shrink-0 p-2 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-lg text-surface-600 dark:text-surface-300"
                  title="Скопировать"
                >
                  {pwdCopied ? <Check size={16} className="text-green-500" /> : <Copy size={16} />}
                </button>
              </div>
            </div>
            <p className="text-xs text-surface-600 dark:text-surface-400 flex items-start gap-1">
              <span>⚠️</span>
              <span>
                Запишите или скопируйте пароль и передайте сотруднику. После закрытия окна вы больше не сможете его увидеть.
                {resetResult.kind === 'created' && ' Пусть сотрудник сменит его в профиле после первого входа.'}
              </span>
            </p>
            <div className="flex justify-end">
              <button onClick={() => { setResetResult(null); setPwdCopied(false) }} className="btn-primary">Закрыть</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function AtSignIcon() { return <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg> }

/** «1 ноября» — для подсказки об отпуске. */
function ruDayMonth(iso: string): string {
  const d = new Date(iso + 'T00:00:00')
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

/** «октябрь» — для «Зарплата за октябрь». */
function ruMonth(ym: string): string {
  const d = new Date(ym + '-01T00:00:00')
  return isNaN(d.getTime()) ? ym : d.toLocaleDateString('ru-RU', { month: 'long' })
}

/** «6 рабочих дней», «1 рабочий день», «3 рабочих дня». */
function workdaysWord(n: number): string {
  if (n % 10 === 1 && n % 100 !== 11) return 'рабочий день'
  if ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) return 'рабочих дня'
  return 'рабочих дней'
}

const VACATION_KINDS = [
  { paid: true, label: 'Оплачиваемый', hint: 'зарплата не меняется, дни видны в ведомости' },
  { paid: false, label: 'За свой счёт', hint: 'дни отпуска вычитаются из зарплаты' },
]

const STATUS_OPTIONS = [
  { value: 'active', label: 'Активный', dot: 'bg-emerald-500', on: 'border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  { value: 'vacation', label: 'В отпуске', dot: 'bg-amber-400', on: 'border-amber-400/70 bg-amber-400/10 text-amber-700 dark:text-amber-300' },
  { value: 'inactive', label: 'Неактивный', dot: 'bg-surface-400', on: 'border-surface-400 bg-surface-100 dark:bg-surface-700 text-surface-700 dark:text-surface-200' },
]

/** Статус в карточке и таблице; «В отпуске» — с датой «до 15 ноября». */
function EmployeeStatusBadge({ emp, className }: { emp: any; className?: string }) {
  const { t } = useTranslation()
  if (emp.status === 'vacation') {
    return (
      <span className={clsx('badge bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300 whitespace-nowrap', className)}
        title={emp.vacationUntil ? `Отпуск${emp.vacationFrom ? ` с ${ruDayMonth(String(emp.vacationFrom).slice(0, 10))}` : ''} по ${ruDayMonth(String(emp.vacationUntil).slice(0, 10))}` : undefined}>
        В отпуске{emp.vacationUntil ? ` · до ${String(emp.vacationUntil).slice(8, 10)}.${String(emp.vacationUntil).slice(5, 7)}` : ''}
      </span>
    )
  }
  return <span className={clsx('badge', emp.status === 'active' ? 'status-done' : 'status-cancelled', className)}>{emp.status === 'active' ? t('common.active') : t('common.inactive')}</span>
}

interface EmployeeFormProps {
  open: boolean
  onClose: () => void
  onSubmit: (data: Record<string, unknown>) => void
  initial: import('@/types/entities').Employee | null
  loading: boolean
}

function EmployeeForm({ open, onClose, onSubmit, initial, loading }: EmployeeFormProps) {
  const { register, handleSubmit, reset, setValue, setError, control, formState: { errors } } = useForm()
  const { t } = useTranslation()
  const actor = useAuthStore(s => s.user)
  const actorRole = actor?.role
  const isFounderActor = actorRole === 'founder'
  // Суммы отпуска — из ведомости, их видит только тот, кому открыты финансы.
  const canSeeFinance = !!actor && userCan(actor as any, 'finance.manage')
  // Вторую роль могут назначать только admin / founder / co_founder.
  const canAssignSecondRole = ['admin', 'founder'].includes(actorRole || '')

  useEffect(() => {
    if (initial) {
      reset({ fullName: initial.fullName||'', position: initial.position||'',
        email: initial.email||'', phone: initial.phone||'', telegram: initial.telegram ? (initial.telegram.startsWith('@') ? initial.telegram : '@' + initial.telegram) : '@', instagram: initial.instagram||'',
        birthDate: initial.birthDate ? new Date(initial.birthDate).toISOString().split('T')[0] : '',
        hireDate: initial.hireDate ? new Date(initial.hireDate).toISOString().split('T')[0] : '', status: initial.status||'active', bio: initial.bio||'',
        vacationFrom: initial.vacationFrom ? String(initial.vacationFrom).slice(0, 10) : '',
        vacationUntil: initial.vacationUntil ? String(initial.vacationUntil).slice(0, 10) : '',
        vacationPaid: !!initial.vacationPaid,
        secondaryRole: initial.user?.secondaryRole || '' })
    } else {
      reset({ fullName:'', position:'', email:'', phone:'', telegram:'@', instagram:'', birthDate:'', hireDate:'', status:'active', bio:'', secondaryRole:'', vacationFrom:'', vacationUntil:'', vacationPaid: false })
    }
  }, [initial, open, reset])

  // Отпуск: сколько дней и когда статус вернётся сам.
  const status = useWatch({ control, name: 'status' }) as string | undefined
  const vacationFrom = useWatch({ control, name: 'vacationFrom' }) as string | undefined
  const vacationUntil = useWatch({ control, name: 'vacationUntil' }) as string | undefined
  const vacationInfo = (() => {
    if (status !== 'vacation' || !vacationUntil) return null
    const from = vacationFrom || new Date().toLocaleDateString('en-CA')
    if (vacationUntil < from) return null
    const days = Math.round((Date.parse(vacationUntil) - Date.parse(from)) / 86400000) + 1
    const back = new Date(Date.parse(vacationUntil) + 86400000).toISOString().slice(0, 10)
    const word = days % 10 === 1 && days % 100 !== 11 ? 'день' : [2, 3, 4].includes(days % 10) && ![12, 13, 14].includes(days % 100) ? 'дня' : 'дней'
    return { from, until: vacationUntil, days, daysWord: word, fromLabel: ruDayMonth(from), untilLabel: ruDayMonth(vacationUntil), backLabel: ruDayMonth(back) }
  })()
  const vacationPaid = !!useWatch({ control, name: 'vacationPaid' })
  // Сколько отпуск стоит по месяцам: оклад ÷ рабочие дни месяца по графику ×
  // рабочие дни отпуска. В зарплату само не идёт — ведомость подскажет.
  const { data: vacationCost } = useQuery({
    queryKey: ['finance', 'vacationPreview', initial?.userId, vacationInfo?.from, vacationInfo?.until],
    queryFn: () => financeApi.vacationPreview({ userId: initial!.userId!, from: vacationInfo!.from, until: vacationInfo!.until }),
    enabled: open && canSeeFinance && !!initial?.userId && !!vacationInfo,
    staleTime: 60_000,
    retry: false,
  })

  const handleTelegramChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value
    if (!val.startsWith('@')) val = '@' + val.replace(/@/g, '')
    setValue('telegram', val, { shouldValidate: true })
  }

  const handleEmailBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const val = e.target.value.trim()
    if (val && !val.includes('@')) setValue('email', val + '@gmail.com', { shouldValidate: true })
  }

  const submit = async (data: any) => {
    // Map position label → role enum value
    const positionToRoleMap: Record<string, string> = {
      'SMM специалист': 'smm_specialist',
      'Руководитель SMM': 'smm_director',
      'Видеограф': 'videographer',
      'Монтажёр-дизайнер': 'video_editor',
      'Продюсер': 'producer',
      'Проверяющий сторис': 'stories_checker',
      'Таргетолог': 'targetologist',
      'Менеджер продаж (СММ)': 'sales_manager_smm',
      'Менеджер продаж (Разработка)': 'sales_manager_dev',
      'Проект-менеджер (Разработка)': 'pm_dev',
      'Разработчик': 'developer',
      'Сотрудник': 'employee',
      'Основатель': 'founder',
      'Администратор': 'admin',
    }
    const role = positionToRoleMap[data.position]
    try {
      await onSubmit({ fullName: data.fullName, position: data.position, department: 'Общий',
        email: data.email, phone: data.phone, telegram: data.telegram !== '@' ? data.telegram : undefined,
        instagram: data.instagram||undefined, birthDate: data.birthDate||null, hireDate: data.hireDate, status: data.status, bio: data.bio||undefined,
        // Отпуск «с — по»: без «с» — с сегодняшнего дня (сервер подставит).
        vacationFrom: data.status === 'vacation' ? (data.vacationFrom || null) : null,
        vacationUntil: data.status === 'vacation' ? (data.vacationUntil || null) : null,
        vacationPaid: data.status === 'vacation' ? !!data.vacationPaid : false,
        ...(role && { role }),
        // Вторая роль: отправляем только если актёр вправе её менять.
        // '' → бэк снимет вторую роль; undefined → поле не трогается.
        ...(canAssignSecondRole ? { secondaryRole: data.secondaryRole || '' } : {}) })
    } catch (e: any) {
      // Сервер отдаёт строку, а при ошибке проверки полей — список строк.
      const raw = e?.response?.data?.message
      const msg: string = Array.isArray(raw) ? raw.join('; ') : String(raw || '')
      if (msg.toLowerCase().includes('email')) {
        setError('email', { message: 'Этот email уже используется' })
      } else if (msg.toLowerCase().includes('телефон') || msg.toLowerCase().includes('phone')) {
        setError('phone', { message: 'Этот номер уже используется' })
      } else if (msg) {
        toast.error(msg)
      }
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={initial ? t('common.edit') : t('employees.add')} size="lg">
      <form onSubmit={handleSubmit(submit)} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="label">{t('employees.fullName')} *</label>
            <input {...register('fullName', { required: 'Обязательное поле' })} className={`input ${errors.fullName ? 'border-red-400' : ''}`} />
            {errors.fullName && <p className="text-xs text-red-400 mt-1">{String(errors.fullName.message)}</p>}
          </div>
          <div className="sm:col-span-2">
            <label className="label">{t('employees.position')} *</label>
            <select {...register('position', { required: 'Выберите должность' })} className={`input ${errors.position ? 'border-red-400' : ''}`}>
              <option value="">Выберите должность</option>
              {[
                'Руководитель SMM',
                'SMM специалист',
                'Видеограф',
                'Монтажёр-дизайнер',
                'Продюсер',
                'Проверяющий сторис',
                'Таргетолог',
                'Менеджер продаж (СММ)',
                'Менеджер продаж (Разработка)',
                'Проект-менеджер (Разработка)',
                'Разработчик',
                'Администратор',
                'Основатель',
              ]
                .filter(p => isFounderActor || p !== 'Основатель' || p === initial?.position)
                // Должность не из списка (вписана раньше текстом) остаётся вариантом
                // (27.11.2026): иначе карточку не сохранить, не сменив её человеку.
                .concat(initial?.position ? [initial.position] : [])
                .filter((p, i, all) => all.indexOf(p) === i)
                .map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            {errors.position && <p className="text-xs text-red-400 mt-1">{String(errors.position.message)}</p>}
          </div>
          {/* Вторая (дополнительная) роль — например «Видеограф / Монтажёр-дизайнер».
              Видна и назначается только admin / founder.
              Права сотрудника = объединение обеих ролей. */}
          {canAssignSecondRole && (
          <div className="sm:col-span-2">
            <label className="label">Дополнительная роль</label>
            <select {...register('secondaryRole')} className="input">
              <option value="">— Нет —</option>
              <option value="smm_specialist">SMM специалист</option>
              <option value="videographer">Видеограф</option>
              <option value="video_editor">Монтажёр-дизайнер</option>
              <option value="producer">Продюсер</option>
              <option value="stories_checker">Проверяющий сторис</option>
              <option value="targetologist">Таргетолог</option>
              <option value="developer">Разработчик</option>
              <option value="smm_director">Руководитель SMM</option>
              <option value="sales_manager_smm">Менеджер продаж (СММ)</option>
              <option value="sales_manager_dev">Менеджер продаж (Разработка)</option>
              <option value="dev_director">Руководитель разработки</option>
              <option value="pm_dev">Проект-менеджер (Разработка)</option>
              <option value="employee">Сотрудник</option>
            </select>
            <p className="text-[11px] text-surface-400 mt-1">
              Сотрудник получит права обеих ролей и появится в обеих группах исполнителей — например «Видеограф / Монтажёр-дизайнер».
            </p>
          </div>
          )}
          <div>
            <label className="label">{t('employees.email')} *</label>
            <input type="email" {...register('email', { required: 'Обязательное поле' })} onBlur={handleEmailBlur} placeholder="username" className={`input ${errors.email ? 'border-red-400' : ''}`} />
            {errors.email && <p className="text-xs text-red-400 mt-1">{String(errors.email.message)}</p>}
          </div>
          <div>
            <label className="label">{t('employees.phone')} *</label>
            <input {...register('phone', { required: 'Обязательное поле' })} className={`input ${errors.phone ? 'border-red-400' : ''}`} placeholder="+992..." />
            {errors.phone && <p className="text-xs text-red-400 mt-1">{String(errors.phone.message)}</p>}
          </div>
          <div>
            <label className="label">Telegram *</label>
            <input {...register('telegram', { required: 'Обязательное поле', validate: v => v !== '@' || 'Введите username' })}
              onChange={handleTelegramChange} className={`input ${errors.telegram ? 'border-red-400' : ''}`} placeholder="@username" />
            {errors.telegram && <p className="text-xs text-red-400 mt-1">{String(errors.telegram.message)}</p>}
          </div>
          <CollapsibleField label="Instagram" defaultOpen={!!initial?.instagram} hint={initial?.instagram || ''}>
            <input {...register('instagram')} className="input" placeholder="@username" />
          </CollapsibleField>
          <CollapsibleField label="День рождения" defaultOpen={!!initial?.birthDate} hint={initial?.birthDate ? String(initial.birthDate).slice(0, 10) : ''}>
            <Controller name="birthDate" control={control}
              render={({ field }) => <DatePicker value={(field.value as string) || ''} onChange={field.onChange} startYear={1940} />} />
          </CollapsibleField>
          <div>
            <label className="label">{t('employees.hireDate')} *</label>
            <Controller name="hireDate" control={control} rules={{ required: 'Обязательное поле' }}
              render={({ field }) => <DatePicker value={(field.value as string) || ''} onChange={field.onChange} />} />
            {errors.hireDate && <p className="text-xs text-red-400 mt-1">{String(errors.hireDate.message)}</p>}
          </div>
          <div className="sm:col-span-2">
            <label className="label">{t('common.status')}</label>
            <Controller name="status" control={control}
              render={({ field }) => (
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('common.status')}>
                  {STATUS_OPTIONS.map(o => (
                    <button key={o.value} type="button" role="radio" aria-checked={field.value === o.value}
                      onClick={() => field.onChange(o.value)}
                      className={clsx('h-11 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors',
                        field.value === o.value ? o.on : 'border-surface-200 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700/40')}>
                      <span className={clsx('w-2 h-2 rounded-full', o.dot)} />{o.label}
                    </button>
                  ))}
                </div>
              )} />
          </div>
          {status === 'vacation' && (
            <>
              <div>
                <label className="label">В отпуске с</label>
                <Controller name="vacationFrom" control={control}
                  render={({ field }) => <DatePicker value={(field.value as string) || ''} onChange={field.onChange} />} />
              </div>
              <div>
                <label className="label">по (включительно) *</label>
                <Controller name="vacationUntil" control={control} rules={{ validate: v => status !== 'vacation' || !!v || 'Укажите, по какое число' }}
                  render={({ field }) => <DatePicker value={(field.value as string) || ''} onChange={field.onChange} />} />
                {errors.vacationUntil && <p className="text-xs text-red-400 mt-1">{String(errors.vacationUntil.message)}</p>}
              </div>
              <div className="sm:col-span-2">
                <label className="label">Отпуск</label>
                <Controller name="vacationPaid" control={control}
                  render={({ field }) => (
                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Отпуск">
                      {VACATION_KINDS.map(o => {
                        const on = !!field.value === o.paid
                        return (
                          <button key={o.label} type="button" role="radio" aria-checked={on}
                            onClick={() => field.onChange(o.paid)}
                            className={clsx('rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                              on ? 'border-amber-400/70 bg-amber-400/10' : 'border-surface-200 dark:border-surface-600 hover:bg-surface-50 dark:hover:bg-surface-700/40')}>
                            <b className={clsx('block text-sm font-semibold', on ? 'text-amber-700 dark:text-amber-300' : 'text-surface-800 dark:text-surface-100')}>{o.label}</b>
                            <span className="block text-xs text-surface-500 dark:text-surface-400 mt-0.5">{o.hint}</span>
                          </button>
                        )
                      })}
                    </div>
                  )} />
              </div>
              {vacationInfo && (
                <div className="sm:col-span-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3.5 py-3 text-sm leading-relaxed text-surface-700 dark:text-amber-100/90">
                  <b className="text-amber-600 dark:text-amber-300">
                    {vacationInfo.days} {vacationInfo.daysWord}{vacationCost ? ` (${vacationCost.workdays} ${vacationCost.workdays % 10 === 1 && vacationCost.workdays % 100 !== 11 ? 'рабочий' : 'рабочих'})` : ''}.
                  </b>{' '}
                  С {vacationInfo.fromLabel} по {vacationInfo.untilLabel} у сотрудника в CRM будет открыт только профиль.{' '}
                  <b className="text-amber-600 dark:text-amber-300">{vacationInfo.backLabel}</b> статус сам вернётся в «Активный». Дни отпуска сами отметятся в табеле.
                  {!vacationPaid && !!vacationCost?.months.length && (
                    <div className="grid grid-cols-2 gap-2 mt-2.5">
                      {vacationCost.months.map(m => (
                        <div key={m.ym} className="rounded-lg bg-white/80 dark:bg-surface-800 px-3 py-2 leading-snug">
                          <span className="block text-xs text-surface-500 dark:text-surface-400">Зарплата за {ruMonth(m.ym)}</span>
                          {m.amount != null && <b className="block text-base text-red-500 dark:text-red-300 tabular-nums">− {m.amount.toLocaleString('ru-RU')} с.</b>}
                          <span className="block text-xs text-surface-500 dark:text-surface-400">{m.days} {workdaysWord(m.days)} из {m.monthWorkdays}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={onClose} className="btn-secondary">{t('common.cancel')}</button>
          <button type="submit" disabled={loading} className="btn-primary">{initial ? t('common.save') : t('employees.add')}</button>
        </div>
      </form>
    </Modal>
  )
}
