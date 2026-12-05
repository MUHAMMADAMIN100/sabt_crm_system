/**
 * «Мой город» v3.1 (05.12.2026): листы поверх карты (GameSheet: справа на компьютере, снизу на телефоне).
 * - TodaySheet — «Сегодня»: задачи дня (единственное место) и сундук;
 * - ShopSheet — «Магазин»: переключатель «Награды / Здания» сверху (награды — главное, открываются сразу):
 *   неденежные награды (RewardsCatalog, подтверждает основатель) и здания для своего города за монеты
 *   (CoinShop). Обмена монет на деньги нет;
 * - GoalsSheet — личное развитие: новая цель → одобрение основателя, ежедневная отметка;
 * - ResultSheet — «Сообщить о результате» по зданию бизнес-стройки (ProjectBuildPop).
 * Листы рисуются вне .gm-root (портал), поэтому содержимое обёрнуто в .gm-root.gmg-sheet.
 */
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { MyGameView, MyProjectTown } from '@/types/game'
import GameSheet from '../../rewards/GameSheet'
import { RewardsCatalog } from '../../rewards/RewardsShop'
import { Coin, TIP_COINS, coinsWord } from '../../rewards/rewardUi'
import CoinShop from '../../coins/CoinShop'
import GoalsPanel from '../../goals/GoalsPanel'
import '../../rewards/rewards.css'
import ProjectBuildPop from '../../ProjectBuildPop'
import { TodayQuests } from './meV3'
import './me.css'

export function TodaySheet({ open, onClose, data, onOpenChest, chestPending }: {
  open: boolean; onClose: () => void; data: MyGameView; onOpenChest: () => void; chestPending: boolean
}) {
  return (
    <GameSheet open={open} onClose={onClose} title="Сегодня">
      <div className="gm-root gmg-sheet">
        <TodayQuests data={data} onOpenChest={onOpenChest} chestPending={chestPending} />
      </div>
    </GameSheet>
  )
}

type ShopTab = 'rewards' | 'city'

export function ShopSheet({ open, onClose, balance, canClaim = true }: {
  open: boolean; onClose: () => void; balance: number; canClaim?: boolean
}) {
  const [tab, setTab] = useState<ShopTab>('rewards')
  const TABS: [ShopTab, string, string][] = [
    ['rewards', 'Награды', 'Выходной, обед с командой, курс… Подтверждает основатель.'],
    ['city', 'Здания', 'Здания и украшения для своего города.'],
  ]
  return (
    <GameSheet open={open} onClose={onClose} title="Магазин" width={460}
      head={(
        <span {...TIP_COINS} className="grw-price" style={{ padding: '0 10px', height: 32, borderRadius: 999, background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>
          <Coin size={16} />{balance}<span className="sr-only"> {coinsWord(balance)}</span>
        </span>
      )}>
      {open && (
        <div className="gm-root gmg-sheet">
          <div className="gsh-seg" role="group" aria-label="Раздел магазина">
            {TABS.map(([id, label, tip]) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
                data-tip-t={label} data-tip={tip} style={{ flex: 1, justifyContent: 'center' }}>{label}</button>
            ))}
          </div>
          {tab === 'city'
            ? <CoinShop title="Для города" compact showBalance={false} />
            : (
              <section className="gmg-sec" aria-label="Награды">
                <RewardsCatalog canClaim={canClaim} enabled={open} />
              </section>
            )}
        </div>
      )}
    </GameSheet>
  )
}

export function GoalsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <GameSheet open={open} onClose={onClose} title="Личное развитие">
      {open && (
        <div className="gm-root gmg-sheet">
          <GoalsPanel className="gm-goals" />
        </div>
      )}
    </GameSheet>
  )
}

type Build = MyProjectTown['buildings'][number]

export function ResultSheet({ open, onClose, data }: { open: boolean; onClose: () => void; data: MyGameView }) {
  const [picked, setPicked] = useState<{ town: MyProjectTown; b: Build } | null>(null)
  const close = () => { setPicked(null); onClose() }
  const towns = data.projects.filter(t => t.buildings.length > 0)
  return (
    <GameSheet open={open} onClose={close} title="Сообщить о результате">
      <div className="gm-root gmg-sheet">
        {picked ? (
          <>
            <button type="button" className="gmg-row" style={{ minHeight: 44 }} onClick={() => setPicked(null)}>
              <ChevronLeft aria-hidden="true" size={18} />
              <span className="gm-clamp1" style={{ flex: 1, minWidth: 0 }}>{picked.town.name}</span>
            </button>
            <ProjectBuildPop town={picked.town} b={picked.b} mine={data.requests?.mine ?? []} />
          </>
        ) : towns.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--gm-muted)' }}>Бизнес-строек пока нет</p>
        ) : towns.map(t => (
          <section key={t.townId} className="gmg-sec" aria-label={t.name}>
            <h3 className="gmg-sec-h" style={{ color: t.color || undefined }}>{t.name}</h3>
            {t.buildings.map(b => (
              <button key={b.id} type="button" className="gmg-row" onClick={() => setPicked({ town: t, b })}>
                <span className="gm-clamp1" style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>{b.name}</span>
                <ChevronRight aria-hidden="true" size={18} style={{ color: 'var(--gm-muted)' }} />
              </button>
            ))}
          </section>
        ))}
      </div>
    </GameSheet>
  )
}
