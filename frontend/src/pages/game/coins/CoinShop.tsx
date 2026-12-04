import { memo, useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Check } from 'lucide-react'
import BuildingArt from '@/components/game/art/BuildingArt'
import { shopStyle, useBuyItem, useShop, type ShopItem } from '@/services/game-coins.api'
import { errorText, fmtN, plural } from '../gameUi'
import { FOCUS, MUTED } from '../founderKit'
import './coins.css'

/**
 * Монеты (владелец 05.12.2026): магазин зданий для своего города. Карточка — рисунок,
 * название, цена в монетах и «Купить». Купленное — «Есть ✓». Покупка мгновенная:
 * монеты летят в дом, дом появляется. Пояснения — в data-tip.
 */
export interface CoinShopProps {
  /** Заголовок секции. По умолчанию «Магазин». */
  title?: string
  /** После успешной покупки (например, показать дом в городе). */
  onBought?: (item: ShopItem) => void
  /** Узкое место (лист игры): всегда 2 колонки. */
  compact?: boolean
  /** Показывать баланс рядом с заголовком (в листе «Магазин» он в шапке листа). По умолчанию да. */
  showBalance?: boolean
  className?: string
}

export const coinsWord = (n: number) => plural(n, 'монета', 'монеты', 'монет')

export function CoinIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={clsx('flex-none', className)}>
      <circle cx="12" cy="12.6" r="10" fill="#B45309" />
      <circle cx="12" cy="11.4" r="10" fill="#FBBF24" />
      <circle cx="12" cy="11.4" r="7" fill="none" stroke="#F59E0B" strokeWidth="1.6" />
      <path d="M12 7.6v7.6 M9.6 9.6h4.2a1.6 1.6 0 0 1 0 3.2H10.2" fill="none" stroke="#B45309" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

/** «120 🪙» — число с монетой. */
export function CoinAmount({ value, size = 16, className }: { value: number; size?: number; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 font-semibold tabular-nums', className)}>
      {fmtN(value)}<CoinIcon size={size} />
    </span>
  )
}

const LOT = '60,62 106,85 60,108 14,85'

/** Декор: дерево, фонтан, фонарь, клумба — на той же изометрической плите 120×120. */
function DecorSvg({ styleKey, color }: { styleKey: string; color: string }) {
  return (
    <>
      <polygon points={LOT} fill="#365314" opacity=".55" />
      <polygon points={LOT} fill="none" stroke="#65A30D" strokeWidth="1.5" strokeLinejoin="round" opacity=".6" />
      <ellipse cx="60" cy="88" rx="22" ry="7" fill="#000" opacity=".22" />
      {styleKey === 'fountain' && (
        <>
          <ellipse cx="60" cy="84" rx="30" ry="13" fill="#94A3B8" />
          <ellipse cx="60" cy="81" rx="30" ry="13" fill="#CBD5E1" />
          <ellipse cx="60" cy="81" rx="24" ry="9.5" fill={color} />
          <rect x="56" y="54" width="8" height="27" rx="2" fill="#E2E8F0" />
          <path d="M60 52 C50 44 44 56 42 74 M60 52 C70 44 76 56 78 74" fill="none" stroke="#BAE6FD" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="60" cy="48" r="5" fill="#BAE6FD" />
        </>
      )}
      {styleKey === 'lamp' && (
        <>
          <circle cx="60" cy="40" r="20" fill={color} opacity=".25" />
          <rect x="57.5" y="44" width="5" height="44" rx="2" fill="#334155" />
          <rect x="53" y="84" width="14" height="5" rx="2" fill="#1E293B" />
          <path d="M50 44 L70 44 L66 32 L54 32 Z" fill="#1E293B" />
          <rect x="54.5" y="34" width="11" height="9" rx="1.5" fill={color} />
          <path d="M52 32 L60 26 L68 32 Z" fill="#334155" />
        </>
      )}
      {styleKey === 'flowers' && (
        <>
          <ellipse cx="60" cy="84" rx="30" ry="12" fill="#78350F" />
          <ellipse cx="60" cy="82" rx="28" ry="10.5" fill="#92400E" />
          {[[44, 80, color], [54, 76, '#FDE047'], [66, 77, color], [76, 81, '#A78BFA'], [50, 86, '#FDE047'], [62, 87, '#FB7185'], [71, 85, '#FDE047']].map(([x, y, c], i) => (
            <g key={i}>
              <rect x={Number(x) - .8} y={Number(y) - 8} width="1.6" height="8" fill="#16A34A" />
              <circle cx={Number(x)} cy={Number(y) - 9} r="4" fill={String(c)} />
              <circle cx={Number(x)} cy={Number(y) - 9} r="1.4" fill="#FEF3C7" />
            </g>
          ))}
        </>
      )}
      {(styleKey === 'tree' || !['fountain', 'lamp', 'flowers'].includes(styleKey)) && (
        <>
          <rect x="56" y="62" width="8" height="26" rx="2" fill="#78350F" />
          <circle cx="46" cy="60" r="14" fill="#15803D" />
          <circle cx="74" cy="60" r="14" fill="#15803D" />
          <circle cx="60" cy="46" r="19" fill={color} />
          <circle cx="54" cy="40" r="6" fill="#86EFAC" opacity=".55" />
        </>
      )}
    </>
  )
}

export interface ShopItemArtProps {
  item: Pick<ShopItem, 'name' | 'styleKey' | 'kind'>
  size?: number
  className?: string
}

/** Рисунок позиции каталога по ключу стиля. */
function ShopItemArtBase({ item, size = 96, className }: ShopItemArtProps) {
  const st = shopStyle(item.styleKey, item.kind)
  if (st.kind === 'decor') {
    return (
      <svg viewBox="0 0 120 120" width={size} height={size} className={className} role="img" aria-label={item.name}>
        <DecorSvg styleKey={st.key} color={st.color} />
      </svg>
    )
  }
  // TODO(houses): когда появится components/game/houses/HouseVariants.tsx — рисовать здание через него
  // по item.styleKey (тот же ключ стиля), а BuildingArt оставить запасным вариантом.
  return <BuildingArt kind={st.art} color={st.color} level={3} size={size} label={item.name} lot lit className={className} />
}

export const ShopItemArt = memo(ShopItemArtBase)

const FLY = [-34, -14, 8, 28, -4]

function ShopCard({ item, owned, balance, joy, busy, onBuy }: {
  item: ShopItem; owned: boolean; balance: number; joy: number; busy: boolean; onBuy: () => void
}) {
  const short = Math.max(0, item.price - balance)
  const badgeRef = useRef<HTMLSpanElement>(null)
  useEffect(() => { if (joy > 0 && owned) badgeRef.current?.focus() }, [joy, owned])

  return (
    <li className="card flex flex-col items-center gap-2 px-3 pb-3 pt-2 text-center">
      <div className="cn-stage" style={{ width: 104, height: 104 }}>
        <span key={joy} className={clsx('inline-flex', joy > 0 && 'cn-appear')}>
          <ShopItemArt item={item} size={104} />
        </span>
        {joy > 0 && (
          <span key={`fx${joy}`} aria-hidden="true">
            <span className="cn-burst" />
            {FLY.map((dx, i) => (
              <span key={i} className="cn-fly" style={{ '--i': i, '--dx': dx } as CSSProperties}><CoinIcon size={20} /></span>
            ))}
          </span>
        )}
      </div>

      <h3 className="line-clamp-2 min-h-[2.5em] text-sm font-semibold leading-tight" title={item.name}>{item.name}</h3>

      {owned
        ? (
          <span ref={badgeRef} tabIndex={-1}
            className={clsx('mt-auto inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-sm font-semibold text-emerald-700 dark:text-emerald-300', FOCUS)}
            aria-label={`«${item.name}» уже есть`} data-tip="Уже в вашем городе">
            Есть <Check size={16} aria-hidden="true" />
          </span>
        )
        : (
          <span className="mt-auto flex w-full flex-col gap-1.5"
            data-tip={short > 0 ? `Не хватает ${fmtN(short)} ${coinsWord(short)}` : 'Дом сразу появится в вашем городе'}>
            <CoinAmount value={item.price} className={clsx('justify-center text-sm', short > 0 ? MUTED : 'text-amber-700 dark:text-amber-300')} />
            <button type="button" onClick={onBuy} disabled={short > 0 || busy}
              className={clsx('cn-press btn-primary min-h-[48px] w-full text-base', FOCUS)}
              aria-label={`Купить «${item.name}» за ${fmtN(item.price)} ${coinsWord(item.price)}`}
              title={short > 0 ? `Не хватает ${fmtN(short)} ${coinsWord(short)}` : undefined}>
              Купить
            </button>
          </span>
        )}
    </li>
  )
}

export default function CoinShop({ title = 'Магазин', onBought, compact = false, showBalance = true, className }: CoinShopProps) {
  const q = useShop()
  const headId = useId()
  const [joy, setJoy] = useState<Record<string, number>>({})
  const [live, setLive] = useState('')
  const buy = useBuyItem(e => toast.error(errorText(e, 'Не получилось купить. Монеты не списаны.')))

  const data = q.data
  const owned = new Set(data?.owned ?? [])
  const balance = data?.balance ?? 0
  const items = data?.buildings ?? []
  const groups = [
    { key: 'building', label: 'Здания', list: items.filter(i => i.kind !== 'decor') },
    { key: 'decor', label: 'Декор', list: items.filter(i => i.kind === 'decor') },
  ].filter(g => g.list.length > 0)

  const doBuy = (item: ShopItem) => {
    if (owned.has(item.id) || buy.isPending || item.price > balance) return
    setJoy(j => ({ ...j, [item.id]: (j[item.id] ?? 0) + 1 }))
    setLive(`Куплено: ${item.name}`)
    buy.mutate(item.id, { onSuccess: () => onBought?.(item) })
  }

  return (
    <section className={clsx('flex flex-col gap-3', className)} aria-labelledby={headId}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={headId} className="text-base font-semibold" data-tip="Монеты — за работу в срок. Покупайте здания и декор для своего города.">
          {title}
        </h2>
        {data && showBalance && (
          <span key={balance} className="cn-pop rounded-full bg-amber-400/15 px-3 py-1.5 text-amber-700 dark:text-amber-300"
            aria-label={`Баланс: ${fmtN(balance)} ${coinsWord(balance)}`} data-tip="Ваши монеты">
            <CoinAmount value={balance} size={18} className="text-base" />
          </span>
        )}
      </div>

      {q.isLoading && <div className={clsx('card px-4 py-8 text-center text-sm', MUTED)} role="status">Загружаю магазин…</div>}
      {q.isError && (
        <div className="card flex flex-col items-center gap-2 px-4 py-6 text-center text-sm" role="alert">
          <span>Магазин не загрузился</span>
          <button type="button" className={clsx('btn-secondary min-h-[44px]', FOCUS)} onClick={() => void q.refetch()}>Повторить</button>
        </div>
      )}
      {q.isSuccess && items.length === 0 && (
        <div className={clsx('card px-4 py-6 text-center text-sm', MUTED)} data-tip="Каталог заполняет основатель">Пока пусто</div>
      )}

      {groups.map(g => (
        <div key={g.key} className="flex flex-col gap-2">
          {groups.length > 1 && <h3 className={clsx('text-xs font-semibold uppercase tracking-wide', MUTED)}>{g.label}</h3>}
          <ul className={compact ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'}>
            {g.list.map(item => (
              <ShopCard key={item.id} item={item} owned={owned.has(item.id)} balance={balance}
                joy={joy[item.id] ?? 0} busy={buy.isPending} onBuy={() => doBuy(item)} />
            ))}
          </ul>
        </div>
      ))}

      <span className="sr-only" aria-live="polite">{live}</span>
    </section>
  )
}
