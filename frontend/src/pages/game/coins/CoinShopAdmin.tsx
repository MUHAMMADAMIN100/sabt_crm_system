import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Trash2 } from 'lucide-react'
import {
  CATALOG_LIMITS, SHOP_STYLES, coinsApi, shopStyle, useCoinsInvalidate, useShop,
  type ShopItem, type ShopItemKind,
} from '@/services/game-coins.api'
import { errorText } from '../gameUi'
import { CoinIcon, ShopItemArt } from './CoinShop'
import './coins.css'
import '../founder.css'

/**
 * Монеты (владелец 05.12.2026; v3.1): экран основателя — каталог зданий за монеты (название, цена, рисунок).
 * Живёт вкладкой «Здания» в листе «Магазин команды» (rewards/RewardsAdmin). Монеты — только игровая
 * валюта: обмена на деньги нет и не будет. Доступ — только основателю (страница проверяет роль).
 */
export interface CoinShopAdminProps {
  className?: string
  /** false — не загружать (лист закрыт). */
  enabled?: boolean
}

const toInt = (s: string) => {
  const t = String(s).replace(/\s/g, '').replace(',', '.')
  if (!t) return NaN
  const n = Math.trunc(Number(t))
  return Number.isFinite(n) ? n : NaN
}
const newId = () => `it-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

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
    <section className={['gfd gsh-sec', className].filter(Boolean).join(' ')} aria-labelledby={headId}>
      <h2 id={headId} className="sr-only">Здания за монеты</h2>
      {list.length === 0 && <p className="gsh-muted" style={{ margin: 0 }}>Пусто</p>}
      <ul className="gfd-list">
        {list.map((it, i) => {
          const err = errors[i]
          const nameId = `${headId}-n${i}`, priceId = `${headId}-p${i}`, styleId = `${headId}-s${i}`
          return (
            <li key={it.id} className="gfd-card" style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              <ShopItemArt item={it} size={48} />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor={nameId} className="sr-only">Название</label>
                <input id={nameId} className="gsh-input" placeholder="Название" maxLength={CATALOG_LIMITS.name}
                  value={it.name} onChange={e => patch(it.id, { name: e.target.value })} aria-invalid={dirty && !!err} />
                <div style={{ display: 'flex', gap: 6 }}>
                  <label htmlFor={priceId} className="sr-only">Цена в монетах</label>
                  <span style={{ position: 'relative', flex: 'none' }}>
                    <input id={priceId} inputMode="numeric" className="gsh-input" style={{ width: 96, paddingRight: 30, fontVariantNumeric: 'tabular-nums' }}
                      value={Number.isFinite(it.price) ? String(it.price) : ''}
                      onChange={e => patch(it.id, { price: toInt(e.target.value) })} aria-invalid={dirty && !!err} />
                    <CoinIcon size={16} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </span>
                  <label htmlFor={styleId} className="sr-only">Рисунок</label>
                  <select id={styleId} className="gsh-input" style={{ flex: 1, minWidth: 0 }} value={shopStyle(it.styleKey, it.kind).key}
                    onChange={e => { const st = shopStyle(e.target.value); patch(it.id, { styleKey: st.key, kind: st.kind }) }}>
                    <optgroup label="Здания">
                      {SHOP_STYLES.filter(x => x.kind === 'building').map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </optgroup>
                    <optgroup label="Декор">
                      {SHOP_STYLES.filter(x => x.kind === 'decor').map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </optgroup>
                  </select>
                </div>
                {dirty && err && <span className="gfd-small" style={{ color: '#FB923C' }} role="alert">{err}</span>}
              </div>
              <button type="button" onClick={() => setDraft(list.filter(x => x.id !== it.id))}
                className="gsh-x" aria-label={`Убрать «${it.name || 'без названия'}»`} data-tip="Убрать из каталога">
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" onClick={() => add('building')} disabled={full} className="gsh-btn"
          data-tip={full ? `Не больше ${CATALOG_LIMITS.items} позиций` : 'Новое здание для городов команды'}>
          <Plus size={16} aria-hidden="true" />Здание
        </button>
        <button type="button" onClick={() => add('decor')} disabled={full} className="gsh-btn" data-tip="Дерево, фонтан, фонарь, клумба">
          <Plus size={16} aria-hidden="true" />Декор
        </button>
      </div>
      {dirty && (
        <div style={{ display: 'flex', gap: 6, position: 'sticky', bottom: 0, paddingTop: 6, background: 'rgb(var(--surf-850, var(--surf-800)))' }}>
          <button type="button" onClick={() => save.mutate(list.map(it => ({ ...it, name: it.name.trim() })))}
            disabled={!valid || save.isPending} aria-busy={save.isPending} className="gsh-btn cn-press" data-main="" style={{ flex: 1 }}>
            Сохранить
          </button>
          <button type="button" onClick={() => setDraft(null)} disabled={save.isPending} className="gsh-btn">Отменить</button>
        </div>
      )}
    </section>
  )
}

export default function CoinShopAdmin({ className, enabled = true }: CoinShopAdminProps) {
  const shop = useShop(enabled)
  if (shop.isLoading) return <p className={['gsh-muted', className].filter(Boolean).join(' ')} style={{ margin: 0 }} role="status">Загружаем…</p>
  if (shop.isError || !shop.data) {
    return (
      <div className={className} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }} role="alert">
        <span className="gsh-muted">Не загрузилось</span>
        <button type="button" className="gsh-btn" onClick={() => void shop.refetch()}>Повторить</button>
      </div>
    )
  }
  return <CatalogEditor items={shop.data.buildings} className={className} />
}
