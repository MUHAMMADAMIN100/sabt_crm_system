/**
 * «Игра» · Главный город по макету (04.12.2026): полоса клана и его ресурсов — перенос HUD
 * biz-design/MainCity.dc.html (.mc-hud: герб, название и состав клана, строители, три ресурса
 * с полосой до следующего уровня Цитадели и подсказкой «откуда берётся»), панели правой колонки
 * макета и полоса ресурсов телефона (MobileCity: проценты до уровня, по нажатию — пояснение).
 *
 * Проще (владелец 04.12.2026): «Битва месяца» и вклад недели — в свёрнутом <details> «Подробнее»;
 * «Испытаний клана» в CityView нет — блока нет. Ленту клана, если она пустая, не показываем.
 *
 * Приватность (GAME_SPEC §7): сумма золота (фонд) приходит только основателю; у остальных
 * value = null — показываем проценты, а в ленте — «+ золото в фонд» без суммы.
 */
import { memo, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import Npc from '@/components/game/art/NpcArt'
import { BuilderHut, RES_COLOR, RES_ICON, resourceTexts, type ResourceKey } from '@/components/game/ResourceBar'
import { useRise } from '@/lib/game/gameMotion'
import type { CityHouse, CityView, FeedItem, ResourceView } from '@/types/game'
import { fmtN, plural, whenText } from '../../gameUi'
import { CASTLE_PATH, MICON } from './cityArt'
import { LineIcon, StarsRow } from './CityScene'
import './city.css'

/** Значок ресурса 4 слоями (resIcon макета). */
export function ResIcon({ k, size = 32 }: { k: ResourceKey; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" style={{ flex: 'none' }}>
      {(RES_ICON[k] || RES_ICON.gold).map((l, i) => <path key={i} d={l.d} fillRule="evenodd" style={{ fill: l.f }} />)}
    </svg>
  )
}

// ─────────────────────────── Компьютер: полоса клана ───────────────────────────

export interface CityTopBarProps {
  data: CityView
  isFounder: boolean
  onOpenCitadel: () => void
}

function CityTopBar({ data, isFounder, onOpenCitadel }: CityTopBarProps) {
  const b = data.builders
  const total = Math.max(0, Math.round(b.total || 0))
  const busy = Math.max(0, Math.round(b.busy || 0))
  return (
    <header className="gc-hud">
      <div className="gc-clan">
        <svg aria-hidden="true" width="42" height="46" viewBox="0 0 42 46" style={{ flex: 'none' }}>
          <path d="M21 2 L38 8 V23 C38 34 30 40.5 21 44 C12 40.5 4 34 4 23 V8 Z" style={{ fill: 'var(--gc-emb)', stroke: '#FBBF24', strokeWidth: 2 }} />
          <path d="M11.5 15 L15.5 30 L21 19 L26.5 30 L30.5 15" style={{ fill: 'none', stroke: '#FBBF24', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        </svg>
        <div className="gc-clan-txt">
          <p className="gc-clan-name">{data.clanName}</p>
          <span className="gc-clan-sub">{data.members} {plural(data.members, 'человек', 'человека', 'человек')}</span>
        </div>
      </div>
      <span className="gc-grow" />
      <div className="gc-builders" role="group" aria-label={b.text || `Строители: ${busy} из ${total} заняты`} title={b.text || undefined}>
        <span className="gc-huts">
          {Array.from({ length: total }, (_, i) => (
            <BuilderHut key={i} busy={i < busy} title={i < busy ? 'Строитель занят' : 'Строитель свободен'} />
          ))}
        </span>
        <span className="gc-b-txt">
          <b>Строители {busy}/{total}</b>
          <span>{data.viewer === 'ceo' ? 'приоритеты недели' : 'задачи в работе'}</span>
        </span>
      </div>
      <span className="gc-grow" />
      <ul className="gc-res-list" aria-label="Ресурсы клана">
        {data.resources.map((x) => (
          <ResItem key={x.key} x={x} nextLevel={data.citadel.nextLevel} isFounder={isFounder} onOpen={onOpenCitadel} />
        ))}
      </ul>
    </header>
  )
}

export default memo(CityTopBar)

function ResItem({ x, nextLevel, isFounder, onOpen }: { x: ResourceView; nextLevel: number | null; isFounder: boolean; onOpen: () => void }) {
  const t = resourceTexts(x, nextLevel)
  const rise = useRise(x.value)
  const rate = x.key === 'gold' && x.value == null
    ? 'Взносы раз в месяц. Суммы видит основатель.'
    : x.rateText ? x.rateText + (x.key === 'bricks' ? '. Задача с опозданием — 0, без штрафа.' : '.') : ''
  return (
    <li>
      <button type="button" className="gc-res" onClick={onOpen}
        aria-label={`${x.name}: ${t.value}${t.cap ? ', ' + t.cap : ''}. Откуда: ${x.what}. Открыть Цитадель`}>
        <ResIcon k={x.key} />
        <span className="gc-res-main">
          <span className="gc-res-row"><b className="gc-res-val">{t.value}</b><span className="gc-res-name">{x.name}</span></span>
          <span className="gc-bar"><span style={{ transform: `translateX(${t.pct - 100}%)`, background: RES_COLOR[x.key] }} /></span>
          <span className="gc-res-cap">{t.cap}</span>
        </span>
        <span className="gc-tip" role="tooltip"><b>{x.name} — откуда берётся</b>{t.what}{rate && <span>{rate}</span>}</span>
      </button>
      {rise && (x.key !== 'gold' || isFounder) && (
        <span key={rise.key} className="gc-respop" aria-hidden="true">+{fmtN(rise.delta)}</span>
      )}
    </li>
  )
}

// ─────────────────────────── Панели (правая колонка макета) ───────────────────────────

const panelHead = (id: string, title: string, note?: string) => (
  <div className="gc-ph"><h2 id={id}>{title}</h2>{note && <span>{note}</span>}</div>
)

/** Что показать в строке ленты рядом с именем. Сумму золота — только основателю. */
function feedAmount(f: FeedItem, isFounder: boolean): { text: string; color: string; zero?: boolean } | null {
  if (f.kind === 'late' || ((f.kind === 'brick' || f.kind === 'crystal') && !f.amount)) return { text: '0', color: '', zero: true }
  if (f.kind === 'brick') return { text: `+${fmtN(f.amount)} ${plural(f.amount, 'кирпич', 'кирпича', 'кирпичей')}`, color: '#E57A4E' }
  if (f.kind === 'crystal') return { text: `+${fmtN(f.amount)} ${plural(f.amount, 'кристалл', 'кристалла', 'кристаллов')}`, color: '#22D3EE' }
  if (f.kind === 'gold') return { text: isFounder && f.amount ? `+${fmtN(f.amount)} с. золота` : '+ золото в фонд', color: 'var(--gc-gold-text)' }
  return null
}

/** «Лента клана» — кто что принёс (пустая — не рисуется вовсе). */
export const FeedPanel = memo(function FeedPanel({ data, isFounder, limit = 5 }: { data: CityView; isFounder: boolean; limit?: number }) {
  const byId = useMemo(() => new Map(data.houses.map((h) => [h.userId, h])), [data.houses])
  const items = data.feed.slice(0, limit)
  if (!items.length) return null
  return (
    <section className="gc-panel" aria-labelledby="gc-feed-h">
      {panelHead('gc-feed-h', 'Лента клана', 'кто что принёс')}
      <ul className="gc-feed">
        {items.map((f, i) => {
          const h: CityHouse | undefined = f.userId ? byId.get(f.userId) : undefined
          const amt = feedAmount(f, isFounder)
          const res: ResourceKey | null = f.kind === 'brick' ? 'bricks' : f.kind === 'crystal' ? 'crystals' : f.kind === 'gold' ? 'gold' : null
          return (
            <li key={`${f.at}-${i}`}>
              <span className="gc-ava" aria-hidden="true">
                {h ? <Npc look={h.look} size={32} label={h.name} />
                  : <span style={{ marginBottom: 7, color: 'var(--gc-gold-text)' }}><LineIcon d={CASTLE_PATH} size={22} w={2.2} /></span>}
              </span>
              <span className="gc-ftxt">
                <b style={{ fontWeight: 600 }}>{h?.isMe ? 'Вы' : f.name}</b>{' '}
                {amt?.zero && <span className="gc-zero">0</span>}
                {amt && !amt.zero && <span className="gc-amt" style={{ color: amt.color }}>{amt.text}</span>}
                {amt ? ' — ' : ''}{f.text}
                <small>{whenText(f.at)}</small>
              </span>
              {res && <span style={{ marginTop: 1 }}><ResIcon k={res} size={18} /></span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
})

/** «Вклад недели» — кирпичи каждого (у кого есть дом — с его человечком). */
function DonationsPanel({ data }: { data: CityView }) {
  const byId = useMemo(() => new Map(data.houses.map((h) => [h.userId, h])), [data.houses])
  const max = Math.max(1, ...data.donations.map((d) => d.bricks))
  const sum = data.donations.reduce((a, d) => a + d.bricks, 0)
  return (
    <section className="gc-panel" aria-labelledby="gc-don-h">
      {panelHead('gc-don-h', 'Вклад недели', `${fmtN(sum)} ${plural(sum, 'кирпич', 'кирпича', 'кирпичей')}`)}
      <div className="gc-pb">
        {data.donations.length === 0
          ? <span className="gc-note">На этой неделе кирпичей ещё нет.</span>
          : (
            <ul className="gc-don">
              {data.donations.map((d) => {
                const h = byId.get(d.userId)
                const name = h?.isMe ? 'Вы' : d.name
                return (
                  <li key={d.userId}>
                    <span className="gc-ava" aria-hidden="true" style={{ width: 26, height: 32 }}><Npc look={h?.look ?? null} size={28} label={d.name} /></span>
                    <span className="gc-don-t">
                      <span><span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span><b>{d.bricks}</b></span>
                      <span className="gc-bar" role="img" aria-label={`${name}: ${d.bricks} ${plural(d.bricks, 'кирпич', 'кирпича', 'кирпичей')}`}>
                        <span style={{ transform: `translateX(${Math.round(d.bricks / max * 100) - 100}%)`, background: '#E57A4E' }} />
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        <span className="gc-note">Кирпич — задача, закрытая в срок. С опозданием — 0, без штрафа.</span>
      </div>
    </section>
  )
}

/** «Битва месяца»: районы, план и звёзды (компьютер — строки макета, телефон — карточки MobileCity). */
function WarPanel({ data, mobile }: { data: CityView; mobile?: boolean }) {
  const rule = '★ — план 50%, ★★ — 75%, ★★★ — 100%.'
  return (
    <section className="gc-panel" aria-labelledby="gc-war-h">
      {panelHead('gc-war-h', 'Битва месяца', `${data.warTotal} из ${data.warMax} ★`)}
      <div className="gc-pb">
        {data.war.length === 0 && <span className="gc-note">Районы появятся, когда основатель настроит бизнесы.</span>}
        {data.war.map((w) => {
          const aria = `${w.stars} ${plural(w.stars, 'звезда', 'звезды', 'звёзд')} из 3`
          if (!mobile) {
            return (
              <div key={w.townId} className="gc-war">
                <i aria-hidden="true" style={{ flex: 'none', width: 9, height: 9, borderRadius: '50%', background: w.color, display: 'inline-block' }} />
                <span className="gc-war-t"><span style={{ fontWeight: 600 }}>{w.name}</span><small>план {w.planPct}%{w.nextText ? ` · ${w.nextText}` : ''}</small></span>
                <StarsRow n={w.stars} size={16} label={aria} />
              </div>
            )
          }
          const pct = Math.max(0, Math.min(100, w.planPct))
          return (
            <div key={w.townId} style={{ boxSizing: 'border-box', padding: '10px 12px', borderRadius: 14, border: '1.5px solid var(--gc-line)', background: 'var(--gc-card-2)', display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <i aria-hidden="true" style={{ flex: 'none', width: 10, height: 10, borderRadius: '50%', background: w.color }} />
                <b style={{ minWidth: 0, fontSize: 14, lineHeight: '19px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.name}</b>
                <span style={{ marginLeft: 'auto', flex: 'none' }}><StarsRow n={w.stars} size={18} label={aria} /></span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span aria-hidden="true" style={{ position: 'relative', flex: 1, height: 6, borderRadius: 3, background: 'var(--gc-track)', overflow: 'hidden' }}>
                  <span style={{ position: 'absolute', inset: 0, borderRadius: 3, background: w.color, transform: `translateX(${pct - 100}%)` }} />
                  <span style={{ position: 'absolute', left: '50%', top: 0, width: 2, height: 6, background: 'var(--gc-tick)' }} />
                  <span style={{ position: 'absolute', left: '75%', top: 0, width: 2, height: 6, background: 'var(--gc-tick)' }} />
                </span>
                <span style={{ flex: 'none', fontSize: 13, lineHeight: '18px', color: 'var(--gc-muted)', whiteSpace: 'nowrap' }}>план <b style={{ fontWeight: 700, color: 'var(--gc-text)' }}>{w.planPct}%</b></span>
              </div>
              {w.nextText && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gc-muted)' }}>{w.nextText}</span>}
            </div>
          )
        })}
        <span className="gc-note">{mobile ? 'Звезда за план района: 50% — одна, 75% — две, 100% — три.' : rule}</span>
      </div>
    </section>
  )
}

/** Свёрнутый блок «Подробнее»: вклад недели и битва месяца (закрыт — содержимое не рисуется). */
export const CityMoreDetails = memo(function CityMoreDetails({ data, mobile }: { data: CityView; mobile?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="gc-more" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <ChevronDown aria-hidden="true" size={16} />
        <span>Подробнее</span>
        <small>{data.war.length ? `битва месяца · ${data.warTotal} из ${data.warMax} ★, вклад недели` : 'вклад недели'}</small>
      </summary>
      {open && (
        <div className="gc-more-body">
          {data.war.length > 0 && <WarPanel data={data} mobile={mobile} />}
          <DonationsPanel data={data} />
        </div>
      )}
    </details>
  )
})

// ─────────────────────────── Телефон: ресурсы клана поверх карты ───────────────────────────

const RS: Record<ResourceKey, { icon: string; color: string; tint: string }> = {
  gold: { icon: MICON.gold, color: 'var(--gc-gold)', tint: 'var(--gc-gold-bg)' },
  bricks: { icon: MICON.brick, color: 'var(--gc-brick)', tint: 'var(--gc-brick-bg)' },
  crystals: { icon: MICON.crystal, color: 'var(--gc-crystal)', tint: 'var(--gc-crystal-bg)' },
}

/**
 * Полоса ресурсов MobileCity: у каждого — процент до следующего уровня Цитадели (сумм нет ни у кого),
 * по нажатию — пояснение «откуда берётся» под полосой.
 */
export const MobileResourceChips = memo(function MobileResourceChips({ data, isFounder }: { data: CityView; isFounder: boolean }) {
  const [open, setOpen] = useState<ResourceKey | null>(null)
  const next = data.citadel.nextLevel
  const lvl = next ? `ур. ${next}` : 'постройки'
  const cur = open ? data.resources.find((r) => r.key === open) ?? null : null
  const req = open ? data.citadel.req.find((r) => r.key === open) ?? null : null
  let infoText = ''
  if (cur) {
    const what = cur.what ? cur.what.charAt(0).toUpperCase() + cur.what.slice(1) + '.' : ''
    let tail = ''
    if (cur.key === 'gold') {
      tail = isFounder && req?.have != null && req.need != null ? ` ${fmtN(req.have)} из ${fmtN(req.need)} с.` : ' Суммы видит основатель, вам — проценты.'
    } else if (req?.have != null && req.need != null) {
      tail = ` ${fmtN(req.have)} из ${fmtN(req.need)}${cur.rateText ? ', ' + cur.rateText : ''}${cur.key === 'bricks' ? '. С опозданием — 0.' : '.'}`
    }
    infoText = what + tail
  }
  return (
    <>
      <ul className="gc-chips" aria-label={`Ресурсы клана до ${lvl} Цитадели`}>
        {data.resources.map((x) => {
          const s = RS[x.key], pct = Math.max(0, Math.min(100, Math.round(Number(x.pct) || 0))), done = pct >= 100, on = open === x.key
          return (
            <li key={x.key}>
              <button type="button" className="gc-chip" aria-expanded={on} onClick={() => setOpen(on ? null : x.key)}
                aria-label={`${x.name}: ${pct}% до ${lvl} Цитадели${done ? ', готово' : ', не готово'}. Что это`}
                style={{ borderColor: on ? 'var(--gc-ring)' : 'var(--gc-line)' }}>
                <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: 10, background: s.tint, color: s.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <LineIcon d={s.icon} size={18} w={2} />
                </span>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 3, textAlign: 'left' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 15, lineHeight: '18px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {pct}%{done && <LineIcon d={MICON.check} size={13} w={3} color="var(--gc-ok)" />}
                  </span>
                  <span aria-hidden="true" style={{ display: 'block', height: 4, borderRadius: 2, background: 'var(--gc-track)', overflow: 'hidden' }}>
                    <span style={{ display: 'block', height: '100%', borderRadius: 2, background: s.color, transform: `translateX(${pct - 100}%)` }} />
                  </span>
                  <span style={{ fontSize: 12, lineHeight: '14px', color: 'var(--gc-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.name}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {cur && (
        <div className="gc-info" role="region" aria-label={`${cur.name} — подробнее`}>
          <span aria-hidden="true" style={{ flex: 'none', width: 36, height: 36, borderRadius: 11, background: RS[cur.key].tint, color: RS[cur.key].color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <LineIcon d={RS[cur.key].icon} size={20} w={2} />
          </span>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, paddingTop: 1 }}>
            <b style={{ fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>
              {cur.name} — {cur.pct >= 100 ? `готово${next ? ' для ур. ' + next : ''}` : `${Math.round(cur.pct)}% до ${lvl}`}
            </b>
            <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gc-muted)' }}>{infoText}</span>
          </div>
          <button type="button" onClick={() => setOpen(null)} aria-label="Закрыть"
            style={{ flex: 'none', width: 44, height: 44, margin: '-6px 0', padding: 0, border: 0, borderRadius: 12, background: 'transparent', color: 'var(--gc-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <LineIcon d={MICON.close} size={18} w={2.2} />
          </button>
        </div>
      )}
    </>
  )
})
