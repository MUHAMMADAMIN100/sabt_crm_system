// «Игра» v3.1 (05.12.2026): «Магазин команды» у основателя — в шапке «Команды».
// RewardsAdminButton — значок «Магазин N» (N — заявки ждут решения) и лист с тремя вкладками:
//  «Заявки» — вручить (когда: «пт, 15 дек») или отказать (причина; монеты вернутся автору);
//  «Награды» — что можно получить за монеты: название, значок, цена, лимит в месяц, с какого уровня,
//  показывать ли вручение в главном городе. Только неденежные призы: суммы сервер не пропустит;
//  «Здания» — каталог зданий за монеты для городов команды (coins/CoinShopAdmin).
// Монеты — только игровая валюта: обмена монет на деньги нет. Игра не пишет в «Финансы» и «Смены»:
// выходной основатель оформляет в «Сменах» сам.
import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, ShoppingBag, Trash2 } from 'lucide-react'
import { gameApiV3, gameKeys, gameKeysV3 } from '@/services/game.api'
import type { RewardClaim, RewardDef } from '@/types/game'
import { errorText } from '../gameUi'
import CoinShopAdmin from '../coins/CoinShopAdmin'
import GameSheet from './GameSheet'
import { useRewards } from './RewardsShop'
import { Coin, REWARD_ICONS, RewardIco, coinsWord, dateShort, tp } from './rewardUi'
import './rewards.css'
import '../founder.css'

/** Деньги в названии награды — нельзя (сервер тоже проверяет). */
export const MONEY_RE = /\d\s*(с\.|сом|\$|usd|руб|₽)|сомон|\$|₽/i

function useRefresh() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: gameKeysV3.rewards })
    qc.invalidateQueries({ queryKey: gameKeys.team })
    qc.invalidateQueries({ queryKey: gameKeys.world })
  }
}

/** «Магазин N» в шапке «Команды»: заявки на награды, каталог наград и каталог зданий за монеты. */
export function RewardsAdminButton({ pending = [], className = '' }: { pending?: RewardClaim[]; className?: string }) {
  const [open, setOpen] = useState(false)
  const n = pending.length
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        aria-label={n ? `Магазин команды: ${n} ждут решения` : 'Магазин команды'}
        {...tp('Магазин команды', 'Здания и награды за монеты. Заявки на награды подтверждаете вы.')}
        className={`gfd-chip ${className}`} data-alert={n ? '' : undefined} data-compact="">
        <ShoppingBag aria-hidden="true" size={16} style={{ color: 'var(--g-gold, #FBBF24)' }} />
        <span className="gfd-label">Магазин</span>
        {n > 0 && <span className="gfd-n" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
      </button>
      <RewardsAdminSheet open={open} onClose={() => setOpen(false)} fallback={pending} />
    </>
  )
}
export { RewardsAdminButton as TeamShopButton }

type Tab = 'wait' | 'catalog' | 'buildings'

export function RewardsAdminSheet({ open, onClose, fallback = [] }: { open: boolean; onClose: () => void; fallback?: RewardClaim[] }) {
  const q = useRewards(open)
  const toReview = q.data?.toReview ?? fallback
  const [tab, setTab] = useState<Tab>('wait')
  useEffect(() => { if (open) setTab(toReview.length ? 'wait' : 'catalog') }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <GameSheet open={open} onClose={onClose} title="Магазин команды" width={480}>
      <div className="gfd" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="gsh-seg" role="group" aria-label="Раздел">
          <button type="button" aria-pressed={tab === 'wait'} onClick={() => setTab('wait')}>Заявки{toReview.length ? ` ${toReview.length}` : ''}</button>
          <button type="button" aria-pressed={tab === 'catalog'} onClick={() => setTab('catalog')}
            {...tp('Награды', 'Выходной, обед с командой, курс, выбор задачи, звание — без денег.')}>Награды</button>
          <button type="button" aria-pressed={tab === 'buildings'} onClick={() => setTab('buildings')}
            {...tp('Здания', 'Что каждый может купить за монеты для своего города.')}>Здания</button>
        </div>
        {tab === 'wait'
          ? <ClaimsToReview claims={toReview} />
          : tab === 'buildings'
            ? <CoinShopAdmin enabled={open} />
            : q.data ? <CatalogEditor items={q.data.catalog} /> : <p className="gsh-muted" style={{ margin: 0 }}>{q.isError ? errorText(q.error, 'Не удалось загрузить каталог') : 'Загружаем…'}</p>}
      </div>
    </GameSheet>
  )
}

// ─── ждут решения ───────────────────────────────────────────────────────────

function ClaimsToReview({ claims }: { claims: RewardClaim[] }) {
  const refresh = useRefresh()
  const [act, setAct] = useState<{ id: string; kind: 'ok' | 'no' } | null>(null)
  const [text, setText] = useState('')
  const decide = useMutation({
    mutationFn: (v: { id: string; kind: 'ok' | 'no'; text: string }) => (v.kind === 'ok'
      ? gameApiV3.approveClaim(v.id, v.text.trim() ? { when: v.text.trim() } : {})
      : gameApiV3.rejectClaim(v.id, v.text.trim() ? { reason: v.text.trim() } : {})),
    onSuccess: (r, v) => { toast.success(v.kind === 'ok' ? `Вручено: ${r.userName} — ${r.rewardName}` : 'Отказано, монеты вернулись'); setAct(null); setText(''); refresh() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось сохранить решение')),
  })
  if (!claims.length) return <p className="gsh-muted" style={{ margin: 0 }}>Заявок нет</p>
  return (
    <ul aria-label="Заявки на награды" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {claims.map(c => {
        const open = act?.id === c.id
        return (
          <li key={c.id} style={{ border: '1px solid rgb(var(--surf-700))', borderRadius: 14, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <RewardIco icon={c.icon} size={40} />
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <b style={{ fontSize: 14, lineHeight: '18px' }}>{c.userName}</b>
                <span style={{ fontSize: 13, lineHeight: '17px' }}>{c.rewardName}</span>
              </span>
              <span className="grw-price" style={{ color: 'var(--g-gold-text)' }}><Coin size={14} />{c.price}<span className="sr-only"> {coinsWord(c.price)}</span></span>
            </span>
            {c.note && <span className="gsh-muted" style={{ fontSize: 13 }}>«{c.note}» · {dateShort(c.createdAt)}</span>}
            {open ? (
              <form style={{ display: 'flex', flexDirection: 'column', gap: 6 }} onSubmit={e => { e.preventDefault(); decide.mutate({ id: c.id, kind: act!.kind, text }) }}>
                <input className="gsh-input" value={text} onChange={e => setText(e.target.value)} autoFocus
                  maxLength={act!.kind === 'ok' ? 60 : 200} placeholder={act!.kind === 'ok' ? 'Когда: пт, 15 дек' : 'Причина'}
                  aria-label={act!.kind === 'ok' ? `Когда вручите: ${c.userName}` : `Причина отказа: ${c.userName}`} />
                <span style={{ display: 'flex', gap: 6 }}>
                  <button type="submit" className="gsh-btn gsh-btn-sm" data-main={act!.kind === 'ok' ? '' : undefined} disabled={decide.isPending} aria-busy={decide.isPending} style={{ flex: 1 }}>
                    {act!.kind === 'ok' ? 'Вручить' : 'Отказать'}
                  </button>
                  <button type="button" className="gsh-btn gsh-btn-sm" onClick={() => setAct(null)}>Отмена</button>
                </span>
              </form>
            ) : (
              <span style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="gsh-btn gsh-btn-sm" data-main="" style={{ flex: 1 }} onClick={() => { setAct({ id: c.id, kind: 'ok' }); setText('') }}
                  aria-label={`Вручить: ${c.userName} — ${c.rewardName}`}>Вручить</button>
                <button type="button" className="gsh-btn gsh-btn-sm" onClick={() => { setAct({ id: c.id, kind: 'no' }); setText('') }}
                  aria-label={`Отказать: ${c.userName} — ${c.rewardName}`}>Отказать</button>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ─── каталог ────────────────────────────────────────────────────────────────

const blank = (order: number): RewardDef => ({
  id: `r-${Date.now().toString(36)}`, name: '', icon: 'gift', price: 30, note: '', active: true,
  stockMonth: null, minLevel: null, public: true, order,
})
const numOrNull = (s: string) => { const n = Math.round(Number(s)); return s.trim() && Number.isFinite(n) && n > 0 ? n : null }

function CatalogEditor({ items: initial }: { items: RewardDef[] }) {
  const refresh = useRefresh()
  const [items, setItems] = useState<RewardDef[]>(() => [...initial].sort((a, b) => a.order - b.order))
  const [dirty, setDirty] = useState(false)
  useEffect(() => { if (!dirty) setItems([...initial].sort((a, b) => a.order - b.order)) }, [initial, dirty])
  const patch = (id: string, p: Partial<RewardDef>) => { setDirty(true); setItems(xs => xs.map(x => (x.id === id ? { ...x, ...p } : x))) }
  const bad = items.find(x => !x.name.trim() || MONEY_RE.test(x.name) || MONEY_RE.test(x.note) || !(x.price >= 1 && x.price <= 10000))
  const save = useMutation({
    mutationFn: () => gameApiV3.saveRewardCatalog({ items: items.map((x, i) => ({ ...x, name: x.name.trim(), note: x.note.trim(), order: i })) }),
    onSuccess: () => { toast.success('Каталог сохранён'); setDirty(false); refresh() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось сохранить каталог')),
  })
  return (
    <form style={{ display: 'flex', flexDirection: 'column', gap: 8 }} onSubmit={e => { e.preventDefault(); if (!bad) save.mutate() }}>
      <ul aria-label="Каталог наград" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map(x => (
          <li key={x.id}>
            <details style={{ border: '1px solid rgb(var(--surf-700))', borderRadius: 12, opacity: x.active ? 1 : 0.6 }} open={!x.name}>
              <summary style={{ minHeight: 48, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px', cursor: 'pointer', listStyle: 'none' }}>
                <RewardIco icon={x.icon} size={32} />
                <b style={{ flex: 1, minWidth: 0, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.name || 'Новая награда'}</b>
                <span className="grw-price" style={{ color: 'var(--g-gold-text)' }}><Coin size={14} />{x.price}</span>
              </summary>
              <div style={{ padding: '4px 10px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }} className="gsh-muted">Название
                  <input className="gsh-input" value={x.name} maxLength={60} onChange={e => patch(x.id, { name: e.target.value })} aria-invalid={MONEY_RE.test(x.name) || undefined} />
                </label>
                {MONEY_RE.test(x.name + ' ' + x.note) && <span style={{ fontSize: 12, color: 'var(--g-late)' }}>В игре нет денег — без сумм</span>}
                <div className="gsh-seg" role="group" aria-label="Значок">
                  {REWARD_ICONS.map(ic => (
                    <button key={ic} type="button" aria-pressed={x.icon === ic} aria-label={`Значок ${ic}`} onClick={() => patch(x.id, { icon: ic })} style={{ padding: 2 }}>
                      <RewardIco icon={ic} size={28} />
                    </button>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }} className="gsh-muted">Цена, монет
                    <input className="gsh-input" inputMode="numeric" value={String(x.price)} onChange={e => patch(x.id, { price: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }} className="gsh-muted" {...tp('В месяц', 'Сколько раз в месяц один человек может взять. Пусто — без лимита.')}>В месяц
                    <input className="gsh-input" inputMode="numeric" value={x.stockMonth ?? ''} onChange={e => patch(x.id, { stockMonth: numOrNull(e.target.value) })} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }} className="gsh-muted" {...tp('С уровня', 'С какого уровня награда доступна. Пусто — всем.')}>С уровня
                    <input className="gsh-input" inputMode="numeric" value={x.minLevel ?? ''} onChange={e => patch(x.id, { minLevel: numOrNull(e.target.value) })} />
                  </label>
                </div>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }} className="gsh-muted">Пояснение (в подсказке)
                  <input className="gsh-input" value={x.note} maxLength={200} onChange={e => patch(x.id, { note: e.target.value })} placeholder="по согласованию, не в пятницу" />
                </label>
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 13 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44 }}>
                    <input type="checkbox" checked={x.active} onChange={e => patch(x.id, { active: e.target.checked })} />В магазине
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44 }} {...tp('В главном городе', 'Вручение увидят все в ленте главного города.')}>
                    <input type="checkbox" checked={x.public} onChange={e => patch(x.id, { public: e.target.checked })} />Показать всем
                  </label>
                  <button type="button" className="gsh-btn gsh-btn-sm" style={{ marginLeft: 'auto' }} aria-label={`Удалить: ${x.name || 'новая награда'}`}
                    onClick={() => { setDirty(true); setItems(xs => xs.filter(y => y.id !== x.id)) }}>
                    <Trash2 aria-hidden="true" size={15} />Удалить
                  </button>
                </span>
              </div>
            </details>
          </li>
        ))}
      </ul>
      <span style={{ display: 'flex', gap: 6, position: 'sticky', bottom: 0, paddingTop: 6, background: 'rgb(var(--surf-800))' }}>
        <button type="button" className="gsh-btn gsh-btn-sm" disabled={items.length >= 30} onClick={() => { setDirty(true); setItems(xs => [...xs, blank(xs.length)]) }}>
          <Plus aria-hidden="true" size={15} />Награда
        </button>
        <button type="submit" className="gsh-btn gsh-btn-sm" data-main="" disabled={!dirty || !!bad || save.isPending} aria-busy={save.isPending} style={{ flex: 1 }}>
          Сохранить
        </button>
      </span>
    </form>
  )
}
