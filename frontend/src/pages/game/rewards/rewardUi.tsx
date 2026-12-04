// «Игра» v3 (05.12.2026): общие кусочки наград — монета, значки наград и свойств, подсказки.
// Денег в игре нет: монеты — игровые, в деньги не превращаются (п.11, п.15 отзыва владельца).
import type { CSSProperties } from 'react'
import type { PropertyIcon, RewardIcon } from '@/types/game'
import { plural } from '../gameUi'

/**
 * Подсказка для общего слоя GameTip (f1): «что это и как работает» — при наведении, фокусе,
 * долгом тапе. Пишем сразу data-tip, без нативного title.
 */
export function tp(title: string, text = ''): { 'data-tip': string; 'data-tip-t': string } {
  return { 'data-tip': text || title, 'data-tip-t': title }
}

export const coinsWord = (n: number) => plural(Math.abs(n), 'монета', 'монеты', 'монет')

export const TIP_COINS = tp('Монеты', 'Игровые. За задачи в срок, сундук и серию. Меняются на награды.')
export const TIP_REWARDS = tp('Награды', 'Меняйте монеты на приятное: выходной, обед с командой, курс. Подтверждает основатель.')
export const TIP_CHEST = tp('Сундук дня', 'Закройте все задачи дня — сундук откроется: монеты и украшение для города.')
export const TIP_STREAK = tp('Серия', 'Рабочие дни подряд без просрочек. Закройте просрочку за 24 ч — день спасён (раз в неделю).')
export const TIP_LEVEL = tp('Уровень', 'Растёт от задач в срок, сундука и звёзд. Каждые 3 уровня — новое звание.')
export const TIP_ENERGY = tp('Энергия', 'Силы на неделю. Падает от переработок и завалов, растёт от отдыха.')
export const TIP_UTILS = tp('Оснащение дома', 'Что есть — горит, чего нет — тёмное. Отмечает основатель.')

/** Монета: золотой круг с бликом. */
export function Coin({ size = 16, style, className }: { size?: number; style?: CSSProperties; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={className} style={{ flex: 'none', display: 'block', ...style }}>
      <circle cx="12" cy="12.6" r="10" fill="#B45309" />
      <circle cx="12" cy="11.4" r="10" fill="#FBBF24" />
      <circle cx="12" cy="11.4" r="7" fill="none" stroke="#F59E0B" strokeWidth="1.6" />
      <path d="M12 7.6v7.6 M9.6 9.6h4.2a1.6 1.6 0 0 1 0 3.2H10.2" fill="none" stroke="#B45309" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M6.4 8.2a7 7 0 0 1 3.4-3.2" fill="none" stroke="#FEF3C7" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

/** Пути значков (viewBox 24, обводка). */
const REWARD_D: Record<RewardIcon, string> = {
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  lunch: 'M3 11h18 M5 11a7 7 0 0 0 14 0 M12 4v2 M8 5.5l.8 1.6 M16 5.5l-.8 1.6 M7 21h10',
  book: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z M4 21.5A2.5 2.5 0 0 1 6.5 19H20',
  pick: 'M9 11l3 3 8-8 M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9',
  crown: 'M3 8l4 4 5-7 5 7 4-4-2 11H5z M5 19h14',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z M8.5 12h.01 M12 12h.01 M15.5 12h.01',
  gift: 'M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8C10.5 4 7 4 7 6s3 2 5 2c2 0 5 0 5-2s-3.5-2-5 2',
  star: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z',
  home: 'M3 10.5 12 3l9 7.5 M5 9v11h14V9 M10 20v-5h4v5',
  cup: 'M5 8h12v5a6 6 0 0 1-12 0z M17 9h1.5a2.5 2.5 0 0 1 0 5H17 M7 2v3 M11 2v3 M15 2v3 M4 21h14',
  medal: 'M7 2l3 6 M17 2l-3 6 M12 9a6 6 0 1 0 0 12a6 6 0 1 0 0-12z M12 12.5l1.1 2.1 2.3.3-1.7 1.6.4 2.3-2.1-1.1-2.1 1.1.4-2.3-1.7-1.6 2.3-.3z',
}
export const REWARD_ICONS = Object.keys(REWARD_D) as RewardIcon[]
const REWARD_COLOR: Record<RewardIcon, string> = {
  sun: '#FBBF24', clock: '#60A5FA', lunch: '#FB923C', book: '#A78BFA', pick: '#4ADE80', crown: '#FCD34D',
  chat: '#2DD4BF', gift: '#F472B6', star: '#FBBF24', home: '#38BDF8', cup: '#FDBA74', medal: '#FACC15',
}

/** Значок награды на цветной плашке. */
export function RewardIco({ icon, size = 40 }: { icon: RewardIcon; size?: number }) {
  const c = REWARD_COLOR[icon] ?? '#FBBF24'
  return (
    <span aria-hidden="true" style={{
      flex: 'none', width: size, height: size, borderRadius: Math.round(size * 0.3), background: c + '26', color: c,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <svg width={Math.round(size * 0.56)} height={Math.round(size * 0.56)} viewBox="0 0 24 24"
        style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
        <path d={REWARD_D[icon] ?? REWARD_D.gift} />
      </svg>
    </span>
  )
}

/** Значки свойств / оснащения человека (PropertyIcon). */
const PROP_D: Record<PropertyIcon, string> = {
  wifi: 'M5 12.5a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M2 9a15 15 0 0 1 20 0 M12 19.5h.01',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  sparkles: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  instagram: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z M17.5 6.5h.01',
  telegram: 'M21.5 4.5 2.5 11.8l6 2.2 2.3 6.5 3.4-4.4 5 3.7z M8.5 14l9.5-7.5',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  leaf: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15 M5 19l7-7',
  laptop: 'M4 5h16v10H4z M2 19h20 M9 19l.5-2h5l.5 2',
  camera: 'M3 8h4l2-3h6l2 3h4v12H3z M12 10.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z',
  phone: 'M7 2h10v20H7z M11 18h2',
  mic: 'M9 3h6v10a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0 M12 18v3',
  headphones: 'M3 17v-4a9 9 0 0 1 18 0v4 M3 15h4v6H3z M17 15h4v6h-4z',
  lamp: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  chair: 'M6 3h12v9H6z M4 12h16 M6 12v9 M18 12v9',
  book: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z M4 21.5A2.5 2.5 0 0 1 6.5 19H20',
  key: 'M8 14a5 5 0 1 1 3.9-1.9L21 21 M17 17l2-2 M15 15l2-2',
  star: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z',
}
/** 8 готовых значков для «+ Свойство»: лампа, вода (Telegram), антенна, ноутбук, камера, ключ, звезда, Instagram. */
export const PROP_PICK: PropertyIcon[] = ['lamp', 'telegram', 'wifi', 'laptop', 'camera', 'key', 'star', 'instagram']

export function PropIco({ icon, size = 18, on = true, style }: { icon: PropertyIcon; size?: number; on?: boolean | null; style?: CSSProperties }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
      style={{ flex: 'none', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: on === false ? 0.55 : 1, ...style }}>
      <path d={PROP_D[icon] ?? PROP_D.star} />
      {on === false && <path d="M4 4l16 16" stroke="#FB923C" strokeWidth={2.2} />}
    </svg>
  )
}

/** «пт, 15 дек» — короткая дата для статусов. */
export const dateShort = (iso: string | null | undefined) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}
