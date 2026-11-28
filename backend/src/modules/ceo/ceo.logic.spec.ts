import {
  CeoIndexInput, DEFAULT_NORMS, DEFAULT_REMINDERS, checkinStreak, classifyOneOnOnes, dueReminders, dushanbeClock,
  firesCount, growthIndex, indexColor, leaderIndex, mondayOf, normalizeNorms, normalizeReminders, roundHalf,
  validateNorms, validateReminders, weekBounds, weekOfInstant, weekShiftHours, weekWarnings,
} from './ceo.logic';

/** Пример из ТЗ §5 — те же числа проверены в таблице основателя. */
const EXAMPLE: CeoIndexInput = {
  prioritiesDone: 2,
  strategyHours: 10,
  workHours: 40,
  oneOnOneHeld: 3,
  oneOnOnePlanned: 4,
  delegated: 5,
  fires: 2,
  learningHours: 3,
  mentorMeetings: 1,
  win: 'Закрыли крупного клиента',
  lesson: 'Делегировать раньше',
  energy: 4,
  sleepHours: 7,
};

const EMPTY: CeoIndexInput = {
  prioritiesDone: null, strategyHours: null, workHours: null, oneOnOneHeld: null, oneOnOnePlanned: null,
  delegated: null, fires: null, learningHours: null, mentorMeetings: null, win: null, lesson: null,
  energy: null, sleepHours: null,
};

describe('ceo.logic — индексы (§5)', () => {
  it('пример из ТЗ: руководитель 74, развитие 96', () => {
    const l = leaderIndex(EXAMPLE, DEFAULT_NORMS);
    const g = growthIndex(EXAMPLE, DEFAULT_NORMS);
    expect(l.value).toBe(74);
    expect(g.value).toBe(96);
    expect(l.parts.map(p => p.points)).toEqual([20, 16.7, 15, 10, 12]);
    expect(g.parts.map(p => p.points)).toEqual([35, 15, 15, 16, 15]);
    expect(l.available).toBe(100);
    expect(l.total).toBe(100);
    expect(l.color).toBe('good');
    expect(g.color).toBe('good');
  });

  it('неделя без запланированных 1:1 считается от 80 баллов, а не теряет 20', () => {
    for (const planned of [0, null]) {
      const l = leaderIndex({ ...EXAMPLE, oneOnOnePlanned: planned, oneOnOneHeld: 0 }, DEFAULT_NORMS);
      expect(l.available).toBe(80);
      // (20 + 16,67 + 10 + 12) ÷ 80 = 73,3 % → 73
      expect(l.value).toBe(73);
      expect(l.parts.find(p => p.key === 'oneOnOne')!.points).toBeNull();
    }
  });

  it('нет рабочих часов — доля стратегии выпадает', () => {
    const l = leaderIndex({ ...EXAMPLE, workHours: null }, DEFAULT_NORMS);
    expect(l.available).toBe(80);
    expect(leaderIndex({ ...EXAMPLE, workHours: 0 }, DEFAULT_NORMS).available).toBe(80);
  });

  it('данные меньше чем по половине баллов — «мало данных», а не 0', () => {
    // Развитие: есть только рефлексия (15 из 100).
    const g = growthIndex(EMPTY, DEFAULT_NORMS);
    expect(g.value).toBeNull();
    expect(g.lowData).toBe(true);
    expect(g.color).toBe('none');
    expect(g.available).toBe(15);
    // Руководитель: делегирование и пожары — 30 из 100.
    const l = leaderIndex({ ...EMPTY, delegated: 3, fires: 1 }, DEFAULT_NORMS);
    expect(l.value).toBeNull();
    expect(l.available).toBe(30);
  });

  it('ровно половина баллов — индекс считается', () => {
    const l = leaderIndex({ ...EMPTY, prioritiesDone: 3, fires: 0 }, DEFAULT_NORMS);
    expect(l.available).toBe(50);
    expect(l.lowData).toBe(false);
    expect(l.value).toBe(100);
  });

  it('ноль — это данные: 0 делегированных даёт 0 баллов, 0 пожаров — все 20', () => {
    const l = leaderIndex({ ...EXAMPLE, delegated: 0, fires: 0 }, DEFAULT_NORMS);
    expect(l.parts.find(p => p.key === 'delegated')!.points).toBe(0);
    expect(l.parts.find(p => p.key === 'fires')!.points).toBe(20);
    expect(l.available).toBe(100);
    // 20 + 16,67 + 15 + 0 + 20 = 71,67 → 72
    expect(l.value).toBe(72);
  });

  it('пожары: 1 − пожары ÷ порог, не меньше нуля; доля выполнения не больше 100 %', () => {
    const many = leaderIndex({ ...EXAMPLE, fires: 7 }, DEFAULT_NORMS);
    expect(many.parts.find(p => p.key === 'fires')!.ratio).toBe(0);
    const over = leaderIndex({ ...EXAMPLE, delegated: 12 }, DEFAULT_NORMS);
    expect(over.parts.find(p => p.key === 'delegated')!.ratio).toBe(1);
  });

  it('рефлексия: нужны и «Победа», и «Урок»', () => {
    const g = growthIndex({ ...EXAMPLE, lesson: '   ' }, DEFAULT_NORMS);
    expect(g.parts.find(p => p.key === 'reflection')!.points).toBe(0);
    expect(g.value).toBe(81);
  });

  it('цвет по порогам 70 и 50', () => {
    const t = DEFAULT_NORMS.thresholds;
    expect(indexColor(70, t)).toBe('good');
    expect(indexColor(69, t)).toBe('warn');
    expect(indexColor(50, t)).toBe('warn');
    expect(indexColor(49, t)).toBe('bad');
    expect(indexColor(null, t)).toBe('none');
  });

  it('индекс считается по переданным нормам (снимок отправленной недели)', () => {
    const norms = normalizeNorms({ leader: { priorities: { target: 2, weight: 30 } } });
    expect(leaderIndex(EXAMPLE, norms).parts[0].points).toBe(30);
    expect(leaderIndex(EXAMPLE, DEFAULT_NORMS).parts[0].points).toBe(20);
  });
});

describe('ceo.logic — нормы и напоминания', () => {
  it('нормы по умолчанию: сумма баллов каждого индекса — 100', () => {
    expect(validateNorms(DEFAULT_NORMS)).toBeNull();
    expect(normalizeNorms({})).toEqual(DEFAULT_NORMS);
    expect(normalizeNorms(null)).toEqual(DEFAULT_NORMS);
  });

  it('сумма не 100 — сохранить нельзя', () => {
    const bad = normalizeNorms({ growth: { energy: { target: 5, weight: 25 } } });
    expect(validateNorms(bad)).toMatch(/развития.*100.*105/);
    const zero = normalizeNorms({ leader: { delegated: { target: 0, weight: 10 } } });
    expect(validateNorms(zero)).toMatch(/больше нуля/);
    const thr = normalizeNorms({ thresholds: { good: 50, warn: 70 } });
    expect(validateNorms(thr)).toMatch(/Пороги/);
  });

  it('напоминания: по умолчанию пн 09:00, пт 17:00, сб 12:00', () => {
    const r = normalizeReminders({});
    expect(r).toEqual(DEFAULT_REMINDERS);
    expect(validateReminders(r)).toBeNull();
    expect(validateReminders({ ...r, plan: { ...r.plan, time: '25:00' } })).toMatch(/ЧЧ:ММ/);
    expect(validateReminders({ ...r, plan: { ...r.plan, day: 8 } })).toMatch(/День/);
  });

  it('напоминание срабатывает в час своего времени и только в свой день', () => {
    const r = normalizeReminders({});
    expect(dueReminders(r, 5, 17 * 60)).toEqual(['checkin']);
    expect(dueReminders(r, 5, 17 * 60 + 59)).toEqual(['checkin']);
    expect(dueReminders(r, 5, 16 * 60 + 59)).toEqual([]);
    expect(dueReminders(r, 5, 18 * 60)).toEqual([]);
    expect(dueReminders(r, 1, 9 * 60)).toEqual(['plan']);
    expect(dueReminders(r, 6, 12 * 60)).toEqual(['repeat']);
    expect(dueReminders(r, 4, 17 * 60)).toEqual([]);
    const off = normalizeReminders({ checkin: { enabled: false, day: 5, time: '17:00' } });
    expect(dueReminders(off, 5, 17 * 60)).toEqual([]);
    // 17:30 — первый часовой запуск после него, в 18:00.
    const half = normalizeReminders({ checkin: { enabled: true, day: 5, time: '17:30' } });
    expect(dueReminders(half, 5, 17 * 60)).toEqual([]);
    expect(dueReminders(half, 5, 18 * 60)).toEqual(['checkin']);
  });

  it('часы Душанбе: UTC+5', () => {
    expect(dushanbeClock(new Date('2026-11-27T12:00:00Z'))).toEqual({ date: '2026-11-27', dow: 5, minutes: 17 * 60 });
    expect(dushanbeClock(new Date('2026-11-29T19:30:00Z'))).toEqual({ date: '2026-11-30', dow: 1, minutes: 30 });
  });
});

describe('ceo.logic — неделя по Душанбе', () => {
  it('задача, созданная в воскресенье в 23:30 по Душанбе, — в этой неделе, а не в следующей', () => {
    const sunday2330 = new Date('2026-11-29T18:30:00Z');
    expect(weekOfInstant(sunday2330)).toBe('2026-11-23');
    const b = weekBounds('2026-11-23');
    expect(b).toEqual({ from: '2026-11-23T00:00:00+05:00', to: '2026-11-29T23:59:59.999+05:00' });
    expect(sunday2330.getTime()).toBeGreaterThanOrEqual(Date.parse(b.from));
    expect(sunday2330.getTime()).toBeLessThanOrEqual(Date.parse(b.to));
    // Понедельник 00:10 по Душанбе — уже следующая неделя.
    const monday0010 = new Date('2026-11-29T19:10:00Z');
    expect(weekOfInstant(monday0010)).toBe('2026-11-30');
    expect(monday0010.getTime()).toBeGreaterThan(Date.parse(b.to));
  });

  it('понедельник из любой даты; неверная дата — null', () => {
    expect(mondayOf('2026-11-26')).toBe('2026-11-23');
    expect(mondayOf('2026-11-23')).toBe('2026-11-23');
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
    expect(mondayOf('2026-02-30')).toBeNull();
    expect(mondayOf('завтра')).toBeNull();
    expect(mondayOf(undefined)).toBeNull();
  });

  it('недель подряд с чек-ином', () => {
    const sent = ['2026-11-16', '2026-11-09', '2026-11-02', '2026-10-19'];
    expect(checkinStreak(sent, '2026-11-23')).toBe(3);
    expect(checkinStreak(['2026-11-23', ...sent], '2026-11-23')).toBe(4);
    expect(checkinStreak(['2026-11-09'], '2026-11-23')).toBe(0);
  });

  it('предупреждение: часы на стратегию больше рабочих — не ошибка', () => {
    expect(weekWarnings({ strategyHours: 50, workHours: 40 })).toHaveLength(1);
    expect(weekWarnings({ strategyHours: 40, workHours: 40 })).toEqual([]);
    expect(weekWarnings({ strategyHours: 10, workHours: null })).toEqual([]);
  });
});

describe('ceo.logic — авто-значения (§6)', () => {
  const F = 'founder-1';
  const now = new Date('2026-11-26T12:00:00Z');
  const meeting = (id: string, extra: Partial<Parameters<typeof classifyOneOnOnes>[0][number]>) => ({
    id, title: `Встреча ${id}`, deadline: '2026-11-24T06:00:00Z', status: 'new',
    createdById: F, assigneeId: 'x', assigneeIds: [] as string[], ...extra,
  });

  it('1:1 — основатель и ровно один другой человек; отменённые запланированы, но не проведены', () => {
    const list = classifyOneOnOnes([
      meeting('a', {}),
      meeting('b', { status: 'cancelled' }),
      meeting('c', { deadline: '2026-11-27T06:00:00Z' }),
      meeting('d', { createdById: 'y', assigneeId: F, assigneeIds: [F, 'z'] }),
      meeting('e', { assigneeId: F }),
      meeting('f', { createdById: 'x', assigneeId: null, assigneeIds: [F] }),
      meeting('g', { createdById: 'y', assigneeId: 'z' }),
    ], F, now);
    expect(list.map(m => m.id).sort()).toEqual(['a', 'b', 'c', 'f']);
    const held = Object.fromEntries(list.map(m => [m.id, m.held]));
    expect(held).toEqual({ a: true, b: false, c: false, f: true });
    expect(list.find(m => m.id === 'f')!.otherId).toBe('x');
  });

  it('пожары: минус «не пожар», плюс добавленные вручную', () => {
    const items = [{ id: '1' }, { id: '2' }, { id: '3' }];
    expect(firesCount(items, ['2'], 2)).toBe(4);
    expect(firesCount(items, [], 0)).toBe(3);
    expect(firesCount([], [], 0)).toBe(0);
  });

  it('рабочие часы — по правилам «Смен»: дни отдельно, обед до 60 мин в счёт, итог с шагом 0,5', () => {
    const rows = [
      { day: '2026-11-23', startedAt: '2026-11-23T04:00:00Z', endedAt: '2026-11-23T08:00:00Z', pauseKind: 'lunch' },
      { day: '2026-11-23', startedAt: '2026-11-23T09:00:00Z', endedAt: '2026-11-23T13:00:00Z', pauseKind: null },
      { day: '2026-11-24', startedAt: '2026-11-24T04:00:00Z', endedAt: '2026-11-24T07:20:00Z', pauseKind: null },
    ];
    const r = weekShiftHours(rows, now.getTime());
    // 540 + 200 = 740 мин = 12,33 ч → 12,5
    expect(r.hours).toBe(12.5);
    expect(r.days.map(d => [d.id, d.hours])).toEqual([['2026-11-23', 9], ['2026-11-24', 3.5]]);
    expect(weekShiftHours([], now.getTime())).toEqual({ hours: null, days: [] });
  });

  it('округление до 0,5', () => {
    expect(roundHalf(12.24)).toBe(12);
    expect(roundHalf(12.25)).toBe(12.5);
    expect(roundHalf(12.74)).toBe(12.5);
    expect(roundHalf(12.75)).toBe(13);
  });
});
