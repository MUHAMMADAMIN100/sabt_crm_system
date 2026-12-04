import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Check, Clock, X } from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { coinsApi, useCoinExchanges, useCoinsInvalidate, useShop, type CoinExchange as ExchangeRow } from '@/services/game-coins.api'
import { errorText, fmtN, whenText } from '../gameUi'
import { FOCUS, MUTED } from '../founderKit'
import { CoinAmount, coinsWord } from './CoinShop'
import './coins.css'

/**
 * Монеты (владелец 05.12.2026): обмен монет на реальный бонус по курсу основателя
 * (например, 100 монет = 20 с.). Курса нет — блока нет. Количество — чипами, кратными курсу.
 * Сумма видна только самому человеку: здесь показываются только его обмены.
 */
export interface CoinExchangeProps {
  /** Сколько последних обменов показать. По умолчанию 5. */
  historyLimit?: number
  className?: string
}

const MULTS = [1, 2, 3, 5, 10, 20, 50, 100]
const MAX_CHIPS = 6

/** Чипы: кратные курсу, не больше баланса; последний — «всё, что можно». */
export function exchangeChips(balance: number, coinsPerUnit: number): number[] {
  if (!(coinsPerUnit > 0)) return []
  const max = Math.floor(Math.max(0, balance) / coinsPerUnit)
  if (max < 1) return []
  const units = MULTS.filter(m => m <= max).slice(0, MAX_CHIPS - 1)
  if (!units.includes(max)) units.push(max)
  return units.map(u => u * coinsPerUnit)
}

const STATUS: Record<ExchangeRow['status'], { text: string; tip: string; cls: string; Icon: typeof Check }> = {
  pending: { text: 'ждёт', tip: 'Основатель посмотрит и одобрит', cls: 'text-surface-500 dark:text-surface-400', Icon: Clock },
  approved: { text: 'бонус будет выплачен', tip: 'Одобрено основателем', cls: 'text-emerald-700 dark:text-emerald-300', Icon: Check },
  rejected: { text: 'отклонено', tip: 'Отклонено основателем', cls: 'text-orange-600 dark:text-orange-400', Icon: X },
}

export default function CoinExchange({ historyLimit = 5, className }: CoinExchangeProps) {
  const meId = useAuthStore(s => s.user?.id)
  const shop = useShop()
  const rate = shop.data?.rate ?? null
  const ex = useCoinExchanges(!!rate)
  const invalidate = useCoinsInvalidate()
  const headId = useId()
  const [coins, setCoins] = useState<number | null>(null)
  const [live, setLive] = useState('')

  const exchange = useMutation({
    mutationFn: (n: number) => coinsApi.exchange(n),
    onSuccess: (_r, n) => {
      setCoins(null)
      setLive(`Заявка на обмен ${n} ${coinsWord(n)} отправлена`)
      void invalidate()
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось обменять. Монеты не списаны.')),
  })

  if (!rate || !(rate.coinsPerUnit > 0) || !(rate.unitSom > 0)) return null

  const balance = shop.data?.balance ?? 0
  const chips = exchangeChips(balance, rate.coinsPerUnit)
  const picked = coins != null && chips.includes(coins) ? coins : null
  const som = (n: number) => Math.floor(n / rate.coinsPerUnit) * rate.unitSom
  const mine = (ex.data ?? [])
    .filter(r => r.userId === meId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, historyLimit)
  const rateTip = `Курс: ${fmtN(rate.coinsPerUnit)} ${coinsWord(rate.coinsPerUnit)} = ${fmtN(rate.unitSom)} с. Сумму видите только вы.`

  return (
    <section className={clsx('card flex flex-col gap-3 px-3 py-3', className)} aria-labelledby={headId}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={headId} className="text-base font-semibold" data-tip={rateTip}>Обмен на бонус</h2>
        <span className={clsx('text-xs tabular-nums', MUTED)} data-tip={rateTip}>
          {fmtN(rate.coinsPerUnit)} = {fmtN(rate.unitSom)} с.
        </span>
      </div>

      {chips.length === 0
        ? (
          <p className={clsx('text-sm', MUTED)} data-tip={`Обмен — от ${fmtN(rate.coinsPerUnit)} ${coinsWord(rate.coinsPerUnit)}`}>
            Нужно от <CoinAmount value={rate.coinsPerUnit} size={14} />
          </p>
        )
        : (
          <div role="radiogroup" aria-label="Сколько монет обменять" className="flex flex-wrap gap-2">
            {chips.map(n => {
              const on = picked === n
              return (
                <button key={n} type="button" role="radio" aria-checked={on} onClick={() => setCoins(on ? null : n)}
                  className={clsx('cn-press inline-flex min-h-[44px] min-w-[64px] items-center justify-center rounded-full border px-3 text-sm',
                    on
                      ? 'border-amber-400 bg-amber-400/20 text-amber-800 dark:text-amber-200'
                      : 'border-surface-300 bg-surface-50 dark:border-surface-600 dark:bg-surface-800',
                    FOCUS)}
                  aria-label={`${fmtN(n)} ${coinsWord(n)} ≈ ${fmtN(som(n))} с.`}>
                  <CoinAmount value={n} size={14} />
                </button>
              )
            })}
          </div>
        )}

      {chips.length > 0 && (
        <div className="flex items-center gap-3">
          <span className="min-w-[5.5rem] text-lg font-semibold tabular-nums" aria-live="polite"
            data-tip="Бонус после одобрения основателя">
            {picked != null ? `≈ ${fmtN(som(picked))} с.` : <span className={MUTED}>≈ 0 с.</span>}
          </span>
          <button type="button" disabled={picked == null || exchange.isPending}
            onClick={() => { if (picked != null) exchange.mutate(picked) }}
            className={clsx('cn-press btn-primary min-h-[48px] flex-1 text-base', FOCUS)}
            title={picked == null ? 'Выберите, сколько монет' : undefined}>
            Обменять
          </button>
        </div>
      )}

      {mine.length > 0 && (
        <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700" aria-label="Мои обмены">
          {mine.map(r => {
            const st = STATUS[r.status] ?? STATUS.pending
            const tip = r.status === 'rejected' && r.reason ? `${st.tip}. ${r.reason}` : st.tip
            return (
              <li key={r.id} className="flex items-center gap-2 py-2 text-sm">
                <CoinAmount value={r.coins} size={14} />
                <span className={MUTED} aria-hidden="true">→</span>
                <span className="font-semibold tabular-nums">{fmtN(r.som)} с.</span>
                <span className={clsx('ml-auto inline-flex items-center gap-1 text-xs', st.cls)} data-tip={tip} title={tip}>
                  <st.Icon size={14} aria-hidden="true" />{st.text}
                </span>
                <span className="sr-only">{whenText(r.createdAt)}</span>
              </li>
            )
          })}
        </ul>
      )}

      <span className="sr-only" aria-live="polite">{live}</span>
    </section>
  )
}
