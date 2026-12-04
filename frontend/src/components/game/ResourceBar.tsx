/**
 * «Игра» (04.12.2026): полоса ресурсов клана — перенос HUD главного города из макета MainCity.dc.html:
 * строители (домики с молотком: занят / свободен) и три ресурса — золото (результаты бизнесов),
 * кирпичи (задачи в срок), кристаллы (выигранные сделки) — с полосой до следующего уровня Цитадели
 * и подсказкой «откуда берётся» при наведении/фокусе.
 *
 * v3 (05.12.2026, п.15): денег в игре нет — золото считается штуками (результаты бизнесов),
 * числа видят все; если value = null (старый сервер) — только проценты и «готово / не готово».
 * v3.1 (05.12.2026): одна валюта — монеты (key = 'coins', когда сервер её отдаёт): свой цвет и
 * значок монеты; три старых ресурса остаются для совместимости, пока их отдаёт сервер.
 */
import { memo } from 'react'
import type { ResourceView } from '@/types/game'
import { useCountUp } from '@/lib/game/gameMotion'
import '@/lib/game/motion.css'

export type ResourceKey = ResourceView['key']
/** Ключи значков: ресурсы сервера + монеты (v3.1, одна валюта). */
type IconKey = ResourceKey | 'coins'

/** Цвет полосы ресурса (как в макете). */
export const RES_COLOR: Record<IconKey, string> = { gold: '#FBBF24', bricks: '#E57A4E', crystals: '#22D3EE', coins: '#F59E0B' }

/** Иконки ресурсов: 4 слоя заливки, viewBox 0 0 24 24 (resIcon макета). */
export const RES_ICON: Record<IconKey, { d: string; f: string }[]> = {
  coins: [
    { d: 'M12 2.6a9.6 9.6 0 1 0 0 19.2a9.6 9.6 0 1 0 0-19.2z', f: '#B45309' },
    { d: 'M12 2.4a9.2 9.2 0 1 0 0 18.4a9.2 9.2 0 1 0 0-18.4z', f: '#FBBF24' },
    { d: 'M12 5.2a6.4 6.4 0 1 0 0 12.8a6.4 6.4 0 1 0 0-12.8z M12 6.6a5 5 0 1 1 0 10a5 5 0 1 1 0-10z', f: '#F59E0B' },
    { d: 'M11.1 8.2h1.8v7.4h-1.8z', f: '#B45309' },
  ],
  gold: [
    { d: 'M12 2.4a9.6 9.6 0 1 0 0 19.2a9.6 9.6 0 1 0 0-19.2z', f: '#B45309' },
    { d: 'M12 3.9a8.1 8.1 0 1 0 0 16.2a8.1 8.1 0 1 0 0-16.2z', f: '#FBBF24' },
    { d: 'M12 6.4a5.6 5.6 0 1 0 0 11.2a5.6 5.6 0 1 0 0-11.2z M12 7.8a4.2 4.2 0 1 1 0 8.4a4.2 4.2 0 1 1 0-8.4z', f: '#D97706' },
    { d: 'M7.6 8.2a5.6 5.6 0 0 1 3.6-2.6l.3 1.3a4.3 4.3 0 0 0-2.8 2z', f: '#FEF3C7' },
  ],
  bricks: [
    { d: 'M2.5 10.5 L12 15 L12 20 L2.5 15.5 Z', f: '#B8481F' },
    { d: 'M12 15 L21.5 10.5 L21.5 15.5 L12 20 Z', f: '#8F3415' },
    { d: 'M2.5 10.5 L12 6 L21.5 10.5 L12 15 Z', f: '#E57A4E' },
    { d: 'M7 12.7 L7.7 13 L7.7 18 L7 17.7 Z M16.3 13 L17 12.7 L17 17.7 L16.3 18 Z M6.5 10.4 L12 7.8 L12.6 8.1 L7.1 10.7 Z', f: 'rgba(0,0,0,.22)' },
  ],
  crystals: [
    { d: 'M3 9 L7 4 L17 4 L21 9 L12 21 Z', f: '#0E7490' },
    { d: 'M3.8 9 L12 9 L12 19.8 Z', f: '#22D3EE' },
    { d: 'M12 9 L20.2 9 L12 19.8 Z', f: '#0891B2' },
    { d: 'M7.4 4.8 L16.6 4.8 L19.6 8.2 L4.4 8.2 Z', f: '#A5F3FC' },
  ],
}

/** Значок ресурса (декоративный: подпись рядом). */
export function ResourceIcon({ kind, size = 32, className }: { kind: IconKey; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={className} style={{ flex: 'none' }}>
      {(RES_ICON[kind] || RES_ICON.gold).map((l, i) => <path key={i} d={l.d} fillRule="evenodd" style={{ fill: l.f }} />)}
    </svg>
  )
}

/** Домик строителя 30×30: занят — оранжевая крыша, свет и молоток; свободен — серый. */
export function BuilderHut({ busy, title }: { busy: boolean; title: string }) {
  const c = {
    wl: busy ? '#E9DFC9' : 'rgba(154,165,179,.25)', wr: busy ? '#B8A88A' : 'rgba(154,165,179,.18)',
    rl: busy ? '#F59E0B' : 'rgba(154,165,179,.42)', rr: busy ? '#B45309' : 'rgba(154,165,179,.3)', win: busy ? '#FCD34D' : 'rgba(0,0,0,.25)',
  }
  return (
    <span title={title} className="block">
      <svg role="img" aria-label={title} viewBox="0 0 30 30" width={30} height={30} className="block">
        <path d="M5 17.5 L15 22.5 L15 28.5 L5 23.5 Z" style={{ fill: c.wl }} />
        <path d="M15 22.5 L25 17.5 L25 23.5 L15 28.5 Z" style={{ fill: c.wr }} />
        <path d="M3.5 17.8 L15 7.5 L15 23.2 Z" style={{ fill: c.rl }} />
        <path d="M15 7.5 L26.5 17.8 L15 23.2 Z" style={{ fill: c.rr }} />
        <path d="M7.5 20.3 L11 22 L11 25.6 L7.5 23.9 Z" style={{ fill: c.win }} />
        {busy && <path d="M19.6 1.6 L24.6 6.6 L23.1 8.1 L18.1 3.1 Z" style={{ fill: '#CBD5E1' }} />}
        {busy && <path d="M21.4 4.4 L22.8 5.8 L16.6 12 L15.2 10.6 Z" style={{ fill: '#B08455' }} />}
      </svg>
    </span>
  )
}

/** «12 300» — тысячи через неразрывный пробел. */
const fmtN = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

/** Текст ресурса: значение, подпись под полосой, подпись для чтения с экрана (как в макете). */
export function resourceTexts(x: ResourceView, nextLevel?: number | null) {
  const pct = Math.max(0, Math.round(Number(x.pct) || 0))
  const done = pct >= 100
  const lvl = nextLevel ? ' к ур. ' + nextLevel : ''
  const value = x.value == null ? pct + '%' : fmtN(x.value)
  let cap: string
  if (nextLevel === null) cap = 'Цитадель построена'
  else if (x.key === 'gold' && x.value == null) cap = (nextLevel ? 'к ур. ' + nextLevel + ' — ' : '') + (done ? 'готово' : 'не готово')
  else if (x.need != null) cap = 'из ' + fmtN(x.need) + (done ? ' · готово' : lvl)
  else cap = done ? 'готово' : ''
  const what = x.what ? x.what.charAt(0).toUpperCase() + x.what.slice(1) + (/[.!]$/.test(x.what) ? '' : '.') : ''
  return { value, cap, what, pct: Math.min(100, pct) }
}

export interface ResourceBarProps {
  /** Ресурсы клана (CityView.resources / CeoTownView.clan.resources). */
  resources: ResourceView[]
  /** Строители: занято busy из total; text — подпись под счётчиком. Нет — блок не показывается. */
  builders?: { total: number; busy: number; text?: string } | null
  /** Следующий уровень Цитадели: число — «к ур. N», null — Цитадель построена, не задан — без уровня. */
  nextLevel?: number | null
  /** Нажатие на ресурс (в макете — открыть окно Цитадели). Без него ресурсы не кнопки. */
  onOpen?: (key: ResourceKey) => void
  /** Узкий вид (телефон): значок, значение и полоса, без подписи «из N» и подсказки. */
  compact?: boolean
  className?: string
}

// Плавность (04.12.2026): React.memo — полоса не перерисовывается от чужих обновлений страницы;
// числа ресурсов плавно докручиваются (useCountUp), полоса доезжает через transform (.g-fill).
function ResourceBar({ resources, builders, nextLevel, onOpen, compact = false, className }: ResourceBarProps) {
  const total = builders ? Math.max(0, Math.round(builders.total)) : 0
  const busy = builders ? Math.max(0, Math.min(total, Math.round(builders.busy))) : 0
  return (
    <div className={['flex flex-wrap items-center gap-2 lg:gap-4', className].filter(Boolean).join(' ')}>
      {builders && (
        <div
          className="flex h-[50px] flex-none items-center gap-2.5 rounded-xl border border-surface-200 bg-surface-50 px-3 dark:border-surface-700 dark:bg-surface-800"
        >
          <span className="flex gap-0.5">
            {Array.from({ length: total }, (_, i) => (
              <BuilderHut key={i} busy={i < busy} title={i < busy ? 'Строитель занят' : 'Строитель свободен'} />
            ))}
          </span>
          <span className="flex flex-col gap-px">
            <b className="whitespace-nowrap text-[15px] font-bold leading-[19px] text-surface-800 dark:text-surface-100">
              Строители {busy}/{total}
            </b>
            {builders.text && (
              <span className="whitespace-nowrap text-xs leading-[15px] text-surface-500 dark:text-surface-400">{builders.text}</span>
            )}
          </span>
        </div>
      )}
      {builders && <span className="hidden flex-1 lg:block" aria-hidden="true" />}
      <ul className="m-0 flex min-w-0 flex-1 list-none gap-2 p-0 lg:flex-none" aria-label="Ресурсы клана">
        {resources.map((x) => (
          <ResourceItem key={x.key} x={x} nextLevel={nextLevel} onOpen={onOpen} compact={compact} />
        ))}
      </ul>
    </div>
  )
}

export default memo(ResourceBar)

/** Один ресурс: число плавно докручивается при смене, полоса доезжает через transform. */
function ResourceItem({ x, nextLevel, onOpen, compact }: {
  x: ResourceView
  nextLevel?: number | null
  onOpen?: (key: ResourceKey) => void
  compact: boolean
}) {
  const t = resourceTexts(x, nextLevel)
  // На экране число докручивается к новому значению; подпись для чтения с экрана — сразу итог.
  const raw = x.value != null ? x.value : Math.max(0, Number(x.pct) || 0)
  const shown = useCountUp(raw)
  const shownText = shown === raw ? t.value
    : x.value == null ? Math.round(shown) + '%' : fmtN(shown)
  const aria = x.name + ': ' + t.value + (t.cap ? ', ' + t.cap : '') + (t.what ? '. Откуда: ' + x.what : '') + (onOpen ? '. Открыть Цитадель' : '')
  const inner = (
    <>
      <ResourceIcon kind={x.key} size={compact ? 24 : 32} />
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="flex items-baseline gap-1.5 whitespace-nowrap">
          <b className="truncate text-base font-bold leading-[19px] tabular-nums text-surface-800 dark:text-surface-100">{shownText}</b>
          <span className={['text-xs leading-[15px] text-surface-500 dark:text-surface-400', compact ? 'hidden' : 'hidden sm:inline'].join(' ')}>
            {x.name}
          </span>
        </span>
        <span className="block h-[5px] overflow-hidden rounded-[3px] bg-surface-200 dark:bg-white/[.08]" aria-hidden="true">
          <span className="g-fill rounded-[3px]" style={{ transform: `translateX(${t.pct - 100}%)`, background: RES_COLOR[x.key] }} />
        </span>
        {compact
          ? <span className="truncate text-xs leading-[14px] text-surface-500 dark:text-surface-400">{x.name}</span>
          : t.cap && <span className="truncate text-xs leading-[14px] text-surface-500 dark:text-surface-400">{t.cap}</span>}
      </span>
      {!compact && (t.what || x.rateText) && (
        <span
          role="tooltip"
          className="absolute right-0 top-[58px] z-[60] hidden w-[250px] flex-col gap-1 whitespace-normal rounded-xl border border-surface-200 bg-surface-50 px-3 py-2.5 text-left text-[13px] font-normal leading-[18px] text-surface-800 shadow-[0_14px_32px_rgba(0,0,0,.35)] group-hover:flex group-focus-visible:flex dark:border-surface-700 dark:bg-surface-900 dark:text-surface-100"
        >
          <b className="font-bold">{x.name} — откуда берётся</b>
          {t.what}
          {x.rateText && <span className="text-surface-500 dark:text-surface-400">{x.rateText}</span>}
        </span>
      )}
    </>
  )
  const box = [
    'group relative flex w-full items-center gap-2 rounded-xl border border-surface-200 bg-surface-50 text-left text-surface-800',
    'dark:border-surface-700 dark:bg-surface-800 dark:text-surface-100',
    compact ? 'h-12 px-2' : 'h-[52px] pl-1.5 pr-2.5',
  ].join(' ')
  return (
    <li className={['relative min-w-0 flex-1', compact ? '' : 'lg:w-[204px] lg:flex-none'].join(' ')}>
      {onOpen ? (
        <button
          type="button"
          className={box + ' cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-400'}
          onClick={() => onOpen(x.key)}
          aria-label={aria}
        >
          {inner}
        </button>
      ) : (
        <div className={box} role="group" aria-label={aria}>{inner}</div>
      )}
    </li>
  )
}
