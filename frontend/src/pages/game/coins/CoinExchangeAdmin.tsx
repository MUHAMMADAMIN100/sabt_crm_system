import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Check, Plus, Trash2, X } from 'lucide-react'
import {
  CATALOG_LIMITS, SHOP_STYLES, coinsApi, shopStyle, useCoinExchanges, useCoinsInvalidate, useShop,
  type CoinRate, type ShopItem, type ShopItemKind,
} from '@/services/game-coins.api'
import { errorText, fmtN, whenText } from '../gameUi'
import { FOCUS, MUTED } from '../founderKit'
import { CoinAmount, CoinIcon, ShopItemArt } from './CoinShop'
import './coins.css'

/**
 * Монеты (владелец 05.12.2026), экран основателя: курс обмена монет на бонус,
 * заявки на обмен («Одобрить» / «Отклонить») и каталог зданий (название, цена, стиль).
 * Доступ — только основателю: страница, куда подключают, сама проверяет роль.
 */
export interface CoinExchangeAdminProps {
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

// ─── курс ───────────────────────────────────────────────────────────────────

function RateForm({ rate }: { rate: CoinRate | null }) {
  const invalidate = useCoinsInvalidate()
  const [draft, setDraft] = useState<{ c: string; s: string } | null>(null)
  const cId = useId(), sId = useId(), headId = useId()
  const c = draft?.c ?? (rate ? String(rate.coinsPerUnit) : '')
  const s = draft?.s ?? (rate ? String(rate.unitSom) : '')
  const cn = toInt(c), sn = toInt(s)
  const valid = cn >= 1 && cn <= 1_000_000 && sn >= 1 && sn <= 1_000_000
  const same = !!rate && rate.coinsPerUnit === cn && rate.unitSom === sn

  const save = useMutation({
    mutationFn: (r: CoinRate | null) => coinsApi.saveRate(r),
    onSuccess: (_d, r) => { setDraft(null); toast.success(r ? 'Курс сохранён' : 'Обмен выключен'); void invalidate() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось сохранить курс.')),
  })

  return (
    <section className={SECTION} aria-labelledby={headId}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={headId} className={H2} data-tip="Сколько монет = сколько сомони бонуса. Например, 100 монет = 20 с.">Курс обмена</h2>
        <span className={clsx('text-xs', rate ? 'text-emerald-700 dark:text-emerald-300' : MUTED)}>{rate ? 'включён' : 'выключен'}</span>
      </div>
      <form className="flex flex-wrap items-center gap-2"
        onSubmit={e => { e.preventDefault(); if (valid && !same) save.mutate({ coinsPerUnit: cn, unitSom: sn }) }}>
        <label htmlFor={cId} className="sr-only">Монет</label>
        <span className="relative">
          <input id={cId} inputMode="numeric" className="input min-h-[48px] w-28 pr-8 text-base tabular-nums" placeholder="100"
            value={c} onChange={e => setDraft({ c: e.target.value, s })} aria-invalid={c !== '' && !(cn >= 1)} />
          <CoinIcon size={18} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
        </span>
        <span className={MUTED} aria-hidden="true">=</span>
        <label htmlFor={sId} className="sr-only">Сомони</label>
        <span className="relative">
          <input id={sId} inputMode="numeric" className="input min-h-[48px] w-24 pr-8 text-base tabular-nums" placeholder="20"
            value={s} onChange={e => setDraft({ c, s: e.target.value })} aria-invalid={s !== '' && !(sn >= 1)} />
          <span className={clsx('pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm', MUTED)} aria-hidden="true">с.</span>
        </span>
        <button type="submit" disabled={!valid || same || save.isPending}
          className={clsx('cn-press btn-primary min-h-[48px] flex-1 text-base sm:flex-none', FOCUS)}>
          Сохранить
        </button>
      </form>
      {rate && (
        <button type="button" onClick={() => save.mutate(null)} disabled={save.isPending}
          className={clsx('btn-secondary min-h-[44px] self-start', FOCUS)} data-tip="Блок обмена пропадёт у всех. Ожидающие заявки останутся">
          Выключить обмен
        </button>
      )}
    </section>
  )
}

// ─── заявки ─────────────────────────────────────────────────────────────────

function PendingList() {
  const ex = useCoinExchanges()
  const invalidate = useCoinsInvalidate()
  const headId = useId(), reasonId = useId()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [reason, setReason] = useState('')

  const decide = useMutation({
    mutationFn: ({ id, ok, why }: { id: string; ok: boolean; why?: string }) => ok ? coinsApi.approve(id) : coinsApi.reject(id, why),
    onSuccess: (_d, v) => { setRejecting(null); setReason(''); toast.success(v.ok ? 'Одобрено' : 'Отклонено'); void invalidate() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось. Попробуйте ещё раз.')),
  })

  const pending = (ex.data ?? []).filter(r => r.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  return (
    <section className={SECTION} aria-labelledby={headId}>
      <h2 id={headId} className={H2} data-tip="Одобренный обмен — бонус к выплате">
        Заявки на обмен{pending.length > 0 && <span className="ml-1.5 rounded-full bg-amber-400/20 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-200">{pending.length}</span>}
      </h2>
      {ex.isLoading && <p className={clsx('text-sm', MUTED)} role="status">Загружаю…</p>}
      {ex.isError && (
        <p className="flex items-center gap-2 text-sm" role="alert">
          Не загрузилось
          <button type="button" className={clsx('btn-secondary min-h-[44px]', FOCUS)} onClick={() => void ex.refetch()}>Повторить</button>
        </p>
      )}
      {ex.isSuccess && pending.length === 0 && <p className={clsx('text-sm', MUTED)}>Нет заявок</p>}
      {pending.length > 0 && (
        <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
          {pending.map(r => (
            <li key={r.id} className="flex flex-col gap-2 py-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
                <b className="font-semibold">{r.userName}</b>
                <span className={clsx('text-xs', MUTED)}>{whenText(r.createdAt)}</span>
                <span className="ml-auto inline-flex items-center gap-1.5 tabular-nums">
                  <CoinAmount value={r.coins} size={14} />
                  <span className={MUTED} aria-hidden="true">→</span>
                  <b>{fmtN(r.som)} с.</b>
                </span>
              </div>
              {rejecting === r.id
                ? (
                  <form className="flex flex-wrap gap-2"
                    onSubmit={e => { e.preventDefault(); decide.mutate({ id: r.id, ok: false, why: reason.trim() || undefined }) }}>
                    <label htmlFor={reasonId} className="sr-only">Причина</label>
                    <input id={reasonId} className="input min-h-[44px] min-w-0 flex-1 text-base" placeholder="Причина (можно пусто)"
                      maxLength={200} value={reason} onChange={e => setReason(e.target.value)} autoFocus />
                    <button type="submit" disabled={decide.isPending} className={clsx('btn-danger min-h-[44px]', FOCUS)}>Отклонить</button>
                    <button type="button" onClick={() => { setRejecting(null); setReason('') }}
                      className={clsx('btn-ghost min-h-[44px]', FOCUS)}>Отмена</button>
                  </form>
                )
                : (
                  <div className="flex gap-2">
                    <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, ok: true })}
                      className={clsx('cn-press btn-primary min-h-[48px] flex-1 gap-1', FOCUS)}
                      aria-label={`Одобрить: ${r.userName}, ${fmtN(r.som)} с.`}>
                      <Check size={16} aria-hidden="true" />Одобрить
                    </button>
                    <button type="button" disabled={decide.isPending} onClick={() => { setRejecting(r.id); setReason('') }}
                      className={clsx('cn-press btn-secondary min-h-[48px] flex-1 gap-1', FOCUS)}
                      aria-label={`Отклонить: ${r.userName}`}>
                      <X size={16} aria-hidden="true" />Отклонить
                    </button>
                  </div>
                )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ─── каталог ────────────────────────────────────────────────────────────────

function itemError(it: ShopItem): string | null {
  const name = it.name.trim()
  if (!name) return 'Нет названия'
  if (name.length > CATALOG_LIMITS.name) return `Название длиннее ${CATALOG_LIMITS.name} знаков`
  if (!Number.isInteger(it.price) || it.price < CATALOG_LIMITS.minPrice || it.price > CATALOG_LIMITS.maxPrice) return 'Цена — целое число от 1'
  return null
}

function CatalogEditor({ items }: { items: ShopItem[] }) {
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
    <section className={SECTION} aria-labelledby={headId}>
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

export default function CoinExchangeAdmin({ className }: CoinExchangeAdminProps) {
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
  return (
    <div className={clsx('flex flex-col gap-3', className)}>
      <RateForm rate={shop.data.rate} />
      <PendingList />
      <CatalogEditor items={shop.data.buildings} />
    </div>
  )
}
