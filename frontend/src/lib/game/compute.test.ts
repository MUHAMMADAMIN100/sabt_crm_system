import { describe, it, expect } from 'vitest'
import type { Job, NpcLook, TownBuilding, BuildingKind } from '@/types/game'
import { compute, dayWord, fmtHours, type GameTeamMember, type TownWithJobs } from './compute'

// «Игра» (04.12.2026): сценарии из макета — данные seed() из biz-tools/world-methods.js,
// переложенные в типы types/game.ts. «Сегодня» в макете — 4 декабря 2026, 11:00 по Душанбе.
const NOW = new Date('2026-12-04T06:00:00Z')

const L = (skin: string, hair: string, hairStyle: NpcLook['hairStyle'], shirt: string, acc: NpcLook['acc'], tie = false): NpcLook =>
  ({ skin, hair, hairStyle, shirt, acc, tie })
const FEM: Record<string, true> = { mad: true, nig: true, fir: true, zar: true, sit: true }
const member = (id: string, name: string, roleLabel: string, look: NpcLook): GameTeamMember =>
  ({ id, name, role: 'employee', roleLabel, gender: FEM[id] ? 'f' : 'm', look, presence: 'working', statusText: null })

const team: GameTeamMember[] = [
  member('dal', 'Далер', 'Видеограф', L('#E0AC83', '#2F3A4A', 'cap', '#2DD4BF', 'camera')),
  member('mad', 'Мадина', 'СММ-специалист', L('#F1C9A5', '#4A2F23', 'long', '#FB7185', 'phone')),
  member('rus', 'Рустам', 'Монтажёр-дизайнер', L('#C98E66', '#1B1B1F', 'curly', '#A78BFA', 'headphones')),
  member('nig', 'Нигина', 'МП по продажам', L('#F5D3B8', '#2B1E16', 'bun', '#60A5FA', 'none', true)),
  member('shz', 'Шахзод', 'Видеограф', L('#E0AC83', '#1B1B1F', 'short', '#FBBF24', 'camera')),
  member('fir', 'Фируза', 'Менеджер по клиентам', L('#F1C9A5', '#6B4A2E', 'long', '#4ADE80', 'clipboard')),
  member('tim', 'Тимур', 'Разработчик', L('#C98E66', '#1B1B1F', 'short', '#94A3B8', 'none')),
  member('zar', 'Зарина', 'Дизайнер', L('#F5D3B8', '#4A2F23', 'bun', '#A78BFA', 'headphones')),
  member('sit', 'Ситора', 'Кастинг-менеджер', L('#F1C9A5', '#1B1B1F', 'long', '#FB7185', 'clipboard')),
]

const SRC: Record<string, TownBuilding['source']> = {
  tasks: { type: 'tasks_done' }, sales: { type: 'new_leads' }, manual: { type: 'manual' }, finance: { type: 'paid_clients' },
}
const B = (id: string, type: BuildingKind, color: string, name: string, unit: string, fact: number, plan: number, level: number,
  x: number, y: number, src = 'tasks'): TownBuilding => ({ id, type, color, name, unit, fact, plan, level, x, y, source: SRC[src] })
const J = (id: string, npc: string, b: string, title: string, amount: number | string, unit: 'h' | 'd', units: number, late = false): Job =>
  ({ id, npc, b, title, amount: amount as number, unit, units, late, deadline: null })
const town = (id: string, name: string, kind: TownWithJobs['kind'], color: string, districts: [string, number, number][],
  buildings: TownBuilding[], roads: [string, string][], jobs: Job[]): TownWithJobs =>
  ({ id, brand: name.split(' ')[0], name, kind, stage: 'Бизнес', sub: '', color, goal: '', hall: { x: 110, y: 450 }, districts, buildings, roads, jobs, crm: { projectIds: [], directions: [] }, attentionTarget: 0, team: [], mayorId: null })

const towns: TownWithJobs[] = [
  town('smm', 'WeBrand · СММ', 'agency', '#2DD4BF', [['Квартал продаж', 90, 28], ['Производство', 600, 24], ['Клиенты и оплаты', 520, 410]], [
    B('a', 'post', '#60A5FA', 'Заявки', 'заявок', 34, 40, 3, 90, 70, 'sales'),
    B('b', 'office', '#60A5FA', 'Договоры', 'договоров', 6, 8, 2, 330, 110, 'manual'),
    B('c', 'library', '#A78BFA', 'Контент-план', 'планов', 11, 11, 2, 570, 70),
    B('d', 'studio', '#2DD4BF', 'Съёмка', 'рилсов', 28, 36, 3, 810, 110),
    B('e', 'workshop', '#2DD4BF', 'Монтаж', 'рилсов', 22, 36, 2, 1050, 70),
    B('f', 'tower', '#2DD4BF', 'Публикация', 'рилсов', 19, 36, 2, 1060, 360),
    B('g', 'archive', '#FB7185', 'Отчёт клиенту', 'отчётов', 4, 11, 1, 820, 450),
    B('h', 'crossroad', '#FBBF24', 'Продлили договор?', 'клиентов', 8, 11, 1, 580, 490, 'manual'),
    B('i', 'bank', '#4ADE80', 'Оплата', 'клиентов', 9, 11, 2, 330, 460, 'finance'),
  ], [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f'], ['f', 'g'], ['g', 'h'], ['h', 'i']], [
    J('t1', 'dal', 'd', 'Съёмка рилсов: автосалон', 6, 'h', 4, true),
    J('t2', 'mad', 'f', 'Выложить рилсы: стоматология', 2, 'h', 4),
    J('t3', 'mad', 'g', 'Отчёты клиентам за ноябрь', 1, 'd', 7, true),
    J('t4', 'rus', 'e', 'Монтаж 14 рилсов: кофейня и автосалон', 3, 'd', 14),
    J('t5', 'nig', 'a', 'Ответить на заявки из Instagram', 4, 'h', 6),
    J('t6', 'nig', 'b', 'Договор: автосалон', 4, 'h', 1),
    J('t7', 'fir', 'i', 'Напомнить об оплате: автосалон', 2, 'h', 2),
    J('t8', 'fir', 'h', 'Созвон о продлении: магазин мебели', 3, 'h', 1),
  ]),
  town('dev', 'WeBrand · Разработка', 'agency', '#A78BFA', [['Продажи', 110, 40], ['Мастерские', 640, 40], ['Сдача и оплата', 600, 410]], [
    B('a', 'post', '#60A5FA', 'Заявки', 'заявок', 9, 12, 2, 110, 90, 'sales'),
    B('b', 'office', '#60A5FA', 'ТЗ и смета', 'смет', 4, 5, 1, 360, 70),
    B('c', 'workshop', '#A78BFA', 'Дизайн', 'макетов', 3, 4, 2, 610, 110),
    B('d', 'lab', '#A78BFA', 'Разработка', 'проектов', 2, 4, 1, 860, 70, 'manual'),
    B('e', 'archive', '#FB7185', 'Сдача', 'проектов', 1, 3, 1, 860, 430),
    B('f', 'bank', '#4ADE80', 'Оплата', 'оплат', 2, 3, 2, 590, 460, 'finance'),
  ], [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f']], [
    J('d2', 'tim', 'b', 'Смета: сайт фитнес-клуба', 3, 'h', 1, true),
    J('d3', 'zar', 'c', 'Макет главной: автошкола', 2, 'd', 1),
    J('d4', 'rus', 'c', 'Экраны приложения: доставка', 1, 'd', 1),
    J('d5', 'tim', 'd', 'Корзина и оплата: магазин мебели', 4, 'd', 1, true),
    J('d6', 'zar', 'e', 'Правки клиента по сайту клиники', 4, 'h', 1, true),
    J('d7', 'fir', 'f', 'Вторая часть оплаты: клиника', 1, 'h', 1),
  ]),
  town('cast', 'Namo', 'marketplace', '#FB7185', [['Бренды', 110, 40], ['Лица и пробы', 640, 40], ['Съёмка и оплата', 600, 410]], [
    B('a', 'post', '#60A5FA', 'Заявки брендов', 'заявок', 5, 6, 2, 110, 90, 'manual'),
    B('b', 'library', '#A78BFA', 'Подбор лиц', 'подборок', 4, 5, 2, 360, 110),
    B('c', 'studio', '#2DD4BF', 'Пробы', 'проб', 2, 4, 1, 610, 70),
    B('d', 'crossroad', '#FBBF24', 'Утверждение', 'кастингов', 2, 4, 1, 860, 110, 'manual'),
    B('e', 'studio', '#2DD4BF', 'Съёмка', 'съёмок', 1, 3, 1, 860, 440),
    B('f', 'bank', '#4ADE80', 'Оплата', 'оплат', 3, 5, 2, 590, 460, 'finance'),
  ], [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f']], [
    J('c1', 'sit', 'b', 'Подборка лиц для рекламы чая', 5, 'h', 1),
    J('c2', 'fir', 'c', 'Пробы: ролик автосалона', 1, 'd', 1, true),
    J('c3', 'dal', 'e', 'Съёмка каталога одежды', 1, 'd', 2),
    J('c4', 'sit', 'a', 'Ответить бренду: кофейня', 1, 'h', 1),
  ]),
  town('sabt', 'Sabt', 'startup', '#38BDF8', [['Продукт', 110, 40], ['Пилоты и продажи', 640, 40], ['Маркетинг и клиенты', 600, 410]], [
    B('a', 'library', '#38BDF8', 'Интервью с клиентами', 'интервью', 18, 30, 2, 110, 90, 'manual'),
    B('b', 'lab', '#38BDF8', 'MVP: функции', 'функций', 6, 10, 2, 360, 70),
    B('c', 'studio', '#2DD4BF', 'Пилоты (салоны, барберы)', 'пилотов', 2, 5, 1, 610, 110),
    B('d', 'office', '#60A5FA', 'Продажи', 'клиентов', 0, 10, 1, 860, 70, 'sales'),
    B('e', 'tower', '#A78BFA', 'Маркетинг', 'лидов', 12, 50, 1, 860, 430),
    B('f', 'bank', '#4ADE80', 'Оплатили', 'клиентов', 0, 5, 1, 590, 460, 'finance'),
  ], [['a', 'b'], ['b', 'c'], ['c', 'd'], ['e', 'd'], ['d', 'f']], [
    J('s1', 'tim', 'b', 'MVP: онлайн-запись и напоминания', 2, 'd', 2),
    J('s2', 'nig', 'c', 'Пилот: барбершоп', 3, 'h', 1),
  ]),
  town('samad', 'Samad', 'startup', '#F59E0B', [['Исследование', 110, 40], ['Пилот', 640, 40]], [
    B('a', 'library', '#F59E0B', 'Интервью с застройщиками', 'интервью', 7, 20, 1, 110, 90, 'manual'),
    B('b', 'lab', '#F59E0B', 'Прототип', 'экранов', 4, 12, 1, 360, 70),
    B('c', 'office', '#60A5FA', 'Пилот с застройщиком', 'пилотов', 0, 1, 1, 610, 110, 'manual'),
    B('d', 'bank', '#4ADE80', 'Первые договоры', 'договоров', 0, 2, 1, 860, 110, 'finance'),
  ], [['a', 'b'], ['b', 'c'], ['c', 'd']], [
    J('m1', 'zar', 'b', 'Прототип: квартиры и шахматка', 2, 'd', 4),
  ]),
]

const R = compute(team, towns, { now: NOW })
const bld = (townId: string, id: string) => {
  const t = R.towns.find((x) => x.t.id === townId)!
  return t.buildings.find((x) => x.b.id === id)!
}
const worker = (id: string) => R.workers.find((w) => w.id === id)!

describe('Игра: часы и дни (fmtHours, dayWord)', () => {
  it('часы работы: «сейчас», «4 ч», «1 дн 2 ч», «3 дн»', () => {
    expect(fmtHours(0)).toBe('сейчас')
    expect(fmtHours(4)).toBe('4 ч')
    expect(fmtHours(4.4)).toBe('4 ч')
    expect(fmtHours(8)).toBe('8 ч')
    expect(fmtHours(10)).toBe('1 дн 2 ч')
    expect(fmtHours(24)).toBe('3 дн')
  })

  it('день окончания: сегодня / завтра / число — по Душанбе', () => {
    expect(dayWord(4, NOW)).toBe('сегодня')
    expect(dayWord(8, NOW)).toBe('сегодня')
    expect(dayWord(10, NOW)).toBe('завтра')
    expect(dayWord(24, NOW)).toBe('6 дек')
    // через конец месяца
    expect(dayWord(24, new Date('2026-11-30T06:00:00Z'))).toBe('2 дек')
    // 01:00 5 декабря в Душанбе — по UTC ещё 4-е, но «сегодня» уже 5-е
    expect(dayWord(24, new Date('2026-12-04T20:00:00Z'))).toBe('7 дек')
  })
})

describe('Игра: compute() — здания и «через сколько улучшится»', () => {
  it('«Съёмка»: людей не хватает — «после работ: 32 из 36», просрочка видна', () => {
    const x = bld('smm', 'd')
    expect(x.state).toBe('short')
    expect(x.etaText).toBe('после работ: 32 из 36')
    expect(x.after).toBe(32)
    expect(x.missing).toBe(4)
    expect(x.lateN).toBe(1)
    expect(x.lit).toBe(true)
    expect(x.pct).toBe(78)
  })

  it('«Заявки»: улучшится через 4 ч, сегодня', () => {
    const x = bld('smm', 'a')
    expect(x.state).toBe('eta')
    expect(x.eta).toBe(4)
    expect(x.etaShort).toBe('4 ч')
    expect(x.etaDay).toBe('сегодня')
    expect(x.etaText).toBe('улучшится через 4 ч')
  })

  it('«Контент-план»: план выполнен — можно улучшить', () => {
    const x = bld('smm', 'c')
    expect(x.state).toBe('ready')
    expect(x.etaText).toBe('можно улучшить')
    expect(x.lit).toBe(false)
  })

  it('без людей — «нет людей», окна тёмные', () => {
    const x = bld('dev', 'a')
    expect(x.state).toBe('idle')
    expect(x.etaText).toBe('нет людей')
    expect(x.lit).toBe(false)
  })

  it('просроченное в другом бизнесе идёт первым: «Оплата» у Фирузы — через 1 дн 2 ч, завтра', () => {
    // c2 (Namo, просрочка, 1 день) встаёт в очередь раньше t7 (СММ, 2 ч)
    const x = bld('smm', 'i')
    expect(x.eta).toBe(10)
    expect(x.etaShort).toBe('1 дн 2 ч')
    expect(x.etaDay).toBe('завтра')
  })

  it('«Монтаж»: 3 дня — подпись дня числом («6 дек»)', () => {
    const x = bld('smm', 'e')
    expect(x.etaText).toBe('улучшится через 3 дн')
    expect(x.etaDay).toBe('6 дек')
  })

  it('здание с двумя людьми берёт первую задачу, которая закрывает план', () => {
    const x = bld('dev', 'c')
    expect(x.jobs.map((j) => j.job.id)).toEqual(['d3', 'd4'])
    expect(x.eta).toBe(20)
    expect(x.etaText).toBe('улучшится через 2 дн 4 ч')
  })
})

describe('Игра: compute() — город и люди', () => {
  it('итоги города СММ', () => {
    const t = R.towns.find((x) => x.t.id === 'smm')!
    expect(t.level).toBe(18)
    expect(t.planPct).toBe(71)
    expect(t.late).toBe(2)
    expect(t.jobs).toBe(8)
    expect(t.people).toBe(5)
    expect(t.next?.id).toBe('a')
    expect(t.next?.text).toBe('4 ч')
    expect(t.ready).toBe(1)
  })

  it('очередь человека — по всем бизнесам, сначала просроченное', () => {
    const dal = worker('dal')
    expect(dal.queueText).toBe('занят ещё 1 дн 6 ч')
    expect(dal.freeDay).toBe('завтра')
    expect(dal.late).toBe(true)
    expect(dal.multi).toBe(true)
    expect(dal.towns.map((t) => [t.id, t.text])).toEqual([['smm', '6 ч'], ['cast', '8 ч']])
    expect(worker('mad').jobs.map((j) => j.job.id)).toEqual(['t3', 't2'])
  })

  it('свободен / занята — с окончанием по полу', () => {
    const shz = worker('shz')
    expect(shz.free).toBe(true)
    expect(shz.queueText).toBe('свободен')
    expect(shz.freeDay).toBe('сейчас')
    expect(worker('sit').queueText).toBe('занята ещё 6 ч')
  })

  it('числа с сервера строкой («1,5» дня)', () => {
    const one: TownWithJobs = { ...towns[4], jobs: [J('x1', 'zar', 'c', 'Пилот', '1,5', 'd', 1)] }
    const r = compute(team, [one], { now: NOW })
    const c = r.towns[0].buildings.find((b) => b.b.id === 'c')!
    expect(c.eta).toBe(12)
    expect(c.etaShort).toBe('1 дн 4 ч')
    expect(r.workers.find((w) => w.id === 'zar')!.hours).toBe(12)
  })
})
