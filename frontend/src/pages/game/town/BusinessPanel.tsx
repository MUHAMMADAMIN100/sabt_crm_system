// «Настройки бизнеса» (04.12.2026, поправка владельца): что в CRM относится к
// бизнесу — проекты CRM и направления клиентов (по ним сервер считает внимание
// основателя, людей и движение проекта), и целевая доля внимания основателя.
// Правки идут в черновик мира и сохраняются «Сохранить изменения» (PUT /game/world).
// «Команда проекта» (04.12.2026): наши же люди (Town.team — id); пусто — команда по задачам.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import Npc from '@/components/game/Npc'
import { Hint } from '../gameUi'
import { projectsApi } from '@/services/api.service'
import type { Town, WorldView } from '@/types/game'

interface ProjectRow { id: string; name: string; projectType?: string | null; archived?: boolean | null; status?: string | null }

interface Props {
  town: Town
  /** Сумма целей внимания остальных бизнесов — чтобы видеть, сколько остаётся до 100%. */
  othersTarget: number
  /** Люди CRM для «Команды проекта» (те же, что на карте; только имена). */
  people: WorldView['team']
  onPatch: (fields: Partial<Pick<Town, 'crm' | 'attentionTarget' | 'team'>>) => void
  onClose: () => void
}

const DIRS: { value: 'smm' | 'development'; label: string }[] = [
  { value: 'smm', label: 'СММ' },
  { value: 'development', label: 'Разработка' },
]

export default function BusinessPanel({ town, othersTarget, people, onPatch, onClose }: Props) {
  const crm = town.crm ?? { projectIds: [], directions: [] }
  const team = useMemo(() => town.team ?? [], [town.team])
  const inTeam = useMemo(() => new Set(team), [team])
  const toggleMember = (id: string) => onPatch({ team: inTeam.has(id) ? team.filter(x => x !== id) : [...team, id] })
  const target = Math.round(Number(town.attentionTarget) || 0)
  const [search, setSearch] = useState('')
  const q = useQuery({ queryKey: ['projects'], queryFn: () => projectsApi.list(), staleTime: 60_000 })

  const picked = useMemo(() => new Set(crm.projectIds), [crm.projectIds])
  const rows = useMemo(() => {
    const all: ProjectRow[] = Array.isArray(q.data) ? q.data : []
    const s = search.trim().toLowerCase()
    return all
      .filter(p => !s || String(p.name).toLowerCase().includes(s))
      .sort((a, b) => Number(picked.has(b.id)) - Number(picked.has(a.id)) || String(a.name).localeCompare(String(b.name), 'ru'))
  }, [q.data, search, picked])
  const missing = crm.projectIds.filter(id => Array.isArray(q.data) && !(q.data as ProjectRow[]).some(p => p.id === id)).length

  const toggleProject = (id: string) => {
    const next = picked.has(id) ? crm.projectIds.filter(x => x !== id) : [...crm.projectIds, id]
    onPatch({ crm: { ...crm, projectIds: next } })
  }
  const toggleDir = (d: 'smm' | 'development') => {
    const has = crm.directions.includes(d)
    onPatch({ crm: { ...crm, directions: has ? crm.directions.filter(x => x !== d) : [...crm.directions, d] } })
  }
  const sum = othersTarget + target
  const id = (s: string) => `gm-biz-${town.id}-${s}`

  return (
    <aside aria-label="Настройки бизнеса" className="gm-panel-in flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-4 shadow-[0_16px_40px_rgba(0,0,0,.38)]">
      <div className="flex items-center gap-2">
        <h2 className="m-0 flex-1 text-[15px] font-semibold leading-5">Настройки бизнеса «{town.name}»</h2>
        <button type="button" onClick={onClose} aria-label="Закрыть настройки бизнеса" className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--card-2)] lg:h-8 lg:w-8">
          <X size={16} aria-hidden />
        </button>
      </div>

      <section aria-labelledby={id('att')} className="flex flex-col gap-2">
        <div className="flex items-baseline gap-2">
          <label id={id('att')} htmlFor={id('att-range')} className="inline-flex flex-1 items-center gap-1.5 text-sm font-semibold">
            Моё внимание <Hint text="Целевая доля. Внимание — ваши задачи, проверки и решения по проектам бизнеса за неделю." />
          </label>
          <output htmlFor={id('att-range')} className="text-lg font-bold tabular-nums text-[var(--gold-text)]">{target}%</output>
        </div>
        <input id={id('att-range')} type="range" min={0} max={100} step={5} value={target}
          aria-valuetext={`${target}% внимания`}
          onChange={e => onPatch({ attentionTarget: Number(e.target.value) })}
          className="h-11 w-full accent-[var(--gold)] lg:h-6" />
        <p className="m-0 text-xs leading-4" data-tip="Сумма по всем бизнесам, лучше около 100%" style={{ color: Math.abs(sum - 100) > 10 ? 'var(--gold-text)' : 'var(--muted)' }}>
          Всего {sum}%
        </p>
      </section>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 flex w-full items-baseline gap-2 p-0 text-sm font-semibold">
          Команда проекта <span className="text-xs font-normal text-[var(--muted)]">{team.length ? `выбрано ${team.length}` : 'по задачам'}</span>
          <Hint text="Наши же люди. Пусто — команда считается по задачам." />
        </legend>
        {people.length === 0 ? (
          <p className="m-0 text-xs text-[var(--muted)]">Людей пока нет.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {people.map(m => {
              const on = inTeam.has(m.id)
              return (
                <label key={m.id} className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border pl-2.5 pr-3 text-[13px] font-semibold lg:h-9"
                  style={{ borderColor: on ? 'var(--ring)' : 'var(--line)', background: on ? 'var(--card-2)' : 'transparent' }}>
                  <input type="checkbox" checked={on} onChange={() => toggleMember(m.id)} className="h-4 w-4 flex-none accent-[var(--accent)]" />
                  <span aria-hidden className="flex h-7 w-6 flex-none items-end justify-center overflow-hidden"><Npc look={m.look} size={24} /></span>
                  {m.name}
                </label>
              )
            })}
          </div>
        )}
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 flex items-center gap-1.5 p-0 text-sm font-semibold">
          Направления клиентов <Hint text="Заявки, сделки и оплаты клиентов этого направления из «Продаж» и «Финансов» считаются делами бизнеса (штуками, без сумм)." />
        </legend>
        <div className="flex flex-wrap gap-2">
          {DIRS.map(d => {
            const on = crm.directions.includes(d.value)
            return (
              <label key={d.value} className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-[10px] border px-3 text-[13px] font-semibold lg:h-9"
                style={{ borderColor: on ? 'var(--ring)' : 'var(--line)', background: on ? 'var(--card-2)' : 'transparent' }}>
                <input type="checkbox" checked={on} onChange={() => toggleDir(d.value)} className="h-4 w-4 accent-[var(--accent)]" />
                {d.label}
              </label>
            )
          })}
        </div>
      </fieldset>

      <fieldset className="m-0 flex min-h-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-2 flex w-full items-baseline gap-2 p-0 text-sm font-semibold">
          Проекты CRM <span className="text-xs font-normal text-[var(--muted)]">выбрано {crm.projectIds.length}</span>
        </legend>
        <label htmlFor={id('search')} className="sr-only">Найти проект</label>
        <input id={id('search')} type="search" className="gm-field" placeholder="Найти проект" value={search} onChange={e => setSearch(e.target.value)} />
        {q.isLoading && <p className="m-0 text-xs text-[var(--muted)]">Загружаю проекты…</p>}
        {q.isError && (
          <p role="alert" className="m-0 text-xs text-[var(--late)]">
            Не удалось загрузить проекты. <button type="button" onClick={() => q.refetch()} className="font-semibold underline">Повторить</button>
          </p>
        )}
        {!q.isLoading && !q.isError && (
          <ul className="gm-scroll m-0 flex max-h-[240px] list-none flex-col overflow-y-auto rounded-[10px] border border-[var(--line)] p-0">
            {rows.length === 0 && <li className="px-3 py-2.5 text-xs text-[var(--muted)]">{search ? 'Ничего не нашлось' : 'Проектов нет'}</li>}
            {rows.map((p, i) => (
              <li key={p.id} style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 px-3 py-1.5 text-[13px] hover:bg-[var(--card-2)] lg:min-h-[36px]">
                  <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggleProject(p.id)} className="h-4 w-4 flex-none accent-[var(--accent)]" />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.projectType && <span className="flex-none text-xs text-[var(--muted)]">{p.projectType === 'SMM' ? 'СММ' : 'разработка'}</span>}
                </label>
              </li>
            ))}
          </ul>
        )}
        {missing > 0 && <p className="m-0 text-xs text-[var(--gold-text)]" data-tip="В архиве или удалены">Нет в списке: {missing}</p>}
      </fieldset>
    </aside>
  )
}
