import { describe, expect, it } from 'vitest'
import type { MyProjectTown, RewardClaim } from '@/types/game'
import { freshApproved } from './RewardsShop'
import { MONEY_RE } from './RewardsAdmin'
import { townPlanPct } from '../design/me/ProjectBuilds'

// «Игра» v3 (05.12.2026): награды без денег — лента «Награда ваша» один раз, проверка сумм
// в каталоге, «план N%» бизнеса в «Моих бизнесах».
const claim = (over: Partial<RewardClaim>): RewardClaim => ({
  id: 'c1', rewardId: 'lunch', rewardName: 'Обед с командой', icon: 'lunch', price: 60, userId: 'u1', userName: 'Азам',
  note: '', status: 'approved', createdAt: '2026-12-01T09:00:00Z', decidedAt: '2026-12-04T09:00:00Z', decidedByName: 'Основатель',
  reason: null, when: 'пт, 15 дек', ...over,
})

describe('награды v3', () => {
  it('лента — только свежие подтверждённые и ещё не показанные', () => {
    const now = new Date('2026-12-05T09:00:00Z').getTime()
    const list = [
      claim({ id: 'a' }),
      claim({ id: 'b', status: 'pending', decidedAt: null }),
      claim({ id: 'c', decidedAt: '2026-11-20T09:00:00Z' }),
      claim({ id: 'd' }),
    ]
    expect(freshApproved(list, ['d'], now).map(c => c.id)).toEqual(['a'])
  })

  it('в названии награды нельзя суммы денег, обычные слова можно', () => {
    expect(MONEY_RE.test('Бонус 500 с.')).toBe(true)
    expect(MONEY_RE.test('100 сомони на обед')).toBe(true)
    expect(MONEY_RE.test('Курс за $20')).toBe(true)
    expect(MONEY_RE.test('Обед с командой')).toBe(false)
    expect(MONEY_RE.test('Уйти на 2 часа раньше')).toBe(false)
  })

  it('«план N%» — среднее по этапам с планом, не больше 100 на этап', () => {
    const t = {
      townId: 'namo', name: 'Namo', color: '#A78BFA', stage: 'mvp', isMayor: false, mayorName: null,
      buildings: [
        { id: 'a', type: 'office', name: 'Платящие клиенты', unit: 'клиентов', fact: 6, plan: 3, mode: 'count', source: 'manual' },
        { id: 'b', type: 'archive', name: 'База лиц', unit: 'анкет', fact: 20, plan: 100, mode: 'count', source: 'manual' },
        { id: 'c', type: 'studio', name: 'Без плана', unit: '', fact: 1, plan: 0, mode: 'level', source: 'manual' },
      ],
    } as MyProjectTown
    expect(townPlanPct(t)).toBe(60)
    expect(townPlanPct({ ...t, buildings: [] })).toBeNull()
  })
})
