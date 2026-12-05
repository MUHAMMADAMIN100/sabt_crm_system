// «Город бизнеса» — шапка по макету (04.12.2026).
// Компьютер (Town.dc.html): строка навигации страницы (nav — вкладки бизнесов, «Все бизнесы»,
// «Город / Схема» — их даёт страница) и полоса ресурсов: название, уровень, план, в работе,
// просрочено, заняты / свободны и кнопка «ближайшее улучшение».
// Телефон (MobileTown.dc.html): поверх карты — навигация, ресурсы в одну строку, путь стартапа,
// «ближайшее» и «свободны».
// v3 (05.12.2026): названия цифр — в подсказках (data-tip); нули серые; chips — телефон в полном
// экране: ресурсы рядом чипов 32 px (значок и число) поверх карты.
import { Fragment, memo, type ReactNode, type Ref } from 'react'
import { tipAttrs } from '@/components/game/StageSide'
import { ICON, type HudModel, type ResItem } from './townModel'

const RES_TIP: Record<ResItem['key'], [string, string]> = {
  level: ['Уровень города', 'Сумма уровней зданий. Здание растёт, когда этап выполняет план.'],
  plan: ['План месяца', 'Сколько сделано от плана месяца.'],
  jobs: ['Стройка', 'Задачи «в работе» в CRM сейчас.'],
  late: ['Просрочено', 'Задачи, у которых прошёл срок.'],
  people: ['Заняты / свободны', 'Свободен — нет задач в работе, можно дать задачу.'],
}
const resTip = (k: ResItem['key']) => tipAttrs(...RES_TIP[k])
/** Нуль — серым, без цвета (иначе «0 просрочено» читается как тревога). */
const isZero = (r: ResItem) => r.key !== 'level' && r.key !== 'people' && /^0%?$/.test(r.value)

export interface TownTopBarProps {
  hud: HudModel
  variant: 'desktop' | 'mobile'
  /** Верхняя строка страницы: вкладки бизнесов, «Все бизнесы», «Город / Схема». */
  nav?: ReactNode
  /** «Ближайшее улучшение» — показать здание (страница откроет окно над ним). */
  onNext: (buildingId: string) => void
  /** Телефон: «Свободны: N» — по очереди показывает свободных людей. */
  onFree?: (el: HTMLElement) => void
  /** Телефон в полном экране: ресурсы чипами (значок и число), названия — в подсказках.
   *  Компьютер в полном экране (оболочка игры): навигация и цифры — слоем поверх карты (v3.1). */
  chips?: boolean
  /** Слой поверх карты (компьютер, chips): его высоту меряет вид — кнопки масштаба и «как было» ниже. */
  overlayRef?: Ref<HTMLDivElement>
}

/** Телефон: где кончаются слои сверху (навигация, чипы, путь, «ближайшее» и «свободны») — карта
 *  вписывается ниже, чтобы чип «Свободны» не закрывал таблички (v3.1, тест). */
export function mobileBarBottom(hud: HudModel, nav: boolean, chips: boolean): number {
  const base = nav ? 58 : 8, resH = chips ? 32 : 46
  return base + resH + 6 + (hud.path ? 38 : 2) + 44 + 8
}

const Ico = ({ d, size, w = 2, color }: { d: string; size: number; w?: number; color?: string }) => (
  <svg aria-hidden="true" className="gt-ico" width={size} height={size} viewBox="0 0 24 24" style={{ strokeWidth: w, color }}><path d={d} /></svg>
)

/** Компьютер в полном экране: навигация, цифры чипами и «ближайшее» — слоем поверх карты, не полосой
 *  над ней (v3.1, владелец: «всё лишнее — поверх карты»). Названия цифр — в подсказках. */
function DesktopOverlay({ hud, nav, onNext, overlayRef }: TownTopBarProps) {
  const nx = hud.next
  const box = { pointerEvents: 'auto', borderRadius: 12, border: '1px solid var(--gt-line)', background: 'var(--gt-hud)', boxShadow: '0 6px 16px var(--gt-shadow)' } as const
  return (
    <div ref={overlayRef} style={{ position: 'absolute', left: 12, right: 12, top: 12, zIndex: 7, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, pointerEvents: 'none' }}>
      <h1 className="gt-sr">{hud.name}</h1>
      {nav && <div style={{ ...box, minWidth: 0, maxWidth: '100%', padding: 3, display: 'flex', alignItems: 'center' }}>{nav}</div>}
      <ul aria-label="Ресурсы городка" className="gt-noscroll gt-chips" style={{ pointerEvents: 'auto', maxWidth: '100%' }}>
        {hud.res.map(r => {
          const late = r.key === 'late', zero = isZero(r)
          const fg = zero ? 'var(--gt-muted)' : late ? 'var(--gt-late)' : 'var(--gt-text)'
          return (
            <li key={r.key} tabIndex={0} className="gt-chip" {...resTip(r.key)} aria-label={`${r.label}: ${r.value}`} style={{ color: fg, height: 36 }}>
              <Ico d={r.d} size={15} w={2.2} color={zero ? 'var(--gt-muted)' : late ? fg : r.color} />{r.value}
            </li>
          )
        })}
      </ul>
      {nx && (
        <button type="button" onClick={() => onNext(nx.id)} {...tipAttrs('Ближайшее улучшение', 'Нажмите — карта покажет здание.')}
          aria-label={`Ближайшее улучшение: «${nx.name}» через ${nx.text}, ${nx.day}. Показать`}
          style={{ ...box, height: 36, maxWidth: '100%', padding: '0 12px 0 6px', color: 'var(--gt-text)', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, whiteSpace: 'nowrap', cursor: 'pointer' }}>
          <span aria-hidden="true" style={{ flex: 'none', width: 24, height: 24, borderRadius: 7, background: 'var(--gt-ok-soft)', color: 'var(--gt-ok)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            <Ico d={ICON.up} size={14} w={2.4} />
          </span>
          <span className="gt-ell"><b style={{ fontWeight: 600 }}>{nx.name}</b> <span style={{ color: 'var(--gt-ok)', fontWeight: 600 }}>· {nx.text}</span></span>
        </button>
      )}
    </div>
  )
}

function DesktopBar({ hud, nav, onNext }: TownTopBarProps) {
  const nx = hud.next
  return (
    <header style={{ flex: 'none', display: 'flex', flexDirection: 'column', borderBottom: '1px solid var(--gt-line)', background: 'var(--gt-bg)' }}>
      {nav && (
        <div style={{ minHeight: 54, padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>{nav}</div>
      )}
      <div role="group" aria-label="Ресурсы городка" className="gt-noscroll"
        style={{ height: 50, padding: '0 12px', display: 'flex', alignItems: 'center', gap: 2, background: 'var(--gt-strip)', borderTop: nav ? '1px solid var(--gt-line)' : 0, overflowX: 'auto' }}>
        <h1 style={{ margin: '0 10px 0 4px', fontSize: 16, lineHeight: '22px', fontWeight: 700, whiteSpace: 'nowrap' }}>{hud.name}</h1>
        {hud.res.map(r => (
          <Fragment key={r.key}>
            <span aria-hidden="true" style={{ flex: 'none', width: 1, height: 26, background: 'var(--gt-line)', margin: '0 4px' }} />
            <span style={{ flex: 'none', height: 40, padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }} {...resTip(r.key)}>
              <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 8, background: isZero(r) ? 'var(--gt-card-2)' : r.tint, color: isZero(r) ? 'var(--gt-muted)' : r.color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <Ico d={r.d} size={16} w={2.2} />
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <b className="gt-nums" style={{ fontSize: 16, lineHeight: '20px', fontWeight: 700, color: isZero(r) ? 'var(--gt-muted)' : r.valColor }}>{r.value}</b>
                  {r.bar !== null && (
                    <span aria-hidden="true" className="gt-bar" style={{ width: 44 }}><i style={{ width: r.bar + '%', background: 'var(--gt-ok)' }} /></span>
                  )}
                </span>
                <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gt-muted)' }}>{r.label}</span>
              </span>
            </span>
          </Fragment>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" disabled={!nx} onClick={() => nx && onNext(nx.id)}
          aria-label={nx ? `Ближайшее улучшение: «${nx.name}» через ${nx.text}, ${nx.day}. Показать` : `Ближайшее улучшение: ${hud.nextEmpty}`}
          style={{ flex: 'none', height: 42, padding: '0 12px 0 6px', borderRadius: 10, border: '1px solid var(--gt-line)', background: 'var(--gt-card)', color: 'var(--gt-text)', display: 'inline-flex', alignItems: 'center', gap: 8, textAlign: 'left', whiteSpace: 'nowrap', cursor: nx ? 'pointer' : 'default' }}>
          <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--gt-ok-soft)', color: 'var(--gt-ok)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            <Ico d={ICON.up} size={16} w={2.4} />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gt-muted)' }}>ближайшее улучшение</span>
            <span style={{ fontSize: 14, lineHeight: '19px' }}>
              <b style={{ fontWeight: 600 }}>{nx ? nx.name : hud.nextEmpty}</b>{' '}
              {nx && <span style={{ color: 'var(--gt-ok)', fontWeight: 600 }}>через {nx.text} — {nx.day}</span>}
            </span>
          </span>
        </button>
      </div>
    </header>
  )
}

function MobileBar({ hud, nav, onNext, onFree, chips }: TownTopBarProps) {
  const base = nav ? 58 : 8
  const path = hud.path
  const resH = chips ? 32 : 46
  const rowTop = mobileBarBottom(hud, !!nav, !!chips) - 44 - 8
  const frees = hud.frees
  const freeText = frees.length === 1 ? (frees[0].gender === 'f' ? 'Свободна: 1' : 'Свободен: 1') : frees.length ? 'Свободны: ' + frees.length : 'Все заняты'
  const nx = hud.next
  return (
    <>
      <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: rowTop + 4, pointerEvents: 'none', background: 'linear-gradient(180deg, var(--gt-scrim) 0%, var(--gt-scrim) 55%, transparent 100%)' }} />
      {nav && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: 8, minHeight: 44, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px' }}>{nav}</div>
      )}
      {chips ? (
        <ul aria-label="Ресурсы городка" className="gt-noscroll gt-chips" style={{ position: 'absolute', left: 8, right: 8, top: base, height: 32 }}>
          {hud.res.map(r => {
            const late = r.key === 'late'
            const zero = isZero(r)
            const fg = zero ? 'var(--gt-muted)' : late ? 'var(--gt-late)' : 'var(--gt-text)'
            const value = r.key === 'people' ? String(hud.counts.people) : r.value
            return (
              <li key={r.key} tabIndex={0} className="gt-chip" {...resTip(r.key)} aria-label={`${r.label}: ${r.value}`} style={{ color: fg }}>
                <Ico d={r.dm} size={14} w={2.2} color={zero ? 'var(--gt-muted)' : late ? fg : 'var(--gt-accent-text)'} />{value}
              </li>
            )
          })}
        </ul>
      ) : (
      <ul aria-label="Ресурсы городка" style={{ position: 'absolute', left: 12, right: 12, top: base, height: 46, margin: 0, padding: '0 6px', listStyle: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderRadius: 14, border: '1px solid var(--gt-line)', background: 'var(--gt-hud)', boxShadow: '0 6px 16px var(--gt-shadow)' }}>
        {hud.res.map(r => {
          const late = r.key === 'late'
          const fg = isZero(r) ? 'var(--gt-muted)' : late ? 'var(--gt-late)' : 'var(--gt-text)'
          const ic = late ? fg : 'var(--gt-accent-text)'
          const value = r.key === 'people' ? String(hud.counts.people) : r.value
          return (
            <li key={r.key} {...resTip(r.key)} style={{ minWidth: 0, padding: '0 3px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
              <span className="gt-nums" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 15, lineHeight: '18px', fontWeight: 700, color: fg, whiteSpace: 'nowrap' }}>
                <Ico d={r.dm} size={14} w={2.2} color={ic} />{value}
              </span>
              {r.bar !== null && (
                <span aria-hidden="true" className="gt-bar" style={{ width: 40, height: 4 }}><i style={{ width: r.bar + '%', background: hud.color }} /></span>
              )}
              <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gt-muted)', whiteSpace: 'nowrap' }}>{r.short}</span>
            </li>
          )
        })}
      </ul>
      )}
      {path && (
        <div role="group" aria-label={path.aria} style={{ position: 'absolute', left: chips ? 8 : 12, right: chips ? 8 : 12, top: base + resH + 6, height: 32, padding: '0 10px', borderRadius: 12, border: '1px solid var(--gt-line)', background: 'var(--gt-hud)', boxShadow: '0 6px 16px var(--gt-shadow)', display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap', overflow: 'hidden' }}>
          <b style={{ flex: 'none', fontSize: 13, lineHeight: '18px', fontWeight: 700 }}>{hud.name}</b>
          <span aria-hidden="true" style={{ flex: 'none', display: 'flex', gap: 3 }}>
            {path.steps.map(st => (
              <i key={st.name} style={{ display: 'block', width: 13, height: 6, borderRadius: 3, background: st.state === 'now' ? 'var(--gt-gold)' : st.state === 'done' ? 'var(--gt-ok)' : 'var(--gt-track)' }} />
            ))}
          </span>
          <b style={{ flex: 'none', fontSize: 13, lineHeight: '18px', fontWeight: 700, color: 'var(--gt-gold-text)' }}>{path.now}</b>
          <span className="gt-ell" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>{path.next}</span>
        </div>
      )}
      <div style={{ position: 'absolute', right: 12, top: rowTop, display: 'flex', alignItems: 'center', gap: 6, maxWidth: 'calc(100% - 24px)' }}>
        {nx && (
          <button type="button" onClick={() => onNext(nx.id)} {...tipAttrs('Скоро уровень', 'Ближайшее улучшение: нажмите — карта покажет здание.')}
            aria-label={`Ближайшее улучшение: «${nx.name}» через ${nx.text}, ${nx.day}. Показать`}
            style={{ minWidth: 0, height: 44, padding: '0 12px 0 8px', borderRadius: 999, border: '1px solid var(--gt-line)', background: 'var(--gt-hud)', color: 'var(--gt-text)', display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, whiteSpace: 'nowrap', cursor: 'pointer', boxShadow: '0 6px 16px var(--gt-shadow)' }}>
            <span aria-hidden="true" style={{ flex: 'none', width: 28, height: 28, borderRadius: '50%', background: 'var(--gt-track)', color: 'var(--gt-ok)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Ico d={ICON.up} size={15} w={2.4} />
            </span>
            <span className="gt-ell"><b style={{ fontWeight: 700 }}>{nx.name}</b> · {nx.text}</span>
          </button>
        )}
        <button type="button" disabled={!frees.length} onClick={e => onFree?.(e.currentTarget)}
          aria-label={(frees.length ? 'Свободные люди: ' + frees.map(f => f.name).join(', ') : 'Свободных людей нет') + (frees.length ? '. Показать по очереди' : '')}
          style={{ flex: 'none', height: 44, padding: '0 12px 0 10px', borderRadius: 999, border: '1px solid var(--gt-line)', background: 'var(--gt-hud)', color: frees.length ? 'var(--gt-ok)' : 'var(--gt-muted)', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', cursor: frees.length ? 'pointer' : 'default', boxShadow: '0 6px 16px var(--gt-shadow)' }}>
          <Ico d={ICON.people} size={18} w={2.2} />{freeText}
        </button>
      </div>
    </>
  )
}

function TownTopBar(props: TownTopBarProps) {
  return props.variant === 'mobile' ? <MobileBar {...props} /> : props.chips ? <DesktopOverlay {...props} /> : <DesktopBar {...props} />
}

export default memo(TownTopBar)
