import { Candidate, chooseReturning, clockStart, inWorkHours, mayAssist, mayEngage, nextWorkStart, normalizePhone, pickManager } from './direct-ai.rules';

describe('normalizePhone — номер клиента в любом виде', () => {
  it.each([
    ['988 64 55 43', '+992 988 64 55 43'],
    ['+992988645543', '+992 988 64 55 43'],
    ['992-98-864-55-43', '+992 988 64 55 43'],
    ['8 (916) 123-45-67', '+79161234567'],
    ['+7 916 123 45 67', '+79161234567'],
    ['мой номер 988645543, звоните после 5', '+992 988 64 55 43'],
    ['+44 20 7946 0958', '+442079460958'],
  ])('%s → %s', (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });

  it.each(['12345', 'позвоните мне', '', '98864554', '2079460958'])('«%s» — не номер', (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

// 26.11.2026 (решение владельца): в чате менеджера ИИ отвечает сразу, кроме живого разговора.
describe('mayAssist — отвечает ли ИИ в чате менеджера', () => {
  const now = new Date('2026-11-26T10:00:00Z');
  const base = { aiEnabled: true, stopReason: null, lastStaffOutAt: null } as const;
  it('менеджер не писал — отвечает', () => expect(mayAssist(base, now)).toBe(true));
  it('менеджер писал 11 минут назад — отвечает', () =>
    expect(mayAssist({ ...base, lastStaffOutAt: new Date('2026-11-26T09:49:00Z') }, now)).toBe(true));
  it('менеджер писал 5 минут назад (живой разговор) — молчит', () =>
    expect(mayAssist({ ...base, lastStaffOutAt: new Date('2026-11-26T09:55:00Z') }, now)).toBe(false));
  it('ИИ остановили кнопкой — молчит', () => expect(mayAssist({ ...base, stopReason: 'manual' }, now)).toBe(false));
  it('ИИ выключен для аккаунта — молчит', () => expect(mayAssist({ ...base, aiEnabled: false }, now)).toBe(false));
});

describe('mayEngage — берёт ли ИИ чат', () => {
  const now = new Date('2026-11-23T10:00:00Z');
  const free = { aiEnabled: true, assigneeId: null, leadId: null, sessionState: null, lastStaffOutAt: null } as const;

  it('свободный чат без лида — берёт', () => expect(mayEngage(free, now)).toBe(true));
  it('продолжает свою активную сессию', () => expect(mayEngage({ ...free, sessionState: 'active' }, now)).toBe(true));
  it('ИИ выключен для аккаунта — нет', () => expect(mayEngage({ ...free, aiEnabled: false }, now)).toBe(false));
  it('чат закреплён за менеджером — нет', () => expect(mayEngage({ ...free, assigneeId: 'm1' }, now)).toBe(false));
  it('у чата уже есть лид — нет', () => expect(mayEngage({ ...free, leadId: 'l1' }, now)).toBe(false));
  it('ИИ уже передал клиента — нет', () => expect(mayEngage({ ...free, sessionState: 'done' }, now)).toBe(false));
  // 25.11.2026: передал без менеджера (лид ИИ ничей, чат свободный) — ИИ продолжает.
  it('ИИ передал клиента, а менеджера нет — продолжает', () =>
    expect(mayEngage({ ...free, sessionState: 'done', resumeDone: true }, now)).toBe(true));
  it('…но сотрудник написал клиенту меньше суток назад — нет', () =>
    expect(mayEngage({ ...free, sessionState: 'done', resumeDone: true, lastStaffOutAt: new Date('2026-11-23T09:00:00Z') }, now)).toBe(false));
  it('сотрудник ответил только что — ИИ остановлен, не берёт', () =>
    expect(mayEngage({ ...free, sessionState: 'stopped', stopReason: 'staff_app', lastStaffOutAt: new Date('2026-11-23T08:00:00Z') }, now)).toBe(false));
  // Решение владельца 24.11.2026: сутки без команды — ИИ снова ведёт свободный чат.
  it('ИИ остановлен ответом сотрудника, команда молчит больше суток — снова берёт', () =>
    expect(mayEngage({ ...free, sessionState: 'stopped', stopReason: 'staff_app', lastStaffOutAt: new Date('2026-11-22T09:00:00Z') }, now)).toBe(true));
  it('ИИ был выключен, сотрудники не писали — после включения снова берёт', () =>
    expect(mayEngage({ ...free, sessionState: 'stopped', stopReason: 'disabled', lastStaffOutAt: null }, now)).toBe(true));
  it('остановили кнопкой «Остановить ИИ» — не берёт никогда', () =>
    expect(mayEngage({ ...free, sessionState: 'stopped', stopReason: 'manual', lastStaffOutAt: new Date('2026-10-01T09:00:00Z') }, now)).toBe(false));
  it('сотрудник писал 23 часа назад — нет', () => {
    expect(mayEngage({ ...free, lastStaffOutAt: new Date(now.getTime() - 23 * 3600_000) }, now)).toBe(false);
  });
  it('сотрудник писал 25 часов назад — берёт', () => {
    expect(mayEngage({ ...free, lastStaffOutAt: new Date(now.getTime() - 25 * 3600_000) }, now)).toBe(true);
  });
});

describe('pickManager — кому отдать клиента', () => {
  const c = (id: string, name: string, directions: ('smm' | 'development')[], extra: Partial<Candidate> = {}): Candidate => ({
    id, name, directions, onShift: false, absent: false, lastAiAt: null, ...extra,
  });

  it('СММ-клиент — только менеджерам СММ', () => {
    const r = pickManager([c('d', 'Дев', ['development']), c('s', 'Смм', ['smm'])], 'smm');
    expect(r?.manager.id).toBe('s');
  });

  it('кто на смене — приоритетнее', () => {
    const r = pickManager([
      c('a', 'Анна', ['smm']),
      c('b', 'Бахром', ['smm'], { onShift: true, lastAiAt: new Date('2026-11-23T09:00:00Z') }),
    ], 'smm');
    expect(r).toEqual({ manager: expect.objectContaining({ id: 'b' }), onShift: true });
  });

  it('никого на смене — по очереди среди всех', () => {
    const r = pickManager([
      c('a', 'Анна', ['smm'], { lastAiAt: new Date('2026-11-23T09:00:00Z') }),
      c('b', 'Бахром', ['smm'], { lastAiAt: new Date('2026-11-23T08:00:00Z') }),
    ], 'smm');
    expect(r).toEqual({ manager: expect.objectContaining({ id: 'b' }), onShift: false });
  });

  it('отпуск/больничный — пропускается, даже если он первый в очереди', () => {
    const r = pickManager([
      c('a', 'Анна', ['smm'], { absent: true }),
      c('b', 'Бахром', ['smm'], { lastAiAt: new Date('2026-11-23T08:00:00Z') }),
    ], 'smm');
    expect(r?.manager.id).toBe('b');
  });

  it('очередь: кто ни разу не получал — первым, равенство — по имени', () => {
    const r = pickManager([
      c('v', 'Вали', ['smm']),
      c('a', 'Анна', ['smm']),
      c('b', 'Бахром', ['smm'], { lastAiAt: new Date('2026-11-01T08:00:00Z') }),
    ], 'smm');
    expect(r?.manager.id).toBe('a');
  });

  it('направление непонятно — среди менеджеров обоих направлений', () => {
    const r = pickManager([
      c('s', 'Смм', ['smm'], { lastAiAt: new Date('2026-11-23T08:00:00Z') }),
      c('d', 'Дев', ['development'], { lastAiAt: new Date('2026-11-22T08:00:00Z') }),
    ], 'unknown');
    expect(r?.manager.id).toBe('d');
  });

  it('у менеджера две роли продаж — подходит обоим направлениям', () => {
    expect(pickManager([c('x', 'Икс', ['smm', 'development'])], 'development')?.manager.id).toBe('x');
  });

  it('никого нет или все отсутствуют — null', () => {
    expect(pickManager([], 'smm')).toBeNull();
    expect(pickManager([c('a', 'Анна', ['smm'], { absent: true })], 'smm')).toBeNull();
    expect(pickManager([c('d', 'Дев', ['development'])], 'smm')).toBeNull();
  });
});

describe('chooseReturning — клиент уже есть в базе', () => {
  const lead = (id: string, status: string, direction: string | null, updatedAt: string) =>
    ({ id, ownerId: 'o-' + id, status, direction, updatedAt: new Date(updatedAt) });

  it('открытый лид того же направления — привязать к нему', () => {
    expect(chooseReturning([lead('1', 'meeting', 'smm', '2026-11-01')], 'smm')).toEqual({ attach: '1', previous: null });
  });
  it('закрытый лид — новый, со ссылкой на прошлый', () => {
    expect(chooseReturning([lead('1', 'won', 'smm', '2026-11-01')], 'smm')).toEqual({ attach: null, previous: '1' });
    expect(chooseReturning([lead('1', 'lost', 'smm', '2026-11-01')], 'smm')).toEqual({ attach: null, previous: '1' });
  });
  it('другое направление — новый, со ссылкой на прошлый', () => {
    expect(chooseReturning([lead('1', 'new', 'smm', '2026-11-01')], 'development')).toEqual({ attach: null, previous: '1' });
  });
  it('два открытых того же направления — самый свежий', () => {
    expect(chooseReturning([
      lead('old', 'new', 'smm', '2026-10-01'),
      lead('fresh', 'waiting', 'smm', '2026-11-20'),
    ], 'smm')).toEqual({ attach: 'fresh', previous: null });
  });
  it('лид без направления считается подходящим', () => {
    expect(chooseReturning([lead('1', 'new', null, '2026-11-01')], 'smm')).toEqual({ attach: '1', previous: null });
  });
  it('направление непонятно — любой открытый', () => {
    expect(chooseReturning([lead('1', 'proposal', 'development', '2026-11-01')], 'unknown')).toEqual({ attach: '1', previous: null });
  });
  it('ничего не найдено — пусто', () => {
    expect(chooseReturning([], 'smm')).toEqual({ attach: null, previous: null });
  });
});

describe('clockStart — с какого момента 30 минут на звонок', () => {
  const at = new Date('2026-11-23T20:00:00Z');
  it('менеджер на смене — с передачи', () => expect(clockStart(at, true, null, null)).toEqual(at));
  it('не на смене — с ближайшего: смена или начало дня по графику', () => {
    const shift = new Date('2026-11-24T04:10:00Z');
    const day = new Date('2026-11-24T04:00:00Z');
    expect(clockStart(at, false, shift, day)).toEqual(day);
    expect(clockStart(at, false, shift, null)).toEqual(shift);
  });
  it('моменты до передачи не в счёт; ничего не известно — null', () => {
    expect(clockStart(at, false, new Date('2026-11-23T04:00:00Z'), null)).toBeNull();
    expect(clockStart(at, false, null, null)).toBeNull();
  });
});

describe('nextWorkStart — начало ближайшего рабочего дня по графику (Душанбе, UTC+5)', () => {
  const sched = { startTime: '09:00', workdays: '1,2,3,4,5,6', floating: false };

  it('вечер понедельника → вторник 09:00 по Душанбе (04:00 UTC)', () => {
    // 23.11.2026 — понедельник; 15:00 UTC = 20:00 по Душанбе
    expect(nextWorkStart(new Date('2026-11-23T15:00:00Z'), sched, new Set())).toEqual(new Date('2026-11-24T04:00:00Z'));
  });
  it('раннее утро — сегодня в 09:00', () => {
    expect(nextWorkStart(new Date('2026-11-24T01:00:00Z'), sched, new Set())).toEqual(new Date('2026-11-24T04:00:00Z'));
  });
  it('суббота вечер → воскресенье выходной → понедельник', () => {
    expect(nextWorkStart(new Date('2026-11-28T15:00:00Z'), sched, new Set())).toEqual(new Date('2026-11-30T04:00:00Z'));
  });
  it('день отсутствия пропускается', () => {
    expect(nextWorkStart(new Date('2026-11-23T15:00:00Z'), sched, new Set(['2026-11-24']))).toEqual(new Date('2026-11-25T04:00:00Z'));
  });
  it('плавающий график — начала нет', () => {
    expect(nextWorkStart(new Date('2026-11-23T15:00:00Z'), { ...sched, floating: true }, new Set())).toBeNull();
  });
});

describe('normalizePhone — форматы из ревью (23.11.2026)', () => {
  it.each([
    ['8 (988) 64-55-43', '+992 988 64 55 43'],
    ['8 988 64 55 43', '+992 988 64 55 43'],
    ['00992988645543', '+992 988 64 55 43'],
    ['0079161234567', '+79161234567'],
    ['988645543 900112233', '+992 988 64 55 43'],
  ])('%s → %s', (raw, expected) => expect(normalizePhone(raw)).toBe(expected));
});

describe('inWorkHours — сейчас рабочее время менеджера по графику', () => {
  const sched = { startTime: '09:00', endTime: '18:00', workdays: '1,2,3,4,5,6', floating: false };
  it('понедельник 14:00 по Душанбе — да', () => expect(inWorkHours(new Date('2026-11-23T09:00:00Z'), sched, new Set())).toBe(true));
  it('понедельник 20:00 — нет', () => expect(inWorkHours(new Date('2026-11-23T15:00:00Z'), sched, new Set())).toBe(false));
  it('понедельник 08:00 — нет', () => expect(inWorkHours(new Date('2026-11-23T03:00:00Z'), sched, new Set())).toBe(false));
  it('воскресенье 14:00 — нет', () => expect(inWorkHours(new Date('2026-11-29T09:00:00Z'), sched, new Set())).toBe(false));
  it('день отсутствия — нет', () => expect(inWorkHours(new Date('2026-11-23T09:00:00Z'), sched, new Set(['2026-11-23']))).toBe(false));
  it('плавающий график — неизвестно, нет', () => expect(inWorkHours(new Date('2026-11-23T09:00:00Z'), { ...sched, floating: true }, new Set())).toBe(false));
});
