// Действия в карточке операции «Планирования» (11.12.2026).
//
// Владелец: «когда я нажимаю на операцию, пусть можно отметить оплату или что-то
// ещё — как полноценный функционал… зайти и отсюда отметить, как будто я зашёл
// туда, где этот финанс есть».
//
// Правило: у каждого вида операции — те же действия и ТЕ ЖЕ вызовы API, что на
// её родной странице «Финансов», с теми же проверками (дата не в будущем, сумма
// не больше остатка, счёт). Своих расчётов денег здесь нет. Где действие
// сложнее карточки (выплата зарплаты, план долга, правка операции) — кнопка
// ведёт на родную страницу или открывает её же форму.
//
//   плановая оплата клиента  — «Доход → SMM/Development/Design/Обслуживание»
//   платёж банку             — «Рассрочки» (BankPayModal)
//   транш и «вернуть до»     — «Долги» (DebtPayModal, «Отдать»)
//   аренда и подписки        — «Аренда и подписки» (оплата со счёта / без списания)
//   прогноз SMM              — «Доход → SMM», кнопка «Отметить оплату»
//   прогноз обслуживания     — «Доход → Обслуживание», ячейка месяца
//   рассрочка сотрудника     — «Рассрочки», окно месяца
//   зарплата                 — ссылка на ведомость нужного месяца
//   обычная операция         — форма операции «Транзакций»
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { financeApi } from '@/services/api.service';
import { apiErr, formatDate, money, monthLabel, parseAmount, todayISO, withYm } from './finlib';
import { finConfirm, invalidateFinance, invalidateFinanceAll } from './FinKit';
import { isImportedArchive } from './ImportedArchiveBadge';
import { awaitingMark, entryEditable, type Entry } from './InstallmentsSection';
import { planItemKind } from './planItemData';
import { cycleTariff, isFirstPeriodCycle } from './smmFirstPeriod';

/** Форма с родной страницы, которую страница «Планирования» открывает сама
 *  поверх календаря: правка операции, позиции аренды/подписки, плана долга. */
export type PlanForm =
  | { kind: 'tx'; tx: any }
  | { kind: 'sub'; sub: any }
  | { kind: 'debt'; debt: any };

interface Props {
  item: any;
  /** Месяц календаря, 'YYYY-MM'. */
  ym: string;
  onClose: () => void;
  onOpenForm?: (form: PlanForm) => void;
}

const DIR_PAGE: Record<string, string> = { smm: 'SMM', development: 'Development', design: 'Design', maintenance: 'Обслуживание' };
const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
const isLate = (item: any) => !item.done && String(item.date || '').slice(0, 10) < todayISO();

export default function PlanItemActions({ item, ym, onClose, onOpenForm }: Props) {
  switch (planItemKind(item)) {
    case 'project-plan': return <ProjectPlanActions item={item} ym={ym} onClose={onClose} />;
    case 'bank': return <BankActions item={item} onClose={onClose} />;
    case 'debt-tranche':
    case 'debt-due': return <DebtActions item={item} ym={ym} onClose={onClose} onOpenForm={onOpenForm} />;
    case 'subscription': return <SubscriptionActions item={item} ym={ym} onClose={onClose} onOpenForm={onOpenForm} />;
    case 'subscription-part': return <SubscriptionPartActions item={item} ym={ym} />;
    case 'salary': return <SalaryActions item={item} ym={ym} />;
    case 'forecast-smm': return <SmmForecastActions item={item} ym={ym} onClose={onClose} />;
    case 'forecast-maintenance': return <MaintenanceForecastActions item={item} ym={ym} onClose={onClose} />;
    case 'installment': return <InstallmentActions item={item} onClose={onClose} />;
    case 'tx': return <TxActions item={item} onOpenForm={onOpenForm} />;
    case 'misc': return <MiscActions item={item} onOpenForm={onOpenForm} />;
    default: return <Box status={item.done ? 'Сделано' : 'Запланировано'} />;
  }
}

// ─── Общие кусочки ──────────────────────────────────────────────────

/** Счета без архивных — как на родных страницах. */
function useActiveAccounts(): any[] {
  const { data } = useQuery({ queryKey: ['finref', 'accounts'], queryFn: () => financeApi.accounts() });
  return useMemo(() => ((data as any[]) || []).filter((a) => !a.archived), [data]);
}

/** Выбор счёта. withDefault — подставить первый счёт (так у оплат клиентов,
 *  подписок и долгов); без него счёт выбирают сами (банк, рассрочки). */
function useAccount(accounts: any[], withDefault: boolean) {
  const [picked, setPicked] = useState('');
  // Первый счёт — сразу при отрисовке, а не эффектом следом (16.12.2026): поле уже
  // показывало «Алиф», а кнопка ещё мгновение была неактивной — тесты долгов падали через раз.
  const accountId = picked || (withDefault && accounts.length ? accounts[0].id : '');
  return [accountId, setPicked] as const;
}

/** Выполнить действие: запрос → обновить «Финансы» → тост → закрыть карточку.
 *  Ошибка — тост с текстом сервера, данные всё равно обновляем: часть шагов
 *  могла пройти. */
function useRunner(onClose: () => void) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  // Действие уже идёт (или ждёт ответа на вопрос): второй клик не открывает
  // второй вопрос и не шлёт запрос дважды (11.12.2026, ревью).
  const pending = useRef(false);
  async function run(fn: () => Promise<unknown>, done: string, opts?: {
    all?: boolean; confirm?: { text: string; label: string };
    /** Ошибка — всё равно закрыть карточку: первый шаг мог пройти, и та же
     *  кнопка повторила бы его (план обслуживания создался бы дважды). */
    closeOnError?: boolean;
  }) {
    if (busy || pending.current) return;
    pending.current = true;
    // Отмена денег — только с вопросом, кнопка повторяет действие.
    if (opts?.confirm && !(await finConfirm(opts.confirm.text, {
      title: opts.confirm.label, danger: true, confirmLabel: opts.confirm.label, cancelLabel: 'Оставить как есть',
    }))) { pending.current = false; return; }
    setBusy(true);
    const refresh = () => (opts?.all ? invalidateFinanceAll : invalidateFinance)(qc);
    try {
      await fn();
      refresh();
      toast.success(done);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      refresh();
      pending.current = false;
      setBusy(false);
      if (opts?.closeOnError) onClose();
    }
  }
  return { busy, run };
}

function Box({ status, children }: { status: string; children?: ReactNode }) {
  return (
    <div className="cal-item-status pln-act">
      <div className="cal-item-status-head">Статус: <b>{status}</b></div>
      {children}
    </div>
  );
}

function Hint({ id, tone, children }: { id?: string; tone?: 'neg' | 'warn'; children: ReactNode }) {
  return <p id={id} className={'pln-act-hint' + (tone ? ` ${tone}` : '')}>{children}</p>;
}

/** Поле ввода с подписью; error — текст ошибки под полем, связан с полем. */
function Field({ label, error, children }: { label: string; error?: string | null; children: (id: string, aria: any) => ReactNode }) {
  const id = useId();
  const errId = `${id}-err`;
  const aria = error ? { 'aria-invalid': true, 'aria-describedby': errId } : {};
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, aria)}
      {error && <Hint id={errId} tone="neg">{error}</Hint>}
    </div>
  );
}

function AmountField({ label = 'Сумма, сомони', value, onChange, error }: {
  label?: string; value: string; onChange: (v: string) => void; error?: string | null;
}) {
  return (
    <Field label={label} error={error}>
      {(id, aria) => <input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} {...aria} />}
    </Field>
  );
}

/** Дата, когда деньги пришли или ушли: не позже сегодня — как на родных
 *  страницах, сервер будущую дату не примет (15.11.2026). */
function PaidDateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const today = todayISO();
  const future = !!value && value > today;
  return (
    <Field label={label} error={future ? 'Дата не может быть позже сегодняшней — отметьте, когда деньги придут или уйдут.' : null}>
      {(id, aria) => <input id={id} type="date" max={today} value={value} onChange={(e) => onChange(e.target.value)} {...aria} />}
    </Field>
  );
}

function AccountField({ label, accounts, value, onChange, placeholder, suffix = '' }: {
  label: string; accounts: any[]; value: string; onChange: (v: string) => void; placeholder?: string; suffix?: string;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {placeholder && <option value="" disabled>{placeholder}</option>}
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{suffix}</option>)}
        </select>
      )}
    </Field>
  );
}

function OpenLink({ to, children, primary }: { to: string; children: ReactNode; primary?: boolean }) {
  return <Link to={to} className={'btn ' + (primary ? 'primary' : 'ghost')}>{children}</Link>;
}

const futureDate = (d: string) => !!d && d > todayISO();

// ─── Плановая оплата клиента ────────────────────────────────────────
// Как на «Доход → …»: «Получено» (ReceiveModal / PlanManageModal) — можно
// частично, остаток остаётся в плане; сумма и срок плана правятся;
// «Отменить оплату» — операция отменяется, платёж снова ожидается.

function ProjectPlanActions({ item, ym, onClose }: { item: any; ym: string; onClose: () => void }) {
  const dir = item.direction && DIR_PAGE[item.direction] ? item.direction : 'smm';
  const link = <OpenLink to={withYm(`/finance/income/${dir}`, item.planYm || ym)}>Открыть «{DIR_PAGE[dir]}»</OpenLink>;
  const { busy, run } = useRunner(onClose);
  const planId = item.planId || String(item.id).slice(3);
  if (item.done) {
    return (
      <Box status="Получено">
        <button className="btn danger" disabled={busy}
          onClick={() => run(() => financeApi.unreceivePlanned(planId), 'Оплата отменена', {
            confirm: { label: 'Отменить оплату', text: `Отменить оплату ${money(Number(item.amount) || 0)} — «${item.comment}»? Доход со счёта отменится, платёж снова будет ожидаться.` },
          })}>Отменить оплату</button>
        {link}
      </Box>
    );
  }
  return <ProjectReceiveForm item={item} planId={planId} link={link} onClose={onClose} />;
}

function ProjectReceiveForm({ item, planId, link, onClose }: { item: any; planId: string; link: ReactNode; onClose: () => void }) {
  const accounts = useActiveAccounts();
  const [accountId, setAccountId] = useAccount(accounts, true);
  const { busy, run } = useRunner(onClose);
  const plan = Number(item.amount) || 0;
  const [amount, setAmount] = useState(String(plan));
  const [date, setDate] = useState(todayISO());
  const [editing, setEditing] = useState(false);
  const [planAmount, setPlanAmount] = useState(String(plan));
  const [planDue, setPlanDue] = useState<string>(item.planDueDate || '');

  const amt = parseAmount(amount);
  const over = amt > plan + 0.005;
  const partial = amt > 0 && amt < plan - 0.005;
  const can = amt > 0 && !over && !!accountId && !!date && !futureDate(date);
  const planAmt = parseAmount(planAmount);
  const planChanged = (planAmt > 0 && Math.abs(planAmt - plan) > 0.005) || (planDue || null) !== (item.planDueDate || null);

  function receive() {
    if (!can) return;
    run(() => financeApi.receivePlanned(planId, { accountId, date, ...(partial ? { amount: amt } : {}) }),
      partial ? `Получено ${money(amt)}, остаток ${money(r2(plan - amt))} ждём` : `Получено ${money(amt)}`);
  }
  function savePlan() {
    if (!(planAmt > 0) || !planChanged) return;
    // Шлём только изменённое — как PlanManageModal: пустой срок не стирает сохранённый.
    const patch: any = {};
    if (Math.abs(planAmt - plan) > 0.005) patch.amount = planAmt;
    if ((planDue || null) !== (item.planDueDate || null)) patch.dueDate = planDue || null;
    run(() => financeApi.updatePlanned(planId, patch), 'План сохранён');
  }

  return (
    <Box status={isLate(item) ? 'Срок прошёл' : 'Ждём оплату'}>
      <div className="pln-act-row">
        <AmountField label="Получено, сомони" value={amount} onChange={setAmount}
          error={over ? `Больше плана ${money(plan)} — сначала увеличьте сумму плана.` : null} />
        <PaidDateField label="Когда пришли деньги" value={date} onChange={setDate} />
      </div>
      <AccountField label="На счёт" accounts={accounts} value={accountId} onChange={setAccountId} />
      {partial && <Hint>Частичная оплата: остаток {money(r2(plan - amt))} останется в плане.</Hint>}
      <button className="btn primary" disabled={busy || !can} onClick={receive}>Отметить полученной</button>
      <button className="btn ghost" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>Изменить сумму или срок</button>
      {editing && (
        <div className="pln-act-sub">
          <div className="pln-act-row">
            <AmountField label="Сумма плана" value={planAmount} onChange={setPlanAmount}
              error={planAmount && !(planAmt > 0) ? 'Укажите сумму больше нуля.' : null} />
            <Field label="Срок оплаты">
              {(id) => <input id={id} type="date" value={planDue} onChange={(e) => setPlanDue(e.target.value)} />}
            </Field>
          </div>
          <button className="btn" disabled={busy || !planChanged || !(planAmt > 0)} onClick={savePlan}>Сохранить план</button>
        </div>
      )}
      {link}
    </Box>
  );
}

// ─── Платёж банку ───────────────────────────────────────────────────
// Как «Оплатили банку» в «Рассрочках» (BankPayModal): расход со счёта по
// плановому платежу, меньше суммы — остаток остаётся в графике.

function BankActions({ item, onClose }: { item: any; onClose: () => void }) {
  const link = <OpenLink to="/finance/expense/installments">Открыть «Рассрочки»</OpenLink>;
  const { busy, run } = useRunner(onClose);
  const planId = item.planId || String(item.id).slice(3);
  if (item.done) {
    return (
      <Box status="Оплачено">
        <button className="btn danger" disabled={busy}
          onClick={() => run(() => financeApi.unreceivePlanned(planId), 'Оплата банку отменена', {
            confirm: { label: 'Отменить оплату', text: `Отменить оплату банку ${money(Number(item.amount) || 0)} за ${formatDate(String(item.date).slice(0, 10))}? Расход со счёта отменится, платёж вернётся в план.` },
          })}>Отменить оплату</button>
        {link}
      </Box>
    );
  }
  return <BankPayForm item={item} planId={planId} link={link} onClose={onClose} />;
}

function BankPayForm({ item, planId, link, onClose }: { item: any; planId: string; link: ReactNode; onClose: () => void }) {
  const accounts = useActiveAccounts();
  // Счёт выбирают сами — как в «Рассрочках».
  const [accountId, setAccountId] = useAccount(accounts, false);
  const { busy, run } = useRunner(onClose);
  const planned = Number(item.amount) || 0;
  const left = item.debtRemaining != null ? Number(item.debtRemaining) : null;
  const suggested = left != null && left > 0 ? Math.min(planned, left) : planned;
  const [amount, setAmount] = useState(suggested > 0 ? String(suggested) : '');
  const [date, setDate] = useState(todayISO());
  const a = parseAmount(amount);
  const over = a > planned + 0.005;
  const part = a > 0 && a < planned - 0.005;
  const can = a > 0 && !over && !!accountId && !!date && !futureDate(date);
  return (
    <Box status={isLate(item) ? 'Срок прошёл' : 'Ждём оплату'}>
      <div className="pln-act-row">
        <AmountField label="Сумма" value={amount} onChange={setAmount}
          error={over ? `Больше платежа по графику (${money(planned)}). Платите банку больше — поменяйте платёж в «Рассрочках».` : null} />
        <PaidDateField label="Когда оплатили" value={date} onChange={setDate} />
      </div>
      <AccountField label="С какого счёта" accounts={accounts} value={accountId} onChange={setAccountId} placeholder="Выберите счёт" />
      {part && <Hint>Остаток {money(r2(planned - a))} останется в графике.</Hint>}
      {!accountId && <Hint>Выберите счёт — платёж запишется расходом с него.</Hint>}
      <button className="btn primary" disabled={busy || !can}
        onClick={() => can && run(() => financeApi.receivePlanned(planId, { accountId, date, ...(part ? { amount: a } : {}) }), 'Платёж банку записан')}>
        Оплатили банку
      </button>
      {link}
    </Box>
  );
}

// ─── Долги: транш и «вернуть до» ────────────────────────────────────
// Как «Отдать» на странице «Долги» (DebtPayModal): любая сумма до остатка,
// расход со счёта, отданное закрывает ближайшие транши. Отмена — как
// «отменить» у отданного платежа.

function DebtActions({ item, ym, onClose, onOpenForm }: Props) {
  const link = <OpenLink to={withYm('/finance/expense/debts', ym)}>Открыть «Долги»</OpenLink>;
  const { busy, run } = useRunner(onClose);
  const name = item.debt?.name || item.comment;
  const due = planItemKind(item) === 'debt-due';
  if (item.done) {
    return (
      <Box status="Отдали">
        {item.receivedTxId && item.debtId ? (
          <button className="btn danger" disabled={busy}
            onClick={() => run(() => financeApi.cancelDebtPayment(item.debtId, item.receivedTxId), 'Оплата долга отменена', {
              all: true,
              confirm: { label: 'Отменить оплату', text: `Отменить «отдали ${money(Number(item.amount) || 0)}» ${formatDate(String(item.date).slice(0, 10))}? Расход отменится, деньги вернутся на счёт. Закрытые этой оплатой транши не вернутся — поправьте план, если нужно.` },
            })}>Отменить оплату</button>
        ) : <Hint>Отмечено без операции по счёту — поправить можно на странице «Долги».</Hint>}
        {link}
      </Box>
    );
  }
  return (
    <DebtPayForm item={item} name={name} status={due ? (isLate(item) ? 'Срок прошёл' : 'Вернуть до этого дня') : (isLate(item) ? 'Срок прошёл' : 'Транш по плану')}
      onClose={onClose} link={link}
      onEditPlan={onOpenForm && item.debt ? () => onOpenForm({ kind: 'debt', debt: item.debt }) : undefined} />
  );
}

function DebtPayForm({ item, name, status, link, onEditPlan, onClose }: {
  item: any; name: string; status: string; link: ReactNode; onEditPlan?: () => void; onClose: () => void;
}) {
  const accounts = useActiveAccounts();
  const [accountId, setAccountId] = useAccount(accounts, true);
  const { busy, run } = useRunner(onClose);
  const remaining = item.debtRemaining != null ? Number(item.debtRemaining) : null;
  const preset = remaining != null ? Math.min(Number(item.amount) || 0, remaining) : Number(item.amount) || 0;
  const [amount, setAmount] = useState(preset > 0 ? String(preset) : '');
  const [date, setDate] = useState(todayISO());
  const amt = parseAmount(amount) || 0;
  const over = remaining != null && amt > remaining + 0.005;
  const left = remaining != null ? Math.max(0, r2(remaining - amt)) : null;
  const can = amt > 0 && !over && !!accountId && !!date && !futureDate(date);
  return (
    <Box status={status}>
      <div className="pln-act-row">
        <AmountField label="Сколько отдаём" value={amount} onChange={setAmount}
          error={over ? `Это больше, чем осталось отдать: ${money(remaining!)}` : null} />
        <PaidDateField label="Когда отдали" value={date} onChange={setDate} />
      </div>
      <AccountField label="Со счёта" accounts={accounts} value={accountId} onChange={setAccountId} />
      {can && (
        <Hint>
          {money(amt)} уйдут расходом. {left != null && left <= 0.005
            ? 'Долг закроется.'
            : `${left != null ? `Останется ${money(left)} ` : ''}Отданное закроет ближайшие транши.`}
        </Hint>
      )}
      <button className="btn primary" disabled={busy || !can}
        onClick={() => can && run(() => financeApi.payDebt(item.debtId, { amount: amt, accountId, date }),
          left != null && left <= 0.005 ? `Долг «${name}» закрыт` : `Записали: отдали ${money(amt)}`, { all: true })}>
        Отдать{amt > 0 ? ` ${money(amt)}` : ''}
      </button>
      {onEditPlan && <button className="btn ghost" onClick={onEditPlan}>Изменить план долга</button>}
      {link}
    </Box>
  );
}

// ─── Аренда и подписки ──────────────────────────────────────────────
// Как на «Аренда и подписки»: «оплатить» — расход со счёта (сумма, дата,
// счёт), «без списания» — только отметка; «Отменить оплату» снимает оплаты
// месяца и отметку. Раньше «Планирование» умело только отметку без денег.

function SubscriptionActions({ item, ym, onClose, onOpenForm }: Props) {
  const link = <OpenLink to={withYm('/finance/expense/rent_subs', ym)}>Открыть «Аренда и подписки»</OpenLink>;
  const edit = onOpenForm && item.sub
    ? <button className="btn ghost" onClick={() => onOpenForm({ kind: 'sub', sub: item.sub })}>Изменить позицию</button> : null;
  const { busy, run } = useRunner(onClose);
  const name = item.sub?.name || item.comment;
  if (item.done) {
    return (
      <Box status={Number(item.subPaid) > 0.005 ? 'Оплачено' : 'Оплачено без списания'}>
        <button className="btn danger" disabled={busy}
          onClick={() => run(async () => {
            await financeApi.removeMonthExpenses({ ym, subscriptionId: item.subscriptionId });
            if (item.subPaidMark) await financeApi.unmarkSubPaid(item.subscriptionId, { ym });
          }, `${name}: оплата отменена`, {
            confirm: { label: 'Отменить оплату', text: `Отменить оплату «${name}» за ${monthLabel(ym, true)}? Оплаты позиции за месяц будут отменены, деньги вернутся на счёт.` },
          })}>Отменить оплату</button>
        {edit}
        {link}
      </Box>
    );
  }
  return <SubscriptionPayForm item={item} ym={ym} name={name} onClose={onClose} edit={edit} link={link} />;
}

function SubscriptionPayForm({ item, ym, name, edit, link, onClose }: {
  item: any; ym: string; name: string; edit: ReactNode; link: ReactNode; onClose: () => void;
}) {
  const accounts = useActiveAccounts();
  const catQ = useQuery({ queryKey: ['finref', 'categories'], queryFn: () => financeApi.categories() });
  const categories = (catQ.data as any[]) || [];
  const [accountId, setAccountId] = useAccount(accounts, true);
  const { busy, run } = useRunner(onClose);
  const sub = item.sub || {};
  const paid = Number(item.subPaid) || 0;
  const total = Number(item.subAmount ?? sub.amount) || 0;
  const remaining = Math.max(0, r2(total - paid));
  const [amount, setAmount] = useState(String(remaining || total || ''));
  // Дата — как в SubscriptionPaymentModal: оплата идёт в месяц даты. Прошлый
  // месяц — день оплаты в нём, иначе сегодня.
  const [date, setDate] = useState(() => {
    const today = todayISO();
    if (ym >= today.slice(0, 7)) return today;
    const last = lastDayOf(ym);
    const day = Math.min(Number(sub.dueDay) || Number(String(sub.dueDate || '').slice(8, 10)) || last, last);
    return `${ym}-${pad(day)}`;
  });
  const amt = parseAmount(amount);
  const over = amt > remaining + 0.005;
  // Оплата — только со статьёй «Аренда»/«Подписки» (11.12.2026, тестировщик):
  // раньше кнопку держали лишь на время загрузки, и при сбое загрузки статей
  // расход уходил без статьи. Теперь — только когда статьи загрузились и
  // нужная найдена; сбой — строка ошибки и «Повторить».
  const catKey = sub.kind === 'rent' ? 'rent' : 'subscription';
  const category = catQ.isSuccess ? categories.find((c) => c.key === catKey) : undefined;
  const can = amt > 0 && !over && !!accountId && !!date && !futureDate(date) && !!category;
  const otherMonth = !!date && !futureDate(date) && date.slice(0, 7) !== ym;

  function pay() {
    if (!can || !category) return;
    run(() => financeApi.createOperation({
      type: 'expense', amount: amt, date, accountId,
      categoryId: category?.id, subscriptionId: item.subscriptionId, comment: name,
    }), `${name}: оплачено ${money(amt)}`);
  }
  function markWithoutMoney() {
    run(() => financeApi.markSubPaid(item.subscriptionId, { ym, date: todayISO() }), `${name}: отмечено оплаченным без списания`);
  }

  return (
    <Box status={paid > 0.005 ? `Оплачено частично · ${money(paid)}` : isLate(item) ? 'Срок прошёл' : 'Не оплачено'}>
      <div className="pln-act-row">
        <AmountField value={amount} onChange={setAmount}
          error={over ? `Больше остатка за месяц: ${money(remaining)}` : null} />
        <PaidDateField label="Дата списания" value={date} onChange={setDate} />
      </div>
      <AccountField label="Со счёта" accounts={accounts} value={accountId} onChange={setAccountId} />
      {otherMonth && <Hint tone="warn">Оплата засчитается за {monthLabel(date.slice(0, 7), true)}, а не за {monthLabel(ym, true)}.</Hint>}
      {catQ.isError && (
        <>
          <Hint tone="neg">Не удалось загрузить статьи</Hint>
          <button className="btn" disabled={catQ.isFetching} onClick={() => catQ.refetch()}>Повторить</button>
        </>
      )}
      {catQ.isSuccess && !category && (
        <Hint tone="warn">Нет статьи «{catKey === 'rent' ? 'Аренда' : 'Подписки'}» — без неё оплату здесь не записать.</Hint>
      )}
      <button className="btn primary" disabled={busy || !can} onClick={pay}>
        {paid > 0.005 ? 'Доплатить' : 'Оплатить'}{amt > 0 ? ` ${money(amt)}` : ''}
      </button>
      <button className="btn ghost" disabled={busy} onClick={markWithoutMoney}>Отметить оплаченной без списания</button>
      {edit}
      {link}
    </Box>
  );
}

function SubscriptionPartActions({ item, ym }: { item: any; ym: string }) {
  return (
    <Box status="Оплачено частично">
      <Hint>Доплатить — в строке «{item.sub?.name || item.comment}» на день оплаты.</Hint>
      <OpenLink to={withYm('/finance/expense/rent_subs', ym)}>Открыть «Аренда и подписки»</OpenLink>
    </Box>
  );
}

// ─── Зарплата ───────────────────────────────────────────────────────
// Выплата — с выбором сотрудников, авансами и удержаниями — только в
// ведомости. Свою выплату здесь не делаем: ведём на нужный месяц.

function SalaryActions({ item, ym }: { item: any; ym: string }) {
  const salaryYm: string = item.salaryYm || ym;
  const paidDay = String(item.id).startsWith('salpaid-');
  return (
    <Box status={paidDay ? 'Выплачено' : 'Осталось выплатить'}>
      <Hint>Зарплату выплачивают в ведомости: там выбирают сотрудников, авансы и удержания.</Hint>
      <OpenLink primary to={withYm('/finance/expense/salary', salaryYm)}>Открыть зарплату за {monthLabel(salaryYm, true)}</OpenLink>
    </Box>
  );
}

// ─── Прогноз SMM ────────────────────────────────────────────────────
// Ровно кнопка «Отметить оплату» страницы «Доход → SMM» за этот месяц: есть
// ожидаемый план — подтверждаем его (receivePlanned), нет — записываем оплату
// частью (payNow). Данные строки — с той же страницы (тот же запрос).

function SmmForecastActions({ item, ym, onClose }: { item: any; ym: string; onClose: () => void }) {
  const link = <OpenLink to={withYm('/finance/income/smm', ym)}>Открыть «SMM»</OpenLink>;
  const q = useQuery({
    queryKey: ['finance', 'income-direction', 'smm', ym, ''],
    queryFn: () => financeApi.incomeDirectionDetail('smm', ym),
  });
  const row = (((q.data as any)?.rows || []) as any[]).find((r) => r?.project?.id === item.projectId);
  const status = isLate(item) ? 'Срок прошёл' : 'Ждём оплату';
  if (q.isLoading) return <Box status={status}><Hint>Загружаю данные SMM…</Hint>{link}</Box>;
  // Сбой загрузки — не «клиента нет в таблице» (11.12.2026, ревью).
  if (q.isError) {
    return (
      <Box status={status}>
        <Hint tone="neg">Не удалось загрузить данные SMM: {apiErr(q.error)}</Hint>
        <button className="btn" disabled={q.isFetching} onClick={() => q.refetch()}>Повторить</button>
        {link}
      </Box>
    );
  }
  if (!row) return <Box status={status}><Hint>Клиента нет в таблице SMM за {monthLabel(ym, true)} — отметьте оплату там.</Hint>{link}</Box>;
  const plan = [row.part1, row.part2].find((p: any) => p && p.status === 'expected')
    ?? (row.nextDue && row.nextDue.ym <= ym ? { plannedId: row.nextDue.plannedId, amount: row.nextDue.amount, dueDate: row.nextDue.dueDate } : null);
  return plan
    ? <SmmReceiveForm plan={plan} status={status} link={link} onClose={onClose} />
    : <SmmPayPartForm row={row} ym={ym} status={status} link={link} onClose={onClose} />;
}

function SmmReceiveForm({ plan, status, link, onClose }: { plan: any; status: string; link: ReactNode; onClose: () => void }) {
  const accounts = useActiveAccounts();
  const [accountId, setAccountId] = useAccount(accounts, true);
  const { busy, run } = useRunner(onClose);
  const [date, setDate] = useState(todayISO());
  const can = !!accountId && !!date && !futureDate(date);
  return (
    <Box status={status}>
      <Hint>Ждём {money(Number(plan.amount) || 0)}{plan.dueDate ? ` · срок ${formatDate(String(plan.dueDate).slice(0, 10))}` : ''}.</Hint>
      <PaidDateField label="Когда пришли деньги" value={date} onChange={setDate} />
      <AccountField label="На счёт" accounts={accounts} value={accountId} onChange={setAccountId} />
      <button className="btn primary" disabled={busy || !can}
        onClick={() => can && run(() => financeApi.receivePlanned(plan.plannedId, { accountId, date }), `Получено ${money(Number(plan.amount) || 0)}`)}>
        Отметить полученной
      </button>
      {link}
    </Box>
  );
}

function SmmPayPartForm({ row, ym, status, link, onClose }: { row: any; ym: string; status: string; link: ReactNode; onClose: () => void }) {
  const accounts = useActiveAccounts();
  const [accountId, setAccountId] = useAccount(accounts, true);
  const { busy, run } = useRunner(onClose);
  const project = row.project;
  // Сколько ждём за цикл строки (18.12.2026): в первом неполном месяце — его
  // сумма, а не полный тариф.
  const cycleYm: string = row.cycleYm || ym;
  const firstPeriod = isFirstPeriodCycle(project, cycleYm);
  const tariff = cycleTariff(project, cycleYm);
  const partNo: 1 | 2 = row.part1 ? 2 : 1;
  const scheduled = (Number(row.part1?.amount) || 0) + (Number(row.part2?.amount) || 0);
  const remaining = r2(tariff - scheduled);
  const [amount, setAmount] = useState(String(partNo === 1 ? tariff : Math.max(0, remaining)));
  const [date, setDate] = useState(todayISO());
  const amt = parseAmount(amount);
  const overLimit = tariff > 0 && amt > remaining + 0.005;
  const can = amt > 0 && !overLimit && !!accountId && !!date && !futureDate(date);
  return (
    <Box status={status}>
      <div className="pln-act-row">
        <AmountField value={amount} onChange={setAmount}
          error={overLimit ? `Больше остатка за месяц. Доступно ещё ${money(Math.max(0, remaining))} из ${firstPeriod ? 'суммы за первый месяц' : 'тарифа'} ${money(tariff)}` : null} />
        <PaidDateField label="Когда пришли деньги" value={date} onChange={setDate} />
      </div>
      <AccountField label="На счёт" accounts={accounts} value={accountId} onChange={setAccountId} />
      <Hint>Запишется доходом за {monthLabel(ym, true)}{partNo === 2 ? ' — вторая часть' : ''}. Меньше тарифа — остаток встанет сам со сроком +15 дней.</Hint>
      <button className="btn primary" disabled={busy || !can}
        onClick={() => can && run(() => financeApi.payNow({ projectId: project.id, ym, partNo, amount: amt, accountId, date }), `Получено ${money(amt)}`)}>
        Записать оплату
      </button>
      {link}
    </Box>
  );
}

// ─── Прогноз обслуживания ──────────────────────────────────────────
// Как ячейка месяца без сохранённого плана на «Доход → Обслуживание»
// (PlanManageModal с «виртуальным» планом): вся сумма — payNow; часть —
// план на тариф, затем «получено» на эту часть.

function MaintenanceForecastActions({ item, ym, onClose }: { item: any; ym: string; onClose: () => void }) {
  const accounts = useActiveAccounts();
  const [accountId, setAccountId] = useAccount(accounts, true);
  const { busy, run } = useRunner(onClose);
  const tariff = Number(item.amount) || 0;
  const [amount, setAmount] = useState(String(tariff));
  const [date, setDate] = useState(todayISO());
  const amt = parseAmount(amount);
  const over = amt > tariff + 0.005;
  const partial = amt > 0 && amt < tariff - 0.005;
  const can = amt > 0 && !over && !!accountId && !!date && !futureDate(date);
  function receive() {
    if (!can) return;
    run(async () => {
      if (!partial) {
        await financeApi.payNow({ projectId: item.projectId, ym, amount: amt, accountId, date });
      } else {
        const created = await financeApi.createPlanned({ projectId: item.projectId, ym, amount: tariff, dueDate: String(item.date).slice(0, 10) });
        await financeApi.receivePlanned(created.id, { accountId, date, amount: amt });
      }
    }, `Получено ${money(amt)}`, { closeOnError: partial });
  }
  return (
    <Box status={isLate(item) ? 'Срок прошёл' : 'Ждём оплату'}>
      <div className="pln-act-row">
        <AmountField label="Получено, сомони" value={amount} onChange={setAmount}
          error={over ? `Больше тарифа ${money(tariff)} за месяц.` : null} />
        <PaidDateField label="Когда пришли деньги" value={date} onChange={setDate} />
      </div>
      <AccountField label="На счёт" accounts={accounts} value={accountId} onChange={setAccountId} />
      {partial && <Hint>Частичная оплата: остаток {money(r2(tariff - amt))} останется в плане.</Hint>}
      <button className="btn primary" disabled={busy || !can} onClick={receive}>Отметить полученной</button>
      <OpenLink to={withYm('/finance/income/maintenance', ym)}>Открыть «Обслуживание»</OpenLink>
    </Box>
  );
}

// ─── Рассрочка сотрудника ──────────────────────────────────────────
// Как окно месяца в «Рассрочках» (InstallmentEntryModal): «из зарплаты» —
// «✓ Получил» и снятие отметки; «платит отдельно» — «Получено» на счёт,
// перенос даты; сумма месяца, пока её можно менять; отмена получения.

const monthNom = (ym: string) => monthLabel(ym, true).replace(/\s*\d{4}$/, '');

function InstallmentActions({ item, onClose }: { item: any; onClose: () => void }) {
  const link = <OpenLink to="/finance/expense/installments">Открыть «Рассрочки»</OpenLink>;
  const q = useQuery({ queryKey: ['finance', 'installments'], queryFn: () => financeApi.installments() });
  const data = q.data as any;
  const row = ((data?.rows || []) as any[]).find((r) => r?.installment?.id === item.installmentId);
  const entry: Entry | undefined = (row?.schedule || []).find((e: Entry) => e.ym === item.installmentYm);
  if (q.isLoading) return <Box status="…"><Hint>Загружаю рассрочку…</Hint>{link}</Box>;
  if (!row || !entry) return <Box status={item.done ? 'Закрыто' : 'Ожидается'}>{link}</Box>;
  return <InstallmentEntryActions row={row} entry={entry} openYm={data?.latestOpenYm || todayISO().slice(0, 7)} link={link} onClose={onClose} />;
}

function InstallmentEntryActions({ row, entry, openYm, link, onClose }: {
  row: any; entry: Entry; openYm: string; link: ReactNode; onClose: () => void;
}) {
  const accounts = useActiveAccounts();
  // Счёт выбирают сами — как в окне месяца рассрочки.
  const [accountId, setAccountId] = useAccount(accounts, false);
  const { busy, run } = useRunner(onClose);
  const inst = row.installment;
  const separate = inst.method === 'separate';
  const month = monthNom(entry.ym);
  const isOpen = entry.status !== 'done' && entry.status !== 'skip';
  const held = awaitingMark(entry);
  const markedAt: string | null = inst.marks?.[entry.ym]?.date ?? null;
  const editable = entryEditable(row, entry, openYm);
  const payments: any[] = (inst.payments ?? []).filter((p: any) => entry.paymentIds?.includes(p.id));
  const [got, setGot] = useState(entry.outstanding > 0 ? String(entry.outstanding) : '');
  const [gotDate, setGotDate] = useState(todayISO());
  const [edit, setEdit] = useState<'amount' | 'date' | null>(null);
  const [newAmount, setNewAmount] = useState(String(entry.amount || inst.monthlyAmount || ''));
  const [newDate, setNewDate] = useState(entry.date);

  const g = parseAmount(got);
  const gotOver = g > (Number(row.remaining) || 0) + 0.005;
  const canGot = g > 0 && !gotOver && !!accountId && !futureDate(gotDate);
  const na = parseAmount(newAmount);

  let status: string;
  if (entry.status === 'skip') status = 'Пропуск';
  else if (held) status = 'На рассрочку';
  else if (entry.status === 'done' && (entry.frozen || entry.marked)) status = 'Удержано из зарплаты';
  else if (entry.status === 'done') status = 'Получено';
  else if (entry.status === 'overdue') status = 'Просрочено';
  else if (entry.status === 'waiting') status = 'Ждёт выплаты зарплаты';
  else status = 'Ожидается';

  const canMark = (isOpen && !separate && !entry.frozen) || held;
  const canUnmark = entry.marked || (entry.frozen && !held && !!markedAt);

  return (
    <Box status={status}>
      {canMark && (
        <>
          <button className="btn primary" disabled={busy}
            onClick={() => run(() => financeApi.setInstallmentMark(inst.id, { ym: entry.ym, on: true }), 'Отмечено: получил')}>
            ✓ Получил
          </button>
          <Hint>
            {held
              ? 'Месяц станет зелёным, в зарплате и у сотрудника — «удержано». Суммы не изменятся.'
              : `Месяц станет зелёным, в зарплате и у сотрудника — «удержано». Удержание ${money(entry.outstanding)} в ведомости за ${month} остаётся.`}
          </Hint>
        </>
      )}
      {isOpen && separate && (
        <>
          <div className="pln-act-row">
            <AmountField label="Сумма" value={got} onChange={setGot}
              error={gotOver ? `Больше остатка: осталось ${money(Number(row.remaining) || 0)}` : null} />
            <PaidDateField label="Когда" value={gotDate} onChange={setGotDate} />
          </div>
          <AccountField label="Куда пришли деньги" accounts={accounts} value={accountId} onChange={setAccountId}
            placeholder="Выберите счёт" suffix=" — доход «Возврат долга»" />
          <Hint>
            {!accountId ? 'Выберите счёт — деньги запишутся доходом «Возврат долга».'
              : g > entry.outstanding + 0.005 ? 'Месяц станет зелёным, лишнее закроет следующие месяцы.' : 'Месяц станет зелёным.'}
          </Hint>
          <button className="btn primary" disabled={busy || !canGot}
            onClick={() => canGot && run(() => financeApi.addInstallmentPayment(inst.id, { amount: g, date: gotDate, accountId, ym: entry.ym }), 'Платёж записан')}>
            Получено{g > 0 ? ` ${money(g)}` : ''}
          </button>
        </>
      )}
      {isOpen && editable && (
        <button className="btn ghost" aria-expanded={edit === 'amount'} onClick={() => setEdit(edit === 'amount' ? null : 'amount')}>Изменить сумму месяца</button>
      )}
      {edit === 'amount' && (
        <div className="pln-act-sub">
          <AmountField label={separate ? 'Сумма за месяц' : `Удержать из зарплаты за ${month}`} value={newAmount} onChange={setNewAmount} />
          <Hint>Больше обычного — рассрочка закроется раньше, меньше — срок сдвинется. Осталось {money(Number(row.remaining) || 0)}</Hint>
          <button className="btn" disabled={busy || !(na > 0)}
            onClick={() => na > 0 && run(() => financeApi.setInstallmentMonth(inst.id, { ym: entry.ym, amount: na }), 'Сумма месяца сохранена')}>
            Сохранить сумму
          </button>
        </div>
      )}
      {isOpen && separate && (
        <button className="btn ghost" aria-expanded={edit === 'date'} onClick={() => setEdit(edit === 'date' ? null : 'date')}>Перенести дату</button>
      )}
      {edit === 'date' && (
        <div className="pln-act-sub">
          <Field label="Дата платежа">
            {(id) => <input id={id} type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />}
          </Field>
          <button className="btn" disabled={busy || !newDate || newDate === entry.date}
            onClick={() => run(() => financeApi.setInstallmentDue(inst.id, { ym: entry.ym, date: newDate }), 'Дата перенесена')}>
            Сохранить дату
          </button>
        </div>
      )}
      {canUnmark && (
        <button className="btn danger" disabled={busy}
          onClick={() => run(() => financeApi.setInstallmentMark(inst.id, { ym: entry.ym, on: false }), 'Отметка снята', {
            confirm: { label: 'Снять отметку', text: entry.frozen ? 'Снять отметку «получил»? Снова будет «на рассрочку». Суммы не изменятся.'
              : 'Снять отметку «получил»? Месяц снова станет «ожидается». Удержание в ведомости не меняется.' },
          })}>Снять отметку</button>
      )}
      {payments.map((p) => (
        <button key={p.id} className="btn danger" disabled={busy}
          onClick={() => run(async () => {
            const res: any = await financeApi.removeInstallmentPayment(inst.id, p.id);
            // QA 17.12.2026: доход на счёте не отменился — не молчим (failedTx).
            // Бросаем ошибку, чтобы не было двух тостов («отменено» и «не отменился»):
            // run покажет один красный и закроет окно (платёж уже снят — повтор не нужен).
            if (Array.isArray(res?.failedTx) && res.failedTx.length) {
              throw new Error('Получение отменено, но доход на счёте не отменился — проверьте журнал операций');
            }
          }, 'Получение отменено', {
            closeOnError: true,
            confirm: { label: 'Отменить получение', text: `Отменить платёж ${formatDate(String(p.date).slice(0, 10))} целиком — ${money(Number(p.amount) || 0)}?${p.txId ? ' Доход на счёт тоже отменится.' : ''}` },
          })}>
          Отменить получение {money(Number(p.amount) || 0)}
        </button>
      ))}
      {entry.frozen && (
        <Hint>Эти деньги удержаны при выплате зарплаты. Отменить можно только вместе с выплатой: «Зарплата» → {month} → «Отменить выплату».</Hint>
      )}
      {link}
    </Box>
  );
}

// ─── Обычная операция и «Прочее» ───────────────────────────────────
// Открываем ту же форму, что на «Транзакциях» (TransactionModal): там сумма,
// дата, счёт, категория и «Отменить операцию».

function TxActions({ item, onOpenForm }: { item: any; onOpenForm?: (form: PlanForm) => void }) {
  const tx = item.tx;
  const future = String(item.date || '').slice(0, 10) > todayISO();
  const editable = !!tx && !!onOpenForm && !isImportedArchive(tx) && tx.status !== 'cancelled';
  return (
    <Box status={future ? 'Запланировано' : 'Проведено'}>
      {editable ? (
        <>
          <button className="btn primary" onClick={() => onOpenForm!({ kind: 'tx', tx })}>Изменить операцию</button>
          <Hint>Там же — сумма, дата, счёт и «Отменить операцию».</Hint>
        </>
      ) : tx && isImportedArchive(tx) ? <Hint>Операция из архива Notion — её не меняют.</Hint> : null}
    </Box>
  );
}

function MiscActions({ item, onOpenForm }: { item: any; onOpenForm?: (form: PlanForm) => void }) {
  const txs: any[] = Array.isArray(item.txs) ? item.txs : [];
  return (
    <Box status={item.done ? 'Проведено' : 'Запланировано'}>
      {onOpenForm && txs.length > 0 && (
        <ul className="pln-act-ops" aria-label="Операции дня">
          {txs.map((t) => (
            <li key={t.id}>
              <button type="button" className="pln-act-op"
                disabled={isImportedArchive(t) || t.status === 'cancelled'}
                onClick={() => onOpenForm({ kind: 'tx', tx: t })}>
                <span className="t">{t.comment || t.categoryName || 'Расход'}</span>
                <span className="a">−{money(Number(t.amount) || 0)}</span>
                <span className="go" aria-hidden="true">Изменить</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Box>
  );
}
