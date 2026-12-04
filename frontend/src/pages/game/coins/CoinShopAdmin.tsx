import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Plus, Trash2 } from 'lucide-react'
import {
  CATALOG_LIMITS, SHOP_STYLES, coinsApi, shopStyle, useCoinsInvalidate, useShop,
  type ShopItem, type ShopItemKind,
} from '@/services/game-coins.api'
import { errorText } from '../gameUi'
import { FOCUS, MUTED } from '../founderKit'
import { CoinIcon, ShopItemArt } from './CoinShop'
import './coins.css'

/**
 * Монеты (владелец 05.12.2026), экран основателя: каталог зданий за монеты (название, цена, стиль).
 * Обмена монет на деньги нет (п.15). Доступ — только основателю: страница, куда подключают,
 * сама проверяет роль.
 */
export interface CoinShopAdminProps {
  className?: string
}

const SECTION = 'card flex flex-col gap-3 px-3 py-3'
const H2 = 'text-base font-semibold'

const toInt = (s: string) => {
  const t = String(s).replace(/\s/g, '').replace(',', '.')
  if (!t) return NaN
  const n = Math.trunc(Number(t))
  return Number.isFinite(n) ? n : NaN
}
const newId = () => `it-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// ─── каталог ────────────────────────────────────────────────────────────────

function itemError(it: ShopItem): string | null {
  const name = it.name.trim()
  if (!name) return 'Нет названия'
  if (name.length > CATALOG_LIMITS.name) return `Название длиннее ${CATALOG_LIMITS.name} знаков`
  if (!Number.isInteger(it.price) || it.price < CATALOG_LIMITS.minPrice || it.price > CATALOG_LIMITS.maxPrice) return 'Цена — целое число от 1'
  return null
}

function CatalogEditor({ items, className }: { items: ShopItem[]; className?: string }) {
  const invalidate = useCoinsInvalidate()
  const headId = useId()
  const [draft, setDraft] = useState<ShopItem[] | null>(null)
  const list = draft ?? items
  const dirty = draft != null
  const errors = list.map(itemError)
  const valid = errors.every(e => !e)
  const full = list.length >= CATALOG_LIMITS.items

  const save = useMutation({
    mutationFn: (buildings: ShopItem[]) => coinsApi.saveCatalog({ buildings }),
    onSuccess: () => { setDraft(null); toast.success('Каталог сохранён'); void invalidate() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось сохранить каталог.')),
  })

  const patch = (id: string, p: Partial<ShopItem>) => setDraft(list.map(it => it.id === id ? { ...it, ...p } : it))
  const add = (kind: ShopItemKind) => {
    const st = SHOP_STYLES.find(x => x.kind === kind) ?? SHOP_STYLES[0]
    setDraft([...list, { id: newId(), name: '', styleKey: st.key, price: kind === 'decor' ? 30 : 100, kind }])
  }

  return (
    <section className={clsx(SECTION, className)} aria-labelledby={headId}>
      <h2 id={headId} className={H2} data-tip="Что можно купить за монеты: название, цена, рисунок">
        Каталог зданий
      </h2>
      {list.length === 0 && <p className={clsx('text-sm', MUTED)}>Пусто</p>}
      <ul className="flex flex-col gap-2">
        {list.map((it, i) => {
          const err = errors[i]
          const nameId = `${headId}-n${i}`, priceId = `${headId}-p${i}`, styleId = `${headId}-s${i}`
          return (
            <li key={it.id} className="grid grid-cols-[48px_1fr_auto] items-center gap-2 rounded-xl border border-surface-200 p-2 dark:border-surface-700">
              <ShopItemArt item={it} size={48} />
              <div className="flex min-w-0 flex-col gap-2">
                <label htmlFor={nameId} className="sr-only">Название</label>
                <input id={nameId} className="input min-h-[44px] text-base" placeholder="Название" maxLength={CATALOG_LIMITS.name}
                  value={it.name} onChange={e => patch(it.id, { name: e.target.value })} aria-invalid={dirty && !!err} />
                <div className="flex gap-2">
                  <label htmlFor={priceId} className="sr-only">Цена в монетах</label>
                  <span className="relative">
                    <input id={priceId} inputMode="numeric" className="input min-h-[44px] w-24 pr-8 text-base tabular-nums"
                      value={Number.isFinite(it.price) ? String(it.price) : ''}
                      onChange={e => patch(it.id, { price: toInt(e.target.value) })} aria-invalid={dirty && !!err} />
                    <CoinIcon size={16} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </span>
                  <label htmlFor={styleId} className="sr-only">Стиль</label>
                  <select id={styleId} className="input min-h-[44px] min-w-0 flex-1 text-base" value={shopStyle(it.styleKey, it.kind).key}
                    onChange={e => { const st = shopStyle(e.target.value); patch(it.id, { styleKey: st.key, kind: st.kind }) }}>
                    <optgroup label="Здания">
                      {SHOP_STYLES.filter(x => x.kind === 'building').map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </optgroup>
                    <optgroup label="Декор">
                      {SHOP_STYLES.filter(x => x.kind === 'decor').map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </optgroup>
                  </select>
                </div>
                {dirty && err && <span className="text-xs text-orange-600 dark:text-orange-400" role="alert">{err}</span>}
              </div>
              <button type="button" onClick={() => setDraft(list.filter(x => x.id !== it.id))}
                className={clsx('flex h-11 w-11 items-center justify-center self-start rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700', MUTED, FOCUS)}
                aria-label={`Убрать «${it.name || 'без названия'}»`} data-tip="Убрать из каталога">
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => add('building')} disabled={full}
          className={clsx('btn-secondary min-h-[44px] gap-1', FOCUS)} data-tip={full ? `Не больше ${CATALOG_LIMITS.items} позиций` : undefined}>
          <Plus size={16} aria-hidden="true" />Здание
        </button>
        <button type="button" onClick={() => add('decor')} disabled={full}
          className={clsx('btn-secondary min-h-[44px] gap-1', FOCUS)}>
          <Plus size={16} aria-hidden="true" />Декор
        </button>
      </div>
      {dirty && (
        <div className="flex gap-2">
          <button type="button" onClick={() => save.mutate(list.map(it => ({ ...it, name: it.name.trim() })))}
            disabled={!valid || save.isPending} className={clsx('cn-press btn-primary min-h-[48px] flex-1 text-base', FOCUS)}>
            Сохранить
          </button>
          <button type="button" onClick={() => setDraft(null)} disabled={save.isPending}
            className={clsx('btn-ghost min-h-[48px]', FOCUS)}>
            Отменить
          </button>
        </div>
      )}
    </section>
  )
}

export default function CoinShopAdmin({ className }: CoinShopAdminProps) {
  const shop = useShop()
  if (shop.isLoading) return <div className={clsx('card px-4 py-8 text-center text-sm', MUTED, className)} role="status">Загружаю…</div>
  if (shop.isError || !shop.data) {
    return (
      <div className={clsx('card flex flex-col items-center gap-2 px-4 py-6 text-center text-sm', className)} role="alert">
        <span>Не загрузилось</span>
        <button type="button" className={clsx('btn-secondary min-h-[44px]', FOCUS)} onClick={() => void shop.refetch()}>Повторить</button>
      </div>
    )
  }
  return <CatalogEditor items={shop.data.buildings} className={className} />
}
