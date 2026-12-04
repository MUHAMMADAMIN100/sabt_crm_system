/**
 * «Бизнесы» — правая панель «Выбранный бизнес» по макету World.dc.html (04.12.2026):
 * портрет главного здания, имя и стадия, путь стартапа, «Нет людей: N из M зданий»,
 * у столицы — районы и Цитадель, три числа (просрочено / в работе / без людей),
 * ближайшее улучшение и кнопки входа.
 * v3 (05.12.2026): кнопка «скрыть панель» — слева от заголовка (StageSideToggle); нули — серые;
 * пояснения — в подсказках. v3.1: у Цитадели — одна полоса стройки (без золота, кирпичей и
 * кристаллов: одна валюта — монеты), «Битвы месяца» нет.
 */
import { memo } from 'react'
import Building from '@/components/game/art/BuildingArt'
import { StageSideToggle, tipAttrs } from '@/components/game/StageSide'
import {
  CAPITAL_ID, firstName, pathOf, plural, rgba, type WorldModel, type WorldSelection,
} from './worldModel'
import { CitadelIcon } from './WorldScene'
import './world.css'

export interface SelectedBusinessPanelProps {
  model: WorldModel
  sel: WorldSelection
  onSelectTown: (id: string) => void
  onOpenTown: (id: string) => void
}

const ICON = {
  idle: 'M12 4a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z M5 20a7 7 0 0 1 14 0',
  check: 'M5 12l5 5 9-10',
  up: 'M12 19V5 M5 12l7-7 7 7',
  go: 'M5 12h14 M13 6l6 6-6 6',
}
const KIND_LONG = { agency: 'Агентство', marketplace: 'Маркетплейс', startup: 'Стартап' } as const
const KIND_TIP = { agency: '', marketplace: 'Бренды и лица', startup: 'Прогресс измеряется стадиями' } as const

function SelectedBusinessPanel({ model, sel, onSelectTown, onOpenTown }: SelectedBusinessPanelProps) {
  const capIds = model.capital?.townIds ?? []
  const isCap = sel.brand === CAPITAL_ID && capIds.length > 0
  const tids = isCap ? capIds : sel.brand ? [sel.brand] : []
  const Ts = tids.map(id => model.byTown.get(id)).filter((x): x is NonNullable<typeof x> => !!x)

  if (!Ts.length) {
    return (
      <section className="gw-panel" aria-labelledby="gw-card-title">
        <div className="gw-ph"><StageSideToggle /><h2 id="gw-card-title" {...tipAttrs('Выбранный бизнес', 'Нажмите на остров или карточку бизнеса на карте.')}>Выбранный бизнес</h2></div>
      </section>
    )
  }

  const t0 = Ts[0].t
  let late = 0, jobs = 0, idle = 0, total = 0, lvl = 0
  Ts.forEach(T => { late += T.late; jobs += T.jobs; idle += T.idle; total += T.buildings.length; lvl += T.level })
  const ppl = model.people.filter(p => Ts.some(T => p.towns.some(z => z.id === T.t.id)))
  let nx: { name: string; text: string; day: string; tid: string; eta: number } | null = null
  Ts.forEach(T => { if (T.next && (!nx || T.next.eta < nx.eta)) nx = { ...T.next, tid: T.t.id } })
  const next = nx as { name: string; text: string; day: string; tid: string; eta: number } | null
  const path = isCap ? null : pathOf(t0, model.startupPath)
  const name = isCap ? (model.capitalBrand ?? t0.brand) : (t0.brand || t0.name)
  const color = t0.color
  const soft = rgba(isCap ? '#FBBF24' : t0.color, 0.35)
  const idleNames: string[] = []
  Ts.forEach(T => T.buildings.forEach(x => { if (x.state === 'idle') idleNames.push((isCap ? model.label(T.t.id) + ' · ' : '') + x.b.name) }))

  // кто помогает острову: люди с задачами в нём; нет — команда бизнеса без задач
  let helpers = 'Людей нет'
  if (!isCap) {
    const parts = ppl.map(p => `${p.short} — ${p.towns.find(z => z.id === t0.id)?.text ?? ''}`)
    const fromCap = ppl.length > 0 && ppl.every(p => capIds.some(c => p.towns.some(z => z.id === c) || (model.teamIds.get(c) ?? []).includes(p.id)))
    const team = (model.teamIds.get(t0.id) ?? []).map(id => model.byPerson.get(id)).filter(Boolean).map(p => firstName(p!.name))
    if (parts.length) helpers = (fromCap ? 'Из столицы: ' : 'Помогают: ') + parts.join(', ')
    else if (team.length) helpers = `В команде: ${team.join(', ')}`
  }

  const cit = isCap ? model.citadel : null
  const districtId = sel.district ?? capIds[0]

  return (
    <section className="gw-panel" aria-labelledby="gw-card-title">
      <div className="gw-ph">
        <StageSideToggle />
        <h2>Выбранный бизнес</h2>
        <span className="gw-mini" style={{ color: ppl.length ? undefined : 'var(--muted)' }}>{ppl.length} {plural(ppl.length, 'человек', 'человека', 'человек')} с задачами</span>
      </div>
      <div className="gw-pb">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span aria-hidden="true" style={{
            flex: 'none', width: 76, height: 76, borderRadius: 8, border: '1px solid var(--line)', overflow: 'hidden',
            background: `radial-gradient(ellipse 60% 30% at 50% 82%, ${soft}, transparent 75%), var(--card-2)`,
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          }}>
            <Building kind={isCap ? 'hall' : t0.kind === 'startup' ? 'lab' : 'studio'} color={color}
              level={Math.max(1, Math.min(5, Math.ceil(lvl / 6)))} lit={ppl.length > 0} late={late > 0} ready={false} night size={68}
              label={`${name}: главное здание`} />
          </span>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <i aria-hidden="true" className="gw-dot" style={{ width: 9, height: 9, background: color }} />
              <b id="gw-card-title" style={{ fontSize: 17, lineHeight: '22px', fontWeight: 600 }}>{name}</b>
              <span className="gw-stage" style={{ borderColor: isCap ? 'var(--gold-text)' : t0.color, color: isCap ? 'var(--gold-text)' : 'var(--text)' }}>
                {isCap ? 'столица' : t0.stage || 'бизнес'}
              </span>
            </span>
            <span className="gw-mini" {...(!isCap && KIND_TIP[t0.kind] ? tipAttrs(KIND_LONG[t0.kind] ?? 'Бизнес', KIND_TIP[t0.kind] + '.') : {})}>
              {isCap ? `Районы ${capIds.map(model.label).join(' и ')}` : KIND_LONG[t0.kind] ?? ''}
            </span>
            <span style={{ fontSize: 13, lineHeight: '18px' }}>
              {isCap ? (t0.sub || '').split(':')[0].trim() || 'Основной бизнес' : t0.sub}
            </span>
          </span>
        </div>

        {path && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="gw-mini">Путь: <b style={{ color: 'var(--text)', fontWeight: 600 }}>{path.now}</b> · {path.step}</span>
            <ol className="gw-steps" aria-label={path.aria}>
              {path.steps.map(ps => (
                <li key={ps.name} className="gw-step" aria-current={ps.now ? 'step' : undefined} style={{
                  background: ps.now ? rgba(t0.color, 0.2) : 'transparent',
                  borderColor: ps.now ? t0.color : ps.done ? rgba(t0.color, 0.45) : 'var(--line)',
                  color: ps.now || ps.done ? 'var(--text)' : 'var(--muted)', fontWeight: ps.now ? 700 : 500,
                }}>
                  {ps.done && <svg aria-hidden="true" width={11} height={11} viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.check} /></svg>}
                  {ps.name}
                </li>
              ))}
            </ol>
          </div>
        )}

        {!isCap && idle > 0 && (
          <div className="gw-block" style={{ borderColor: 'var(--vac-line)', borderStyle: 'dashed', gap: 6 }}>
            <span className="gw-block-h">
              <svg aria-hidden="true" width={15} height={15} viewBox="0 0 24 24" style={{ flex: 'none', fill: 'none', stroke: 'var(--vac-ink)', strokeWidth: 2.4, strokeLinecap: 'round', strokeDasharray: '3 3' }}><path d={ICON.idle} /></svg>
              Нет людей: {idle} из {total} {plural(total, 'здания', 'зданий', 'зданий')}
            </span>
            <span className="gw-tags">
              {idleNames.slice(0, 6).map(n => <span key={n} className="gw-tag" style={{ fontWeight: 500, background: 'var(--card-2)', color: 'var(--text)' }}>{n}</span>)}
            </span>
            <span className="gw-mini">{helpers}</span>
          </div>
        )}

        {isCap && (
          <ul className="gw-list" aria-label={`Районы столицы ${name}`}>
            {Ts.map(T => {
              const on = sel.district === T.t.id
              return (
                <li key={T.t.id}>
                  <button type="button" className="gw-row" onClick={() => onSelectTown(T.t.id)} aria-pressed={on}
                    style={{ background: on ? 'var(--card-2)' : undefined, boxShadow: `inset 3px 0 0 ${on ? T.t.color : 'transparent'}` }}>
                    <span style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <i aria-hidden="true" className="gw-dot" style={{ background: T.t.color }} />
                      <b style={{ fontWeight: 600 }}>{model.label(T.t.id)}</b>
                      <span className="gw-mini">ур. {T.level} · план {T.planPct}%</span>
                      {T.late > 0 && <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 700, color: 'var(--late)' }}>просрочено {T.late}</span>}
                    </span>
                    <span role="img" aria-label={`План месяца ${T.planPct}%`} className="gw-bar" style={{ width: '100%' }}>
                      <span style={{ width: `${Math.min(100, T.planPct)}%`, background: T.t.color }} />
                    </span>
                    <span className="gw-mini" style={{ width: '100%' }}>
                      {T.next ? `Ближайшее улучшение: ${T.next.name} — через ${T.next.text}, ${T.next.day}` : 'Ближайших улучшений нет'}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {cit && (
          <div className="gw-block">
            <span className="gw-block-h">
              <CitadelIcon />Цитадель «{cit.title}»
              <span className="gw-mini" style={{ marginLeft: 'auto' }}>ур. {cit.level}{cit.nextLevel ? ` → ${cit.nextLevel}` : ''}</span>
            </span>
            <span className="gw-mini" {...(cit.nextLevel ? tipAttrs('Цитадель', 'Своя студия растёт от монет всей команды.') : {})}>
              {cit.nextLevel
                ? `«${cit.name}» → «${cit.nextName ?? ''}» · ${model.buildPct}%`
                : `«${cit.name}» · построена`}
            </span>
            {cit.nextLevel && (
              <span role="img" aria-label={`Стройка ур. ${cit.nextLevel}: ${model.buildPct}%`} className="gw-bar">
                <span style={{ width: `${model.buildPct}%`, background: 'var(--gold)' }} />
              </span>
            )}
            {cit.unlocks && <span className="gw-mini">Откроет: {cit.unlocks}</span>}
          </div>
        )}

        <dl className="gw-kv">
          <div {...tipAttrs('Просрочено', 'На этих зданиях есть задачи с прошедшим сроком.')}><dt>Просрочено</dt><dd style={{ color: late ? 'var(--late)' : 'var(--muted)' }}>{late}</dd></div>
          <div {...tipAttrs('Стройка', 'Задачи «в работе» в CRM сейчас.')}><dt>В работе</dt><dd style={{ color: jobs ? 'var(--text)' : 'var(--muted)' }}>{jobs}</dd></div>
          <div {...tipAttrs('Нет людей', 'На этих этапах никто не работает — здание тёмное.')}><dt>Без людей</dt><dd style={{ color: idle ? 'var(--vac-ink)' : 'var(--muted)' }}>{idle} из {total}</dd></div>
        </dl>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, lineHeight: '18px' }}>
          <svg aria-hidden="true" width={15} height={15} viewBox="0 0 24 24" style={{ flex: 'none', marginTop: 1, fill: 'none', stroke: 'var(--gold-text)', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.up} /></svg>
          <span>
            <span style={{ color: 'var(--muted)' }}>Ближайшее улучшение: </span>
            <b style={{ fontWeight: 600 }}>{next ? next.name + (isCap ? ` (${model.label(next.tid)})` : '') : 'пока нет'}</b>{' '}
            <span style={{ color: 'var(--muted)' }}>{next ? `— через ${next.text}, ${next.day}` : '— нужны люди'}</span>
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="gw-btn gw-btn-primary" onClick={() => onOpenTown(isCap ? CAPITAL_ID : t0.id)}>
            {isCap ? 'Главный город' : 'Войти в город'}
            <svg aria-hidden="true" width={16} height={16} viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.go} /></svg>
          </button>
          {isCap && districtId && (
            <button type="button" className="gw-btn" onClick={() => onOpenTown(districtId)}>Район {model.label(districtId)}</button>
          )}
        </div>
      </div>
    </section>
  )
}

export default memo(SelectedBusinessPanel)
