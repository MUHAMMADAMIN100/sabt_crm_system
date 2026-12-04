/**
 * «Бизнесы» — верхняя полоса по макету World.dc.html (header.w-hud, 04.12.2026):
 * «Мои бизнесы» и подпись, счётчики «Бизнесы / Команда (свободно) / В работе / Просрочено».
 *
 * v3 (05.12.2026): нули серые, без цветной иконки; названия и пояснения — в подсказках (data-tip).
 * compact — телефон в полном экране: ряд чипов поверх карты, только значок и число.
 * v3.1: золота, кирпичей и кристаллов нет — одна валюта игры (монеты), денег в игре нет.
 */
import { memo } from 'react'
import { tipAttrs } from '@/components/game/StageSide'
import { plural, type WorldModel } from './worldModel'
import './world.css'

const ICON = {
  map: 'M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z M9 4v13 M15 7v13',
  team: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
  work: 'M9 2h6v4H9z M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2 M9 14l2 2 4-4',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
}
const NUM_WORD = ['', 'один', 'два', 'три', 'четыре', 'пять']
const STAT_TIP: Record<string, [string, string]> = {
  biz: ['Бизнесы', 'Сколько бизнесов на карте.'],
  team: ['Команда', 'Люди в игре. Зелёное — свободны, можно дать задачу.'],
  jobs: ['В работе', 'Задачи «в работе» в CRM сейчас.'],
  late: ['Просрочено', 'Задачи, у которых прошёл срок.'],
}
function WorldTopBar({ model, compact = false }: { model: WorldModel; compact?: boolean }) {
  const brands = new Set(model.towns.map(T => T.t.brand || T.t.name))
  const free = model.people.filter(p => p.free)
  const freeText = free.length === 1 ? (free[0].gender === 'f' ? 'свободна 1' : 'свободен 1') : free.length > 1 ? `свободны ${free.length}` : ''
  let jobs = 0, late = 0
  model.towns.forEach(T => { jobs += T.jobs; late += T.late })
  const islands = model.scene.isles.filter(I => !I.isle.capital).length
  const sub = model.capitalBrand
    ? `Столица ${model.capitalBrand}${islands ? ` и ${NUM_WORD[islands] ?? islands} ${plural(islands, 'остров', 'острова', 'островов')}` : ''}`
    : `${brands.size} ${plural(brands.size, 'бизнес', 'бизнеса', 'бизнесов')}`

  const stats = [
    { key: 'biz', label: 'Бизнесы', value: brands.size, extra: '', d: ICON.map, iconColor: 'var(--accent-text)', iconBg: 'var(--card-2)', valColor: 'var(--text)' },
    { key: 'team', label: 'Команда', value: model.people.length, extra: freeText, d: ICON.team, iconColor: 'var(--ok)', iconBg: 'var(--card-2)', valColor: 'var(--text)' },
    { key: 'jobs', label: 'В работе', value: jobs, extra: '', d: ICON.work, iconColor: 'var(--work)', iconBg: 'var(--card-2)', valColor: 'var(--text)' },
    { key: 'late', label: 'Просрочено', value: late, extra: '', d: ICON.clock, iconColor: 'var(--late)', iconBg: 'var(--late-soft)', valColor: late ? 'var(--late)' : 'var(--text)' },
  ]
  const tip = (k: string) => tipAttrs(...(STAT_TIP[k] ?? ['', ''] as [string, string]))

  if (compact) {
    return (
      <header className="gw-hud">
        <ul className="gw-chips" aria-label="Бизнесы, команда, задачи">
          {stats.map(s => (
            <li key={s.key} className={`gw-chip${s.value ? '' : ' is-zero'}`} tabIndex={0} {...tip(s.key)}
              aria-label={`${s.label}: ${s.value}${s.extra ? ', ' + s.extra : ''}`}>
              <svg aria-hidden="true" width={15} height={15} viewBox="0 0 24 24" style={{ strokeWidth: 2.2, color: s.iconColor }}><path d={s.d} /></svg>
              <span style={{ color: s.value ? s.valColor : undefined }}>{s.value}</span>
              {s.key === 'team' && free.length > 0 && <small>+{free.length}</small>}
            </li>
          ))}
        </ul>
      </header>
    )
  }

  return (
    <header className="gw-hud">
      <div className="gw-hud-title">
        <h1>Мои бизнесы</h1>
        <p>{sub}</p>
      </div>
      <ul className="gw-res" aria-label="Империя: бизнесы, команда, задачи">
        {stats.map(s => (
          <li key={s.key} className={s.value ? undefined : 'is-zero'} {...tip(s.key)}>
            <span className="gw-ico" aria-hidden="true" style={{ background: s.iconBg, color: s.iconColor }}>
              <svg width={16} height={16} viewBox="0 0 24 24" style={{ strokeWidth: 2.2 }}><path d={s.d} /></svg>
            </span>
            <span style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                <b style={{ fontSize: 18, lineHeight: '22px', fontWeight: 700, color: s.valColor, fontVariantNumeric: 'tabular-nums' }}>{s.value}</b>
                {s.extra && <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ok)', whiteSpace: 'nowrap' }}>{s.extra}</span>}
              </span>
              <span className="gw-cap">{s.label}</span>
            </span>
          </li>
        ))}
      </ul>
    </header>
  )
}

export default memo(WorldTopBar)
