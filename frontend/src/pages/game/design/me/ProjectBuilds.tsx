/**
 * «Бизнес-стройки» в «Моём городе» (05.12.2026, решения владельца): бизнесы (Namo, Sabt, Samad…),
 * где человек в команде или мэр. Команда строит дома сама, с нуля, по своим результатам:
 * ничего не сделано — пустой участок (только плита и табличка), дальше — BuildingArt по
 * buildingLook(b, true). Под зданием «N из M». Нажатие → onPick('build', buildKey, el):
 * окошко («Сообщить о результате», мои заявки, цифра мэра) открывает страница.
 * Текстов-объяснений нет: названия, цифры; пояснения — в title и aria-label.
 */
import { memo, type MouseEvent } from 'react'
import Building from '@/components/game/art/BuildingArt'
import { buildingLook } from '@/lib/game/compute'
import type { FactRequest, MyGameView, MyProjectTown } from '@/types/game'
import { buildKey, isDarkTheme, type PickFn, type PickKind } from './meLogic'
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
  return (
    <section aria-labelledby="gm-pb-h" style={{
      boxSizing: 'border-box', padding: phone ? 0 : '12px 14px 14px', borderTop: phone ? undefined : '1px solid var(--gm-line)',
      display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <h2 id="gm-pb-h" style={{ margin: 0, fontSize: phone ? 17 : 16, lineHeight: '22px', fontWeight: 700 }}>Бизнес-стройки</h2>
      {towns.map((t) => <TownRow key={t.townId} t={t} size={size} night={night} pending={pending} onPick={onPick} selected={selected} />)}
    </section>
  )
}

function TownRow({ t, size, night, pending, onPick, selected }: {
  t: MyProjectTown; size: number; night: boolean; pending: Set<string>; onPick: PickFn; selected: { kind: PickKind; id: string } | null
}) {
  const hint = t.isMayor ? 'Вы мэр: подтверждаете заявки команды и вписываете цифры' : t.mayorName ? `Мэр — ${t.mayorName}` : undefined
  return (
    <div role="group" aria-label={`${t.name}${hint ? '. ' + hint : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span title={hint} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, lineHeight: '18px', fontWeight: 700 }}>
        <i aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: t.color, display: 'inline-block', flex: 'none' }} />
        <span className="gm-clamp1" style={{ minWidth: 0 }}>{t.name}</span>
        {t.isMayor && (
          <span style={{ height: 20, padding: '0 7px', borderRadius: 999, background: 'var(--gm-gold-soft)', color: 'var(--gm-gold-text)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>мэр</span>
        )}
      </span>
      {t.buildings.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: '4px 10px' }}>
          {t.buildings.map((b) => {
            const key = buildKey(t.townId, b.id)
            const look = buildingLook({ ...b, level: 0 }, true)
            const fact = num(b.fact), plan = num(b.plan)
            const on = selected?.kind === 'build' && selected.id === key
            const wait = pending.has(key)
            const pick = (e: MouseEvent<HTMLElement>) => onPick('build', key, e.currentTarget)
            const aria = `${b.name}: ${fact} из ${plan}${b.unit ? ' ' + b.unit : ''}${look.empty ? ', пустой участок' : `, уровень ${look.level}`}${wait ? ', заявка ждёт решения' : ''}`
            return (
              <li key={b.id} style={{ width: size + 24 }}>
                <button type="button" onClick={pick} aria-label={aria} aria-pressed={on} title={aria} style={{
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
                    <b style={{ color: 'var(--gm-text)' }}>{fact}</b> из {plan}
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
