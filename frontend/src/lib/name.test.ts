import { describe, expect, it } from 'vitest'
import { firstLastName, shortenName } from './name'

// Решение владельца 18.12.2026: у менеджеров в «Финансах» — только имя и
// фамилия, без отчества.
describe('firstLastName — имя и фамилия без отчества', () => {
  it('«Имя Фамилия Отчество» и «Фамилия Имя Отчество» — отчество уходит, порядок тот же', () => {
    expect(firstLastName('Рохила Шоева Сирожиддиновна')).toBe('Рохила Шоева')
    expect(firstLastName('Шоев Сироджиддин Хабибуллоевич')).toBe('Шоев Сироджиддин')
    expect(firstLastName('Иванов Иван Иванович')).toBe('Иванов Иван')
    expect(firstLastName('Петрова Анна Ильинична')).toBe('Петрова Анна')
    expect(firstLastName('Сидорова Мария Кузьминична')).toBe('Сидорова Мария')
  })

  it('два слова и одно — как есть', () => {
    expect(firstLastName('Сабрина Облокулова')).toBe('Сабрина Облокулова')
    expect(firstLastName('Самад')).toBe('Самад')
    // Два слова не трогаем, даже если второе похоже на отчество: это может быть фамилия.
    expect(firstLastName('Иван Богданович')).toBe('Иван Богданович')
  })

  it('пусто, null и лишние пробелы', () => {
    expect(firstLastName('')).toBe('')
    expect(firstLastName('   ')).toBe('')
    expect(firstLastName(null)).toBe('')
    expect(firstLastName(undefined)).toBe('')
    expect(firstLastName('  Рохила   Шоева  Сирожиддиновна ')).toBe('Рохила Шоева')
  })

  it('отчество в середине — убирается, фамилия остаётся', () => {
    expect(firstLastName('Иван Иванович Иванов')).toBe('Иван Иванов')
  })

  it('«угли/оглы/кызы/кизи» — убирается вместе с именем отца', () => {
    expect(firstLastName('Рашидов Анвар Акмал угли')).toBe('Рашидов Анвар')
    expect(firstLastName('Анвар Акмал угли Рашидов')).toBe('Анвар Рашидов')
    expect(firstLastName('Алиева Лейла Рашид кызы')).toBe('Алиева Лейла')
    expect(firstLastName('Шоев Сироджиддин Хабибуллоевич угли')).toBe('Шоев Сироджиддин')
  })

  it('латиница и буква ё', () => {
    expect(firstLastName('Rokhila Shoeva Sirojiddinovna')).toBe('Rokhila Shoeva')
    expect(firstLastName('Anvar Rashidov Akmal ogli')).toBe('Anvar Rashidov')
    expect(firstLastName('Сёмин Пётр Фёдорович')).toBe('Сёмин Пётр')
  })

  it('четыре слова без отчества — первые два', () => {
    expect(firstLastName('Мухаммад Амин Бобоев Старший')).toBe('Мухаммад Амин')
  })

  it('первое слово отчеством не считается', () => {
    expect(firstLastName('Петрович Иван Сергеевич')).toBe('Петрович Иван')
  })
})

describe('shortenName — прежнее поведение не изменилось', () => {
  it('фамилия и инициалы', () => {
    expect(shortenName('Иванов Иван Иванович')).toBe('Иванов И. И.')
    expect(shortenName('Самад')).toBe('Самад')
    expect(shortenName(null)).toBe('')
  })
})
