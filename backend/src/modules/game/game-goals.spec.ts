// «Личное развитие» в игре (05.12.2026): чистая логика целей.
import {
  archiveDenial, checkinDenial, cleanGoalInput, cleanReason, dayStreak, decideDenial, goalStage, initialStatus,
  openLimitError, toGoal, GOAL_TEXTS,
} from './game-goals.service';
import type { GoalRow } from './game-goals.service';
import { GOAL_LIMITS, GOAL_STAGE_LABELS, GOAL_XP } from './game-goals.types';

const founder = { id: 'f1', role: 'founder', isActive: true };
const worker = { id: 'u1', role: 'smm_specialist', isActive: true };

describe('goalStage — дом от отметок', () => {
  it('нет отметок — участок, набрал цель — флаг', () => {
    expect(goalStage(0, 21)).toBe(0);
    expect(goalStage(21, 21)).toBe(5);
    expect(goalStage(30, 21)).toBe(5);
  });

  it('между ними — по четвертям пути: фундамент, стены, крыша, почти готово', () => {
    expect(goalStage(1, 7)).toBe(1);
    expect(goalStage(2, 7)).toBe(2);
    expect(goalStage(4, 7)).toBe(3);
    expect(goalStage(6, 7)).toBe(4);
    expect(goalStage(22, 90)).toBe(1);
    expect(goalStage(23, 90)).toBe(2);
    expect(goalStage(89, 90)).toBe(4);
  });

  it('мусор на входе не ломает', () => {
    expect(goalStage(NaN, 10)).toBe(0);
    expect(goalStage(-3, 10)).toBe(0);
    expect(goalStage(1, 0)).toBe(5);
  });

  it('у каждой стадии есть подпись', () => {
    expect(GOAL_STAGE_LABELS[0]).toBe('Участок');
    expect(GOAL_STAGE_LABELS[5]).toBe('Флаг');
  });
});

describe('dayStreak — дней подряд', () => {
  it('от сегодня, если отмечено', () => {
    expect(dayStreak(['2026-12-03', '2026-12-04', '2026-12-05'], '2026-12-05')).toBe(3);
  });

  it('сегодня ещё не отмечено — серия от вчера не сгорает', () => {
    expect(dayStreak(['2026-12-03', '2026-12-04'], '2026-12-05')).toBe(2);
  });

  it('пропуск — серия обрывается', () => {
    expect(dayStreak(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05'], '2026-12-05')).toBe(2);
    expect(dayStreak(['2026-12-01'], '2026-12-05')).toBe(0);
    expect(dayStreak([], '2026-12-05')).toBe(0);
  });

  it('через границу месяца', () => {
    expect(dayStreak(['2026-11-30', '2026-12-01'], '2026-12-01')).toBe(2);
  });
});

describe('cleanGoalInput — лимиты новой цели', () => {
  it('нормальная цель проходит, пробелы схлопнуты', () => {
    expect(cleanGoalInput({ title: '  читать   20 минут ', kind: 'personal', targetDays: 21 }))
      .toEqual({ value: { title: 'читать 20 минут', kind: 'personal', targetDays: 21 } });
    expect(cleanGoalInput({ title: 'Изучить рекламу Instagram', kind: 'business', targetDays: 7 }))
      .toEqual({ value: { title: 'Изучить рекламу Instagram', kind: 'business', targetDays: 7 } });
  });

  it('заголовок: пустой — нет, до 80 символов — да, 81 — нет', () => {
    expect('error' in cleanGoalInput({ title: '   ', kind: 'personal', targetDays: 21 })).toBe(true);
    expect('value' in cleanGoalInput({ title: 'я'.repeat(GOAL_LIMITS.titleMax), kind: 'personal', targetDays: 21 })).toBe(true);
    expect('error' in cleanGoalInput({ title: 'я'.repeat(GOAL_LIMITS.titleMax + 1), kind: 'personal', targetDays: 21 })).toBe(true);
  });

  it('целевое число дней 7–90, только целое', () => {
    const days = (n: unknown) => 'value' in cleanGoalInput({ title: 'спорт', kind: 'personal', targetDays: n });
    expect(days(7)).toBe(true);
    expect(days(90)).toBe(true);
    expect(days(6)).toBe(false);
    expect(days(91)).toBe(false);
    expect(days(10.5)).toBe(false);
    expect(days('abc')).toBe(false);
  });

  it('вид — только личная или по бизнесу', () => {
    expect('error' in cleanGoalInput({ title: 'спорт', kind: 'other', targetDays: 21 })).toBe(true);
    expect('error' in cleanGoalInput(null)).toBe(true);
  });

  it('причина отказа: пустая — null, длинная обрезана', () => {
    expect(cleanReason('   ')).toBeNull();
    expect(cleanReason(undefined)).toBeNull();
    expect(cleanReason(' слишком   общая ')).toBe('слишком общая');
    expect(Array.from(cleanReason('x'.repeat(500)) || '').length).toBe(GOAL_LIMITS.reasonMax);
  });
});

describe('лимит открытых целей и старт', () => {
  it('до 3 целей в работе', () => {
    expect(openLimitError(0)).toBeNull();
    expect(openLimitError(2)).toBeNull();
    expect(openLimitError(3)).toMatch(/3 цели/);
    expect(openLimitError(5)).toMatch(/3 цели/);
  });

  it('у основателя цель сразу активна, у сотрудника — ждёт одобрения', () => {
    expect(initialStatus(founder)).toBe('active');
    expect(initialStatus(worker)).toBe('pending');
    // Основатель под «Войти как» — это уже не он.
    expect(initialStatus({ ...founder, impersonatorId: 'x' })).toBe('pending');
  });

  it('опыт: +5 за отметку, +50 за флаг', () => {
    expect(GOAL_XP).toEqual({ checkin: 5, done: 50 });
  });
});

describe('checkinDenial — одна отметка в день, только автор и только активная', () => {
  const goal = { userId: 'u1', status: 'active' as const };

  it('автор, активная, сегодня не отмечено — можно', () => {
    expect(checkinDenial(goal, 'u1', false)).toBeNull();
  });

  it('второй раз за день — нет', () => {
    expect(checkinDenial(goal, 'u1', true)).toEqual({ status: 400, text: GOAL_TEXTS.checkedToday });
  });

  it('чужую цель отметить нельзя — даже основателю', () => {
    expect(checkinDenial(goal, 'f1', false)).toEqual({ status: 403, text: GOAL_TEXTS.notOwner });
  });

  it('ждёт одобрения, выполнена, отклонена, в архиве — нельзя', () => {
    expect(checkinDenial({ userId: 'u1', status: 'pending' }, 'u1', false)?.text).toBe(GOAL_TEXTS.pending);
    expect(checkinDenial({ userId: 'u1', status: 'done' }, 'u1', false)?.text).toBe(GOAL_TEXTS.done);
    expect(checkinDenial({ userId: 'u1', status: 'rejected' }, 'u1', false)?.text).toBe(GOAL_TEXTS.rejected);
    expect(checkinDenial({ userId: 'u1', status: 'archived' }, 'u1', false)?.text).toBe(GOAL_TEXTS.archived);
  });
});

describe('decideDenial — право одобрения', () => {
  it('основатель одобряет ждущую', () => {
    expect(decideDenial(founder, { status: 'pending' })).toBeNull();
  });

  it('сотрудник и основатель под «Войти как» — 403', () => {
    expect(decideDenial(worker, { status: 'pending' })?.status).toBe(403);
    expect(decideDenial({ ...founder, impersonatorId: 'x' }, { status: 'pending' })?.status).toBe(403);
    expect(decideDenial(null, { status: 'pending' })?.status).toBe(403);
    expect(decideDenial({ ...founder, isActive: false }, { status: 'pending' })?.status).toBe(403);
  });

  it('уже решённую — нет, несуществующую — 404', () => {
    expect(decideDenial(founder, { status: 'active' })).toEqual({ status: 400, text: GOAL_TEXTS.decided });
    expect(decideDenial(founder, { status: 'rejected' })?.status).toBe(400);
    expect(decideDenial(founder, null)?.status).toBe(404);
  });

  it('сотруднику 403 раньше, чем 404: чужие цели не прощупать', () => {
    expect(decideDenial(worker, null)?.status).toBe(403);
  });
});

describe('archiveDenial — убрать цель', () => {
  it('автор и основатель — да, другой сотрудник — нет', () => {
    expect(archiveDenial(worker, { userId: 'u1', status: 'active' })).toBeNull();
    expect(archiveDenial(founder, { userId: 'u1', status: 'pending' })).toBeNull();
    expect(archiveDenial({ id: 'u2', role: 'developer', isActive: true }, { userId: 'u1', status: 'active' })?.status).toBe(403);
  });

  it('уже в архиве — нет, нет цели — 404', () => {
    expect(archiveDenial(worker, { userId: 'u1', status: 'archived' })?.status).toBe(400);
    expect(archiveDenial(worker, null)?.status).toBe(404);
  });
});

describe('toGoal — ответ API', () => {
  const row: GoalRow = {
    id: 'g1', userId: 'u1', userName: 'Бобоев Мухаммад', title: 'Английский', kind: 'personal', targetDays: 7,
    status: 'active', reason: null, createdAt: '2026-12-01T05:00:00.000Z', approvedAt: '2026-12-01T06:00:00.000Z',
  };

  it('считает отметки, сегодня, серию и стадию; имя — без фамилии', () => {
    const g = toGoal(row, ['2026-12-02', '2026-12-03', '2026-12-04'], '2026-12-04');
    expect(g).toMatchObject({ checkins: 3, checkedToday: true, streak: 3, stage: 2, kind: 'personal' });
    expect(g.userName).toBe('Мухаммад');
  });

  it('без отметок — участок, не отмечено', () => {
    const g = toGoal({ ...row, userName: null, kind: 'weird' }, [], '2026-12-04');
    expect(g).toMatchObject({ checkins: 0, checkedToday: false, streak: 0, stage: 0, kind: 'personal', userName: 'Сотрудник' });
  });
});
