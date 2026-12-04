/**
 * «Бизнесы» — верхняя полоса по макету World.dc.html (header.w-hud, 04.12.2026):
 * «Мои бизнесы» и подпись, счётчики «Бизнесы / Команда (свободно) / В работе / Просрочено»,
 * справа — ресурсы клана для следующего уровня Цитадели (из CityView; нет — блока нет).
 *
 * v3 (05.12.2026): нули серые, без цветной иконки; золото — только процент (в игре нет денег);
 * названия и пояснения — в подсказках (data-tip). compact — телефон в полном экране: ряд чипов
 * поверх карты, только значок и число.
 */
import { memo } from 'react'
import type { ResourceView } from '@/types/game'
import { resourceTexts } from '@/components/game/ResourceBar'
import { tipAttrs } from '@/components/game/StageSide'
import { plural, type WorldModel } from './worldModel'
import './world.css'

const ICON = {
  map: 'M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z M9 4v13 M15 7v13',
  team: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
  work: 'M9 2h6v4H9z M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2 M9 14l2 2 4-4',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  gold: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M14.5 9.2a2.6 2.2 0 0 0-2.5-1.4c-1.5 0-2.6.8-2.6 2s1.1 1.7 2.6 2.1 2.6 1 2.6 2.2-1.1 2-2.6 2a2.7 2.2 0 0 1-2.6-1.4 M12 6v1.8 M12 16.2V18',
  bricks: 'M3 5h18v14H3z M3 9.7h18 M3 14.3h18 M9 5v4.7 M15 5v4.7 M6 9.7v4.6 M12 9.7v4.6 M18 9.7v4.6 M9 14.3V19 M15 14.3V19',
  crystals: 'M6 3h12l4 6-10 12L2 9z M2 9h20 M10 3 8 9l4 12 4-12-2-6',
}
const RES_COLOR: Record<ResourceView['key'], string> = { gold: 'var(--gold-text)', bricks: 'var(--brick)', crystals: 'var(--crystal)' }
const NUM_WORD = ['', 'один', 'два', 'три', 'четыре', 'пять']
const RES_TIP: Record<ResourceView['key'], [string, string]> = {
  gold: ['Золото', 'Общий прогресс студии, в процентах. Растёт вместе с бизнесом.'],
  bricks: ['Кирпичи', 'Кирпич — задача, закрытая в срок. С опозданием кирпича нет, штрафа тоже нет.'],
  crystals: ['Кристаллы', 'Кристалл — выигранная сделка. Нужны для уровней Цитадели.'],
}
const STAT_TIP: Record<string, [string, string]> = {
  biz: ['Бизнесы', 'Сколько бизнесов на карте.'],
  team: ['Команда', 'Люди в игре. Зелёное — свободны, можно дать задачу.'],
  jobs: ['В работе', 'Задачи «в работе» в CRM сейчас.'],
  late: ['Просрочено', 'Задачи, у которых прошёл срок.'],
}
/** Значение ресурса без денег: золото — процент, остальное — штуки. */
function resText(r: ResourceView) {
  const tx = resourceTexts(r)
  return r.key === 'gold' ? { value: `${tx.pct}%`, cap: '', pct: tx.pct } : { value: tx.value, cap: tx.cap, pct: tx.pct }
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

  const city = model.city
  const cit = model.citadel
  const clanCaption = city
    ? `${city.clanName || 'Клан'} — ${cit?.nextLevel ? `ресурсы для Цитадели ур. ${cit.nextLevel}` : 'Цитадель построена'}`
    : ''

  if (compact) {
    return (
      <header className="gw-hud">
        <ul className="gw-chips" aria-label="Бизнесы, команда, задачи и ресурсы клана">
          {stats.map(s => (
            <li key={s.key} className={`gw-chip${s.value ? '' : ' is-zero'}`} tabIndex={0} {...tip(s.key)}
              aria-label={`${s.label}: ${s.value}${s.extra ? ', ' + s.extra : ''}`}>
              <svg aria-hidden="true" width={15} height={15} viewBox="0 0 24 24" style={{ strokeWidth: 2.2, color: s.iconColor }}><path d={s.d} /></svg>
              <span style={{ color: s.value ? s.valColor : undefined }}>{s.value}</span>
              {s.key === 'team' && free.length > 0 && <small>+{free.length}</small>}
            </li>
          ))}
          {city?.resources.map(r => {
            const tx = resText(r)
            return (
              <li key={r.key} className={`gw-chip${tx.pct || (r.value ?? 0) ? '' : ' is-zero'}`} tabIndex={0}
                {...tipAttrs(...(RES_TIP[r.key] ?? [r.name, r.what] as [string, string]))} aria-label={`${r.name}: ${tx.value}`}>
                <svg aria-hidden="true" width={15} height={15} viewBox="0 0 24 24" style={{ strokeWidth: 2, color: RES_COLOR[r.key] ?? 'var(--text)' }}><path d={ICON[r.key] ?? ICON.gold} /></svg>
                {tx.value}
              </li>
            )
          })}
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
      {city && city.resources.length > 0 && (
        <div className="gw-clan">
          <span className="gw-cap" style={{ paddingLeft: 2 }}>{clanCaption}</span>
          <ul className="gw-res" aria-label={clanCaption}>
            {city.resources.map(r => {
              const tx = resText(r)
              const color = RES_COLOR[r.key] ?? 'var(--text)'
              const [tt, td] = RES_TIP[r.key] ?? [r.name, r.what] as [string, string]
              return (
                <li key={r.key} {...tipAttrs(tt, td)}>
                  <span className="gw-ico" aria-hidden="true" style={{ background: 'var(--card-2)', color }}>
                    <svg width={16} height={16} viewBox="0 0 24 24" style={{ strokeWidth: 2 }}><path d={ICON[r.key] ?? ICON.gold} /></svg>
                  </span>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 104 }}>
                    <span style={{ display: 'flex', alignItems: 'baseline', gap: 4, whiteSpace: 'nowrap' }}>
                      <b style={{ fontSize: 15, lineHeight: '19px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{tx.value}</b>
                      {tx.cap && <span className="gw-cap">{tx.cap}</span>}
                    </span>
                    <span role="img" aria-label={`${r.name}: ${tx.value}${tx.cap ? ' ' + tx.cap : ''}${cit?.nextLevel ? ` для Цитадели ур. ${cit.nextLevel}` : ''} (${tx.pct}%)`} className="gw-bar" style={{ height: 4 }}>
                      <span style={{ width: `${tx.pct}%`, background: color }} />
                    </span>
                    <span className="gw-cap">{r.name}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </header>
  )
}

export default memo(WorldTopBar)
