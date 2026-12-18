// Общие формы справочников «Финансов»: Проект, Сотрудник, Аренда/подписка, Долг.
// Раньше жили в двух расходящихся копиях (страницы направлений + Настройки).
// Все формы: FinModal (Escape/фокус/aria), busy-guard от даблкликов, apiErr.
import { useEffect, useId, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { apiErr, todayISO, currentYm, monthLabel, money, INCOME_GROUPS, parseAmount, shiftYm } from './finlib';
import { FinModal, finConfirm, invalidateFinanceAll } from './FinKit';
import type { FinProject, FinEmployee, FinSubscription, FinDebt } from './types';
import { financeApi, smmPaymentsApi, usersApi } from '@/services/api.service';
import { useSmmManagers } from './SmmManagerCell';
import { firstLastName } from '@/lib/name';
import { exactSmmProject, freeSmmProjects, suggestFor } from './smmSuggest';
import { FIRST_PERIOD_ERRORS, firstPeriodLabel, firstPeriodRange, monthGen, payDayOf } from './smmFirstPeriod';

// QA 17.12.2026: непонятная сумма («1234,567», «0.125», «-500») раньше молча
// сохранялась нулём (`parseAmount(s) || 0`). Теперь: пусто — как раньше 0,
// не разобрали или минус — поле красное, «Сохранить» недоступна.
function amountOf(s: string): number | null {
  if (!String(s ?? '').trim()) return 0;
  const v = parseAmount(s);
  return Number.isFinite(v) && v >= 0 ? v : null;
}
const num = (s: string) => amountOf(s) ?? 0;
const badAmount = (s: string) => amountOf(s) === null;
const BAD_AMOUNT = 'Не понял сумму';
const BAD_BORDER: CSSProperties = { borderColor: 'var(--red)' };

/** Поле суммы: непонятное число — красная рамка и подсказка «Не понял сумму». */
function AmountInput({ id, value, onChange, placeholder, ariaLabel, style, hint = true, describedBy, invalid }: {
  value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel?: string;
  style?: CSSProperties; hint?: boolean;
  /** id поля — для видимой подписи <label htmlFor> (18.12.2026). */
  id?: string;
  /** Подсказки под полем (id через пробел) — читаются вместе с полем. */
  describedBy?: string;
  /** Сумма понятна, но не подходит (больше тарифа, 18.12.2026) — красная
   *  рамка; текст ошибки — в describedBy. */
  invalid?: boolean;
}) {
  const hintId = useId();
  const bad = badAmount(value);
  const described = [describedBy, bad && hint ? hintId : null].filter(Boolean).join(' ');
  return (
    <>
      <input id={id} inputMode="decimal" value={value} placeholder={placeholder} aria-label={ariaLabel}
        aria-invalid={bad || invalid || undefined} aria-describedby={described || undefined}
        style={bad || invalid ? { ...style, ...BAD_BORDER } : style}
        onChange={(e) => onChange(e.target.value)} />
      {bad && hint && <span id={hintId} className="mini neg">{BAD_AMOUNT}</span>}
    </>
  );
}

/** Кнопка «Удалить» в футере формы (только при редактировании). */
function DeleteButton({ label, confirmText, busy, onDelete }: {
  label?: string; confirmText: string; busy: boolean; onDelete: () => void;
}) {
  return (
    <button className="btn danger" style={{ marginRight: 'auto' }} disabled={busy}
      onClick={async () => { if (await finConfirm(confirmText, { danger: true, confirmLabel: 'Удалить' })) onDelete(); }}>
      {label ?? 'Удалить'}
    </button>
  );
}

const PROJECT_STATUS: Record<string, string> = {
  lead: 'Лид', active: 'Активный', paused: 'На паузе', done: 'Завершён', archived: 'Архив',
};

/** Дата записи истории: «2 дек. 2026, 11:20». */
function historyAt(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const ddmmyyyy = (v: any) => (v ? String(v).slice(0, 10).split('-').reverse().join('.') : '—');
/** «20 дек.» — дата без года для истории проекта (18.12.2026). */
const dayShort = (v: any) => {
  const d = new Date(`${String(v ?? '').slice(0, 10)}T00:00:00`);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
};

/** Одна правка карточки проекта человеческим языком. */
export function projectChangeText(c: { field: string; from: any; to: any; fromYm?: string | null }): string {
  const dirLabel = (v: any) => INCOME_GROUPS.find((g) => g.key === v)?.label ?? String(v ?? '—');
  const months = (v: any) => (v == null ? 'бессрочно' : `${v} мес.`);
  switch (c.field) {
    case 'created': return `Проект добавлен${Number(c.to) > 0 ? ` · тариф ${money(Number(c.to))}` : ''}`;
    case 'name': return `Название: ${c.from ?? '—'} → ${c.to ?? '—'}`;
    case 'direction': return `Направление: ${dirLabel(c.from)} → ${dirLabel(c.to)}`;
    case 'tariff': return `Тариф: ${money(Number(c.from) || 0)} → ${money(Number(c.to) || 0)}${c.fromYm ? ` · с ${monthLabel(c.fromYm, true)}` : ''}`;
    case 'contractDate': return `Дата контракта: ${ddmmyyyy(c.from)} → ${ddmmyyyy(c.to)}`;
    case 'status': return `Статус: ${PROJECT_STATUS[c.from] ?? c.from ?? '—'} → ${PROJECT_STATUS[c.to] ?? c.to ?? '—'}`;
    case 'archived': return c.to ? 'Убран в архив' : 'Возвращён из архива';
    case 'retentionMonths': return `Срок работы: ${months(c.from)} → ${months(c.to)}`;
    case 'multiMonth': return `Оплата по месяцам: ${c.to ? 'да' : 'нет'}`;
    case 'note': return 'Заметка изменена';
    // Этапы-доработки проекта разработки (03.12.2026).
    case 'stageAdded': return `Новый этап: ${c.to ?? ''}`;
    case 'stageChanged': return `Этап изменён: ${c.from ?? ''} → ${c.to ?? ''}`;
    case 'stageRemoved': return `Этап удалён: ${c.from ?? ''}`;
    // Оплата SMM вперёд на несколько месяцев (17.12.2026).
    case 'prepaid': return `Оплата вперёд: ${c.to ?? ''}`;
    case 'prepaidCancelled': return `Оплата вперёд отменена: ${c.from ?? ''}`;
    // SMM: первый неполный месяц и день, когда ждём деньги (18.12.2026).
    case 'firstPeriodAmount': return Number(c.to) > 0 ? `Первый неполный месяц: ${money(Number(c.to))}` : 'Первый неполный месяц убран';
    case 'firstDueDate': return c.to ? `Ждём первую оплату: ${dayShort(c.to)}` : 'Ждём первую оплату: в день договора';
    case 'payDay': return Number(c.to) > 0 ? `Дальше ждём оплату: ${Number(c.to)}-го числа` : 'Дальше ждём оплату: от даты прошлой оплаты';
    default: return c.field;
  }
}

/** История изменений проекта (02.12.2026): кто, когда и что поменял. */
function ProjectHistory({ projectId }: { projectId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['finance', 'projectHistory', projectId],
    queryFn: () => financeApi.projectHistory(projectId),
  });
  const items: any[] = data?.history ?? [];
  return (
    <details className="fin-proj-history">
      <summary>История изменений{items.length ? ` · ${items.length}` : ''}</summary>
      {isLoading ? <p className="mini muted">Загружаю…</p>
        : isError ? <p className="mini muted">Не удалось загрузить историю.</p>
        : !items.length ? <p className="mini muted">Изменений пока нет — записываем со 2 декабря 2026.</p>
        : (
          <ul>
            {items.map((h, i) => (
              <li key={`${h.at}-${i}`}>
                {/* Кто изменил — имя и фамилия без отчества (18.12.2026). */}
                <span className="mini muted">{historyAt(h.at)}{h.byName ? ` · ${firstLastName(h.byName)}` : ''}</span>
                {(h.changes || []).map((c: any, j: number) => <span key={j}>{projectChangeText(c)}</span>)}
              </li>
            ))}
          </ul>
        )}
    </details>
  );
}

/** Дни для «Дальше — каждый месяц». */
const PAY_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/** Сервер не смог поставить план первого месяца (ревью 18.12.2026): в месяце
 *  несколько ожидаемых оплат или договор перенесли в месяц, где план уже есть, —
 *  карточка сохранена, план владелец правит сам. */
export const FIRST_PLAN_SKIPPED = 'Карточка сохранена, но ожидаемую оплату первого месяца поправить не удалось: в месяце несколько оплат. Проверьте её в «Планировании»';
function warnFirstPlan(res: any) {
  if (res?.firstPeriodPlan === 'skipped') toast(FIRST_PLAN_SKIPPED, { duration: 8000 });
}

/** Проект/клиент. direction без возможности смены — со страниц направлений. */
export function ProjectFormModal({ project, direction, paidLife, onClose }: {
  project?: FinProject; direction?: string;
  /** Сколько клиент уже заплатил (строка «Доход → SMM»): есть оплаты —
   *  «Ждём оплату» не показываем (18.12.2026). */
  paidLife?: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const isEdit = !!project;
  const [name, setName] = useState(project?.name ?? '');
  const [dir, setDir] = useState(project?.direction ?? direction ?? 'smm');
  const [tariff, setTariff] = useState(project != null ? String(project.tariff ?? '') : '');
  // Со страницы направления новый проект чаще заводят в день подписания.
  const [contractDate, setContractDate] = useState(project ? (project.contractDate ?? '') : (direction ? todayISO() : ''));
  const [multiMonth, setMultiMonth] = useState(!!project?.multiMonth);
  // Ориентировочный срок сотрудничества (мес.). '' = «Бессрочно». Новый проект — 6.
  const [retentionMonths, setRetentionMonths] = useState<string>(
    project ? (project.retentionMonths != null ? String(project.retentionMonths) : '') : '6');
  const [status, setStatus] = useState(project?.status ?? 'active');
  const [busy, setBusy] = useState(false);
  // Проекты SMM, которых нет в «Финансах», — подсказки названия нового
  // клиента SMM (решение владельца 18.12.2026). Выбранный — связываем.
  const smmSuggest = !isEdit && dir === 'smm';
  const smmLinks = useSmmManagers(smmSuggest);
  const freeSmm = smmSuggest ? freeSmmProjects(smmLinks?.projects) : [];
  const shownSmm = suggestFor(freeSmm, name);
  const linkTo = exactSmmProject(freeSmm, name);
  const suggestLabelId = useId();
  // SMM: первый неполный месяц и день, когда ждём деньги (решение владельца
  // 18.12.2026: «договор заключён в один день, а деньги получим в другой»).
  // Пустые поля — как раньше: срок по дню договора, сумма — тариф.
  const initFirstDue = project?.firstDueDate ? String(project.firstDueDate).slice(0, 10) : '';
  const initFirstAmount = Number(project?.firstPeriodAmount) > 0 ? Number(project!.firstPeriodAmount) : null;
  const initPayDay = project ? payDayOf(project) : null;
  // Дата первой оплаты, совпавшая с датой договора, — то же, что пусто (как в save):
  // иначе правка одного названия слала бы firstDueDate: null (ревью 18.12.2026).
  const initFirstDueSent = initFirstDue && initFirstDue !== String(project?.contractDate ?? '').slice(0, 10) ? initFirstDue : null;
  const [firstDue, setFirstDue] = useState(initFirstDue);
  const [payDay, setPayDay] = useState(initPayDay != null ? String(initPayDay) : '');
  const [firstOn, setFirstOn] = useState(initFirstAmount !== null);
  const [firstAmount, setFirstAmount] = useState(initFirstAmount !== null ? String(initFirstAmount) : '');
  // Клиент уже платил — первая оплата позади, «Ждём оплату» не нужна. Из
  // «Настроек» сумма оплат не приходит (paidLife) — смотрим полученные планы
  // проекта (ревью 18.12.2026).
  const needPlans = isEdit && dir === 'smm' && paidLife === undefined && !project?.cycleAnchor;
  const plansQ = useQuery({
    queryKey: ['finance', 'planned-payments', { projectId: project?.id }],
    queryFn: () => financeApi.plannedPayments({ projectId: project!.id }),
    enabled: needPlans,
  });
  const paidByPlans = needPlans && Array.isArray(plansQ.data)
    && plansQ.data.some((x: any) => x?.projectId === project?.id && x?.status === 'received');
  const hasPaid = !!project?.cycleAnchor || (Number(paidLife) || 0) > 0 || paidByPlans;
  // Первый месяц — при любой дате договора (с 1-го — тоже: скидка на первый
  // месяц, 18.12.2026). Дату договора стёрли — сумму не теряем: просим дату.
  const range = dir === 'smm' ? firstPeriodRange({ tariff: num(tariff), contractDate }) : null;
  const firstUsed = dir === 'smm' && firstOn;
  const firstAmountEmpty = firstUsed && !(num(firstAmount) > 0) && !badAmount(firstAmount);
  // Ревью 18.12.2026: опечатка 41 500 вместо 4 150 — больше тарифа, не сохраняем.
  const firstAmountOver = firstUsed && !badAmount(firstAmount) && num(firstAmount) > num(tariff) + 0.005;
  const firstAmountBad = firstUsed && (badAmount(firstAmount) || !(num(firstAmount) > 0) || firstAmountOver);
  // «Ждём оплату», которая уйдёт на сервер: скрытое поле — прежнее значение.
  const sentFirstDue = hasPaid ? (initFirstDueSent ?? '') : firstDue;
  const firstDueEarly = dir === 'smm' && !!sentFirstDue && !!contractDate && sentFirstDue < contractDate;
  // Поля первого месяца без даты договора не действуют — просим дату.
  const needContract = dir === 'smm' && !contractDate
    && (firstUsed || !!sentFirstDue || payDay !== '');
  const firstRulesBad = firstAmountBad || firstDueEarly || needContract;
  // Ревью 18.12.2026: с суммой первого месяца или своей «Ждём оплату» месяцы
  // дальше календарные — без дня оплаты ждём в день договора (как на сервере,
  // monthlyDueDay), а не «от даты прошлой оплаты».
  const contractDay = /^\d{4}-\d{2}-\d{2}$/.test(contractDate) ? Number(contractDate.slice(8, 10)) : null;
  const byContractDay = dir === 'smm' && contractDay !== null
    && (firstUsed || (!!sentFirstDue && sentFirstDue !== contractDate));
  const contractId = useId();
  const contractErrId = useId();
  const firstDueId = useId();
  const firstDueHintId = useId();
  const firstDueErrId = useId();
  const payDayId = useId();
  const firstAmountId = useId();
  const firstNextId = useId();
  const firstErrId = useId();
  const firstOverId = useId();
  // Значения, с которыми форма открылась, — в том же виде, что уйдут на сервер.
  const [initialValues] = useState<Record<string, unknown>>(() => {
    const d = project?.direction ?? direction ?? 'smm';
    const rm = project ? (project.retentionMonths != null ? String(project.retentionMonths) : '') : '6';
    return {
      name: (project?.name ?? '').trim(), direction: d, tariff: num(project != null ? String(project.tariff ?? '') : ''),
      contractDate: (project ? (project.contractDate ?? '') : '') || null,
      multiMonth: d === 'design' ? !!project?.multiMonth : false,
      retentionMonths: (d === 'smm' || d === 'maintenance') ? (rm === '' ? null : Number(rm)) : null,
      status: project?.status ?? 'active',
      firstDueDate: initFirstDueSent,
      firstPeriodAmount: initFirstAmount,
      payDay: initPayDay,
    };
  });

  const tariffBad = badAmount(tariff);
  async function save() {
    if (!name.trim() || tariffBad || firstRulesBad || busy) return;
    setBusy(true);
    try {
      const recurring = dir === 'smm' || dir === 'maintenance';
      const p: any = {
        name: name.trim(), direction: dir, tariff: num(tariff),
        contractDate: contractDate || null,
        multiMonth: dir === 'design' ? multiMonth : false,
        retentionMonths: recurring ? (retentionMonths === '' ? null : Number(retentionMonths)) : null,
        status,
      };
      if (dir === 'smm') {
        // «Ждём оплату» = дата договора — то же, что пусто: не шлём дату.
        // Клиент уже платил — поле скрыто, значение не трогаем.
        p.firstDueDate = hasPaid ? initialValues.firstDueDate
          : (firstDue && firstDue !== contractDate ? firstDue : null);
        p.firstPeriodAmount = firstUsed ? num(firstAmount) : null;
        p.payDay = payDay === '' ? null : Number(payDay);
        // Новый проект без этих настроек — без лишних полей в запросе.
        if (!isEdit) for (const k of ['firstDueDate', 'firstPeriodAmount', 'payDay']) if (p[k] == null) delete p[k];
      }
      if (isEdit) {
        // Правка — только изменённые поля (14.11.2026). Строки таблиц «Дохода»
        // открывают форму с неполным проектом (без срока и статуса): раньше
        // правка тарифа делала клиента «бессрочным», снимала паузу и
        // сбрасывала дату цикла оплаты (сервер сбрасывает её при новой дате договора).
        for (const k of Object.keys(p)) if (p[k] === initialValues[k]) delete p[k];
        if (Object.keys(p).length) warnFirstPlan(await financeApi.updateProject(project.id, p));
      } else {
        const created = await financeApi.createProject(p);
        warnFirstPlan(created);
        // Связь с проектом SMM — сразу, а не только по названию: так она
        // держится и после переименования одного из них.
        if (linkTo && created?.id) {
          try { await smmPaymentsApi.linkClient(created.id, linkTo.id); }
          catch (e) { toast.error(`Клиент добавлен, но не связан с проектом SMM: ${apiErr(e)}`); }
        }
      }
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  const dirLocked = !!direction;
  return (
    <FinModal title={isEdit ? 'Проект' : 'Новый проект'} onClose={onClose} width={460}
      footer={<>
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!name.trim() || tariffBad || firstRulesBad || busy} onClick={save}>{busy ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить'}</button>
      </>}>
      <div className="field"><label>Название</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></div>
      {shownSmm.length > 0 && (
        <div className="field fin-suggest">
          <span id={suggestLabelId} className="mini muted">Проекты SMM, которых нет в «Финансах»</span>
          <div className="fin-suggest-list" role="group" aria-labelledby={suggestLabelId}>
            {shownSmm.map((p) => (
              <button key={p.id} type="button" aria-pressed={linkTo?.id === p.id} onClick={() => setName(p.name)}>{p.name}</button>
            ))}
          </div>
        </div>
      )}
      <div className="form-grid">
        <div className="field"><label>Направление</label>
          <select value={dir} disabled={dirLocked} onChange={(e) => setDir(e.target.value)}>
            {INCOME_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
          </select>
        </div>
        <div className="field"><label>Тариф / сумма</label><AmountInput ariaLabel="Тариф / сумма" value={tariff} onChange={setTariff} /></div>
      </div>
      {isEdit && dir === 'smm' && num(tariff) !== initialValues.tariff && num(tariff) > 0 && (
        <p className="mini muted" style={{ margin: '-4px 0 0' }}>
          Новый тариф — с первого месяца, за который ещё не платили: ожидаемая оплата пересчитается. Оплаченные месяцы остаются по старому тарифу.
        </p>
      )}
      <div className="form-grid">
        <div className="field"><label htmlFor={contractId}>Дата контракта</label>
          {/* Без даты договора первый месяц и день оплаты не действуют (18.12.2026). */}
          <input id={contractId} type="date" value={contractDate} onChange={(e) => setContractDate(e.target.value)}
            aria-invalid={needContract || (hasPaid && firstDueEarly) || undefined}
            aria-describedby={needContract || (hasPaid && firstDueEarly) ? contractErrId : undefined}
            style={needContract || (hasPaid && firstDueEarly) ? BAD_BORDER : undefined} />
          {needContract && <span id={contractErrId} className="mini neg">Укажите дату контракта — от неё считается первый месяц</span>}
          {!needContract && hasPaid && firstDueEarly && <span id={contractErrId} className="mini neg">{FIRST_PERIOD_ERRORS.dueBeforeContract}</span>}
        </div>
        <div className="field"><label>Статус</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="lead">Лид</option><option value="active">Активный</option>
            <option value="paused">На паузе</option><option value="done">Завершён</option>
            {status === 'archived' && <option value="archived">Архив</option>}
          </select>
        </div>
      </div>
      {dir === 'smm' && (
        <>
          <div className="form-grid">
            {!hasPaid && (
              <div className="field">
                <label htmlFor={firstDueId}>Ждём оплату</label>
                {/* Пусто — день договора: поле показывает его, пока не выбрали другой. */}
                <input id={firstDueId} type="date" value={firstDue || contractDate}
                  aria-invalid={firstDueEarly || undefined}
                  aria-describedby={firstDueEarly ? `${firstDueErrId} ${firstDueHintId}` : firstDueHintId}
                  style={firstDueEarly ? BAD_BORDER : undefined}
                  onChange={(e) => setFirstDue(e.target.value)} />
                {/* Ревью 18.12.2026: срок первой оплаты не раньше договора. */}
                {firstDueEarly && <span id={firstDueErrId} className="mini neg">{FIRST_PERIOD_ERRORS.dueBeforeContract}</span>}
                <span id={firstDueHintId} className="mini muted">Дата договора и день, когда ждём деньги, могут отличаться</span>
              </div>
            )}
            <div className="field">
              <label htmlFor={payDayId}>Дальше — каждый месяц</label>
              <select id={payDayId} value={payDay} onChange={(e) => setPayDay(e.target.value)}>
                {/* 18.12.2026: короткие подписи — длинные обрезались в узком списке
                    («в день договора — 1…»). */}
                <option value="">{byContractDay ? `${contractDay}-го (договор)` : 'от прошлой оплаты'}</option>
                {PAY_DAYS.map((d) => <option key={d} value={String(d)}>{d}-го числа</option>)}
              </select>
            </div>
          </div>
          {range && (
            <div className="fin-first-period">
              <label className="flex fin-first-check">
                <input type="checkbox" checked={firstOn}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setFirstOn(on);
                    // По умолчанию — половина тарифа.
                    if (on && !firstAmount.trim() && range.half > 0) setFirstAmount(String(range.half));
                  }} />
                {/* Договор с 1-го — месяц полный, но своя сумма бывает (скидка). */}
                {range.days < range.monthDays ? 'Первый месяц неполный' : 'Первый месяц — другая сумма'}
              </label>
              {firstOn && (
                <div className="field">
                  <label htmlFor={firstAmountId}>За {firstPeriodLabel(range)}</label>
                  <AmountInput id={firstAmountId} value={firstAmount} onChange={setFirstAmount} invalid={firstAmountOver}
                    describedBy={[firstAmountEmpty ? firstErrId : null, firstAmountOver ? firstOverId : null, firstNextId].filter(Boolean).join(' ')} />
                  {firstAmountEmpty && <span id={firstErrId} className="mini neg">Укажите сумму за {firstPeriodLabel(range)}</span>}
                  {firstAmountOver && <span id={firstOverId} className="mini neg">Больше тарифа — первый месяц неполный</span>}
                  {range.half > 0 && (
                    <div className="fin-first-opts">
                      <button type="button" className="fin-inst-link" aria-pressed={num(firstAmount) === range.half}
                        onClick={() => setFirstAmount(String(range.half))}>половина — {money(range.half)}</button>
                      {range.days < range.monthDays && (
                        <button type="button" className="fin-inst-link" aria-pressed={num(firstAmount) === range.prorata}
                          onClick={() => setFirstAmount(String(range.prorata))}>по дням ({range.days} из {range.monthDays}) — {money(range.prorata)}</button>
                      )}
                    </div>
                  )}
                  <span id={firstNextId} className="mini muted">
                    С {monthGen(shiftYm(range.from.slice(0, 7), 1))} — {money(num(tariff))} в месяц, {payDay || contractDay}-го числа
                    {!payDay && ' (день договора)'}
                  </span>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {(dir === 'smm' || dir === 'maintenance') && (
        <div className="field"><label>Ориентировочно работаем</label>
          <select value={retentionMonths} onChange={(e) => setRetentionMonths(e.target.value)}>
            <option value="3">3 месяца</option>
            <option value="6">6 месяцев</option>
            <option value="12">12 месяцев</option>
            <option value="24">24 месяца</option>
            <option value="">Бессрочно</option>
          </select>
          <span className="mini muted">На этот срок планируем будущий доход в календаре (по тарифу, на день оплаты). «Бессрочно» — на 12 мес. вперёд.</span>
        </div>
      )}
      {dir === 'design' && (
        <label className="flex" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={multiMonth} onChange={(e) => setMultiMonth(e.target.checked)} style={{ width: 'auto' }} />
          Брендбук / логобук — оплата по месяцам
        </label>
      )}
      {isEdit && <ProjectHistory projectId={project.id} />}
    </FinModal>
  );
}

/** Сотрудник; categories — существующие группы ЗП для подсказки. */
export function EmployeeFormModal({ employee, initial, categories = [], onClose }: {
  employee?: FinEmployee;
  /** Заготовка новой строки: имя и аккаунт уже известны (из «Не видят свою зарплату»). */
  initial?: { name?: string; userId?: string; role?: string };
  categories?: string[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const isEdit = !!employee;
  const [name, setName] = useState(employee?.name ?? initial?.name ?? '');
  const [role, setRole] = useState(employee?.role ?? initial?.role ?? '');
  // Учётная запись: по ней сотрудник видит свою зарплату в личном профиле.
  // Без привязки строка ведомости ничья — в профиле ЗП не появится.
  const [userId, setUserId] = useState(employee?.userId ?? initial?.userId ?? '');
  const { data: crmUsers } = useQuery({ queryKey: ['users'], queryFn: () => usersApi.list() });
  const [category, setCategory] = useState(employee?.category ?? '');
  const [hireDate, setHireDate] = useState(employee?.hireDate ?? '');
  const [terminationDate, setTerminationDate] = useState(employee?.terminationDate ?? '');
  const [salary, setSalary] = useState(employee != null ? String(employee.salary ?? '') : '');
  const [salaryEffectiveYm, setSalaryEffectiveYm] = useState(currentYm());
  // План будущих окладов: строки на месяцы позже текущего. Инициализируем
  // из salaryHistory (будущие записи), сортируя по возрастанию месяца.
  const [plannedRows, setPlannedRows] = useState<{ ym: string; amount: string }[]>(() =>
    Object.entries(employee?.salaryHistory || {})
      .filter(([ym]) => ym > currentYm())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, amount]) => ({ ym, amount: String(amount) })),
  );
  const [status, setStatus] = useState<string>(employee?.status ?? 'active');
  const [busy, setBusy] = useState(false);
  const invalidEmploymentDates = !!terminationDate && !!hireDate && terminationDate < hireDate;

  const cur = currentYm();
  // Минимально допустимый месяц плана — следующий за текущим.
  const nextYm = (() => {
    const [y, m] = cur.split('-').map(Number);
    const d = new Date(y, m, 1); // m — 1-based; месяц в Date 0-based → следующий месяц
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })();
  // Валидация плана: заполненные строки должны быть будущими, без повторов, сумма > 0.
  const plannedIssue = (() => {
    const seen = new Set<string>();
    for (const r of plannedRows) {
      if (!r.ym && !r.amount) continue;
      if (!r.ym) return 'Выберите месяц для запланированного оклада.';
      if (r.ym <= cur) return 'Планировать можно только будущие месяцы.';
      if (seen.has(r.ym)) return 'Месяц не должен повторяться.';
      seen.add(r.ym);
      if (badAmount(r.amount)) return `${BAD_AMOUNT} в плане окладов.`;
      if (num(r.amount) <= 0) return 'Сумма должна быть больше нуля.';
    }
    return '';
  })();

  const salaryBad = badAmount(salary);
  async function save() {
    if (!name.trim() || salaryBad || plannedIssue || busy) return;
    setBusy(true);
    try {
      // Аванс из формы убран: авансы теперь помесячные — правятся прямо в
      // зарплатной ведомости за конкретный месяц.
      const salaryChanged = !isEdit || num(salary) !== Number(employee?.salary || 0);
      const p: any = {
        name: name.trim(), role: role.trim() || null, category: category.trim() || null,
        userId: userId || null,
        hireDate: hireDate || null,
        terminationDate: status === 'fired' ? terminationDate || null : null,
        salary: num(salary), status,
      };
      if (salaryChanged) p.salaryEffectiveYm = salaryEffectiveYm;
      // Оклад не трогали — не шлём его вовсе (27.11.2026). Форма, открытая из
      // ведомости прошлого месяца, могла показывать оклад ТОГО месяца: его
      // отправка молча возвращала сотруднику старый оклад с текущего месяца.
      else delete p.salary;
      // План будущих окладов — отправляем полный набор будущих месяцев
      // (пустой = очистить план). Бэкенд заменяет ими будущие ставки.
      const plannedSalaries: Record<string, number> = {};
      for (const r of plannedRows) {
        if (!r.ym) continue;
        plannedSalaries[r.ym] = num(r.amount);
      }
      p.plannedSalaries = plannedSalaries;
      if (isEdit) await financeApi.updateEmployee(employee.id, p);
      else await financeApi.createEmployee(p);
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!employee || busy) return;
    setBusy(true);
    try {
      await financeApi.removeEmployee(employee.id);
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  return (
    <FinModal title={isEdit ? 'Сотрудник' : 'Новый сотрудник'} onClose={onClose} width={460}
      footer={<>
        {isEdit && employee?.status !== 'fired' && (
          <DeleteButton label="Уволить" confirmText={`Уволить сотрудника «${employee!.name}»? История зарплаты и операций сохранится.`} busy={busy} onDelete={remove} />
        )}
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!name.trim() || invalidEmploymentDates || !!plannedIssue || salaryBad || busy} onClick={save}>{busy ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить'}</button>
      </>}>
      <div className="field"><label>ФИО</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="form-grid">
        <div className="field"><label>Должность</label><input value={role} onChange={(e) => setRole(e.target.value)} /></div>
        <div className="field"><label>Группа (категория ЗП)</label>
          <input list="fin-emp-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="SMM, Продажи…" />
          <datalist id="fin-emp-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
      </div>
      <div className="field">
        <label>Учётная запись в CRM</label>
        <select value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">— не привязана —</option>
          {(crmUsers || []).map((u: any) => (
            <option key={u.id} value={u.id}>{u.name}{u.email ? ` · ${u.email}` : ''}</option>
          ))}
        </select>
        <span className="mini muted">Сотрудник увидит свою зарплату в личном профиле.</span>
      </div>
      <div className="form-grid">
        <div className="field"><label>ЗП / мес</label><AmountInput ariaLabel="ЗП / мес" value={salary} onChange={setSalary} /></div>
        <div className="field"><label>Оклад действует с</label><input type="month" value={salaryEffectiveYm} onChange={(e) => setSalaryEffectiveYm(e.target.value)} /></div>
      </div>
      <div className="field">
        <label>План будущих окладов</label>
        <div className="fin-salary-history" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {plannedRows.length === 0 && (
            <span className="mini muted">Пока нет запланированных изменений.</span>
          )}
          {plannedRows.map((r, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="month" min={nextYm} value={r.ym} style={{ flex: 1 }}
                onChange={(e) => setPlannedRows(rows => rows.map((x, idx) => idx === i ? { ...x, ym: e.target.value } : x))} />
              {/* Подсказка — общей строкой под планом (plannedIssue). */}
              <AmountInput placeholder="Сумма" ariaLabel={`Сумма оклада ${i + 1}`} value={r.amount} style={{ width: 110 }} hint={false}
                onChange={(v) => setPlannedRows(rows => rows.map((x, idx) => idx === i ? { ...x, amount: v } : x))} />
              <button type="button" className="btn ghost" title="Удалить" style={{ padding: '4px 10px' }}
                onClick={() => setPlannedRows(rows => rows.filter((_, idx) => idx !== i))}>🗑</button>
            </div>
          ))}
          <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }}
            onClick={() => setPlannedRows(rows => [...rows, { ym: '', amount: '' }])}>+ Добавить месяц</button>
        </div>
        {plannedIssue
          ? <span className="mini neg">{plannedIssue}</span>
          : <span className="mini muted">С указанного месяца оклад автоматически учитывается в аналитике, ведомости и прогнозе.</span>}
      </div>
      {isEdit && Object.entries(employee?.salaryHistory || {}).filter(([ym]) => ym <= cur).length > 0 && (
        <div className="field">
          <label>История оклада (факт)</label>
          <div className="fin-salary-history">
            {Object.entries(employee!.salaryHistory || {})
              .filter(([ym]) => ym <= cur)
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([ym, amount]) => (
                <div key={ym}><span>{monthLabel(ym, true)}</span><strong>{money(Number(amount))}</strong></div>
              ))}
          </div>
          <span className="mini muted">Прошлые месяцы менять нельзя — они закрыты выплатой.</span>
        </div>
      )}
      <div className="form-grid">
        <div className="field"><label>Дата приёма</label><input type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} /></div>
        <div className="field"><label>Статус</label>
          <select value={status} onChange={(e) => {
            const next = e.target.value;
            setStatus(next);
            if (next === 'fired' && !terminationDate) setTerminationDate(todayISO());
            if (next === 'active') {
              setTerminationDate('');
              if (employee?.status === 'fired') setHireDate(todayISO());
            }
          }}>
            <option value="active">Работает</option><option value="fired">Уволен</option>
          </select>
        </div>
      </div>
      {status === 'fired' && (
        <div className="field"><label>Последний день работы</label>
          <input type="date" value={terminationDate} onChange={(e) => setTerminationDate(e.target.value)} />
          {invalidEmploymentDates && <span className="mini neg">Дата увольнения не может быть раньше даты приёма.</span>}
          <span className="mini muted">Сотрудник останется в ведомостях за месяцы, когда он работал.</span>
        </div>
      )}
    </FinModal>
  );
}

/** Аренда или подписка; dueDay — день оплаты для напоминаний. */
export function SubFormModal({ sub, onClose }: { sub?: FinSubscription; onClose: () => void }) {
  const qc = useQueryClient();
  const isEdit = !!sub;
  const [name, setName] = useState(sub?.name ?? '');
  const [kind, setKind] = useState<string>(sub?.kind ?? 'subscription');
  const [amount, setAmount] = useState(sub != null ? String(sub.amount ?? '') : '');
  const [dueDate, setDueDate] = useState(sub?.dueDate ? String(sub.dueDate).slice(0, 10) : '');
  const [endDate, setEndDate] = useState(sub?.endDate ? String(sub.endDate).slice(0, 10) : '');
  const [busy, setBusy] = useState(false);

  const amountBad = badAmount(amount);
  async function save() {
    if (!name.trim() || amountBad || busy) return;
    setBusy(true);
    try {
      const p: any = {
        name: name.trim(), kind, amount: num(amount), active: sub?.active ?? true,
        dueDate: dueDate || null, endDate: endDate || null,
      };
      // Дату начала шлём, только если её поменяли (14.11.2026): у старых
      // позиций есть лишь «день оплаты», и пустая дата его стирала; день,
      // перенесённый в «Планировании», тоже затирался датой начала.
      if (isEdit && (dueDate || null) === (sub.dueDate ? String(sub.dueDate).slice(0, 10) : null)) delete p.dueDate;
      if (isEdit) await financeApi.updateSubscription(sub.id, p);
      else await financeApi.createSubscription(p);
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!sub || busy) return;
    setBusy(true);
    try {
      await financeApi.removeSubscription(sub.id);
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  return (
    <FinModal title={isEdit ? 'Позиция' : 'Новая позиция'} onClose={onClose} width={440}
      footer={<>
        {isEdit && <DeleteButton confirmText={`Удалить «${sub!.name}»?`} busy={busy} onDelete={remove} />}
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!name.trim() || amountBad || busy} onClick={save}>{busy ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить'}</button>
      </>}>
      <div className="field"><label>Название</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="form-grid">
        <div className="field"><label>Тип</label>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="rent">Аренда</option><option value="subscription">Подписка</option>
          </select>
        </div>
        <div className="field"><label>Сумма / мес</label><AmountInput ariaLabel="Сумма / мес" value={amount} onChange={setAmount} /></div>
      </div>
      <div className="form-grid">
        <div className="field">
          <label>Дата начала (первое списание)</label>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
        <div className="field">
          <label>Дата окончания</label>
          <input type="date" value={endDate} min={dueDate || undefined} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </div>
      <span className="mini muted">Списание повторяется каждый месяц в день начала — с даты начала до даты окончания. Дата окончания пуста — без ограничения.</span>
    </FinModal>
  );
}

/** Долг (31.10.2026): кому, сколько, «вернуть до» и, по желанию, транши.
 *  Платежа в месяц нет — отдают сразу или частями, когда получается.
 *  Кредиты и рассрочки банков заводятся в «Рассрочках». */
type TrancheDraft = { key: string; date: string; amount: string };
let trancheSeq = 0;
const newTranche = (date: string, amount: string): TrancheDraft => ({ key: `t${++trancheSeq}`, date, amount });
/** Та же дата через месяц (31-е → последний день месяца). */
function plusMonth(iso: string): string {
  const [y, m, d] = (iso || todayISO()).slice(0, 10).split('-').map(Number);
  const last = new Date(y, m + 1, 0).getDate();
  const dt = new Date(y, m, Math.min(d, last));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function DebtFormModal({ debt, onClose }: { debt?: FinDebt; onClose: () => void }) {
  const qc = useQueryClient();
  const isEdit = !!debt;
  const [name, setName] = useState(debt?.name ?? '');
  const [totalAmount, setTotalAmount] = useState(debt != null ? String(debt.totalAmount ?? '') : '');
  const [paidBefore, setPaidBefore] = useState(debt?.paidBefore ? String(debt.paidBefore) : '');
  const [dueDate, setDueDate] = useState(debt?.dueDate ? String(debt.dueDate).slice(0, 10) : '');
  const [note, setNote] = useState(debt?.note ?? '');
  const [mode, setMode] = useState<'free' | 'plan'>('free');
  const [rows, setRows] = useState<TrancheDraft[]>([]);
  const [loaded, setLoaded] = useState(!isEdit);
  const [busy, setBusy] = useState(false);

  // Уже намеченные транши — ожидаемые плановые оплаты долга.
  const plannedQ = useQuery({
    queryKey: ['finance', 'plannedPayments', 'debt', debt?.id],
    queryFn: () => financeApi.plannedPayments({ debtId: debt!.id }),
    enabled: isEdit,
  });
  useEffect(() => {
    if (loaded || !plannedQ.data) return;
    const exp = (plannedQ.data as any[])
      .filter((p) => p.status === 'expected')
      .map((p) => ({ date: p.dueDate ? String(p.dueDate).slice(0, 10) : `${p.ym}-10`, amount: Number(p.amount) || 0 }))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (exp.length) { setMode('plan'); setRows(exp.map((t) => newTranche(t.date, String(t.amount)))); }
    setLoaded(true);
  }, [plannedQ.data, loaded]);

  const total = num(totalAmount);
  const before = num(paidBefore);
  const paid = Number(debt?.paid) || 0;
  const toSplit = Math.max(0, Math.round((total - before - paid) * 100) / 100);
  const parsed = rows.map((r) => ({ ...r, amt: num(r.amount), ok: /^\d{4}-\d{2}-\d{2}$/.test(r.date) && num(r.amount) > 0 }));
  const sumT = Math.round(parsed.reduce((s, r) => s + (r.ok ? r.amt : 0), 0) * 100) / 100;
  const overBy = Math.round((sumT - toSplit) * 100) / 100;
  const planBad = mode === 'plan' && (parsed.some((r) => !r.ok) || overBy > 0.005);
  const can = !!name.trim() && total > 0 && before <= total && loaded && !planBad && !busy
    && !badAmount(totalAmount) && !badAmount(paidBefore);

  function addRow() {
    const lastDate = rows.length ? rows[rows.length - 1].date : '';
    const rest = Math.max(0, Math.round((toSplit - sumT) * 100) / 100);
    setRows([...rows, newTranche(plusMonth(lastDate || todayISO()), rest > 0 ? String(rest) : '')]);
  }
  function pickMode(m: 'free' | 'plan') {
    setMode(m);
    if (m === 'plan' && rows.length === 0) setRows([newTranche(plusMonth(todayISO()), toSplit > 0 ? String(toSplit) : '')]);
  }
  const setRow = (key: string, patch: Partial<TrancheDraft>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function save() {
    if (!can) return;
    setBusy(true);
    try {
      const p = {
        name: name.trim(), totalAmount: total, paidBefore: before,
        dueDate: dueDate || null, note: note.trim() || null,
        tranches: mode === 'plan' ? parsed.filter((r) => r.ok).map((r) => ({ date: r.date, amount: r.amt })) : [],
      };
      if (isEdit) await financeApi.updateDebt(debt!.id, p);
      else await financeApi.createDebt(p);
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!debt || busy) return;
    setBusy(true);
    try {
      await financeApi.removeDebt(debt.id);
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  return (
    <FinModal title={isEdit ? 'Долг' : 'Новый долг'} onClose={onClose} width={600}
      footer={<>
        {isEdit && <DeleteButton confirmText={`Удалить долг «${debt!.name}»? Намеченные транши удалятся, уже отданное останется в журнале.`} busy={busy} onDelete={remove} />}
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!can} onClick={save}>{busy ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить'}</button>
      </>}>
      <div className="form-grid">
        <div className="field"><label>Кому должны</label><input autoFocus={!isEdit} value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" /></div>
        <div className="field"><label>Сумма долга</label><AmountInput ariaLabel="Сумма долга" value={totalAmount} onChange={setTotalAmount} /></div>
        <div className="field"><label>Уже отдали раньше</label><AmountInput ariaLabel="Уже отдали раньше" value={paidBefore} onChange={setPaidBefore} placeholder="0" /></div>
        <div className="field"><label>Вернуть до <span className="muted" style={{ fontWeight: 400 }}>· необязательно</span></label><input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
      </div>
      <div className="field"><label>За что <span className="muted" style={{ fontWeight: 400 }}>· необязательно</span></label><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="на закупку оборудования" /></div>
      {paid > 0 && <p className="mini muted" style={{ margin: 0 }}>Через «Отдать» уже отдали {money(paid)} — осталось {money(toSplit)}</p>}

      <div className="field">
        <label>Как отдаём</label>
        <div className="fin-inst-method" role="radiogroup" aria-label="Как отдаём">
          <button type="button" role="radio" aria-checked={mode === 'free'} className={mode === 'free' ? 'on' : ''} onClick={() => pickMode('free')}>
            <b>Когда получится</b><span>сразу всё или траншами, без дат — жмёте «Отдать», когда есть деньги</span>
          </button>
          <button type="button" role="radio" aria-checked={mode === 'plan'} className={mode === 'plan' ? 'on' : ''} onClick={() => pickMode('plan')}>
            <b>Наметить транши</b><span>даты и суммы — придут напоминанием в «Планирование»</span>
          </button>
        </div>
      </div>

      {mode === 'plan' && (
        <div className="fin-inst-bank fin-dbt-plan">
          <div className="fin-dbt-prow head"><span /><span>Дата</span><span>Сумма</span><span /></div>
          {parsed.map((r, i) => {
            const late = !!dueDate && r.date > dueDate;
            return (
              <div key={r.key} className={'fin-dbt-prow' + (late ? ' late' : '')}>
                <span className="n">{i + 1}</span>
                <input type="date" aria-label={`Дата транша ${i + 1}`} value={r.date} onChange={(e) => setRow(r.key, { date: e.target.value })} />
                <AmountInput ariaLabel={`Сумма транша ${i + 1}`} value={r.amount} hint={false} onChange={(v) => setRow(r.key, { amount: v })} />
                <button type="button" className="btn ghost sm" aria-label={`Убрать транш ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>✕</button>
                {badAmount(r.amount) && <span className="hint" style={{ color: 'var(--red)' }}>{BAD_AMOUNT}</span>}
                {late && <span className="hint">позже срока «вернуть до»</span>}
              </div>
            );
          })}
          <div className="fin-dbt-pfoot">
            <button type="button" className="fin-inst-link" onClick={addRow}>+ ещё транш</button>
            {overBy > 0.005
              ? <span className="neg">больше остатка на {money(overBy)}</span>
              : Math.abs(overBy) <= 0.005 && sumT > 0
                ? <span className="pos">✓ распределено {money(sumT)} из {money(toSplit)}</span>
                : <span className="muted">распределено {money(sumT)} из {money(toSplit)} · остальное — когда получится</span>}
          </div>
        </div>
      )}
    </FinModal>
  );
}
