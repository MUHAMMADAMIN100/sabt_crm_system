// «Игра» v3 (05.12.2026, п.11, п.14): магазин наград для сотрудника — без денег.
// RewardGoalCard — ближайшая цель в «Моём городе» («ещё 40 монет», полоса) и кнопка «Все награды».
// RewardsShopSheet — лист каталога: карточки в 2 колонки, «Хочу» (неактивна, если монет не хватает,
// почему — в подсказке), «Копить на это», мои заявки: «Ждёт подтверждения» → «Получено 🎉».
// RewardRibbon — лента «Награда ваша: …» на 4 с, когда основатель подтвердил награду.
// Монеты замораживаются в заявке; отказ или отмена возвращают их (считает сервер, зона b2).
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { gameApiV3, gameKeys, gameKeysV3 } from '@/services/game.api'
import { Salute } from '@/lib/game/gameMotion'
import type { CoinsView, RewardClaim, RewardsView } from '@/types/game'
import { Hint, errorText } from '../gameUi'
import GameSheet from './GameSheet'
import { Coin, RewardIco, TIP_COINS, TIP_REWARDS, coinsWord, dateShort, tp } from './rewardUi'
import './rewards.css'

const SEEN_KEY = 'game:rewards:seen'

function useRefreshRewards() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: gameKeysV3.rewards })
    qc.invalidateQueries({ queryKey: gameKeys.me })
  }
}

/** Данные магазина обновляются раз в минуту. Основатель видит ещё и заявки на решение. */
export function useRewards(enabled = true) {
  return useQuery({ queryKey: gameKeysV3.rewards, queryFn: gameApiV3.rewards, staleTime: 60_000, enabled })
}

// ─── ближайшая цель ─────────────────────────────────────────────────────────

export function RewardGoalCard({ coins, onOpen, compact = false }: { coins: CoinsView | undefined; onOpen: () => void; compact?: boolean }) {
  const g = coins?.goal ?? null
  const ready = !!g && g.left <= 0
  return (
    <section aria-label="Награды" style={{
      boxSizing: 'border-box', borderRadius: compact ? 18 : 14, border: `1.5px solid ${ready ? 'var(--gm-gold, #FBBF24)' : 'var(--gm-line, rgb(var(--surf-700)))'}`,
      background: 'var(--gm-card, rgb(var(--surf-800)))', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h2 {...TIP_REWARDS} style={{ margin: 0, flex: 1, fontSize: compact ? 16 : 15, lineHeight: '20px', fontWeight: 700, cursor: 'help' }}>
          Награды
        </h2>
        {compact && <Hint k="rewards" size={16} />}
        <button type="button" onClick={onOpen} className="gsh-btn gsh-btn-sm" aria-label="Все награды: открыть магазин">Все награды</button>
      </div>
      {g ? (
        <button type="button" onClick={onOpen} aria-label={ready ? `Цель «${g.name}»: монет хватает — можно взять` : `Цель «${g.name}»: ещё ${g.left} ${coinsWord(g.left)}`}
          style={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, borderRadius: 12 }}>
          <RewardIco icon={g.icon} size={44} />
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <b className="gm-clamp1" style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>{g.name}</b>
              <span style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 700, color: ready ? 'var(--gm-ok, #4ADE80)' : 'var(--gm-gold-text, #FCD34D)' }}>
                {ready ? 'можно взять' : <>ещё {g.left}<Coin size={14} /></>}
              </span>
            </span>
            <span aria-hidden="true" style={{ position: 'relative', height: 8, borderRadius: 4, background: 'var(--gm-track, rgba(255,255,255,.1))', overflow: 'hidden' }}>
              <i style={{
                position: 'absolute', inset: 0, borderRadius: 4, background: 'linear-gradient(90deg, #F59E0B, #FDE68A)', transformOrigin: '0 50%',
                transform: `scaleX(${Math.max(0, Math.min(100, g.pct)) / 100})`, transition: 'transform .4s ease-out',
              }} />
            </span>
          </span>
        </button>
      ) : (
        <span style={{ fontSize: 13, color: 'var(--gm-muted, rgb(var(--surf-300)))' }}>Каталог пока пуст</span>
      )}
    </section>
  )
}

// ─── лист магазина ──────────────────────────────────────────────────────────

const CLAIM_STATUS: Record<RewardClaim['status'], { text: string; color: string }> = {
  pending: { text: 'Ждёт подтверждения', color: 'var(--g-gold-text)' },
  approved: { text: 'Получено 🎉', color: 'var(--g-ok)' },
  rejected: { text: 'Отказ', color: 'var(--g-late)' },
  cancelled: { text: 'Отменено', color: 'rgb(var(--surf-300))' },
}

export function RewardsShopSheet({ open, onClose, canClaim = true }: { open: boolean; onClose: () => void; canClaim?: boolean }) {
  const q = useRewards(open)
  const refresh = useRefreshRewards()
  const [asking, setAsking] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const claim = useMutation({
    mutationFn: (v: { rewardId: string; note: string }) => gameApiV3.claimReward({ rewardId: v.rewardId, note: v.note.trim() || undefined }),
    onSuccess: r => { toast.success(`«${r.rewardName}» — ждёт подтверждения`); setAsking(null); setNote(''); refresh() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось отправить заявку')),
  })
  const cancel = useMutation({
    mutationFn: (id: string) => gameApiV3.cancelClaim(id),
    onSuccess: () => { toast.success('Заявка отменена, монеты вернулись'); refresh() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось отменить')),
  })
  const goal = useMutation({
    mutationFn: (rewardId: string | null) => gameApiV3.setRewardGoal({ rewardId }),
    onSuccess: () => { toast.success('Цель выбрана'); refresh() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось выбрать цель')),
  })
  const v = q.data
  const balance = v?.coins.balance ?? 0
  const goalId = v?.coins.goal?.chosen ? v.coins.goal.rewardId : null

  return (
    <GameSheet open={open} onClose={onClose} title="Награды" width={460}
      head={v && (
        <span {...TIP_COINS} className="grw-price" style={{ padding: '0 10px', height: 32, borderRadius: 999, background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>
          <Coin size={16} />{balance}<span className="sr-only"> {coinsWord(balance)}</span>
        </span>
      )}>
      {q.isPending && <p className="gsh-muted" style={{ margin: 0 }}>Загружаем…</p>}
      {q.isError && <p style={{ margin: 0, color: 'var(--g-late)' }}>{errorText(q.error, 'Не удалось загрузить награды')}</p>}
      {v && (
        <>
          <ul className="grw-grid" aria-label="Каталог наград">
            {v.catalog.filter(r => r.active).map(r => {
              const isGoal = goalId === r.id
              const lack = Math.max(0, r.price - balance)
              const why = r.why ?? (lack > 0 ? `Не хватает ${lack} ${coinsWord(lack)}` : null)
              return (
                <li key={r.id}>
                  <div className="grw-card" data-can={r.canClaim ? '' : undefined} {...(r.note ? tp(r.name, r.note) : {})}>
                    <RewardIco icon={r.icon} size={48} />
                    <span className="grw-name">{r.name}</span>
                    <span className="grw-price" style={{ color: 'var(--g-gold-text)' }}><Coin size={14} />{r.price}<span className="sr-only"> {coinsWord(r.price)}</span></span>
                    {canClaim && (asking === r.id ? (
                      <form style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}
                        onSubmit={e => { e.preventDefault(); claim.mutate({ rewardId: r.id, note }) }}>
                        <input className="gsh-input" value={note} onChange={e => setNote(e.target.value)} maxLength={200} autoFocus
                          placeholder="Пожелание" aria-label={`Пожелание к награде «${r.name}»`} />
                        <span style={{ display: 'flex', gap: 6 }}>
                          <button type="submit" className="gsh-btn gsh-btn-sm" data-main="" disabled={claim.isPending} aria-busy={claim.isPending} style={{ flex: 1 }}>Отправить</button>
                          <button type="button" className="gsh-btn gsh-btn-sm" onClick={() => setAsking(null)}>Отмена</button>
                        </span>
                      </form>
                    ) : (
                      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto' }}>
                        <span {...(why ? tp('Пока нельзя', why) : {})}>
                          <button type="button" className="gsh-btn gsh-btn-sm" data-main={r.canClaim ? '' : undefined} disabled={!r.canClaim}
                            aria-label={r.canClaim ? `Хочу: ${r.name}` : `Хочу: ${r.name} — ${why ?? 'пока нельзя'}`}
                            onClick={() => { setAsking(r.id); setNote('') }}>Хочу</button>
                        </span>
                        {!r.canClaim && !isGoal && (
                          <button type="button" className="gsh-btn gsh-btn-sm" onClick={() => goal.mutate(r.id)} disabled={goal.isPending}
                            {...tp('Цель', 'Награда встанет целью в «Моём городе»: видно, сколько монет осталось.')}>Копить</button>
                        )}
                        {isGoal && <span className="grw-status" style={{ alignSelf: 'center', color: 'var(--g-gold-text)' }}>цель</span>}
                      </span>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
          {v.catalog.length === 0 && <p className="gsh-muted" style={{ margin: 0 }}>Каталог пока пуст</p>}
          {v.claims.length > 0 && (
            <section className="gsh-sec" aria-labelledby="grw-mine-h">
              <h3 id="grw-mine-h" className="gsh-h">Мои заявки</h3>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {v.claims.map(c => {
                  const st = CLAIM_STATUS[c.status] ?? CLAIM_STATUS.pending
                  const sub = c.status === 'approved' && c.when ? `вручат: ${c.when}` : c.status === 'rejected' && c.reason ? c.reason : dateShort(c.createdAt)
                  return (
                    <li key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
                      <RewardIco icon={c.icon} size={32} />
                      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                        <b style={{ fontSize: 13, lineHeight: '17px' }}>{c.rewardName}</b>
                        <span className="gsh-muted" style={{ fontSize: 12, lineHeight: '16px' }}>{sub}</span>
                      </span>
                      <span className="grw-status" style={{ color: st.color }}>{st.text}</span>
                      {c.status === 'pending' && (
                        <button type="button" className="gsh-btn gsh-btn-sm" onClick={() => cancel.mutate(c.id)} disabled={cancel.isPending}
                          aria-label={`Отменить заявку «${c.rewardName}»`}>Отменить</button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </GameSheet>
  )
}

// ─── радость: лента «Награда ваша» ──────────────────────────────────────────

const readSeen = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); return Array.isArray(v) ? v.map(String) : [] } catch { return [] }
}
const writeSeen = (ids: string[]) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(ids.slice(-60))) } catch { /* приватный режим */ } }

/** Свежие (за 7 дней) подтверждённые награды, которых этот зритель ещё не видел. */
export function freshApproved(claims: RewardClaim[], seen: string[], now = Date.now()): RewardClaim[] {
  const s = new Set(seen)
  return claims.filter(c => c.status === 'approved' && !s.has(c.id) && now - new Date(c.decidedAt ?? c.createdAt).getTime() < 7 * 864e5)
}

/** Лента сверху на 4 с и салют — по одной на подтверждённую награду (запоминается в браузере). */
export function RewardRibbon({ view }: { view: RewardsView | undefined }) {
  const [shown, setShown] = useState<RewardClaim | null>(null)
  const fresh = useMemo(() => (view ? freshApproved(view.claims, readSeen()) : []), [view])
  useEffect(() => {
    if (!fresh.length) return
    const c = fresh[0]
    writeSeen([...readSeen(), ...fresh.map(x => x.id)])
    setShown(c)
    const t = setTimeout(() => setShown(null), 4000)
    return () => clearTimeout(t)
  }, [fresh])
  if (!shown) return null
  return (
    <div className="grw-ribbon" role="status">
      <RewardIco icon={shown.icon} size={36} />
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <b style={{ fontSize: 14, lineHeight: '18px' }}>Награда ваша: {shown.rewardName}</b>
        {shown.when && <span style={{ fontSize: 12, color: '#C9D1DB' }}>{shown.when}</span>}
      </span>
      <Salute x={30} y={20} />
    </div>
  )
}
