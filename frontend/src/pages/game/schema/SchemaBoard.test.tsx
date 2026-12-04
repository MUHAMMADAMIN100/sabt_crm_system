import { describe, it, expect } from 'vitest'
import type { Town, TownBuilding } from '@/types/game'
import { BSIZE, WORLD_H, WORLD_W } from '../town/townLib'
import { COL, MIN_GAP, fillPositions, freeSpot, nodeAt, overlapsNode } from './placement'
import {
  addStage, autoLayout, connect, disconnect, isMoneyUnit, mergeFacts, removeStage, replaceTown,
  restoreStage, stageView, stripJobs,
} from './useSchemaBoard'

// «Схема» бизнеса (05.12.2026): чистые функции редактора — раскладка, свободный участок,
// этапы и стрелки. Узел = здание города, стрелка = дорога.

const B = (id: string, x: number, y: number, extra: Partial<TownBuilding> = {}): TownBuilding => ({
  id, type: 'office', color: '#60A5FA', name: id.toUpperCase(), unit: 'шт.', plan: 10, fact: 0, level: 1,
  x, y, source: { type: 'manual' }, ...extra,
})

const T = (buildings: TownBuilding[], roads: [string, string][] = [], extra: Partial<Town> = {}): Town => ({
  id: 'sabt', brand: 'Sabt', name: 'Sabt', kind: 'startup', stage: '', sub: '', color: '#A78BFA', goal: '',
  hall: { x: 560, y: 300 }, districts: [], buildings, roads,
  crm: { projectIds: [], directions: [] }, attentionTarget: 30, team: [], mayorId: null, ...extra,
})

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

describe('autoLayout', () => {
  it('цепочка a → b → c идёт слева направо одной строкой', () => {
    const p = autoLayout([B('c', 0, 0), B('a', 500, 0), B('b', 900, 0)], [['a', 'b'], ['b', 'c']])
    expect(p.a.x).toBeLessThan(p.b.x)
    expect(p.b.x).toBeLessThan(p.c.x)
    expect(p.b.x - p.a.x).toBe(COL)
    expect(p.a.y).toBe(p.b.y)
  })

  it('слой — самый длинный путь: a → c и a → b → c ставят c в третью колонку', () => {
    const p = autoLayout([B('a', 0, 0), B('b', 0, 200), B('c', 0, 400)], [['a', 'b'], ['b', 'c'], ['a', 'c']])
    expect(p.c.x).toBe(2 * COL)
  })

  it('развилка: два этапа после a — в одной колонке, разные строки', () => {
    const p = autoLayout([B('a', 0, 0), B('b', 0, 100), B('c', 0, 300)], [['a', 'b'], ['a', 'c']])
    expect(p.b.x).toBe(p.c.x)
    expect(p.b.y).not.toBe(p.c.y)
    expect(p.b.y).toBeLessThan(p.c.y) // как на карте: b выше c
  })

  it('цикл не зависает и раскладывает все узлы', () => {
    const p = autoLayout([B('a', 0, 0), B('b', 0, 0), B('c', 0, 0)], [['a', 'b'], ['b', 'c'], ['c', 'a']])
    expect(Object.keys(p).sort()).toEqual(['a', 'b', 'c'])
    expect(new Set(Object.values(p).map(q => q.x)).size).toBe(3)
  })

  it('узлы без дорог — справа отдельной колонкой; мусорные дороги не ломают', () => {
    const p = autoLayout([B('a', 0, 0), B('b', 0, 0), B('lone', 0, 0)], [['a', 'b'], ['a', 'ghost'], ['b', 'b']])
    expect(p.lone.x).toBeGreaterThan(p.b.x)
  })

  it('без дорог — колонки по 4, позиции не совпадают', () => {
    const bs = Array.from({ length: 6 }, (_, i) => B('n' + i, 0, i * 10))
    const p = autoLayout(bs, [])
    const keys = Object.values(p).map(q => q.x + ':' + q.y)
    expect(new Set(keys).size).toBe(6)
    expect(new Set(Object.values(p).map(q => q.x)).size).toBe(2)
  })
})

describe('freeSpot', () => {
  it('в пределах карты 1264×740 и не ближе 150 к другим зданиям', () => {
    const taken = [{ x: 300, y: 200 }, { x: 600, y: 300 }, { x: 900, y: 200 }]
    const p = freeSpot(taken, { near: { x: 600, y: 300 } })!
    expect(p).not.toBeNull()
    expect(p.x).toBeGreaterThanOrEqual(0)
    expect(p.y).toBeGreaterThanOrEqual(0)
    expect(p.x).toBeLessThanOrEqual(WORLD_W - BSIZE)
    expect(p.y).toBeLessThanOrEqual(WORLD_H - BSIZE)
    taken.forEach(t => expect(dist(p, t)).toBeGreaterThanOrEqual(MIN_GAP))
  })

  it('пустая карта — ровно в точке near (если она на сетке)', () => {
    expect(freeSpot([], { near: { x: 400, y: 200 } })).toEqual({ x: 400, y: 200 })
  })

  it('берёт ближайший к near свободный участок', () => {
    const p = freeSpot([{ x: 400, y: 200 }], { near: { x: 400, y: 200 } })!
    expect(dist(p, { x: 400, y: 200 })).toBeGreaterThanOrEqual(MIN_GAP)
    expect(dist(p, { x: 400, y: 200 })).toBeLessThan(MIN_GAP + 16)
  })

  it('забитая карта — null', () => {
    const taken: { x: number; y: number }[] = []
    for (let y = 0; y <= WORLD_H; y += 100) for (let x = 0; x <= WORLD_W; x += 100) taken.push({ x, y })
    expect(freeSpot(taken)).toBeNull()
  })
})

describe('addStage', () => {
  it('новое здание: офис цвета бизнеса, «Новый этап», 10 шт., 0, ур. 1, вручную, на свободном участке', () => {
    const town = T([B('a', 100, 100), B('b', 400, 100)])
    const { town: next, id } = addStage(town, { now: 1_700_000_000_000 })
    const b = next.buildings.find(x => x.id === id)!
    expect(next.buildings).toHaveLength(3)
    expect(b).toMatchObject({ type: 'office', color: '#A78BFA', name: 'Новый этап', unit: 'шт.', plan: 10, fact: 0, level: 1, source: { type: 'manual' } })
    ;[...town.buildings, town.hall].forEach(o => expect(dist(b, o)).toBeGreaterThanOrEqual(MIN_GAP))
    expect(b.x).toBeLessThanOrEqual(WORLD_W - BSIZE)
    expect(b.y).toBeLessThanOrEqual(WORLD_H - BSIZE)
    expect(town.buildings).toHaveLength(2) // исходный город не тронут
  })

  it('id не совпадает ни с одним зданием мира', () => {
    const now = 1_700_000_000_000
    const busy = 'b' + now.toString(36)
    const other = T([B(busy, 0, 0)], [], { id: 'namo' })
    const { id } = addStage(T([]), { allTowns: [other], now })
    expect(id).not.toBe(busy)
  })

  it('дорог не добавляет', () => {
    const town = T([B('a', 100, 100)], [])
    expect(addStage(town).town.roads).toEqual([])
  })
})

describe('connect / disconnect', () => {
  const town = T([B('a', 0, 0), B('b', 200, 0), B('c', 400, 0)], [['a', 'b']])

  it('соединяет новые этапы', () => {
    expect(connect(town, 'b', 'c').roads).toEqual([['a', 'b'], ['b', 'c']])
  })

  it('петля, неизвестный этап и повтор (в любую сторону) — город как был', () => {
    expect(connect(town, 'a', 'a')).toBe(town)
    expect(connect(town, 'a', 'zzz')).toBe(town)
    expect(connect(town, 'a', 'b')).toBe(town)
    expect(connect(town, 'b', 'a')).toBe(town)
  })

  it('убирает связь в любую сторону; нет связи — город как был', () => {
    expect(disconnect(town, 'a', 'b').roads).toEqual([])
    expect(disconnect(town, 'b', 'a').roads).toEqual([])
    expect(disconnect(town, 'b', 'c')).toBe(town)
  })
})

describe('removeStage', () => {
  it('удаляет этап и все его дороги, остальные дороги остаются', () => {
    const town = T([B('a', 0, 0), B('b', 0, 0), B('c', 0, 0), B('d', 0, 0)], [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'b']])
    const next = removeStage(town, 'b')
    expect(next.buildings.map(x => x.id)).toEqual(['a', 'c', 'd'])
    expect(next.roads).toEqual([['c', 'd']])
  })

  it('restoreStage возвращает этап и его дороги (только к живым этапам)', () => {
    const town = T([B('a', 0, 0), B('b', 0, 0), B('c', 0, 0)], [['a', 'b'], ['b', 'c']])
    const b = town.buildings[1]
    const roads = town.roads.filter(r => r[0] === 'b' || r[1] === 'b')
    const gone = removeStage(removeStage(town, 'b'), 'c')
    const back = restoreStage(gone, b, roads)
    expect(back.buildings.map(x => x.id)).toEqual(['a', 'b'])
    expect(back.roads).toEqual([['a', 'b']])
  })
})

describe('мир и черновик', () => {
  it('replaceTown меняет только свой город', () => {
    const a = T([], [], { id: 'a' }), b = T([], [], { id: 'b' })
    const b2 = { ...b, name: 'B2' }
    const out = replaceTown([a, b], b2)
    expect(out[0]).toBe(a)
    expect(out[1]).toBe(b2)
  })

  it('stripJobs убирает jobs', () => {
    const t = { ...T([]), jobs: [] as unknown[] }
    expect('jobs' in stripJobs([t])[0]).toBe(false)
  })

  it('mergeFacts: у этапов из CRM «сделано» свежее с сервера, ручные — из черновика', () => {
    const draft = T([B('m', 0, 0, { fact: 3 }), B('crm', 0, 0, { fact: 1, source: { type: 'tasks_done' } })])
    const server = T([B('m', 0, 0, { fact: 9 }), B('crm', 0, 0, { fact: 7, source: { type: 'tasks_done' } })])
    const out = mergeFacts(draft, server)
    expect(out.buildings.map(x => x.fact)).toEqual([3, 7])
  })

  it('isMoneyUnit: деньги — нет, штуки — да', () => {
    expect(isMoneyUnit('с.')).toBe(true)
    expect(isMoneyUnit('сомони')).toBe(true)
    expect(isMoneyUnit('$')).toBe(true)
    expect(isMoneyUnit('шт.')).toBe(false)
    expect(isMoneyUnit('клиентов')).toBe(false)
  })
})

describe('stageView', () => {
  const mid = new Date(2026, 11, 20, 12) // 20 декабря — месяц прошёл на ~63%
  it('готово / не начато / отстаёт / идёт', () => {
    expect(stageView(B('x', 0, 0, { fact: 10, plan: 10 }), true, mid).state).toBe('done')
    expect(stageView(B('x', 0, 0, { fact: 0 }), true, mid).state).toBe('idle')
    expect(stageView(B('x', 0, 0, { fact: 2 }), true, mid).state).toBe('behind')
    expect(stageView(B('x', 0, 0, { fact: 6 }), true, mid).state).toBe('going')
    expect(stageView(B('x', 0, 0, { fact: 6 }), true, mid).pct).toBe(60)
  })
  it('дом-продукт — уровень вместо цифр', () => {
    const v = stageView(B('x', 0, 0, { mode: 'level', fact: 2 }), true, mid)
    expect(v.byLevel).toBe(true)
    expect(v.level).toBe(2)
  })
})

describe('позиции схемы', () => {
  it('fillPositions: сохранённые как есть, новые — без наложений', () => {
    const saved = { a: { x: 0, y: 0 } }
    const auto = { a: { x: 500, y: 500 }, b: { x: 0, y: 0 } }
    const p = fillPositions(['a', 'b'], saved, auto)
    expect(p.a).toEqual({ x: 0, y: 0 })
    expect(overlapsNode(p.a, p.b)).toBe(false)
  })
  it('nodeAt находит узел под точкой', () => {
    const pos = { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }
    expect(nodeAt(pos, { x: 410, y: 20 })).toBe('b')
    expect(nodeAt(pos, { x: 410, y: 20 }, 'b')).toBeNull()
    expect(nodeAt(pos, { x: 300, y: 20 })).toBeNull()
  })
})
