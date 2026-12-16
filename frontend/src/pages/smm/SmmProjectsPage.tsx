import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Archive, RotateCcw, LayoutGrid, Network, Briefcase } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { contentPlanApi, projectsApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { assignProjectColors, projColor, type SmmProj } from './smmShared'
import SmmProjectCreateModal from './SmmProjectCreateModal'
import { SmmProjectCardBox, CARD_CLS, PAUSED_COLOR, type SmmCard } from './SmmProjectCard'
import { dayMonth, dushanbeToday } from '@/lib/taskDue'
import { useUrlState } from '@/lib/urlState'
import SmmSpecialistBoard from './SmmSpecialistBoard'
import SmmManagerBoard from './SmmManagerBoard'
import { pubDone } from './tiktok'

// Кто может создавать SMM-проекты (как на основной странице «Проекты»).
// СММ-специалист тоже может добавлять проект (по просьбе владельца).
// Менеджер по продажам — нет (14.11.2026): клиента он передаёт в работу.
// У раздела «Разработка» своя страница проектов — pages/dev.
const CREATE_ROLES = ['admin', 'founder', 'smm_director', 'smm_specialist']
// Кто видит схему нагрузки СММ (кто ведёт какие проекты). Специалист её ВИДИТ,
// но переставлять проекты не может (DnD-переназначение отключено в доске).
// Схемы видят и менеджеры по продажам (смотрят; переставлять не могут).
const LOAD_ROLES = ['admin', 'founder', 'smm_director', 'smm_specialist', 'producer', 'sales_manager_smm', 'sales_manager_dev']

type Ev = { projectId: string; kind?: string; contentType?: string; status?: string }
type CalData = { projects: SmmProj[]; backlog: Ev[]; events: Ev[] }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export default function SmmProjectsPage() {
  const navigate = useNavigate()
  const user = useAuthStore(s => s.user)
  // Роли — основная и вторая (15.11.2026), как проверяет сервер.
  const myRoles = [(user as any)?.role, (user as any)?.secondaryRole].filter(Boolean) as string[]
  const canCreate = myRoles.some(r => CREATE_ROLES.includes(r))
  // Открытие формы прямо по адресу: так на неё ведёт кнопка создания
  // из нижней панели на телефоне.
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('new') !== '1' || !canCreate) return
    setShowCreate(true)
    const next = new URLSearchParams(searchParams)
    next.delete('new')
    setSearchParams(next, { replace: true })
  }, [searchParams, canCreate])
  const canSeeLoad = myRoles.some(r => LOAD_ROLES.includes(r))
  const [showCreate, setShowCreate] = useState(false)
  // Вкладки: активные / архив завершённых. Архив по умолчанию скрыт.
  // Вкладка и вид — в адресе с заменой шага (08.11.2026): вернулись «Назад»
  // из проекта — открыто то же, что было.
  const [tab, setTab] = useUrlState('tab', 'active', ['active', 'archived'] as const)
  // Вид: сетка проектов ↔ схема SMM-специалистов ↔ схема менеджеров (плавно,
  // без перехода). Вкладки вместо одной кнопки «Схема» — вариант А, 10.10.2026.
  // Без права на схемы старая ссылка со схемой открывает сетку.
  const [urlView, setView] = useUrlState('view', 'grid', ['grid', 'schema', 'managers'] as const)
  const view = canSeeLoad ? urlView : 'grid'
  const [schemaSeen, setSchemaSeen] = useState(view === 'schema')
  const [managersSeen, setManagersSeen] = useState(view === 'managers')
  const pickView = (v: 'grid' | 'schema' | 'managers') => {
    setView(v)
    if (v === 'schema') setSchemaSeen(true)
    if (v === 'managers') setManagersSeen(true)
  }
  const now = new Date()
  const from = iso(new Date(now.getFullYear(), now.getMonth(), 1))
  const to = iso(new Date(now.getFullYear(), now.getMonth() + 1, 0))

  const { data, isLoading } = useQuery<CalData>({
    queryKey: ['smm-calendar', 'smm', from, to],
    queryFn: () => contentPlanApi.smmCalendar({ from, to }),
  })

  const projects = data?.projects ?? []
  const backlog = data?.backlog ?? []
  const events = data?.events ?? []

  // Архив — завершённые SMM-проекты (isArchived=true). Для восстановления.
  const qc = useQueryClient()
  const { data: archivedData } = useQuery<any[]>({
    queryKey: ['smm-archived'],
    queryFn: () => projectsApi.list({ archived: 'true' }),
    enabled: canCreate,
  })
  const archived = ((archivedData as any[]) || []).filter(p => p.projectType === 'SMM')
  const restoreMut = useMutation({
    mutationFn: (pid: string) => projectsApi.restore(pid),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['smm-archived'] }); qc.invalidateQueries({ queryKey: ['smm-calendar'] }); toast.success('Проект возвращён') },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Не удалось вернуть'),
  })

  const cards = useMemo<SmmCard[]>(() => {
    assignProjectColors(projects.map(p => p.id))
    const backlogBy = new Map<string, number>()
    for (const b of backlog) backlogBy.set(b.projectId, (backlogBy.get(b.projectId) ?? 0) + 1)
    // Опубликовано за месяц по проекту (рилсы/посты) — для % успеваемости.
    const doneBy = new Map<string, number>()
    for (const e of events) {
      // Вышло — в Instagram и, если нужен, в TikTok (14.11.2026).
      if (e.kind === 'publication' && pubDone(e)
          && (e.contentType === 'reel' || e.contentType === 'video' || e.contentType === 'design')) {
        doneBy.set(e.projectId, (doneBy.get(e.projectId) ?? 0) + 1)
      }
    }
    const today = dushanbeToday()
    const list = projects.map(p => {
      const norm = (p.normReels ?? 0) + (p.normPosts ?? 0)
      const done = doneBy.get(p.id) ?? 0
      const pct = norm > 0 ? Math.min(100, Math.round(done / norm * 100)) : null
      const paused = !!p.paused
      return {
        id: p.id, name: p.name, color: paused ? PAUSED_COLOR : projColor(p.id),
        day: p.cycleStartDay ?? null,
        reels: p.normReels ?? 0, posts: p.normPosts ?? 0,
        norm, left: backlogBy.get(p.id) ?? 0, pct,
        paused, pausedLabel: paused && p.pausedAt ? dayMonth(p.pausedAt, today) : null,
      }
    })
    // На паузе — в конце списка (16.12.2026).
    return [...list.filter(c => !c.paused), ...list.filter(c => c.paused)]
  }, [projects, backlog, events])
  const cardById = useMemo(() => new Map(cards.map(c => [c.id, c])), [cards])

  const layerCls = (active: boolean) =>
    clsx('transition-all duration-300 ease-out', active
      ? 'opacity-100 scale-100'
      : 'opacity-0 scale-[.99] pointer-events-none absolute inset-0')

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="page-title">Проекты</h1>
        {/* На телефоне вид страницы — строкой из трёх кнопок во всю ширину,
            «Добавить проект» под ней: столбиком рядом с кнопкой было тесно. */}
        <div className="flex items-center gap-2 max-sm:w-full max-sm:flex-col max-sm:items-stretch">
          {canSeeLoad && (
            <div role="group" aria-label="Вид страницы" className="inline-flex flex-wrap gap-0.5 p-1 rounded-xl border border-gray-200 dark:border-gray-700 max-sm:grid max-sm:grid-cols-3">
              {([['grid', 'Проекты', LayoutGrid, 'Проекты'], ['schema', 'Схема SMM', Network, 'Схема SMM'], ['managers', 'Схема менеджеров', Briefcase, 'Менеджеры']] as const).map(([k, label, Ic, short]) => (
                <button key={k} type="button" aria-pressed={view === k} onClick={() => pickView(k)}
                  className={clsx('inline-flex items-center justify-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-lg transition max-sm:min-h-[40px] max-sm:px-1 max-sm:text-[13px]',
                    view === k
                      ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100'
                      : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300')}>
                  <Ic size={15} className="max-sm:hidden" />
                  <span className="max-sm:hidden">{label}</span><span className="sm:hidden">{short}</span>
                </button>
              ))}
            </div>
          )}
          {canCreate && (
            <button onClick={() => setShowCreate(true)}
              className="btn-primary inline-flex items-center justify-center gap-1.5">
              <Plus size={16} /> Добавить проект
            </button>
          )}
        </div>
      </div>

      {/* Плавное переключение: сетка проектов ↔ схема нагрузки (Вариант А). */}
      <div className="relative">
        {/* Слой «сетка проектов» */}
        <div className={layerCls(view === 'grid')}>
          {/* Вкладки «Активные / Архив» — архив показывается только по клику. */}
          {canCreate && archived.length > 0 && (
            <div className="inline-flex bg-gray-100 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 rounded-xl p-1 gap-1 mb-4">
              {([['active', 'Активные', LayoutGrid, projects.length], ['archived', 'Архив', Archive, archived.length]] as const).map(([k, label, Ic, n]) => (
                <button key={k} onClick={() => setTab(k)}
                  className={'inline-flex items-center gap-1.5 text-[13px] font-semibold px-4 py-2 rounded-lg transition ' + (tab === k ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300')}>
                  <Ic size={14} /> {label} <span className="text-[11px] font-bold opacity-60 tabular-nums">{n}</span>
                </button>
              ))}
            </div>
          )}

          {tab === 'archived' && canCreate && archived.length > 0 ? (
            <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
              {archived.map((p: any) => (
                <div key={p.id} className="flex items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 px-3 py-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-gray-300 dark:bg-gray-700 shrink-0" />
                  <span className="text-sm font-semibold text-gray-500 truncate flex-1">{p.name}</span>
                  <button onClick={() => restoreMut.mutate(p.id)} disabled={restoreMut.isPending}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-white dark:hover:bg-gray-800 disabled:opacity-60">
                    <RotateCcw size={13} /> Вернуть
                  </button>
                </div>
              ))}
            </div>
          ) : isLoading ? (
            <div className="flex justify-center py-24"><Loader2 className="animate-spin text-gray-400" /></div>
          ) : (
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
              {cards.map(c => (
                <button key={c.id} type="button" onClick={() => navigate(`/smm/projects/${c.id}`)}
                  className={CARD_CLS + ' text-left w-full hover:border-gray-300 dark:hover:border-gray-600'}>
                  <SmmProjectCardBox c={c} />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Слой «схема нагрузки» — монтируется после первого открытия (для плавного crossfade). */}
        {schemaSeen && (
          <div className={layerCls(view === 'schema')}>
            <SmmSpecialistBoard cardById={id => cardById.get(id) ?? null} />
          </div>
        )}
        {/* Слой «схема менеджеров» — кто из менеджеров по продажам отвечает за проект. */}
        {managersSeen && (
          <div className={layerCls(view === 'managers')}>
            <SmmManagerBoard cardById={id => cardById.get(id) ?? null} />
          </div>
        )}
      </div>

      {showCreate && <SmmProjectCreateModal onClose={() => setShowCreate(false)} />}
    </div>
  )
}
