import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { LayoutGrid, List, Plus, Search } from 'lucide-react'
import { ConfirmDialog, EmptyState } from '@/components/ui'
import { ACTIVE_STATUSES, ALL_STAGES, nextStage, normalizeStatus } from '@/lib/salesStages'
import { useHistoryOverlay } from '@/lib/navMemory'
import { usePatchUrl, useUrlFlag, useUrlNumber, useUrlState } from '@/lib/urlState'
import { useAuthStore } from '@/store/auth.store'
import { clientBasesOf } from '@/lib/permissions'
import { isSalesMenuUser } from '@/components/layout/navItems'
import type { LeadListParams, LeadStats, LeadStatus, SalesLead } from '@/types/sales'
import LeadDrawer from '@/components/sales/LeadDrawer'
import LeadCreateModal from '@/components/sales/LeadCreateModal'
import CallSheet from '@/components/sales/CallSheet'
import ResultSheet from '@/components/sales/ResultSheet'
import HandoffModal from '@/components/sales/HandoffModal'
import LostReasonModal from '@/components/sales/LostReasonModal'
import { useIsDesktop } from '@/components/sales/salesHooks'
import { formatMoney, isTopRole } from '@/components/sales/leadUtils'
import {
  BASE_FEATURES, BASE_FORM, LeadBaseContext, canWorkLeadIn, leadApiOf, leadKeysOf, type LeadBase,
} from '@/components/sales/leadBase'
import ClientsFilters from './ClientsFilters'
import ClientsBoard, { BoardSkeleton } from './ClientsBoard'
import ClientsList, { ListSkeleton } from './ClientsList'
import {
  LIST_SORTS, byCreatedDesc, chipCounts, defaultListSort, hasFilters, listSortOf, matchBoard, sourceKey, summaryOf,
  type DueFilter, type ListSort, type Summary,
} from './boardFilters'
import { useClientsActions } from './useClientsActions'
import SalesClientsFilters, { type SalesFilterValue } from './SalesClientsFilters'
import SalesClientsList from './SalesClientsList'
import { isStepUndefined, matchStage, sortLeads } from './salesList'
import { useKeepRowInPlace } from './keepRowInPlace'

// Полная форма лида живёт в components/sales; экспорт отсюда оставлен для
// старых импортов (Директ импортировал ClientForm со страницы).
export { ClientForm } from '@/components/sales/ClientForm'

const PAGE_SIZE = 20
const VIEWS = ['board', 'list'] as const
const OWNERS = ['me', 'all'] as const
const DUES: readonly DueFilter[] = ['', 'overdue', 'today', 'none']
const STAGE_FILTERS: readonly string[] = ['', 'all', 'active', ...ALL_STAGES.map(s => s.value)]
const LEGACY_ACTIVE = ['negotiating', 'on_hold', 'unknown']

/**
 * «Клиенты» (15.11.2026, макеты «Единая воронка» и «Клиенты» на телефоне).
 * Одна воронка вместо двух (база + онбординг): вид «Воронка» — доска по
 * этапам, вид «Список» — серверная пагинация с сортировкой по ближайшему
 * действию. Лид открывается в карточке справа (на телефоне — шторкой);
 * ?lead=<id> (и старое ?id=<id>) открывает её сразу — так ведут
 * уведомления, Календарь, Директ и окно дублей.
 * Фильтры, вид и страница — в адресе: «Назад» возвращает список как был.
 *
 * Две базы (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md): /clients — «База
 * WeBrand» (как было), /clients/samad — «База Samad» (base="samad"). Страница,
 * карточка и окна одни; база уходит в них контекстом LeadBaseContext, а с
 * ней — адреса /samad-clients/* и свои ключи кэша. key={base} — при переходе
 * между базами страница собирается заново, ничего не переносится.
 */
export default function ClientsPage({ base = 'webrand' }: { base?: LeadBase }) {
  return (
    <LeadBaseContext.Provider value={base}>
      <ClientsBody key={base} base={base} />
    </LeadBaseContext.Provider>
  )
}

function ClientsBody({ base }: { base: LeadBase }) {
  const user = useAuthStore(s => s.user)
  const top = isTopRole(user)
  const api = leadApiOf(base)
  const keys = leadKeysOf(base)
  const features = BASE_FEATURES[base]
  const samad = base === 'samad'
  // «Все» — руководству (и тем, кому раздел открыт доступом без роли
  // продаж: своих лидов у них нет). МП видит только свои.
  // «Мои / Все» — у всех (16.11.2026): менеджер, как и до обновления, видит
  // всю базу своего направления (и старые лиды без владельца), а «Мои» —
  // только свои. Чужой лид открывается на просмотр, ничейный можно взять.
  const canSeeAll = true
  // Решение владельца 25.12.2026 (макет «Клиенты для менеджеров продаж»):
  // у менеджера продаж свой, упрощённый экран — вкладки «Все / Мои»,
  // поиск и одна кнопка «Фильтры», таблица из пяти колонок без красного,
  // «Показать ещё» вместо страниц. У основателя и руководителей — как было.
  // Тот же круг, что у короткого меню (isSalesMenuUser): директор или
  // SMM-специалист со второй ролью продаж видит прежний экран.
  const sales = isSalesMenuUser(user)
  const bases = clientBasesOf(user)
  const bothBases = sales && bases.webrand && bases.samad
  const desktop = useIsDesktop()
  const patchUrl = usePatchUrl()
  const patchRef = useRef(patchUrl)
  patchRef.current = patchUrl

  // По умолчанию — список всей базы (16.11.2026): воронка показывает только
  // сделки в работе, и после обновления казалось, что база «пропала».
  const [view, setView] = useUrlState<'board' | 'list'>('view', 'list', VIEWS)
  const [ownerRaw] = useUrlState<'me' | 'all'>('owner', canSeeAll ? 'all' : 'me', OWNERS)
  const owner: 'me' | 'all' = canSeeAll ? ownerRaw : 'me'
  const [dueRaw] = useUrlState<DueFilter>('due', '', DUES)
  // У менеджера фильтра по сроку («Просрочено», «Сегодня») нет (25.12.2026).
  const due: DueFilter = sales ? '' : dueRaw
  // «Шаг не определён» — прошедший срок или нет шага; только у менеджера.
  const [noStepRaw] = useUrlFlag('nostep')
  const noStep = sales && noStepRaw
  const [source] = useUrlState<string>('source', '')
  const [hold] = useUrlFlag('hold')
  const [callFlag] = useUrlFlag('callRequested')
  const [stage] = useUrlState<string>('stage', '', STAGE_FILTERS)
  const [pageRaw, setPage] = useUrlNumber('page', 1)
  const page = Math.max(1, pageRaw)
  // Порядок списка (05.12.2026): по умолчанию «Сначала новые» — добавленный
  // лид сразу первый; с фильтром по сроку — по ближайшему делу.
  const [sortRaw] = useUrlState<string>('sort', '')
  const sort: ListSort = listSortOf(sortRaw, due)
  // Только что созданный лид: подсвечен в списке и первый в колонке доски.
  const [freshId, setFreshId] = useState<string | null>(null)
  useEffect(() => {
    if (!freshId) return
    const t = window.setTimeout(() => setFreshId(null), 15_000)
    return () => window.clearTimeout(t)
  }, [freshId])

  // Поиск печатает своим состоянием, в адрес (?q=) уходит после паузы —
  // иначе каждая буква перерисовывала бы список и дёргала сервер.
  const [qUrl] = useUrlState<string>('q', '')
  const [search, setSearch] = useState(qUrl)
  const lastQ = useRef(qUrl)
  useEffect(() => {
    if (qUrl !== lastQ.current) { lastQ.current = qUrl; setSearch(qUrl) }
  }, [qUrl])
  useEffect(() => {
    const next = search.trim()
    if (next === lastQ.current) return
    const t = setTimeout(() => { lastQ.current = next; patchRef.current({ q: next || null, page: null }) }, 250)
    return () => clearTimeout(t)
  }, [search])

  // ── Карточка лида ──────────────────────────────────────────────────
  const [openId, setOpenIdRaw] = useState<string | null>(null)
  // Открытие/закрытие карточки сужает/расширяет список — строка клиента
  // остаётся на том же месте экрана (27.12.2026, keepRowInPlace.ts).
  const pageRef = useRef<HTMLDivElement>(null)
  const keepRow = useKeepRowInPlace(pageRef, openId)
  const openIdRef = useRef(openId)
  openIdRef.current = openId
  const setOpenId = (id: string | null) => {
    if (id !== openIdRef.current) keepRow(id ?? openIdRef.current)
    setOpenIdRaw(id)
  }
  // «Назад» на телефоне закрывает карточку, а не уходит со страницы.
  useHistoryOverlay('lead', openId, v => setOpenId(v))
  // ?lead= / ?id= из уведомлений: сначала убираем параметр из адреса
  // (F5 не откроет снова), а карточку открываем следующим шагом — чтобы
  // открытие легло отдельным шагом истории и «Назад» закрывал её с первого раза.
  const [params] = useSearchParams()
  const deepId = params.get('lead') || params.get('id')
  const pendingDeep = useRef<string | null>(null)
  useEffect(() => {
    if (deepId) {
      pendingDeep.current = deepId
      patchRef.current({ lead: null, id: null })
    } else if (pendingDeep.current) {
      const id = pendingDeep.current
      pendingDeep.current = null
      setOpenId(id)
    }
  }, [deepId])

  // ── Данные ─────────────────────────────────────────────────────────
  // Доска грузится всегда: из неё же — счётчики чипов и сводка шапки
  // (в своей области «Мои/Все», а не по всему направлению).
  const boardQ = useQuery({
    queryKey: keys.board({ owner }),
    queryFn: () => api.board({ owner }),
    staleTime: 30_000,
  })
  const statsQ = useQuery<LeadStats>({ queryKey: keys.stats, queryFn: () => api.stats(), staleTime: 60_000 })

  const listParams: LeadListParams = {
    owner,
    search: qUrl || undefined,
    due: due || undefined,
    source: source || undefined,
    hold: hold ? '1' : undefined,
    // Пусто — все этапы (как раньше в «Базе клиентов»), «active» — только в работе.
    status: stage === '' || stage === 'all' ? undefined : stage === 'active' ? ACTIVE_STATUSES.join(',') : stage,
    page,
    pageSize: PAGE_SIZE,
    sort,
  }
  // «К звонку» сервер списком не фильтрует — берём отмеченных из доски.
  // «Шаг не определён» (просрочено + без шага) — тоже из доски (25.12.2026).
  const fromBoard = callFlag || noStep
  const listOn = view === 'list' && !fromBoard
  const listQ = useQuery({
    queryKey: keys.list(listParams),
    queryFn: () => api.page(listParams),
    placeholderData: keepPreviousData,
    enabled: listOn && !sales,
  })
  // Менеджер: «Показать ещё» догружает следующую страницу к уже показанным.
  const moreParams: LeadListParams = { ...listParams, page: undefined, pageSize: PAGE_SIZE }
  const moreQ = useInfiniteQuery({
    queryKey: keys.list({ ...moreParams, more: true }),
    queryFn: ({ pageParam }) => api.page({ ...moreParams, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.items.length, 0)
      return last.items.length > 0 && loaded < last.total ? all.length + 1 : undefined
    },
    placeholderData: keepPreviousData,
    enabled: listOn && sales,
  })
  // Числа «N в базе · M ваших» и на вкладках «Все / Мои» — без фильтров.
  const countParams = (o: 'me' | 'all'): LeadListParams => ({ owner: o, page: 1, pageSize: 10 })
  const allCountQ = useQuery({
    queryKey: keys.list({ ...countParams('all'), count: true }),
    queryFn: () => api.page(countParams('all')),
    staleTime: 60_000,
    enabled: sales,
  })
  const myCountQ = useQuery({
    queryKey: keys.list({ ...countParams('me'), count: true }),
    queryFn: () => api.page(countParams('me')),
    staleTime: 60_000,
    enabled: sales,
  })
  // Список из доски у менеджера тоже показывается порциями.
  const [boardLimit, setBoardLimit] = useState(PAGE_SIZE)
  useEffect(() => {
    const d = listQ.data
    if (listOn && d && d.items.length === 0 && d.total > 0 && page > 1) setPage(1)
  }, [listOn, listQ.data, page, setPage])

  const boardItems = boardQ.data ?? []
  const filters = { q: qUrl, due, source, hold, callRequested: callFlag }
  const filtersActive = hasFilters(filters) || (view === 'list' && !!stage) || noStep
  const visible = useMemo(() => boardItems.filter(l => matchBoard(l, filters) && (!noStep || isStepUndefined(l))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boardItems, qUrl, due, source, hold, callFlag, noStep])
  useEffect(() => { setBoardLimit(PAGE_SIZE) }, [owner, qUrl, source, hold, callFlag, noStep, stage, sort])
  const counts = boardQ.data ? chipCounts(boardQ.data) : null
  const sources = useMemo(() => {
    // Один вариант на источник без учёта регистра — подпись из справочника.
    const map = new Map<string, string>()
    for (const v of [...BASE_FORM[base].sources, ...boardItems.map(l => l.leadSource || ''), source]) {
      const key = sourceKey(v)
      if (key && !map.has(key)) map.set(key, v.trim())
    }
    return Array.from(map.values())
  }, [boardItems, source, base])

  const summary: Summary | null = boardQ.data
    ? summaryOf(boardQ.data)
    : statsQ.data
      ? {
          inWork: [...ACTIVE_STATUSES, ...LEGACY_ACTIVE].reduce((a, s) => a + (statsQ.data!.byStatus?.[s] || 0), 0),
          potential: Number(statsQ.data.totalPotential ?? statsQ.data.openPotential ?? 0),
          forecast: Number(statsQ.data.forecast ?? NaN),
        }
      : null

  // ── Действия ───────────────────────────────────────────────────────
  const { move, hold: holdMut, remove, callRequest } = useClientsActions(base)
  const [showCreate, setShowCreate] = useState(false)
  const [callLead, setCallLead] = useState<SalesLead | null>(null)
  const [handoffLead, setHandoffLead] = useState<SalesLead | null>(null)
  const [lostLead, setLostLead] = useState<SalesLead | null>(null)
  const [deleteLead, setDeleteLead] = useState<SalesLead | null>(null)

  // «→» и перетаскивание — по своим лидам и лидам без владельца; чужие в
  // «Все» — вид для просмотра (руководство действует из карточки).
  const canMove = (l: SalesLead) => canWorkLeadIn(base, user, l) && (!l.ownerId || l.ownerId === user?.id)
  // «Выиграно» в базе WeBrand — через «Передать в работу»; в Samad передачи
  // нет (19.12.2026) — просто этап.
  const win = (l: SalesLead) => {
    if (features.handoff) setHandoffLead(l)
    else move.mutate({ id: l.id, status: 'won' })
  }
  const advance = (l: SalesLead) => {
    const next = nextStage(l.status)
    if (next) move.mutate({ id: l.id, status: next.value })
    else if (normalizeStatus(l.status) === 'contract') win(l)
  }
  const dropTo = (l: SalesLead, to: LeadStatus) => {
    if (to === 'won') win(l)
    else if (to === 'lost') setLostLead(l)
    else move.mutate({ id: l.id, status: to })
  }
  const resetFilters = () => {
    setSearch('')
    lastQ.current = ''
    patchUrl({ q: null, due: null, source: null, hold: null, callRequested: null, stage: null, nostep: null, page: null })
  }
  // «Фильтры» менеджера: всё выбранное в окне — разом в адрес.
  const applySalesFilters = (v: SalesFilterValue) => patchUrl({
    stage: v.stage || null,
    source: v.source || null,
    sort: v.sort === 'created' ? null : v.sort,
    hold: v.hold ? '1' : null,
    callRequested: v.callRequested ? '1' : null,
    nostep: v.noStep ? '1' : null,
    page: null,
  })
  const open = (l: SalesLead) => setOpenId(l.id)
  // Лид создан — показать его первым: страница 1, «Сначала новые», без
  // фильтров, которые могли бы его спрятать. Вид (список/доска) не трогаем.
  const onCreated = (lead: SalesLead) => {
    setFreshId(lead.id)
    setSearch('')
    lastQ.current = ''
    patchUrl({
      q: null, due: null, source: null, hold: null, callRequested: null, stage: null, sort: null, nostep: null, page: null,
      // В «Моих» чужой лид (руководство создало на менеджера) не виден.
      ...(owner === 'me' && lead.ownerId && lead.ownerId !== user?.id ? { owner: null } : {}),
    })
  }

  const listHandlers = {
    onOpen: open,
    onCall: (l: SalesLead) => setCallLead(l),
    onToggleHold: (l: SalesLead) => holdMut.mutate({ id: l.id, onHold: !l.onHold }),
    onDelete: (l: SalesLead) => setDeleteLead(l),
    onCallRequest: (ids: string[], flag: boolean) => callRequest.mutate({ ids, flag }),
  }

  // ── Отрисовка ──────────────────────────────────────────────────────
  const searchBox = (
    <div className="relative min-w-0 flex-1">
      <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
      <label htmlFor="clients-search" className="sr-only">Поиск клиентов</label>
      <input
        id="clients-search"
        type="search"
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder={sales ? 'Название, телефон, Instagram' : 'Название, телефон, Instagram, сфера'}
        className={clsx('input pl-9', sales && 'max-lg:min-h-[44px]')}
      />
    </div>
  )
  const nothingFound = (
    <EmptyState
      title="Ничего не найдено"
      description="Попробуйте изменить поиск или фильтры."
      action={<button type="button" onClick={resetFilters} className="btn-secondary min-h-[44px]">Сбросить фильтры</button>}
    />
  )
  const noLeads = samad ? (
    // База Samad начинается с нуля (19.12.2026): короткая подсказка, как начать.
    <EmptyState
      title={owner === 'me' ? 'У вас пока нет клиентов' : 'В базе Samad пока нет клиентов'}
      description="Добавьте первого застройщика: хватит названия и телефона, остальное можно дописать позже."
      action={<button type="button" onClick={() => setShowCreate(true)} className="btn-primary min-h-[44px]"><Plus size={16} aria-hidden="true" /> Добавить клиента</button>}
    />
  ) : (
    <EmptyState
      title={owner === 'me' ? 'У вас пока нет лидов' : 'Пока нет лидов'}
      description="Добавьте первого клиента — дальше воронка подскажет следующий шаг."
      action={<button type="button" onClick={() => setShowCreate(true)} className="btn-primary min-h-[44px]"><Plus size={16} aria-hidden="true" /> Новый лид</button>}
    />
  )

  let content: ReactNode
  if (sales && view === 'list') {
    if (fromBoard) {
      if (boardQ.isPending) content = <ListSkeleton />
      else if (boardQ.isError) content = <LoadError onRetry={() => boardQ.refetch()} />
      else {
        const rows = sortLeads(visible.filter(l => matchStage(l, stage)), sort)
        content = rows.length === 0 ? nothingFound : (
          <SalesClientsList items={rows.slice(0, boardLimit)} total={rows.length} fetching={boardQ.isFetching}
            freshId={freshId} onOpen={open} onCall={l => setCallLead(l)}
            hasMore={rows.length > boardLimit} onMore={() => setBoardLimit(n => n + PAGE_SIZE)} loadingMore={false} />
        )
      }
    } else {
      const pages = moreQ.data?.pages
      if (moreQ.isError) content = <LoadError onRetry={() => moreQ.refetch()} />
      else if (!pages) content = <ListSkeleton />
      else {
        // Между догрузками порядок мог сдвинуться — один лид показываем один раз.
        const seen = new Set<string>()
        const items = pages.flatMap(p => p.items).filter(l => (seen.has(l.id) ? false : (seen.add(l.id), true)))
        const total = pages[pages.length - 1]?.total ?? items.length
        content = items.length === 0 ? (filtersActive ? nothingFound : noLeads) : (
          <SalesClientsList items={items} total={Math.max(total, items.length)} fetching={moreQ.isFetching}
            freshId={freshId} onOpen={open} onCall={l => setCallLead(l)}
            hasMore={!!moreQ.hasNextPage} onMore={() => moreQ.fetchNextPage()} loadingMore={moreQ.isFetchingNextPage} />
        )
      }
    }
  } else if (view === 'board' || callFlag) {
    if (boardQ.isPending) content = view === 'board' ? <BoardSkeleton /> : <ListSkeleton />
    else if (boardQ.isError) content = <LoadError onRetry={() => boardQ.refetch()} />
    else if (boardItems.length === 0 && !filtersActive) content = noLeads
    else if (visible.length === 0 && filtersActive) content = nothingFound
    else if (view === 'board') {
      content = <ClientsBoard items={visible} onOpen={open} onAdvance={advance} onDrop={dropTo} canMove={canMove} desktop={desktop} pinId={freshId} calm={sales} />
    } else {
      const total = visible.length
      const p = Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)))
      // «К звонку» берётся из доски: «Сначала новые» — сортируем здесь же.
      const ordered = sort === 'created' ? [...visible].sort(byCreatedDesc) : visible
      content = (
        <ClientsList items={ordered.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE)} total={total} page={p} pageSize={PAGE_SIZE}
          onPage={setPage} fetching={boardQ.isFetching} showOwner={owner === 'all'} isBoss={top} freshId={freshId}
          callPending={callRequest.isPending} h={listHandlers} />
      )
    }
  } else {
    const data = listQ.data
    if (listQ.isError) content = <LoadError onRetry={() => listQ.refetch()} />
    else if (!data) content = <ListSkeleton />
    else if (data.items.length === 0) content = filtersActive ? nothingFound : noLeads
    else {
      content = (
        <ClientsList items={data.items} total={data.total} page={data.page || page} pageSize={data.pageSize || PAGE_SIZE}
          onPage={setPage} fetching={listQ.isFetching} showOwner={owner === 'all'} isBoss={top} freshId={freshId}
          callPending={callRequest.isPending} h={listHandlers} />
      )
    }
  }

  return (
    <>
      {/* Карточка лида на компьютере — панель справа 560 px; страница
          отступает, чтобы список и доска оставались видны рядом. Отступ —
          сразу, без плавного перехода (27.12.2026): иначе строки ползли бы
          во время анимации и строка клиента не удержалась бы на месте. */}
      <div ref={pageRef} className={clsx('space-y-4', openId && 'lg:mr-[552px]')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="page-title">{samad && !bothBases ? 'База Samad' : 'Клиенты'}</h1>
              {bothBases && <BaseSwitch current={base} />}
            </div>
            <p className="mt-0.5 text-sm text-surface-500 dark:text-surface-400">
              {sales ? (
                // Менеджеру — без сумм воронки (25.12.2026).
                allCountQ.data && myCountQ.data ? (
                  <>
                    <b className="font-semibold text-surface-800 dark:text-surface-100">{allCountQ.data.total}</b> в базе{' · '}
                    <b className="font-semibold text-surface-800 dark:text-surface-100">{myCountQ.data.total}</b> ваших
                  </>
                ) : (
                  <span className="skeleton inline-block h-4 w-40 align-middle" aria-hidden="true" />
                )
              ) : summary ? (
                <>
                  {statsQ.data && canSeeAll && (
                    <><b className="font-semibold text-surface-800 dark:text-surface-100">{statsQ.data.total}</b> всего в базе{' · '}</>
                  )}
                  <b className="font-semibold text-surface-800 dark:text-surface-100">{summary.inWork}</b> в работе
                  {' · '}в воронке {formatMoney(summary.potential)}
                  {Number.isFinite(summary.forecast) && <> · с учётом вероятности ≈ {formatMoney(summary.forecast)}</>}
                </>
              ) : (
                <span className="skeleton inline-block h-4 w-64 align-middle" aria-hidden="true" />
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div role="group" aria-label="Вид" className="inline-flex overflow-hidden rounded-lg border border-surface-300 dark:border-surface-600">
              {VIEWS.map(v => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={clsx(
                    'inline-flex min-h-[36px] items-center gap-1.5 px-3 text-sm font-medium transition-colors max-lg:min-h-[44px]',
                    view === v
                      ? 'bg-primary-600 text-white'
                      : 'bg-surface-50 text-surface-700 hover:bg-surface-100 dark:bg-surface-800 dark:text-surface-200 dark:hover:bg-surface-700',
                  )}
                >
                  {v === 'board' ? <LayoutGrid size={15} aria-hidden="true" /> : <List size={15} aria-hidden="true" />}
                  {v === 'board' ? 'Воронка' : 'Список'}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setShowCreate(true)} className="btn-primary min-h-[36px] max-lg:min-h-[44px]">
              <Plus size={16} aria-hidden="true" /> Новый лид
            </button>
          </div>
        </div>

        {sales ? (
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div role="group" aria-label="Чьи клиенты" className="grid grid-cols-2 gap-1 rounded-lg bg-surface-100 p-1 dark:bg-surface-800 lg:inline-grid">
              {(['all', 'me'] as const).map(v => {
                const n = (v === 'all' ? allCountQ.data : myCountQ.data)?.total
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={owner === v}
                    onClick={() => patchUrl({ owner: v === 'all' ? null : v, page: null })}
                    className={clsx(
                      'inline-flex min-h-[36px] items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-colors max-lg:min-h-[44px]',
                      owner === v
                        ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-600 dark:text-white'
                        : 'text-surface-600 hover:text-surface-900 dark:text-surface-300 dark:hover:text-white',
                    )}
                  >
                    {v === 'all' ? 'Все' : 'Мои'}
                    {n != null && <span className="text-xs tabular-nums opacity-80">{n}</span>}
                  </button>
                )
              })}
            </div>
            <div className="flex min-w-0 gap-2 lg:w-[480px]">
              {searchBox}
              <SalesClientsFilters
                value={{ stage, source, sort, hold, callRequested: callFlag, noStep }}
                onApply={applySalesFilters}
                sources={sources}
                counts={counts ? { hold: counts.hold, call: counts.call, noStep: counts.overdue + counts.none } : null}
              />
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              {searchBox}
              {view === 'list' && !callFlag && (
                <>
                  <label htmlFor="clients-stage" className="sr-only">Этап</label>
                  <select id="clients-stage" value={stage} onChange={e => patchUrl({ stage: e.target.value || null, page: null })} className="input sm:w-48">
                    <option value="">Все этапы</option>
                    <option value="active">Только в работе</option>
                    {ALL_STAGES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                  <label htmlFor="clients-sort" className="sr-only">Порядок</label>
                  <select id="clients-sort" value={sort}
                    onChange={e => patchUrl({ sort: e.target.value === defaultListSort(due) ? null : e.target.value, page: null })}
                    className="input sm:w-52">
                    {LIST_SORTS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </>
              )}
            </div>

            <ClientsFilters
              canSeeAll={canSeeAll}
              owner={owner}
              onOwner={v => patchUrl({ owner: v === 'all' ? null : v, page: null })}
              due={due}
              onDue={v => patchUrl({ due: v || null, page: null })}
              counts={counts}
              source={source}
              sources={sources}
              onSource={v => patchUrl({ source: v || null, page: null })}
              hold={hold}
              onHold={v => patchUrl({ hold: v ? '1' : null, page: null })}
              callFlag={callFlag}
              onCallFlag={v => patchUrl({ callRequested: v ? '1' : null, page: null })}
            />
          </>
        )}

        {content}
      </div>

      <LeadDrawer leadId={openId} onClose={() => setOpenId(null)} />
      <LeadCreateModal open={showCreate} onClose={() => setShowCreate(false)} onCreated={onCreated} />
      {/* Менеджер продаж: звонок из воронки — то же окно «Записать итог»,
          что в карточке и списке (проверка 25.12.2026: одно действие —
          одно название). Остальные роли — прежний CallSheet. */}
      {sales
        ? callLead && <ResultSheet lead={callLead} base={base} initialKind="call" onClose={() => setCallLead(null)} />
        : <CallSheet lead={callLead} onClose={() => setCallLead(null)} />}
      {features.handoff && <HandoffModal lead={handoffLead} onClose={() => setHandoffLead(null)} />}
      <LostReasonModal lead={lostLead} onClose={() => setLostLead(null)} />
      <ConfirmDialog
        open={!!deleteLead}
        onClose={() => setDeleteLead(null)}
        onConfirm={() => {
          if (!deleteLead) return
          if (openId === deleteLead.id) setOpenId(null)
          remove.mutate(deleteLead.id)
        }}
        title="Удалить лид?"
        message={deleteLead ? `«${deleteLead.name}» и его история будут удалены безвозвратно.` : undefined}
        danger
      />
    </>
  )
}

/** Переключатель базы у менеджера с доступом к обеим (25.12.2026): «WeBrand |
 *  Samad» рядом с заголовком вместо подпунктов меню. */
function BaseSwitch({ current }: { current: LeadBase }) {
  const items: { base: LeadBase; label: string; to: string }[] = [
    { base: 'webrand', label: 'WeBrand', to: '/clients' },
    { base: 'samad', label: 'Samad', to: '/clients/samad' },
  ]
  return (
    <nav aria-label="База клиентов" className="inline-flex overflow-hidden rounded-lg border border-surface-300 dark:border-surface-600">
      {items.map(i => (
        <Link
          key={i.base}
          to={i.to}
          aria-current={current === i.base ? 'page' : undefined}
          className={clsx(
            'inline-flex min-h-[32px] items-center px-3 text-[13px] font-medium transition-colors max-lg:min-h-[44px]',
            current === i.base
              ? 'bg-surface-200 text-surface-900 dark:bg-surface-600 dark:text-white'
              : 'text-surface-600 hover:bg-surface-100 dark:text-surface-300 dark:hover:bg-surface-700',
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  )
}

/** Ошибка загрузки — никогда не «Нет клиентов»: пустой список при сбое
 *  выглядел бы как потерянная база. */
function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="card flex flex-col items-center gap-3 py-10 text-center">
      <p className="font-medium text-surface-800 dark:text-surface-100">Не удалось загрузить клиентов</p>
      <p className="text-sm text-surface-500 dark:text-surface-400">Проверьте связь и попробуйте ещё раз.</p>
      <button type="button" onClick={onRetry} className="btn-secondary min-h-[44px]">Повторить</button>
    </div>
  )
}
