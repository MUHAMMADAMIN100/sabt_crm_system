/**
 * «Бизнес-стройки» в «Моём городе» (05.12.2026, решения владельца): бизнесы (Namo, Sabt, Samad…),
 * где человек в команде или мэр. Команда строит дома сама, с нуля, по своим результатам:
 * ничего не сделано — пустой участок (только плита и табличка), дальше — BuildingArt по
 * buildingLook(b, true). Под зданием «N из M». Нажатие → onPick('build', buildKey, el):
 * окошко («Сообщить о результате», мои заявки, цифра мэра) открывает страница.
 * Текстов-объяснений нет: названия, цифры; пояснения — в подсказках.
 * v3 (05.12.2026, п.5): «Мои бизнесы» — у каждого бизнеса «план N%», «Город» (смотреть, что
 * двигается), «Идея» и «Изучил» — короткие заявки мэру (BusinessNote); свои заявки — со статусом.
 */
import { memo, useState, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import Building from '@/components/game/art/BuildingArt'
import { buildingLook } from '@/lib/game/compute'
import type { FactRequest, MyGameView, MyProjectTown } from '@/types/game'
import { buildKey, isDarkTheme, isMoneyBuild, type PickFn, type PickKind } from './meLogic'
import BusinessNote, { type NoteKind } from './BusinessNote'
import { tp } from '../../rewards/rewardUi'
import './me.css'

/** Плита участка — те же пути и цвета, что у BuildingArt с lot (Buildings.dc.html). */
const LOT = {
  night: { top: '#243A30', l: '#1A2B24', r: '#14211C', edge: '#2E4A3D' },
  day: { top: '#C6DBB4', l: '#A8C295', r: '#93AE80', edge: '#B5CDA1' },
}

function EmptyLot({ size, night }: { size: number; night: boolean }) {
  const c = night ? LOT.night : LOT.day
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 120 120" style={{ display: 'block', overflow: 'visible' }}>
      <path d="M11 96 L60 120.5 L60 124.5 L11 100 Z" fill={c.l} />
      <path d="M60 120.5 L109 96 L109 100 L60 124.5 Z" fill={c.r} />
      <path d="M11 96 L60 71.5 L109 96 L60 120.5 Z" fill={c.top} stroke={c.edge} strokeWidth="1" />
    </svg>
  )
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

function ProjectBuilds({ data, onPick, selected = null, phone = false }: {
  data: MyGameView
  onPick: PickFn
  selected?: { kind: PickKind; id: string } | null
  phone?: boolean
}) {
  const towns = data.projects ?? []
  if (!towns.length) return null
  const night = isDarkTheme()
  const pending = new Set((data.requests?.mine ?? []).filter((r: FactRequest) => r.status === 'pending').map((r) => buildKey(r.townId, r.buildingId)))
  const size = phone ? 76 : 88
  return <Zone towns={towns} data={data} night={night} pending={pending} size={size} phone={phone} onPick={onPick} selected={selected} />
}

function Zone({ towns, data, night, pending, size, phone, onPick, selected }: {
  towns: MyProjectTown[]; data: MyGameView; night: boolean; pending: Set<string>; size: number; phone: boolean; onPick: PickFn; selected: { kind: PickKind; id: string } | null
}) {
  const [note, setNote] = useState<{ town: MyProjectTown; kind: NoteKind } | null>(null)
  const mine = data.requests?.mine ?? []
  return (
    <section aria-labelledby="gm-pb-h" style={{
      boxSizing: 'border-box', padding: phone ? 0 : '12px 14px 14px', borderTop: phone ? undefined : '1px solid var(--gm-line)',
      display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <h2 id="gm-pb-h" {...tp('Мои бизнесы', 'Бизнесы, где вы в команде. Сообщайте результат, идеи и то, что изучили — мэр подтвердит.')}
        style={{ margin: 0, fontSize: phone ? 17 : 16, lineHeight: '22px', fontWeight: 700 }}>Мои бизнесы</h2>
      {towns.map((t) => (
        <TownRow key={t.townId} t={t} size={size} night={night} pending={pending} onPick={onPick} selected={selected}
          notes={mine.filter(r => r.townId === t.townId && r.kind && r.kind !== 'result').slice(0, 3)}
          onNote={(kind) => setNote({ town: t, kind })} />
      ))}
      <BusinessNote town={note?.town ?? null} kind={note?.kind ?? 'idea'} onClose={() => setNote(null)} />
    </section>
  )
}

/** «План N%» бизнеса: среднее по зданиям с планом (не больше 100 на здание). */
export function townPlanPct(t: MyProjectTown): number | null {
  const xs = t.buildings.filter(b => Number(b.plan) > 0).map(b => Math.min(100, Math.round(num(b.fact) / num(b.plan) * 100)))
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null
}

const NOTE_ST: Record<FactRequest['status'], { t: string; c: string }> = {
  pending: { t: 'ждёт', c: 'var(--gm-gold-text)' }, approved: { t: 'принято', c: 'var(--gm-ok)' }, rejected: { t: 'нет', c: 'var(--gm-late)' },
}

const actBtn = { minHeight: 36, padding: '0 10px', borderRadius: 10, border: '1px solid var(--gm-line)', background: 'var(--gm-card)', color: 'var(--gm-text)',
  display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600, cursor: 'pointer', textDecoration: 'none', whiteSpace: 'nowrap' } as const

function TownRow({ t, size, night, pending, onPick, selected, notes, onNote }: {
  t: MyProjectTown; size: number; night: boolean; pending: Set<string>; onPick: PickFn; selected: { kind: PickKind; id: string } | null
  notes: FactRequest[]; onNote: (kind: NoteKind) => void
}) {
  const plan = townPlanPct(t)
  const hint = t.isMayor ? 'Вы мэр: подтверждаете заявки команды и вписываете цифры' : t.mayorName ? `Мэр — ${t.mayorName}` : undefined
  return (
    <div role="group" aria-label={`${t.name}${hint ? '. ' + hint : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span {...(hint ? tp(t.name, hint) : {})} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 13, lineHeight: '18px', fontWeight: 700 }}>
        <i aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: t.color, display: 'inline-block', flex: 'none' }} />
        <span className="gm-clamp1" style={{ minWidth: 0 }}>{t.name}</span>
        {t.isMayor && (
          <span style={{ height: 20, padding: '0 7px', borderRadius: 999, background: 'var(--gm-gold-soft)', color: 'var(--gm-gold-text)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>мэр</span>
        )}
        {plan != null && (
          <span {...tp('План месяца', 'Сколько сделано от плана месяца по этапам бизнеса.')}
            style={{ height: 20, padding: '0 7px', borderRadius: 999, background: 'var(--gm-card-2)', color: plan >= 100 ? 'var(--gm-ok)' : 'var(--gm-text)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>
            план {plan}%
          </span>
        )}
        <span style={{ marginLeft: 'auto', display: 'inline-flex', flexWrap: 'wrap', gap: 6 }}>
          <Link to={`/game/town/${encodeURIComponent(t.townId)}`} style={actBtn} aria-label={`Город ${t.name}: что двигается`}
            {...tp('Город бизнеса', 'Посмотреть этапы, задачи и кто чем занят.')}>Город</Link>
          <button type="button" style={actBtn} onClick={() => onNote('idea')} aria-label={`Идея для ${t.name}`}
            {...tp('Идея', 'Предложите, что сделать. Мэр подтвердит — +опыт, а может, и задача.')}>💡 Идея</button>
          <button type="button" style={actBtn} onClick={() => onNote('learning')} aria-label={`Изучил: ${t.name}`}
            {...tp('Изучил', 'Разобрали конкурентов, урок, кейс — расскажите. Мэр подтвердит — +опыт.')}>📚 Изучил</button>
        </span>
      </span>
      {notes.length > 0 && (
        <ul aria-label={`Мои идеи и «изучил»: ${t.name}`} style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {notes.map(r => (
            <li key={r.id} {...(r.reason ? tp('Причина', r.reason) : {})} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '16px' }}>
              <span aria-hidden="true">{r.kind === 'idea' ? '💡' : '📚'}</span>
              <span className="gm-clamp1" style={{ flex: 1, minWidth: 0 }}>{r.title || r.note}</span>
              <b style={{ flex: 'none', color: (NOTE_ST[r.status] ?? NOTE_ST.pending).c }}>{(NOTE_ST[r.status] ?? NOTE_ST.pending).t}</b>
            </li>
          ))}
        </ul>
      )}
      {t.buildings.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: '4px 10px' }}>
          {t.buildings.map((b) => {
            const key = buildKey(t.townId, b.id)
            const look = buildingLook({ ...b, level: 0 }, true)
            const fact = num(b.fact), plan = num(b.plan)
            // денежное здание (п.15) — без сумм, только процент
            const money = isMoneyBuild(b)
            const nums = money
              ? `${plan > 0 ? Math.min(100, Math.round(fact / plan * 100)) : fact > 0 ? 100 : 0}%`
              : `${fact} из ${plan}${b.unit ? ' ' + b.unit : ''}`
            const on = selected?.kind === 'build' && selected.id === key
            const wait = pending.has(key)
            const pick = (e: MouseEvent<HTMLElement>) => onPick('build', key, e.currentTarget)
            const aria = `${b.name}: ${nums}${look.empty ? ', пустой участок' : `, уровень ${look.level}`}${wait ? ', заявка ждёт решения' : ''}`
            return (
              <li key={b.id} style={{ width: size + 24 }}>
                <button type="button" onClick={pick} aria-label={aria} aria-pressed={on} {...tp(b.name, `${nums}. Нажмите — сообщить о результате.`)} style={{
                  position: 'relative', width: '100%', boxSizing: 'border-box', padding: '4px 2px 6px', border: `1.5px solid ${on ? 'var(--gm-ring)' : 'transparent'}`,
                  borderRadius: 14, background: 'transparent', color: 'var(--gm-text)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                }}>
                  <span aria-hidden="true" style={{ width: size, height: size, display: 'block' }}>
                    {look.empty
                      ? <EmptyLot size={size} night={night} />
                      : <Building kind={b.type} color={t.color} level={look.level} lit night={night} lot size={size} smoke={false} label={aria} />}
                  </span>
                  {wait && (
                    <span aria-hidden="true" style={{
                      position: 'absolute', right: 6, top: 6, width: 10, height: 10, borderRadius: '50%', background: 'var(--gm-gold)', boxShadow: '0 0 0 2px var(--gm-bg)',
                    }} />
                  )}
                  <b className="gm-clamp1" style={{ maxWidth: '100%', fontSize: 12, lineHeight: '16px', fontWeight: 600 }}>{b.name}</b>
                  <span className="gm-tnum" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)', whiteSpace: 'nowrap' }}>
                    {money ? <b style={{ color: 'var(--gm-text)' }}>{nums}</b> : <><b style={{ color: 'var(--gm-text)' }}>{fact}</b> из {plan}</>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Зона «Бизнес-стройки» — под картой (компьютер) и после «Мой город» (телефон). Нет бизнесов — ничего. */
export default memo(ProjectBuilds)
