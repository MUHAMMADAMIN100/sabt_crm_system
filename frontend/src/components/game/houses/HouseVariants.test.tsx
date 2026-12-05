import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import HouseVariant, { HOUSE_STYLES, houseStageForLevel, houseStageFrom, houseStyleFor, houseVariantArt } from './HouseVariants'

// «Игра» (05.12.2026): разные дома — 9 стилей × 5 стадий, стиль по id детерминирован.
const IDS = HOUSE_STYLES.map((s) => s.id)
const uuid = (i: number) => `${(i * 2654435761 >>> 0).toString(16).padStart(8, '0')}-4a1b-9c2d-${String(i).padStart(12, '0')}`

describe('HOUSE_STYLES', () => {
  it('не меньше 8 стилей, id уникальны, названия по-русски', () => {
    expect(HOUSE_STYLES.length).toBeGreaterThanOrEqual(8)
    expect(new Set(IDS).size).toBe(IDS.length)
    HOUSE_STYLES.forEach((s) => expect(s.name).toMatch(/[а-яё]/i))
  })
})

describe('houseStyleFor', () => {
  it('детерминирован: тот же id (и роль) — тот же стиль', () => {
    for (let i = 0; i < 50; i++) {
      const id = uuid(i)
      expect(houseStyleFor(id)).toBe(houseStyleFor(id))
      expect(houseStyleFor(id, 'smm_specialist')).toBe(houseStyleFor(id, 'smm_specialist'))
      expect(IDS).toContain(houseStyleFor(id))
    }
    expect(IDS).toContain(houseStyleFor(''))
  })

  it('разные id дают разные стили', () => {
    const a = new Set(Array.from({ length: 60 }, (_, i) => houseStyleFor(uuid(i))))
    const b = new Set(Array.from({ length: 60 }, (_, i) => houseStyleFor('user-' + i)))
    expect(a.size).toBeGreaterThanOrEqual(6)
    expect(b.size).toBeGreaterThanOrEqual(6)
  })

  it('роль подталкивает к своему стилю, но не делает всех одинаковыми', () => {
    const smm = Array.from({ length: 90 }, (_, i) => houseStyleFor(uuid(i), 'smm_specialist'))
    expect(smm.filter((s) => s === 'studio').length).toBeGreaterThan(0)
    expect(new Set(smm).size).toBeGreaterThanOrEqual(6)
  })
})

describe('HouseVariant', () => {
  it('все стили рендерятся во всех стадиях без ошибок и без NaN', () => {
    for (const style of IDS) {
      for (let stage = 1; stage <= 5; stage++) {
        for (const extra of [{ lit: true, smoke: true }, { sleeping: true, night: false }]) {
          const { container, unmount } = render(<HouseVariant style={style} stage={stage} color="#F472B6" {...extra} />)
          const svg = container.querySelector('svg')
          expect(svg).not.toBeNull()
          expect(container.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
          unmount()
        }
      }
    }
  })

  it('стадии: стены отличаются от фундамента, у готового дома есть труба для дыма', () => {
    for (const style of IDS) {
      const s1 = houseVariantArt({ style, stage: 1 }), s2 = houseVariantArt({ style, stage: 2 }), s4 = houseVariantArt({ style, stage: 4 })
      expect(s2.sh.map((h) => h.d).join()).not.toBe(s1.sh.map((h) => h.d).join())
      expect(s4.sh.length).toBeGreaterThan(s2.sh.length)
      expect(s4.smoke).not.toBeNull()
    }
  })

  it('дым — три клуба со стадии 3, на стенах дыма нет', () => {
    const { container, rerender } = render(<HouseVariant style="cottage" stage={4} smoke />)
    expect(container.querySelectorAll('.hv-smoke').length).toBe(3)
    rerender(<HouseVariant style="cottage" stage={2} smoke />)
    expect(container.querySelectorAll('.hv-smoke').length).toBe(0)
  })

  it('sleeping: окна тёмные даже при lit, над домом «z z z»', () => {
    const lit = render(<HouseVariant style="cube" stage={4} lit />)
    expect(lit.container.querySelectorAll('[fill="#FCD34D"]').length).toBeGreaterThan(0)
    const sleep = render(<HouseVariant style="cube" stage={4} lit sleeping />)
    expect(sleep.container.querySelectorAll('[fill="#FCD34D"], [stroke="#FCD34D"]').length).toBe(0)
    const z = sleep.container.querySelectorAll('text.hv-zzz')
    expect(z.length).toBe(3)
    z.forEach((t) => expect(t.textContent).toBe('z'))
  })

  it('стадия 5 — флаг, гирлянда и свечение; у стадии 4 их нет', () => {
    const s5 = render(<HouseVariant style="yurt" stage={5} />)
    expect(s5.container.querySelector('.hv-flag')).not.toBeNull()
    expect(s5.container.querySelectorAll('.hv-bulb').length).toBeGreaterThan(0)
    expect(s5.container.querySelector('.hv-glow')).not.toBeNull()
    const s4 = render(<HouseVariant style="yurt" stage={4} />)
    expect(s4.container.querySelector('.hv-flag, .hv-bulb, .hv-glow')).toBeNull()
  })

  it('id градиентов у двух домов на странице разные', () => {
    const { container } = render(<><HouseVariant style="loft" stage={5} /><HouseVariant style="loft" stage={5} /></>)
    const ids = Array.from(container.querySelectorAll('linearGradient, radialGradient')).map((g) => g.id)
    expect(ids.length).toBe(4)
    expect(new Set(ids).size).toBe(4)
  })

  it('label — role="img", без него рисунок скрыт от диктора; кривые пропсы не ломают', () => {
    const a = render(<HouseVariant style="tower" label="Дом Мадины" />)
    expect(a.container.querySelector('svg')?.getAttribute('role')).toBe('img')
    const b = render(<HouseVariant style={'nope' as any} stage={99} color="red" size={-1} />)
    expect(b.container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(b.container.innerHTML).not.toMatch(/NaN/)
  })

  it('houseStageFrom переводит стадии ProjectHouse', () => {
    expect(houseStageFrom('pit')).toBe(1)
    expect(houseStageFrom('foundation')).toBe(1)
    expect(houseStageFrom('walls')).toBe(2)
    expect(houseStageFrom('roof')).toBe(3)
    expect(houseStageFrom('done')).toBe(4)
    expect(houseStageFrom('done', true)).toBe(5)
  })

  it('houseStageForLevel: стадия дома от уровня — одна для «Моего города» и главного', () => {
    expect(houseStageForLevel(1)).toBe(1)
    expect(houseStageForLevel(2)).toBe(2)
    expect(houseStageForLevel(3)).toBe(3)
    expect(houseStageForLevel(4)).toBe(3)
    expect(houseStageForLevel(5)).toBe(4)
    expect(houseStageForLevel(9)).toBe(4)
    expect(houseStageForLevel(10)).toBe(5)
    expect(houseStageForLevel(Number.NaN)).toBe(1)
  })
})
