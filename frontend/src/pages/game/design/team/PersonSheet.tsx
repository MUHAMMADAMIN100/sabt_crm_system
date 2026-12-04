/**
 * «Команда» v3 (05.12.2026, п.10): лист человека — справа 420 px на компьютере, снизу на весь
 * экран на телефоне. Сверху вниз: шапка (человечек, имя, где сейчас, уровень, серия), «Сейчас»
 * (задача в работе), «Оснащение» — переключатели свойств (интернет, подписки, ноутбук…):
 * что есть — включено, чего нет — выключено; «+ Свойство» — новое в общий каталог и сразу
 * этому человеку или всем. Действия — «Похвалить», «Дать задачу», «1:1»; монеты и бонус
 * монетами; «Подробнее» — энергия с причинами, часы недели, лучшая серия.
 * Зарплаты и сумм денег здесь нет (п.4, п.15). Отметки — только основатель (сервер проверяет).
 */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { CalendarDays, Flame, Layers, Plus, Scale, Star, UserPlus } from 'lucide-react'
import Npc from '@/components/game/art/NpcArt'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import { gameApiV3, gameKeys } from '@/services/game.api'
import type { GamePropertyDef, PersonPropertyView, PropertyIcon, TeamView, UtilityKey } from '@/types/game'
import { errorText, plural } from '../../gameUi'
import GameSheet from '../../rewards/GameSheet'
import { Coin, PROP_PICK, PropIco, TIP_COINS, TIP_ENERGY, TIP_LEVEL, TIP_STREAK, coinsWord, tp } from '../../rewards/rewardUi'

type Person = TeamView['people'][number]

const byG = (g: 'm' | 'f' | null | undefined, m: string, f: string) => (g === 'f' ? f : m)
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const UTIL_NAME: Record<UtilityKey, string> = { light: 'Свет', water: 'Вода', heat: 'Тепло', garden: 'Сад' }

export interface PersonSheetProps {
  person: Person | null
  catalog: GamePropertyDef[]
  /** Все люди — для «Дать всем». */
  people: Person[]
  free: boolean
  starred: boolean
  onClose: () => void
  onPraise: (p: Person) => void
}

export default function PersonSheet({ person, catalog, people, free, starred, onClose, onPraise }: PersonSheetProps) {
  // Последний человек остаётся в листе, пока тот уезжает.
  const last = useRef<Person | null>(null)
  if (person) last.current = person
  const p = person ?? last.current
  return (
    <GameSheet open={!!person} onClose={onClose} title={p?.name ?? ''} label={p ? `${p.name}: оснащение и действия` : 'Человек'}>
      {p && <Body p={p} catalog={catalog} people={people} free={free} starred={starred} onPraise={onPraise} />}
    </GameSheet>
  )
}

function Body({ p, catalog, people, free, starred, onPraise }: {
  p: Person; catalog: GamePropertyDef[]; people: Person[]; free: boolean; starred: boolean; onPraise: (p: Person) => void
}) {
  const c = p.crm
  const presence = presenceFromCrm(c?.status)
  const act = p.activity
  const e = p.energy
  const late = c?.mood === 'late'
  const w = (m: string, f: string) => byG(p.gender, m, f)
  return (
    <>
      {/* шапка */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 56, height: 64, borderRadius: 16, background: 'rgb(var(--surf-700))', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden' }}>
          <Npc look={p.look} size={56} label={p.name} />
        </span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <PresenceDot presence={presence} word />
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <span {...TIP_LEVEL} tabIndex={0} className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>ур. {p.level.level}</span>
            <span {...TIP_STREAK} tabIndex={0} className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 3, color: p.streak > 0 ? '#FB923C' : undefined }}>
              <Flame aria-hidden="true" size={12} fill="currentColor" />{p.streak}<span className="sr-only"> {plural(p.streak, 'день', 'дня', 'дней')} серии</span>
            </span>
            {p.coins != null && (
              <span {...TIP_COINS} tabIndex={0} className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Coin size={13} />{p.coins}<span className="sr-only"> {coinsWord(p.coins)}</span>
              </span>
            )}
            {free && <span className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', background: 'rgba(74,222,128,.16)', color: '#4ADE80' }} {...tp('Свободен', 'Нет задач в работе — можно дать задачу.')}>{w('свободен', 'свободна')}</span>}
          </span>
        </span>
      </div>

      {/* сейчас */}
      <section className="gsh-sec" aria-labelledby="gsh-now-h">
        <h3 id="gsh-now-h" className="gsh-h">Сейчас</h3>
        {act && act.state === 'work' && (act.task || act.kind) ? (
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, lineHeight: '19px' }}>
            {act.color && <i aria-hidden="true" style={{ flex: 'none', width: 10, height: 10, borderRadius: '50%', background: act.color }} />}
            <span style={{ minWidth: 0 }}>
              {act.task ? <b style={{ fontWeight: 600 }}>{act.task.title}</b> : <b style={{ fontWeight: 600 }}>{act.text}</b>}
              {act.task && <span className="gsh-muted"> · {act.kindLabel ?? act.text}{act.townName ? ` · ${act.townName}` : ''}</span>}
            </span>
          </span>
        ) : (
          <span className="gsh-muted" style={{ fontSize: 14 }}>{act && act.state !== 'work' ? act.text : 'Ничего в работе'}</span>
        )}
      </section>

      <PropsSection p={p} catalog={catalog} people={people} />

      {/* действия */}
      <section className="gsh-sec" aria-label="Действия">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
          {starred ? (
            <span className="gsh-btn" style={{ borderColor: 'var(--g-gold-line)', color: 'var(--g-gold-text)', fontSize: 13 }}>Звезда ✓</span>
          ) : (
            <button type="button" className="gsh-btn" data-main={free ? undefined : ''} onClick={() => onPraise(p)} aria-label={`Похвалить: ${p.name}`}>
              <Star aria-hidden="true" size={16} />Похвалить
            </button>
          )}
          <Link to={`/employees/week?issue=1&assignee=${encodeURIComponent(p.id)}`} className="gsh-btn" data-main={free ? '' : undefined}
            aria-label={`Дать задачу: ${p.name} — откроется «Выдать задачу»`}>
            <UserPlus aria-hidden="true" size={16} />Задачу
          </Link>
          <Link to="/ceo?tab=week" className="gsh-btn" aria-label={`Встреча 1:1 с сотрудником ${p.name} — запланировать в кабинете CEO`}
            {...tp('1:1', 'Запланировать встречу в кабинете CEO.')}>
            <CalendarDays aria-hidden="true" size={16} />1:1
          </Link>
        </div>
        <CoinsGrant p={p} />
      </section>

      {/* подробнее */}
      <details className="gsh-sec" style={{ border: '1px solid rgb(var(--surf-700))', borderRadius: 12, padding: '0 10px' }}>
        <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>Подробнее</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 10, fontSize: 13, lineHeight: '18px' }}>
          {e && (
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span {...TIP_ENERGY} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <EnergyBattery value={e.value} level={e.level} size={12} />
                <b style={{ color: ENERGY_COLOR[e.level]?.text }}>Энергия — {ENERGY_COLOR[e.level]?.word ?? 'средне'}</b>
              </span>
              {e.reasons.length > 0 && <span className="gsh-muted">{cap(e.reasons.join(', '))}</span>}
              {e.advice && <span style={{ color: 'var(--g-gold-text)', fontWeight: 600 }}>Совет: {e.advice}</span>}
            </span>
          )}
          {p.util.weekHours != null && <span>Неделя: <b>{p.util.weekHours} ч</b></span>}
          <span>Лучшая серия: <b>{p.bestStreak} {plural(p.bestStreak, 'день', 'дня', 'дней')}</b></span>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <Link to="/tasks" className="gsh-btn gsh-btn-sm" aria-label={`Задачи — разгрузить или перераспределить: ${p.name}`}>
              <Layers aria-hidden="true" size={15} />Задачи
            </Link>
            {late && (
              <Link to="/employees/activity" className="gsh-btn gsh-btn-sm" aria-label={`Решить по опозданию: ${p.name} — откроется журнал активности`}>
                <Scale aria-hidden="true" size={15} />{w('Опоздал', 'Опоздала')}{c?.lateMin != null ? ` на ${c.lateMin} мин` : ''}
              </Link>
            )}
          </span>
        </div>
      </details>
    </>
  )
}

// ─── оснащение: переключатели ─────────────────────────────────────────────

function patchPeople(qc: ReturnType<typeof useQueryClient>, userId: string, fn: (props: PersonPropertyView[]) => PersonPropertyView[]) {
  qc.setQueryData<TeamView>(gameKeys.team, v => (v ? { ...v, people: v.people.map(x => (x.id === userId ? { ...x, props: fn(x.props ?? []) } : x)) } : v))
}

/** Что показывать: свойства человека; если сервер их ещё не прислал — каталог «не отмечено». */
function propsOf(p: Person, catalog: GamePropertyDef[]): PersonPropertyView[] {
  if (p.props && p.props.length) return p.props
  return catalog.filter(d => !d.roles.length || d.roles.includes(p.role)).map(d => ({
    id: d.id, name: d.name, icon: d.icon, utility: d.utility, has: null, source: 'none' as const, autoHas: null, note: null,
  }))
}

function PropsSection({ p, catalog, people }: { p: Person; catalog: GamePropertyDef[]; people: Person[] }) {
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const defs = new Map(catalog.map(d => [d.id, d]))
  const list = propsOf(p, catalog).filter(x => {
    const d = defs.get(x.id)
    return !d || !d.roles.length || d.roles.includes(p.role)
  })
  const save = useMutation({
    mutationFn: (v: { id: string; has: boolean | null; prev: PersonPropertyView; undo?: boolean }) =>
      gameApiV3.setPersonProps(p.id, { items: [{ id: v.id, has: v.has }] }),
    onMutate: v => patchPeople(qc, p.id, props => props.map(x => (x.id === v.id
      ? { ...x, has: v.has ?? x.autoHas, source: v.has == null ? (x.autoHas != null ? 'auto' : 'none') : 'founder' }
      : x))),
    onSuccess: (res, v) => {
      if (Array.isArray(res) && res.length) patchPeople(qc, p.id, () => res)
      qc.invalidateQueries({ queryKey: gameKeys.city })
      if (v.undo) return
      toast(t => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          Сохранено
          <button type="button" style={{ fontWeight: 700, textDecoration: 'underline', background: 'none', border: 0, color: 'inherit', cursor: 'pointer', minHeight: 32 }}
            onClick={() => { toast.dismiss(t.id); save.mutate({ id: v.id, has: v.prev.source === 'founder' ? v.prev.has : null, prev: v.prev, undo: true }) }}>
            Вернуть
          </button>
        </span>
      ), { duration: 5000 })
    },
    onError: (e: unknown, v) => {
      patchPeople(qc, p.id, props => props.map(x => (x.id === v.id ? v.prev : x)))
      toast.error(errorText(e, 'Не удалось сохранить'))
    },
  })
  return (
    <section className="gsh-sec" aria-labelledby="gsh-props-h">
      <h3 id="gsh-props-h" className="gsh-h">
        <span {...tp('Оснащение', 'Что есть — включено и горит у дома, чего нет — выключено. Отмечаете вы.')} tabIndex={0} className="gsh-term">Оснащение</span>
      </h3>
      {list.length === 0 && <span className="gsh-muted" style={{ fontSize: 13 }}>Каталог свойств пуст</span>}
      <ul className="gsh-props">
        {list.map(x => {
          const d = defs.get(x.id)
          const auto = !!d?.auto
          const on = x.has === true
          const tipText = [
            x.utility ? `${UTIL_NAME[x.utility]} в доме` : 'Оснащение — значок у дома',
            auto ? (x.source === 'founder' ? 'Отмечено вами вместо CRM' : 'Считается из CRM') : null,
            x.has == null ? 'Не отмечено' : null,
            x.note,
          ].filter(Boolean).join('. ')
          return (
            <li key={x.id} style={{ display: 'flex', gap: 4 }}>
              <button type="button" role="switch" aria-checked={on} className="gsh-prop" data-none={x.has == null ? '' : undefined}
                disabled={save.isPending && save.variables?.id === x.id}
                aria-label={`${x.name}: ${on ? 'есть' : x.has === false ? 'нет' : 'не отмечено'}`}
                {...tp(x.name, tipText)}
                onClick={() => save.mutate({ id: x.id, has: !on, prev: x })}>
                <span style={{ color: on ? '#FDE68A' : 'rgb(var(--surf-400))' }}><PropIco icon={x.icon} size={18} on={x.has} /></span>
                <span className="gsh-prop-name">{x.name}</span>
                {auto && (
                  <span className="gsh-auto">{x.source === 'founder' ? 'вручную' : 'авто'}</span>
                )}
                <span className="gsh-sw" aria-hidden="true" />
              </button>
              {auto && x.source === 'founder' && (
                <button type="button" className="gsh-btn gsh-btn-sm" aria-label={`${x.name}: снова считать из CRM`}
                  {...tp('Авто', 'Снять отметку — снова считать из CRM.')}
                  onClick={() => save.mutate({ id: x.id, has: null, prev: x })}>авто</button>
              )}
            </li>
          )
        })}
      </ul>
      {adding
        ? <AddProp p={p} catalog={catalog} people={people} onDone={() => setAdding(false)} />
        : (
          <button type="button" className="gsh-btn gsh-btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" size={15} />Свойство
          </button>
        )}
    </section>
  )
}

const PICK_NAME: Record<string, string> = {
  lamp: 'лампа', telegram: 'вода', wifi: 'антенна', laptop: 'ноутбук', camera: 'камера', key: 'ключ', star: 'звезда', instagram: 'Instagram',
}

function AddProp({ p, catalog, people, onDone }: { p: Person; catalog: GamePropertyDef[]; people: Person[]; onDone: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<PropertyIcon>('lamp')
  const [util, setUtil] = useState<UtilityKey | null>('light')
  const [all, setAll] = useState(false)
  // Значок подсказывает прибор: Telegram — вода, лампа/антенна/Instagram — свет, остальное — оснащение.
  useEffect(() => { setUtil(icon === 'telegram' ? 'water' : icon === 'lamp' || icon === 'wifi' || icon === 'instagram' ? 'light' : null) }, [icon])
  const add = useMutation({
    mutationFn: async () => {
      const def: GamePropertyDef = {
        id: `p-${Date.now().toString(36)}`, name: name.trim(), icon, utility: util, auto: null, roles: [], builtIn: false,
      }
      await gameApiV3.savePropsCatalog({ items: [...catalog, def] })
      const who = all ? people : [p]
      await Promise.all(who.map(x => gameApiV3.setPersonProps(x.id, { items: [{ id: def.id, has: true }] })))
      return def
    },
    onSuccess: def => {
      toast.success(`«${def.name}» — ${all ? 'дали всем' : `дали: ${p.name}`}`)
      qc.invalidateQueries({ queryKey: gameKeys.team })
      qc.invalidateQueries({ queryKey: gameKeys.city })
      onDone()
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось добавить свойство')),
  })
  const ok = name.trim().length > 0 && catalog.length < 30
  return (
    <form aria-label="Новое свойство" style={{ display: 'flex', flexDirection: 'column', gap: 8, border: '1px solid rgb(var(--surf-700))', borderRadius: 12, padding: 10 }}
      onSubmit={e => { e.preventDefault(); if (ok) add.mutate() }}>
      <input className="gsh-input" value={name} onChange={e => setName(e.target.value)} maxLength={24} autoFocus placeholder="Название" aria-label="Название свойства" />
      <div className="gsh-seg" role="group" aria-label="Значок">
        {PROP_PICK.map(ic => (
          <button key={ic} type="button" aria-pressed={icon === ic} aria-label={`Значок: ${PICK_NAME[ic] ?? ic}`} onClick={() => setIcon(ic)} style={{ width: 40, justifyContent: 'center', padding: 0 }}>
            <PropIco icon={ic} size={18} />
          </button>
        ))}
      </div>
      <div className="gsh-seg" role="group" aria-label="Что это">
        {([['light', 'Свет'], ['water', 'Вода'], [null, 'Оснащение']] as [UtilityKey | null, string][]).map(([k, t]) => (
          <button key={t} type="button" aria-pressed={util === k} onClick={() => setUtil(k)}>{t}</button>
        ))}
      </div>
      <div className="gsh-seg" role="group" aria-label="Дать">
        <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>{p.name}</button>
        <button type="button" aria-pressed={all} onClick={() => setAll(true)}>Всем</button>
      </div>
      <span style={{ display: 'flex', gap: 6 }}>
        <button type="submit" className="gsh-btn gsh-btn-sm" data-main="" disabled={!ok || add.isPending} aria-busy={add.isPending} style={{ flex: 1 }}>Добавить</button>
        <button type="button" className="gsh-btn gsh-btn-sm" onClick={onDone}>Отмена</button>
      </span>
    </form>
  )
}

// ─── бонус монетами ─────────────────────────────────────────────────────────

function CoinsGrant({ p }: { p: Person }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [n, setN] = useState('10')
  const [why, setWhy] = useState('')
  const coins = Math.round(Number(n) || 0)
  const ok = coins >= 1 && coins <= 100 && why.trim().length > 0
  const grant = useMutation({
    mutationFn: () => gameApiV3.grantCoins({ userId: p.id, coins, reason: why.trim() }),
    onSuccess: v => {
      toast.success(`${p.name}: +${coins} ${coinsWord(coins)}`)
      qc.setQueryData<TeamView>(gameKeys.team, t => (t ? { ...t, people: t.people.map(x => (x.id === p.id ? { ...x, coins: v.balance } : x)) } : t))
      qc.invalidateQueries({ queryKey: gameKeys.team })
      setOpen(false); setWhy('')
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось наградить')),
  })
  if (!open) {
    return (
      <button type="button" className="gsh-btn gsh-btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}
        {...tp('Бонус монетами', 'От 1 до 100 монет с причиной. Человек увидит причину. Это не деньги.')}>
        <Coin size={15} />Бонус монетами
      </button>
    )
  }
  return (
    <form aria-label={`Бонус монетами: ${p.name}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }} onSubmit={e => { e.preventDefault(); if (ok) grant.mutate() }}>
      <span style={{ display: 'flex', gap: 6 }}>
        <input className="gsh-input" inputMode="numeric" value={n} onChange={e => setN(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label="Сколько монет, от 1 до 100" style={{ width: 72, textAlign: 'center' }} />
        <input className="gsh-input" value={why} onChange={e => setWhy(e.target.value)} maxLength={200} autoFocus placeholder="За что" aria-label="За что" />
      </span>
      <span style={{ display: 'flex', gap: 6 }}>
        <button type="submit" className="gsh-btn gsh-btn-sm" data-main="" disabled={!ok || grant.isPending} aria-busy={grant.isPending} style={{ flex: 1 }}>Наградить</button>
        <button type="button" className="gsh-btn gsh-btn-sm" onClick={() => setOpen(false)}>Отмена</button>
      </span>
    </form>
  )
}
