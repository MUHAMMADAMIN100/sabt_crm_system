import { describe, expect, it } from 'vitest'
import {
  adaptData, adaptTasks, buildFunnels, buildMet, dueDateFor, dueText, goalTone, liveCards, monthTitle, monthWords,
  plural, relabelMonth, scopeOf, shiftYm, shortDate, taskClosed, totalView,
} from './adapt'
import type { SchemeFunnel, SchemeTask, SchemesData } from '@/types/schemes'

// «Схемы бизнеса» (18.12.2026): адаптер данных сервера → константы доски из прототипа.
// Пробелы в суммах — неразрывные (ru-RU): сравниваем, приведя их к обычным.
const sp = (s: unknown) => String(s).replace(/\s/g, ' ')

const funnel = (over: Partial<SchemeFunnel> = {}): SchemeFunnel => ({
  steps: { m: [6, 0, 0, 0, 0, 0], q: [36, 17, 11, 11, 10, 10], y: [416, 122, 42, 38, 28, 27] },
  got: { m: 38500, q: null, y: null },
  who: { m: [['Рохила', 3, 0, 8000]], q: [], y: [] },
  from: { m: [['Instagram', 2, 0]], q: [], y: [] },
  lost: { m: [['Не нужно', 2], ['Не ответили', 1]], q: [], y: [] },
  clients: { active: 14, pause: 6, renewed: 8, prevActive: 11 },
  money: {
    in: 28500, plan: 84500, waiting: 56000,
    late: { amount: 56000, count: 8, items: [{ name: 'Алмоси', amount: 41500, due: '2026-12-14' }] },
    pauseMonthly: 23000, lostLeads: 3,
  },
  owners: { late: 'u-navruz', lost: 'u-rohila' },
  ...over,
})

const data: SchemesData = {
  ym: '2026-12',
  total: { received: 78950, spent: 67170, waiting: 71000 },
  met: {
    'fin.in': { _: 78950, smm: 28500, dev: 50000 },
    'cast.faces': { namo: 25 },
    'cl.tag': {},
    'tk.open': { _: 5, smm: 2, namo: 1, namo_base: 1, d1x: 3 },
  },
  funnels: { smm: funnel(), dev: funnel({ clients: { active: 7, pause: 0, review: 2 }, money: { in: 50000, plan: 65000, waiting: 15000, late: { amount: 0, count: 0, items: [] }, lostLeads: 3 } }) },
  people: [{ id: 'u-navruz', name: 'Навруз', role: 'sales_manager_smm' }, { id: 'u-rohila', name: 'Рохила', role: 'sales_manager_dev' }],
  owners: { smm: 'u-navruz', dev: 'u-samad' },
}

const nodes = [
  { id: 'total', type: 'total' },
  { id: 'wb', type: 'biz' },
  { id: 'smm', type: 'biz', parent: 'wb' },
  { id: 'dev', type: 'biz', parent: 'wb' },
  { id: 'namo', type: 'biz' },
  { id: 'namo_base', type: 'biz', parent: 'namo' },
  { id: 'd1x', type: 'biz', parent: 'namo' },               // новое направление владельца
  { id: 'smm~head', type: 'blk', of: 'smm' },
]

describe('месяцы и сроки', () => {
  it('слова месяца и листание', () => {
    const m = monthWords('2026-12')
    expect([m.Nom, m.nom, m.gen, m.prep, m.prevPrep]).toEqual(['Декабрь', 'декабрь', 'декабря', 'декабре', 'ноябре'])
    expect(monthTitle('2027-01')).toBe('Январь 2027')
    expect(shiftYm('2026-12', 1)).toBe('2027-01')
    expect(shiftYm('2026-01', -1)).toBe('2025-12')
  })

  it('подпись «за декабрь» меняется на новый месяц', () => {
    expect(relabelMonth('Получено за декабрь', monthWords('2027-01'))).toBe('Получено за январь')
    expect(relabelMonth('Анкеты в базе', monthWords('2027-01'))).toBe('Анкеты в базе')
  })

  it('срок задачи по Душанбе: сегодня, завтра, до пятницы', () => {
    const wed = new Date('2026-12-16T20:00:00Z')            // в Душанбе уже четверг 17.12, 01:00
    expect(dueDateFor('сегодня', wed)).toBe('2026-12-17')
    expect(dueDateFor('завтра', wed)).toBe('2026-12-18')
    expect(dueDateFor('до пятницы', wed)).toBe('2026-12-18')
    expect(dueDateFor('до пятницы', new Date('2026-12-19T06:00:00Z'))).toBe('2026-12-25')   // суббота → следующая пятница
    expect(dueDateFor('до пятницы', new Date('2026-12-18T06:00:00Z'))).toBe('2026-12-18')   // пятница — сегодня
  })

  it('текст срока', () => {
    expect(dueText('2026-12-18', '2026-12-18')).toBe('сегодня')
    expect(dueText('2026-12-19', '2026-12-18')).toBe('завтра')
    expect(dueText('2026-12-25', '2026-12-18')).toBe('25 дек.')
    expect(dueText(null, '2026-12-18')).toBe('—')
    expect(shortDate('2026-12-14')).toBe('14 дек.')
  })

  it('склонение', () => {
    expect([1, 2, 5, 11, 21, 22].map(n => plural(n, 'оплата', 'оплаты', 'оплат'))).toEqual(['оплата', 'оплаты', 'оплат', 'оплат', 'оплата', 'оплаты'])
  })
})

describe('области и цифры (MET)', () => {
  it('область карточки: по id, по началу id, по родителю', () => {
    expect(scopeOf('total', nodes)).toBe('_')
    expect(scopeOf('wb', nodes)).toBe('_')
    expect(scopeOf('namo_base', nodes)).toBe('namo')
    expect(scopeOf('d1x', nodes)).toBe('namo')
    expect(scopeOf('чужое', nodes)).toBeNull()
  })

  it('цифра карточки — из её области; нет числа — нет ключа («—»)', () => {
    const met = buildMet(data, nodes, [], monthWords('2026-12'))
    expect(met['fin.in'].v).toMatchObject({ _: 78950, smm: 28500, dev: 50000, wb: 78950, total: 78950 })
    expect(met['fin.in'].t).toBe('Получено за декабрь')
    expect(met['cast.faces'].v.namo_base).toBe(25)
    expect(met['cast.faces'].v.d1x).toBe(25)
    expect(met['cl.tag'].v).toEqual({})
    expect(met['fin.spent'].v).toEqual({})
  })

  it('открытые задачи — по id схемы, иначе по области', () => {
    const met = buildMet(data, nodes, [], monthWords('2026-12'))
    expect(met['tk.open'].v.d1x).toBe(3)
    expect(met['tk.open'].v.namo_base).toBe(1)
    expect(met['tk.open'].v.dev).toBeUndefined()
    expect(met['tk.open'].v._).toBe(5)
  })

  it('сервер не прислал открытые задачи — считаем по задачам схем', () => {
    const d = { ...data, met: { ...data.met, 'tk.open': undefined } } as SchemesData
    const list = [
      { id: '1', scheme: 'smm', status: 'new', done: false },
      { id: '2', scheme: 'smm', status: 'done', done: true },
      { id: '3', scheme: 'dev', status: 'cancelled', done: false },
    ] as SchemeTask[]
    const met = buildMet(d, nodes, list, monthWords('2026-12'))
    expect(met['tk.open'].v).toMatchObject({ _: 1, smm: 1, dev: 0, total: 1 })
  })
})

describe('воронки и деньги (FUNNELS)', () => {
  const F = buildFunnels(data, monthWords('2026-12'))

  it('СММ: просрочено, на паузе, не продлили — как в прототипе', () => {
    const rows = F.smm!.money.rows
    expect(rows.map(r => r.id)).toEqual(['late', 'pause', 'churn'])
    expect(sp(rows[0].v)).toBe('56 000 с.')
    expect(rows[0].s).toBe('8 оплат не пришли в срок')
    expect(rows[0].owner).toBe('u-navruz')
    expect(rows[0].list!.map(r => r.map(sp))).toEqual([['Алмоси', '41 500 с.', 'срок был 14 дек.']])
    expect(sp(rows[0].task!('Алмоси', '41 500 с.'))).toBe('Получить оплату: Алмоси, 41 500 с.')
    expect(sp(rows[0].all)).toBe('Получить просроченные оплаты СММ: 56 000 с., 8 оплат')
    expect(sp(rows[1].v)).toBe('23 000 с. в месяц')
    expect(rows[1].s).toBe('6 клиентов не платят, пока стоят')
    expect(rows[2].v).toBe('3 клиента')
    expect(rows[2].s).toBe('из 11, кто был в ноябре')
    expect(F.smm!.warn).toMatch(/Дальше «Встречи»/)
    expect(F.smm!.clients[0]).toEqual(['14', 'клиентов в работе'])
  })

  it('разработка: ждём и потерянные заявки', () => {
    const rows = F.dev!.money.rows
    expect(rows.map(r => r.id)).toEqual(['wait', 'lost'])
    expect(sp(rows[0].v)).toBe('15 000 с.')
    expect(rows[0].s).toBe('по графику оплат декабря')
    expect(rows[1].v).toBe('3')
    expect(rows[1].s).toBe('в декабре: не нужно — 2, не ответили — 1')
    expect(rows[1].all).toBe('Разобрать 3 потерянные заявки декабря и вернуть, кого можно')
    expect(F.dev!.clients).toEqual([['7', 'проектов в работе'], ['2', 'на показе клиенту']])
  })

  it('нет данных о продлениях — «—»', () => {
    const d = { ...data, funnels: { ...data.funnels, smm: funnel({ clients: { active: 1, pause: 0 } }) } }
    expect(buildFunnels(d, monthWords('2026-12')).smm!.money.rows[2].v).toBe('—')
  })
})

describe('«Всё вместе» и карточки', () => {
  it('получено по направлениям и «Остальное»; кого ждём', () => {
    const tv = totalView(data)
    expect(tv.got).toEqual([['СММ', 28500], ['Разработка', 50000], ['Остальное', 450]])
    expect(tv.due).toEqual([
      { goto: 'smm', name: 'СММ', tone: 'bad', amount: 56000, sub: 'просрочено, 8 оплат' },
      { goto: 'dev', name: 'Разработка', tone: 'warn', amount: 15000, sub: 'по графику' },
    ])
  })

  it('карточки: подписи, тон и план из CRM', () => {
    const c = liveCards(data, { namo_base: 300, sabt_pay: 5, samad_pilot: 1 })
    expect(c.smm.subs).toEqual([['14', 'клиентов'], ['8', 'оплат просрочено']])
    expect(c.smm.tone![0]).toBe('warn')
    expect(sp(c.smm.tone![1])).toBe('ждём 56 000 с.')
    expect(c.smm.plan).toBe(84500)
    expect(c.dev.tone![0]).toBe('ok')
    expect(c.namo.subs).toEqual([['25 из 300', 'анкет']])
    expect(c.sabt.subs).toEqual([['— из 5', 'платящих']])
    expect(c.namo_base.goal).toBe(true)
  })

  it('«Samad · Договоры» — из «Базы Samad»: договоры, в работе и новые за месяц (19.12.2026)', () => {
    const d: SchemesData = { ...data, met: { ...data.met, 'sl.deals': { _: 5, smm: 3, dev: 2, samad: 1 }, 'cl.active': { samad: 3 }, 'sl.new': { samad: 1 } } }
    expect(liveCards(d, {}).samad_deal.subs).toEqual([['3', 'в работе'], ['1', 'новая заявка']])
    expect(liveCards(data, {}).samad_deal.subs).toEqual([['—', 'в работе'], ['—', 'новых заявок']])
    // У Sabt своей базы нет — подписей из базы нет.
    expect(liveCards(d, {}).sabt_cl.subs).toEqual([])
    const samadNodes = [...nodes, { id: 'samad', type: 'biz' }, { id: 'samad_deal', type: 'biz', parent: 'samad' }]
    const met = buildMet(d, samadNodes, [], monthWords('2026-12'))
    expect(met['sl.deals'].v.samad_deal).toBe(1)
    expect(met['sl.deals'].v.samad).toBe(1)
    // «Всё вместе» — договоры WeBrand, Samad туда не добавляется.
    expect(met['sl.deals'].v.total).toBe(5)
  })

  it('тон цели', () => {
    expect(goalTone('namo', 3, 3)).toEqual(['ok', 'цель есть'])
    expect(goalTone('samad_pilot', 1, 1)).toEqual(['ok', 'пилот есть'])
    expect(goalTone('samad', 0, 2)).toEqual(['warn', 'ждёт договоров'])
    expect(goalTone('namo_base', 25, 300)).toEqual(['warn', 'набираем'])
    expect(goalTone('sabt', 0, 10)).toEqual(['idle', 'стоит'])
    expect(goalTone('sabt', undefined, 10)).toEqual(['idle', 'нет данных'])
  })

  it('пустой ответ не ломает адаптер', () => {
    const live = adaptData(null)
    expect(live.people).toEqual([])
    expect(live.total).toEqual({ received: 0, spent: 0, waiting: 0 })
    expect(live.funnels).toEqual({})
    expect(live.ym).toMatch(/^\d{4}-\d{2}$/)
  })
})

describe('задачи', () => {
  it('по схемам, от старых к новым; имя, срок, итог', () => {
    const people = [{ id: 'u1', name: 'Навруз' }]
    const list = [
      { id: '3', scheme: 'smm', key: 'tasks', title: 'Новая', assigneeId: 'u1', assigneeName: null, dueDate: '2026-12-19', status: 'new', done: false },
      { id: '2', scheme: 'smm', key: 'tasks', title: 'Сделана', assigneeId: 'u1', assigneeName: 'Навруз', dueDate: '2026-12-18', status: 'done', done: true },
      { id: '1', scheme: 'dev', key: 'tasks', title: 'Отменена', assigneeId: null, assigneeName: null, dueDate: null, status: 'cancelled', done: false },
    ] as SchemeTask[]
    const t = adaptTasks(list, people, '2026-12-18')
    expect(t.smm).toEqual([['Навруз', 'Сделана', 'сделано', true], ['Навруз', 'Новая', 'завтра', false]])
    expect(t.dev).toEqual([['—', 'Отменена', 'отменена', true]])
    expect(taskClosed(list[0])).toBe(false)
  })
})
