/**
 * «Игра» · Главный город v3.1 (владелец 05.12.2026): одна валюта — монеты, под картой ничего.
 *
 * CityHudChip — один чип поверх карты (слой GameHud): «Своя студия ур. N» и полоса до следующего
 * уровня. Монеты команды — только в подсказке и в листе Студии (тесты v3.1: число со значком монеты
 * читалось как свой баланс). Нажатие — лист Студии. Объяснение — только в подсказке.
 *
 * MyCityBar — свои монеты и сундук дня сотрудника в панели оболочки (GameBar), как в «Моём городе»;
 * сундук — ссылка в «Мой город» (там задачи дня и сам сундук).
 * Полосы клана (строители, золото / кирпичи / кристаллы), «Подробнее» (битва месяца, вклад недели)
 * и полоса ресурсов телефона убраны (аудит A1, A10, A12).
 *
 * FeedPanel — лента клана человеческими событиями, без цифр ресурсов (аудит A13). Живёт в листе
 * «Кто чем занят». Денег в игре нет вообще (решение 05.12).
 */
import { memo, useMemo } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import { useRise } from '@/lib/game/gameMotion'
import type { CityHouse, CityView, MyGameView } from '@/types/game'
import { tip } from '@/lib/game/tips'
import { fmtN, whenText } from '../../gameUi'
import { CASTLE_PATH } from './cityArt'
import { COIN_LAYERS, coinsWord, studioOf, teamCoins } from './cityCoins'
import { LineIcon } from './CityScene'
import './city.css'

/** Монета (игровая валюта; не деньги). */
export function CoinGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" style={{ flex: 'none', display: 'block' }}>
      {COIN_LAYERS.map((l, i) => <path key={i} d={l.d} fillRule="evenodd" style={{ fill: l.f }} />)}
    </svg>
  )
}

/** Подсказка Студии одной-двумя строками (на экране — только уровень, полоса и монеты). */
export function studioTip(data: CityView): [string, string] {
  const s = studioOf(data.citadel)
  const coins = teamCoins(data)
  const head = `${s.title} · ур. ${s.level} «${s.name}»`
  if (!s.next) return [head, 'Построена. Монеты команды копятся дальше.']
  const left = s.have != null && s.need != null ? `${fmtN(s.have)} из ${fmtN(s.need)} ${coinsWord(s.need)} к ур. ${s.next}` : `${s.pct}% к ур. ${s.next}`
  const opens = s.unlocks ? ` Откроется: ${s.unlocks.toLowerCase()}.` : ''
  const team = coins != null ? ` У команды ${fmtN(coins)} ${coinsWord(coins)}.` : ''
  return [head, `Растёт от монет всей команды: ${left}.${opens}${team}`]
}

/**
 * Чип поверх карты: Студия (уровень и полоса). compact — телефон (без названия). Монеты команды —
 * в подсказке и подписи для экранного диктора, на экране — только прогресс Студии.
 */
export const CityHudChip = memo(function CityHudChip({ data, onOpen, compact = false }: {
  data: CityView; onOpen: () => void; compact?: boolean
}) {
  const s = studioOf(data.citadel)
  const coins = teamCoins(data)
  const [tt, td] = studioTip(data)
  const aria = `${s.title}, уровень ${s.level}${s.next ? `, к уровню ${s.next} — ${s.pct}%` : ', построена'}${coins != null ? `. Монеты команды: ${coins}` : ''}. Подробнее`
  return (
    <button type="button" className={'gc-hchip' + (s.ready ? ' gc-hchip--ready' : '')} onClick={onOpen} aria-label={aria} {...tip([tt, td])}>
      <span className="gc-hchip-ico" aria-hidden="true"><LineIcon d={CASTLE_PATH} size={18} w={2.1} /></span>
      <span className="gc-hchip-main" aria-hidden="true">
        <span className="gc-hchip-row">
          {!compact && <b className="gc-hchip-t">{s.title}</b>}
          <span className="gc-hchip-lv">ур. {s.level}</span>
          {s.next != null && <b className="gc-hchip-pct">{s.pct}%</b>}
        </span>
        <span className="gc-bar gc-hchip-bar"><span style={{ transform: `translateX(${s.pct - 100}%)`, background: 'var(--gc-gold)' }} /></span>
      </span>
    </button>
  )
})

/**
 * Свои монеты и сундук дня сотрудника — в панель оболочки (GameBar), как в «Моём городе».
 * Сундук — ссылка в «Мой город»: там задачи дня и сам сундук.
 */
export const MyCityBar = memo(function MyCityBar({ data }: { data: MyGameView }) {
  const balance = data.coins?.balance ?? data.me.coins ?? 0
  const rise = useRise(balance, 900)
  const qs = data.quests
  const done = qs.filter((q) => q.done).length
  const ready = data.chestAvailable && !data.chestOpened
  const chestText = data.chestOpened ? '✓' : qs.length ? `${done}/${qs.length}` : ''
  const chestAria = data.chestOpened ? 'Сундук дня открыт'
    : ready ? 'Сундук дня готов — открыть в «Моём городе»'
      : qs.length ? `Сундук дня: сделано ${done} из ${qs.length}. Мой город` : 'Сундук дня. Мой город'
  return (
    <>
      <span className="gc-barchip" data-testid="city-my-coins" tabIndex={0} role="img" aria-label={`Ваши монеты: ${balance}`}
        {...tip(['Ваши монеты', 'Ваши личные монеты. Тратятся на здания в своём городе и награды.'])}>
        <CoinGlyph size={18} /><b>{fmtN(balance)}</b>
        {rise && rise.delta > 0 && <span key={rise.key} className="gc-respop" aria-hidden="true">+{fmtN(rise.delta)}</span>}
      </span>
      <Link to="/game/me" className={'gc-barchip' + (ready ? ' gc-barchip--ready' : '')} aria-label={chestAria}
        {...tip(['Сундук дня', 'Закройте все задачи дня — сундук откроется в «Моём городе».'])}>
        <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>🎁</span>
        {chestText && <span aria-hidden="true">{chestText}</span>}
      </Link>
    </>
  )
})

/** «Лента клана» — что случилось: человек и событие словами, без цифр ресурсов. Пустая — не рисуется. */
export const FeedPanel = memo(function FeedPanel({ data, limit = 8 }: { data: CityView; limit?: number }) {
  const byId = useMemo(() => new Map(data.houses.map((h) => [h.userId, h])), [data.houses])
  // «0 кирпичей» / опоздания — не события для игры: в ленте только хорошее и понятное
  const items = useMemo(() => data.feed.filter((f) => f.kind !== 'late' && f.text).slice(0, limit), [data.feed, limit])
  if (!items.length) return null
  return (
    <section className="gc-panel" aria-labelledby="gc-feed-h">
      <div className="gc-ph"><h2 id="gc-feed-h">Лента</h2></div>
      <ul className="gc-feed">
        {items.map((f, i) => {
          const h: CityHouse | undefined = f.userId ? byId.get(f.userId) : undefined
          return (
            <li key={`${f.at}-${i}`}>
              <span className="gc-ava" aria-hidden="true">
                {h ? <Npc look={h.look} size={32} label={h.name} />
                  : <span style={{ marginBottom: 7, color: 'var(--gc-gold-text)' }}><LineIcon d={CASTLE_PATH} size={22} w={2.2} /></span>}
              </span>
              <span className="gc-ftxt">
                <b style={{ fontWeight: 600 }}>{h?.isMe ? 'Вы' : f.name}</b>{' — '}{f.text}
                <small>{whenText(f.at)}</small>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
})
