// Рассрочки сотрудников (/finance/expense/installments). Компания купила
// сотруднику вещь, деньги возвращаются частями. Решения владельца:
// 26.10.2026 — своя карточка на «Расходе» + колонка «Рассрочка» в ведомости;
// 27.10.2026 — вид «карточки» (вариант А), у каждой рассрочки свой способ:
// «из зарплаты» (удерживаем в день выплаты ЗП, 10-го) или «платит отдельно»
// (к своему числу месяца, владелец отмечает «получено»); просрочка красным.
// Позже 27.10: деньги закрывают ближайшие месяцы (зелёные, из зарплаты за них
// не удерживаем), счёт обязателен; месяц «из зарплаты» отмечают «удержано» —
// удержание остаётся; любой месяц открывается окном с отменой.
// Менять может только владелец, сотрудник видит своё в профиле.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { financeApi } from '@/services/api.service';
import { money, moneyBare, monthLabel, shiftYm, todayISO, currentYm, apiErr, pluralRu, parseAmount } from './finlib';
import { FinLoading, FinLoadError, FinModal, finConfirm, invalidateFinance } from './FinKit';
import FinIcon from './FinIcon';
import { AccountMark } from './AccountIdentity';
import { firstLastName } from '@/lib/name';

export const INSTALLMENT_COLOR = '#47aaa4';
/** День выплаты зарплаты — в этот день удерживается рассрочка «из зарплаты». */
const SALARY_PAY_DAY = 10;

// Общий разбор суммы (15.11.2026): «1,234.56» раньше читалось как 1.234.
const num = (s: string) => parseAmount(s) || 0;

/** QA 17.12.2026: при удалении рассрочки или получения сервер возвращает
 *  failedTx — связанные операции на счетах, которые отменить не удалось.
 *  Молчать нельзя: деньги на счёте останутся, хотя запись исчезла. */
function failedTxCount(res: any): number {
  return Array.isArray(res?.failedTx) ? res.failedTx.length : 0;
}
function failedTxText(done: string, n: number): string {
  const what = n === 1 ? 'операция на счёте не отменилась'
    : pluralRu(n, 'операция не отменилась', 'операции не отменились', 'операций не отменились');
  return `${done}, но ${what} — проверьте журнал операций`;
}

export type Entry = {
  ym: string; date: string; amount: number; paid: number; outstanding: number;
  status: 'done' | 'planned' | 'overdue' | 'waiting' | 'skip'; frozen: boolean; custom: boolean;
  /** Закрыто деньгами / удержано из зарплаты (выплаченной или отмеченное). */
  cash: number; withheld: number; marked: boolean;
  paymentIds: string[]; paidAt: string | null;
  /** Владелец отметил «получил» (02.12.2026). Выплаченный месяц без отметки —
   *  «на рассрочку»: удержано из зарплаты, но получение не подтверждено. */
  received?: boolean;
};

/** Выплаченный месяц «из зарплаты», получение которого ещё не отметили.
 *  Экспорт — для карточки «Планирования» (11.12.2026), правила те же. */
export const awaitingMark = (e: Entry) => e.frozen && e.status === 'done' && e.received === false;

const MONTHS_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв.', 'февр.', 'марта', 'апр.', 'мая', 'июня', 'июля', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
/** «за нояб.» — месяц зарплаты на плашке графика (03.12.2026): плашка «10 дек.»
 *  — это удержание из ЗП за ноябрь, а не за декабрь. */
const MONTHS_NOM_SHORT = ['янв.', 'февр.', 'март', 'апр.', 'май', 'июнь', 'июль', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const salaryMonthShort = (ym: string) => MONTHS_NOM_SHORT[Number(ym.slice(5, 7)) - 1] ?? ym;
/** Заголовок плашки «из зарплаты»: месяц ЗП, год — если не текущий. */
const salaryMonthTitle = (ym: string) =>
  `${salaryMonthShort(ym)}${ym.slice(0, 4) !== todayISO().slice(0, 4) ? ` ${ym.slice(0, 4)}` : ''}`;

/** «10 ноября», «5 сент. 2027» — год только если не текущий. */
function dayLabel(iso: string, short = false): string {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  const year = y !== Number(todayISO().slice(0, 4)) ? ` ${y}` : '';
  return `${d} ${(short ? MONTHS_SHORT : MONTHS_GEN)[m - 1]}${year}`;
}

/** «декабрь» — месяц начисления зарплаты, без года. */
const monthName = (ym: string) => MONTHS_NOM[Number(ym.slice(5, 7)) - 1] ?? ym;

/** «а», «а и б», «а, б и в». */
const listRu = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} и ${xs[xs.length - 1]}`);

// «Зарипова Умрона» — фамилия и имя для заголовков окон: общая firstLastName
// из lib/name (18.12.2026; раньше здесь была своя копия «первые два слова»).

const lastDayOf = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };

/** Банки, через которые компания обычно берёт рассрочку (30.10.2026). */
const BANKS = ['Алиф', 'Эсхата'];

/** Дата платежа за месяц ym по правилам сервера (installments.logic dueDateOf). */
function dueDate(method: string, ym: string, dueDay: number, moved?: string | null): string {
  if (method !== 'separate') return `${shiftYm(ym, 1)}-${String(SALARY_PAY_DAY).padStart(2, '0')}`;
  if (moved) return moved;
  return `${ym}-${String(Math.min(Math.max(1, dueDay || 1), lastDayOf(ym))).padStart(2, '0')}`;
}

function useAccounts(): any[] {
  const { data } = useQuery({ queryKey: ['finref', 'accounts'], queryFn: () => financeApi.accounts() });
  return (data ?? []).filter((a: any) => !a.archived);
}

const isSeparate = (r: any) => r?.installment?.method === 'separate';

/** Какие месяцы закроет платёж — как на сервере (allocatePayment): сначала
 *  выбранный месяц, потом ближайшие открытые по порядку. */
function allocPreview(plan: Entry[], amount: number, preferYm?: string) {
  const open = plan.filter((e) => e.outstanding > 0 && !e.frozen && !e.marked);
  const ordered = preferYm ? [...open.filter((e) => e.ym === preferYm), ...open.filter((e) => e.ym !== preferYm)] : open;
  const out: Array<{ entry: Entry; amount: number; full: boolean }> = [];
  let left = Math.round(amount * 100) / 100;
  for (const e of ordered) {
    if (left <= 0.005) break;
    const take = Math.min(left, e.outstanding);
    out.push({ entry: e, amount: take, full: take >= e.outstanding - 0.005 });
    left = Math.round((left - take) * 100) / 100;
  }
  return out;
}

/** «ЗУ» — первые буквы фамилии и имени для кружка в блоке. */
const initials = (name?: string | null) =>
  String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/** Дней до даты: 0 — сегодня, меньше нуля — дата прошла. */
function daysUntil(iso: string): number {
  const at = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00`).getTime();
  return Math.round((at(String(iso)) - at(todayISO())) / 86400000);
}
const soonLabel = (n: number) => (n === 0 ? 'сегодня' : n === 1 ? 'завтра' : `через ${pluralRu(n, 'день', 'дня', 'дней')}`);

/** Плановый платёж банку: id — для «Оплатили банку» и отмены. */
type BankPp = { id: string; date: string; amount: number; planned?: number; paid?: boolean; overdue?: boolean };

const CAP_OURS = 'Сотрудник возвращает нам';
const CAP_BANK = 'Мы платим банку';

export function InstallmentsList() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['finance', 'installments'],
    queryFn: () => financeApi.installments(),
  });
  const [formFor, setFormFor] = useState<any | 'new' | null>(null);
  const [entryFor, setEntryFor] = useState<{ row: any; entry: Entry } | null>(null);
  const [payFor, setPayFor] = useState<{ row: any; amount?: number; ym?: string } | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  // «+ Рассрочка»: компании в банке или сотруднику (30.10.2026, вариант Б).
  const [addOpen, setAddOpen] = useState(false);
  const [bankFor, setBankFor] = useState<any | 'new' | null>(null);
  const [bankPayFor, setBankPayFor] = useState<{ bank: any; pp: BankPp } | null>(null);

  if (isLoading) return <FinLoading />;
  if (isError) return <FinLoadError onRetry={refetch} />;

  const rows: any[] = data?.rows ?? [];
  const stats = data?.stats ?? { remaining: 0, total: 0, paid: 0, count: 0, people: 0, next: null, overdue: null };
  const banks: any[] = data?.banks ?? [];
  const bankStats = data?.bankStats ?? { remaining: 0, monthly: 0, count: 0, closed: 0, next: null };
  const openYm: string = data?.latestOpenYm ?? currentYm();
  // Банковская часть рассрочки сотруднику — в его же блоке, в колонке
  // «банку»; кредиты компании (без сотрудника) — своими блоками.
  const bankOf = (instId: string) => banks.find((b) => b.installmentId === instId) ?? null;
  // Блок закрыт, когда сотрудник вернул всё и банку тоже всё заплатили.
  const isClosed = (r: any) => r.done && !(bankOf(r.installment.id)?.done === false);
  const active = rows.filter((r) => !isClosed(r));
  const closed = rows.filter(isClosed);
  const ownBanks = banks.filter((b) => !b.installmentId);
  const ownActive = ownBanks.filter((b) => !b.done);
  const ownClosed = ownBanks.filter((b) => b.done);

  async function undoBank(pp: BankPp) {
    const ok = await finConfirm(`Отменить оплату банку ${money(pp.amount)} за ${dayLabel(pp.date)}? Расход со счёта отменится, платёж вернётся в план.`, { danger: true, confirmLabel: 'Отменить оплату' });
    if (!ok) return;
    try {
      await financeApi.unreceivePlanned(pp.id);
      invalidateFinance(qc);
      toast.success('Оплата банку отменена');
    } catch (e) { toast.error(apiErr(e)); }
  }

  const block = (r: any) => (
    <InstallmentBlock key={r.installment.id} row={r} openYm={openYm} bank={bankOf(r.installment.id)}
      onEdit={() => setFormFor(r)}
      onEntry={(entry) => setEntryFor({ row: r, entry })}
      onPay={(amount) => setPayFor({ row: r, amount })}
      onBankPay={(bank, pp) => setBankPayFor({ bank, pp })} onBankUndo={undoBank} />
  );
  const credit = (b: any) => (
    <BankCreditBlock key={b.id} bank={b} onEdit={() => setBankFor(b)}
      onBankPay={(pp) => setBankPayFor({ bank: b, pp })} onBankUndo={undoBank} />
  );
  const bankNext = bankStats.next;
  const bankSoon = bankNext && !bankNext.overdue ? daysUntil(bankNext.date) : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="flex" style={{ color: INSTALLMENT_COLOR }}><FinIcon name="installment" size={22} /> <span style={{ color: 'var(--text)' }}>Рассрочки</span></h1>
          <p>Кредиты и рассрочки компании в банках и покупки сотрудникам</p>
        </div>
        <div className="fin-inst-add">
          <button className="btn primary" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}><FinIcon name="plus" size={16} /> Рассрочка</button>
          {addOpen && (
            <>
              <div className="fin-inst-add-shade" onClick={() => setAddOpen(false)} />
              <div className="fin-inst-add-menu" role="menu" aria-label="Новая рассрочка">
                <button type="button" role="menuitem" onClick={() => { setAddOpen(false); setBankFor('new'); }}>
                  <b>Компании — кредит или рассрочка в банке</b><span>платим банку сами, сотрудник не участвует</span>
                </button>
                <button type="button" role="menuitem" onClick={() => { setAddOpen(false); setFormFor('new'); }}>
                  <b>Сотруднику</b><span>вернёт из зарплаты или отдельно; можно через банк</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {rows.length === 0 && banks.length === 0 ? (
        <div className="card empty">
          <div className="big"><FinIcon name="installment" size={30} /></div>
          Рассрочек нет — нажмите «＋ Рассрочка», если купили сотруднику вещь с возвратом частями
        </div>
      ) : (
        <div className="fin-inst-page">
          {/* Итоги (01.11.2026, вариант А2): слева всегда «нам», справа «банкам». */}
          <div className="fin-inst-sum2" role="group" aria-label="Итого по рассрочкам">
            <section className="ours" aria-label="Сотрудники возвращают нам">
              <h2><span className="fin-inst-dot ours" />Сотрудники возвращают нам</h2>
              <div className="kvs">
                <div className="kv">
                  <span className="lb">Должны нам</span>
                  <span className="vl ours">{money(stats.remaining)}</span>
                  <span className="sb">{stats.people > 0 ? pluralRu(stats.people, 'сотрудник', 'сотрудника', 'сотрудников') : 'никто не должен'}</span>
                </div>
                <div className="kv">
                  {stats.overdue ? (
                    <>
                      <span className="lb late">Просрочено</span>
                      <span className="vl neg">{money(stats.overdue.amount)}</span>
                      <span className="sb">срок был {dayLabel(stats.overdue.since)}</span>
                    </>
                  ) : (
                    <>
                      <span className="lb">Ближайший возврат</span>
                      <span className="vl">{stats.next ? `${dayLabel(stats.next.date, true)} · ${money(stats.next.amount)}` : '—'}</span>
                      <span className="sb">
                        {stats.next
                          ? [stats.next.method === 'separate' ? 'платит отдельно' : 'из зарплаты', String(stats.next.employeeName || '').split(/\s+/)[0]].filter(Boolean).join(' · ')
                          : 'возвратов впереди нет'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </section>
            <section className="bank" aria-label="Мы платим банкам">
              <h2><span className="fin-inst-dot bank" />Мы платим банкам</h2>
              <div className="kvs">
                <div className="kv">
                  <span className="lb">Банкам осталось</span>
                  <span className="vl bank">{money(bankStats.remaining)}</span>
                  <span className="sb">
                    {bankStats.count > 0 ? pluralRu(bankStats.count, 'рассрочка', 'рассрочки', 'рассрочек') : 'рассрочек в банках нет'}
                    {bankStats.closed > 0 ? ` · ${bankStats.closed} ${bankStats.closed === 1 ? 'закрыта' : 'закрыты'}` : ''}
                  </span>
                </div>
                <div className="kv">
                  <span className={`lb${bankNext?.overdue ? ' late' : ''}`}>{bankNext?.overdue ? 'Не оплачено банку' : 'Ближайший платёж банку'}</span>
                  <span className={`vl${bankNext?.overdue ? ' neg' : ''}`}>{bankNext ? `${dayLabel(bankNext.date, true)} · ${money(bankNext.amount)}` : '—'}</span>
                  <span className="sb">
                    {bankNext
                      ? [bankNext.bank, bankNext.overdue ? 'срок прошёл' : bankSoon !== null && bankSoon <= 7 ? soonLabel(bankSoon) : bankNext.name].filter(Boolean).join(' · ')
                      : 'платежей банкам впереди нет'}
                  </span>
                </div>
              </div>
            </section>
          </div>

          <div className="fin-inst-rows">
            <div className="fin-inst-row fin-inst-colhead" aria-hidden="true">
              <div>Сотрудник и покупка</div>
              <div className="ours"><span className="fin-inst-dot ours" />{CAP_OURS}</div>
              <div className="bank"><span className="fin-inst-dot bank" />{CAP_BANK}</div>
              <div />
            </div>
            {active.map(block)}
            {ownActive.map(credit)}
          </div>

          {closed.length + ownClosed.length > 0 && (
            <>
              <button type="button" className="btn ghost sm fin-inst-closed-toggle" onClick={() => setShowClosed((v) => !v)} aria-expanded={showClosed}>
                {showClosed ? 'Скрыть закрытые' : `Закрытые · ${closed.length + ownClosed.length}`}
              </button>
              {showClosed && (
                <div className="fin-inst-rows">
                  {closed.map(block)}
                  {ownClosed.map(credit)}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {formFor && <InstallmentFormModal row={formFor === 'new' ? null : formFor} openYm={openYm} onClose={() => setFormFor(null)} />}
      {entryFor && (
        <InstallmentEntryModal row={entryFor.row} entry={entryFor.entry} openYm={openYm} onClose={() => setEntryFor(null)}
          onPay={(ym, amount) => { setPayFor({ row: entryFor.row, ym, amount }); setEntryFor(null); }} />
      )}
      {payFor && <InstallmentPaymentModal row={payFor.row} amount={payFor.amount} ym={payFor.ym} onClose={() => setPayFor(null)} />}
      {bankFor && <BankCreditModal bank={bankFor === 'new' ? null : bankFor} onClose={() => setBankFor(null)} />}
      {bankPayFor && <BankPayModal bank={bankPayFor.bank} pp={bankPayFor.pp} onClose={() => setBankPayFor(null)} />}
    </>
  );
}

// ─── Блок сотрудника: Покупка | нам | банку (01.11.2026, вариант А2) ───

/** Левая ячейка блока: кружок, кто, что купили, сумма, «изменить». */
function WhoCell({ mark, title, item, sub, onEdit }: {
  mark: ReactNode; title: string; item?: string; sub?: string; onEdit: () => void;
}) {
  return (
    <div className="fin-inst-who2">
      {mark}
      <div className="tx">
        <b className="nm">{title}</b>
        {item && <span className="it">{item}</span>}
        {sub && <span className="sb">{sub}</span>}
        <button type="button" className="fin-inst-link" onClick={onEdit}>изменить</button>
      </div>
    </div>
  );
}

/** Кнопка «График платежей» — справа в блоке, на телефоне — строкой внизу. */
function ToggleCell({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="fin-inst-tog">
      <button type="button" className={`fin-inst-exp${open ? ' on' : ''}`} aria-expanded={open}
        aria-label={open ? 'Скрыть график платежей' : 'Показать график платежей'} onClick={onToggle}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="lbl">{open ? 'Скрыть график' : 'График платежей'}</span>
      </button>
    </div>
  );
}

/** Пустая колонка: у кредита компании нет «нам», у покупки без банка — «банку». */
function EmptyCell({ side, text }: { side: 'ours' | 'bank'; text: string }) {
  return (
    <div className={`fin-inst-cell ${side} none`}>
      <span className="cap">{side === 'ours' ? CAP_OURS : CAP_BANK}</span>
      <span className="dash">—</span>
      <span className="hint">{text}</span>
    </div>
  );
}

/** Колонка «Мы платим банку»: остаток, ближайший платёж, «Оплатили банку». */
function BankCell({ bank, onPay }: { bank: any; onPay: (pp: BankPp) => void }) {
  const nx: BankPp | null = bank.next ?? null;
  const soon = nx && !nx.overdue ? daysUntil(nx.date) : null;
  return (
    <div className="fin-inst-cell bank">
      <span className="cap">{CAP_BANK}</span>
      {bank.done ? (
        <div className="amt"><span className="big ok">Выплачено</span><small>{money(bank.total)}</small></div>
      ) : (
        <div className="amt"><span className="big">{money(bank.remaining)}</span><small>осталось из {moneyBare(bank.total)}</small></div>
      )}
      <div className="progress"><i style={{ width: `${bank.progress ?? 0}%`, background: bank.done ? 'var(--green)' : 'var(--red)' }} /></div>
      {nx ? (
        <div className={`nx${nx.overdue ? ' late' : ''}`}>
          <span className="lb">{nx.overdue ? 'Не оплачено' : 'Следующий'}</span>
          <b>{dayLabel(nx.date, true)} · {money(nx.amount)}</b>
          <span className="tag">{bank.bank || 'банк'}{bank.dueDay ? ` · ${bank.dueDay}-го` : ''}</span>
          {nx.overdue ? <span className="tag late">срок прошёл</span>
            : soon !== null && soon <= 7 ? <span className="tag soon">{soonLabel(soon)}</span> : null}
        </div>
      ) : !bank.done ? (
        <span className="hint">Платежей по плану нет — поменяйте платёж в месяц в «изменить».</span>
      ) : null}
      {nx && (
        <>
          <span className="hint">платим сами — отметьте, когда оплатили</span>
          <div className="acts"><button type="button" className="fin-inst-act bank" onClick={() => onPay(nx)}>Оплатили банку</button></div>
        </>
      )}
    </div>
  );
}

/** График платежей банку: «до CRM», два последних оплаченных, впереди. */
function BankPills({ bank, onPay, onUndo }: { bank: any; onPay: (pp: BankPp) => void; onUndo: (pp: BankPp) => void }) {
  const plan: BankPp[] = bank.plan ?? [];
  const paid = plan.filter((p) => p.paid).slice(-2);
  const open = plan.filter((p) => !p.paid);
  const before = Number(bank.paidBefore) > 0;
  const room = Math.max(3, 7 - paid.length - (before ? 1 : 0));
  const shown = open.slice(0, room);
  const hidden = open.length - shown.length;
  const lastOpen = open[open.length - 1];
  if (!plan.length && !before) return <span className="hint">Платежей в графике нет</span>;
  return (
    <div className="fin-inst-pills">
      {before && <span className="fin-inst-p done"><em>до CRM</em><b>✓ {moneyBare(bank.paidBefore)}</b></span>}
      {paid.map((p) => (
        <button key={p.id} type="button" className="fin-inst-p done" title="Отменить оплату" onClick={() => onUndo(p)}>
          <em>{dayLabel(p.date, true)}</em><b>✓ {moneyBare(p.amount)}</b><small>оплачено</small>
        </button>
      ))}
      {shown.map((p) => (
        <button key={p.id} type="button" className={`fin-inst-p${p.overdue ? ' late' : p.id === bank.next?.id ? ' now' : ''}`} onClick={() => onPay(p)}>
          <em>{dayLabel(p.date, true)}{p.overdue ? ' · нет' : ''}</em><b>{moneyBare(p.amount)}</b>
        </button>
      ))}
      {hidden > 0 && lastOpen && <span className="fin-inst-p more">ещё {hidden} · до {dayLabel(lastOpen.date, true)}</span>}
    </div>
  );
}

/** Кредит или рассрочка компании в банке — такой же блок, в «нам» прочерк. */
function BankCreditBlock({ bank, onEdit, onBankPay, onBankUndo }: {
  bank: any; onEdit: () => void; onBankPay: (pp: BankPp) => void; onBankUndo: (pp: BankPp) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className={`fin-inst-emp${open ? ' open' : ''}${bank.next?.overdue ? ' late' : ''}${bank.done ? ' closed' : ''}`} aria-label={`${bank.name} — кредит компании`}>
      <div className="fin-inst-row">
        <WhoCell mark={<AccountMark name={bank.bank || 'банк'} compact />} title={bank.name}
          item={`кредит компании${bank.bank ? ` · ${bank.bank}` : ''}`} sub={money(bank.total)} onEdit={onEdit} />
        <EmptyCell side="ours" text="сотрудник не участвует" />
        <BankCell bank={bank} onPay={onBankPay} />
        <ToggleCell open={open} onToggle={() => setOpen((v) => !v)} />
      </div>
      {open && (
        <div className="fin-inst-row fin-inst-schedrow" aria-label="График платежей">
          <div className="fin-inst-who2 sub"><div className="tx"><b>График платежей</b><span className="sb">{bank.name}</span></div></div>
          <div className="fin-inst-cell ours none"><span className="cap">{CAP_OURS}</span><span className="dash">—</span></div>
          <div className="fin-inst-cell bank"><span className="cap">{CAP_BANK}</span><BankPills bank={bank} onPay={onBankPay} onUndo={onBankUndo} /></div>
          <div className="fin-inst-tog" />
        </div>
      )}
    </section>
  );
}

/** Окно «Кредит или рассрочка компании в банке»: что взяли, банк, сумма,
 *  платёж и день. Хранится долгом вида «банк» — платежи стоят в
 *  «Планировании», «Оплачено» пишет расход (30.10.2026). */
function BankCreditModal({ bank, onClose }: { bank: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const isEdit = !!bank;
  const [name, setName] = useState<string>(bank?.name ?? '');
  const [bankPick, setBankPick] = useState<string>(bank?.bank ? (BANKS.includes(bank.bank) ? bank.bank : 'other') : BANKS[0]);
  const [bankOther, setBankOther] = useState<string>(bank?.bank && !BANKS.includes(bank.bank) ? bank.bank : '');
  const [total, setTotal] = useState<string>(bank ? String(bank.total) : '');
  const [before, setBefore] = useState<string>(bank ? String(bank.paidBefore || '') : '');
  const [monthly, setMonthly] = useState<string>(bank ? String(bank.monthly || '') : '');
  const [day, setDay] = useState<number>(Number(bank?.dueDay) || 10);
  const [busy, setBusy] = useState(false);
  const bankName = bankPick === 'other' ? bankOther.trim() : bankPick;
  const t = num(total), b = num(before), mo = num(monthly);
  const rest = Math.max(0, t - b);
  const count = mo > 0 ? Math.ceil(rest / mo - 1e-9) : 0;
  const lastAmount = count > 0 ? Math.round((rest - mo * (count - 1)) * 100) / 100 : 0;
  const start = dueDate('separate', currentYm(), day) < todayISO() ? shiftYm(currentYm(), 1) : currentYm();
  const dates = Array.from({ length: Math.min(count, 120) }, (_, i) => dueDate('separate', shiftYm(start, i), day));
  const valid = !!name.trim() && !!bankName && t > 0 && b <= t && mo > 0;

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const body = { name: name.trim(), counterparty: bankName, totalAmount: t, paidBefore: b, monthlyPayment: mo, dueDay: day };
      if (isEdit) await financeApi.updateDebt(bank.id, body);
      else await financeApi.createDebt({ ...body, kind: 'bank' });
      invalidateFinance(qc);
      toast.success(isEdit ? 'Сохранено' : 'Кредит добавлен');
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  async function remove() {
    if (!bank || busy) return;
    const ok = await finConfirm(`Удалить «${bank.name}»? Уже оплаченные платежи останутся в расходах.`, { danger: true, confirmLabel: 'Удалить' });
    if (!ok) return;
    setBusy(true);
    try {
      await financeApi.removeDebt(bank.id);
      invalidateFinance(qc);
      toast.success('Удалено');
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  return (
    <FinModal title={isEdit ? bank.name : 'Кредит или рассрочка компании'} onClose={onClose} width={580}
      footer={<>
        {isEdit && !bank.installmentId && <button className="btn danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={remove}>Удалить</button>}
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!valid || busy} onClick={save}>{busy ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить'}</button>
      </>}>
      <div className="field"><label>Что взяли</label><input autoFocus={!isEdit} value={name} maxLength={200} placeholder="например, камера Sony" onChange={(e) => setName(e.target.value)} /></div>
      <div className="field">
        <label>Банк</label>
        <div className="fin-inst-banks" role="radiogroup" aria-label="Банк">
          {BANKS.map((x) => (
            <button key={x} type="button" role="radio" aria-checked={bankPick === x} className={bankPick === x ? 'on' : ''} onClick={() => setBankPick(x)}>
              <AccountMark name={x} compact />{x}
            </button>
          ))}
          <button type="button" role="radio" aria-checked={bankPick === 'other'} className={bankPick === 'other' ? 'on' : ''} onClick={() => setBankPick('other')}>
            <AccountMark name="банк" compact />Другой
          </button>
        </div>
        {bankPick === 'other' && <input value={bankOther} maxLength={200} placeholder="название банка" onChange={(e) => setBankOther(e.target.value)} style={{ marginTop: 8 }} />}
      </div>
      <div className="form-grid">
        <div className="field"><label>Сумма кредита</label><input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></div>
        <div className="field"><label>Уже заплатили банку</label><input inputMode="decimal" value={before} placeholder="0" onChange={(e) => setBefore(e.target.value)} /></div>
      </div>
      {b > t && <p className="mini neg" style={{ margin: 0 }}>«Уже заплатили» больше суммы кредита.</p>}
      <div className="form-grid">
        <div className="field"><label>В месяц</label><input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></div>
        <div className="field">
          <label>День оплаты</label>
          <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}-е число</option>)}
          </select>
        </div>
      </div>
      {count > 0 && b <= t && dates.length > 0 && (
        <div className="fin-inst-plan">
          <div className="h">
            <b>{pluralRu(count, 'платёж', 'платежа', 'платежей')} по {money(mo)}</b>
            {lastAmount !== mo ? `, последний ${money(lastAmount)}` : ''}
            {' · '}{count > 1 ? `с ${dayLabel(dates[0])} по ${dayLabel(dates[dates.length - 1])}` : dayLabel(dates[0])}
          </div>
          <span className="mini muted">Каждый платёж встанет в «Планирование» на {day}-е. «Оплачено» — расход со счёта, остаток банку уменьшится.</span>
        </div>
      )}
    </FinModal>
  );
}

/** Платёж месяца можно поправить, пока он не оплачен: «отдельно» — всегда,
 *  «из зарплаты» — пока зарплата месяца не выплачена и период открыт. */
export function entryEditable(row: any, e: Entry, openYm: string): boolean {
  if (row.done || e.status === 'done') return false;
  return isSeparate(row) || (!e.frozen && e.ym >= openYm);
}

/** Рассрочка сотрудника — отдельный блок с рамкой: покупка | сотрудник
 *  возвращает нам | мы платим банку; график раскрывается внутри блока,
 *  каждая сторона под своей колонкой. */
function InstallmentBlock({ row, openYm, bank, onEdit, onEntry, onPay, onBankPay, onBankUndo }: {
  row: any; openYm: string; bank?: any | null;
  onEdit: () => void; onEntry: (e: Entry) => void; onPay: (amount?: number) => void;
  onBankPay: (bank: any, pp: BankPp) => void; onBankUndo: (pp: BankPp) => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const inst = row.installment;
  const name: string = row.employee?.name ?? 'Сотрудник удалён';
  const separate = isSeparate(row);
  const plan: Entry[] = row.schedule ?? [];
  const late: Entry[] = plan.filter((e) => e.status === 'overdue');
  const nextEntry: Entry | undefined = plan.find((e) => e.outstanding > 0 && e.status !== 'overdue');
  const firstLate = late[0];

  // Полоса графика: «до CRM», два последних оплаченных, всё неоплаченное
  // по порядку — не больше 7 плашек, остаток одной строкой «ещё N».
  const done = plan.filter((e) => e.status === 'done').slice(-2);
  const openPlan = plan.filter((e) => e.status !== 'done');
  const room = Math.max(3, 7 - done.length - (Number(inst.paidBefore) > 0 ? 1 : 0));
  const shown = openPlan.slice(0, room);
  const hidden = openPlan.length - shown.length;
  const lastOpen = openPlan[openPlan.length - 1];

  async function skip(e: Entry) {
    const ok = await finConfirm(`Пропустить удержание ${money(e.amount)} ${dayLabel(e.date)}? Срок рассрочки сдвинется на месяц.`, { confirmLabel: 'Пропустить' });
    if (!ok) return;
    try {
      await financeApi.setInstallmentMonth(inst.id, { ym: e.ym, amount: 0 });
      invalidateFinance(qc);
      toast.success('Месяц пропущен — срок сдвинулся');
    } catch (err) { toast.error(apiErr(err)); }
  }

  // Любой месяц нажимается: оплаченный — посмотреть, когда и чем закрыт, и
  // отменить; открытый — отметить, поменять сумму, пропустить.
  const pill = (e: Entry) => {
    const held = awaitingMark(e);
    const cls = held ? '' : e.status === 'done' ? 'done' : e.status === 'overdue' ? 'late' : e.status === 'skip' ? 'skip' : e === nextEntry ? 'now' : '';
    const value = e.status === 'skip' ? 'пропуск'
      : held ? moneyBare(e.amount)
        : e.status === 'done' ? `✓ ${moneyBare(e.amount)}`
          : e.status === 'overdue' && e.paid > 0 ? `${moneyBare(e.outstanding)} из ${moneyBare(e.amount)}`
            : moneyBare(e.outstanding);
    // «Из зарплаты» (03.12.2026): плашка — это месяц зарплаты («нояб.» —
    // удержание из ЗП за ноябрь), день выплаты (10-е следующего месяца) —
    // мелко снизу. Владелец думает месяцами ЗП, дата «10 дек.» путала.
    const bySalary = !separate;
    const title = bySalary ? salaryMonthTitle(e.ym) : dayLabel(e.date, true);
    const note = held ? 'на рассрочку'
      : e.status === 'done'
        ? (e.cash > 0 && e.paidAt ? `получено ${dayLabel(e.paidAt, true)}` : 'удержано')
        : e.cash > 0 && e.status !== 'overdue' ? `внесено ${moneyBare(e.cash)}`
          : bySalary && e.status !== 'skip' ? `выплата ${dayLabel(e.date, true)}` : null;
    return (
      <button key={e.ym} type="button" className={`fin-inst-p ${cls}`} onClick={() => onEntry(e)}
        title={bySalary ? `Из зарплаты за ${monthName(e.ym)} · выплата ${dayLabel(e.date)}` : undefined}>
        <em>{title}{e.status === 'overdue' ? ' · нет' : ''}</em><b>{value}</b>
        {note && <small>{note}</small>}
      </button>
    );
  };

  const how = inst.bankName ? 'куплено через банк' : inst.purchaseTxId ? 'оплачено со счёта' : '';
  const methodTag = (
    <span className={`tag ${separate ? 'self' : 'sal'}`}>{separate ? `платит отдельно · ${inst.dueDay}-го` : 'из зарплаты'}</span>
  );
  const lateClass = late.length > 0 || !!bank?.next?.overdue;
  const closed = row.done && (!bank || bank.done);

  return (
    <section className={`fin-inst-emp${open ? ' open' : ''}${lateClass ? ' late' : ''}${closed ? ' closed' : ''}`} aria-label={`${name} — ${inst.name}`}>
      <div className="fin-inst-row">
        {/* Имя без отчества (18.12.2026), полное — в aria-label карточки. */}
        <WhoCell mark={<span className="fin-inst-av" aria-hidden="true">{initials(name)}</span>} title={firstLastName(name) || name}
          item={inst.name} sub={`${money(inst.totalAmount)}${how ? ` · ${how}` : ''}`} onEdit={onEdit} />

        <div className="fin-inst-cell ours">
          <span className="cap">{CAP_OURS}</span>
          {row.done ? (
            <div className="amt"><span className="big ok">Вернули всё</span><small>{money(inst.totalAmount)}</small></div>
          ) : (
            <div className="amt"><span className="big">{money(row.remaining)}</span><small>осталось из {moneyBare(inst.totalAmount)}</small></div>
          )}
          <div className="progress"><i style={{ width: `${row.progress ?? 0}%`, background: row.done ? 'var(--green)' : INSTALLMENT_COLOR }} /></div>
          {!row.done && (firstLate ? (
            <>
              <div className="nx late">
                <span className="lb">Просрочено · срок был {dayLabel(firstLate.date, true)}</span>
                <b>{money(row.overdue?.amount ?? firstLate.outstanding)}</b>
                {methodTag}
              </div>
              {nextEntry && <span className="hint">следующий — {dayLabel(nextEntry.date, true)}, {money(nextEntry.outstanding)}</span>}
            </>
          ) : nextEntry ? (
            <>
              <div className="nx">
                <span className="lb">Следующий</span>
                <b>{dayLabel(nextEntry.date, true)} · {money(nextEntry.outstanding)}</b>
                {methodTag}
              </div>
              <span className="hint">
                {separate ? 'вносит отдельно — отметьте, когда деньги придут'
                  : nextEntry.status === 'waiting' ? `ждёт выплаты зарплаты за ${monthLabel(nextEntry.ym, true)}`
                    : `удержится из ЗП за ${monthLabel(nextEntry.ym, true)} — после выплаты отметьте «Получил»`}
              </span>
            </>
          ) : (
            <span className="hint">По плану платежей нет — поменяйте сумму в месяц или внесите остаток.</span>
          ))}
          {!row.done && (
            <div className="acts">
              {separate ? (
                <>
                  <button type="button" className="fin-inst-act ours" onClick={() => onPay((row.overdue?.amount ?? 0) || nextEntry?.outstanding)}>
                    Получено{(row.overdue?.amount || nextEntry?.outstanding) ? ` ${money(row.overdue?.amount || nextEntry?.outstanding)}` : ''}
                  </button>
                  {(firstLate || nextEntry) && <button type="button" className="fin-inst-act" onClick={() => onEntry((firstLate || nextEntry)!)}>Перенести дату</button>}
                </>
              ) : (
                <>
                  <button type="button" className="fin-inst-act ours" onClick={() => onPay(Number(inst.monthlyAmount) || undefined)}>Принять платёж</button>
                  {nextEntry && entryEditable(row, nextEntry, openYm) && <button type="button" className="fin-inst-act" onClick={() => skip(nextEntry)}>Пропустить месяц</button>}
                </>
              )}
            </div>
          )}
        </div>

        {bank ? <BankCell bank={bank} onPay={(pp) => onBankPay(bank, pp)} />
          : <EmptyCell side="bank" text={inst.purchaseTxId ? 'компания заплатила сразу — банку ничего' : 'банк не участвует'} />}
        <ToggleCell open={open} onToggle={() => setOpen((v) => !v)} />
      </div>

      {open && (
        <div className="fin-inst-row fin-inst-schedrow" aria-label="График платежей">
          <div className="fin-inst-who2 sub"><div className="tx"><b>График платежей</b><span className="sb">{firstLastName(name)} · {inst.name}</span></div></div>
          <div className="fin-inst-cell ours">
            <span className="cap">{CAP_OURS}</span>
            {plan.length > 0 || Number(inst.paidBefore) > 0 ? (
              <div className="fin-inst-pills">
                {Number(inst.paidBefore) > 0 && <span className="fin-inst-p done"><em>до CRM</em><b>✓ {moneyBare(inst.paidBefore)}</b></span>}
                {done.map(pill)}
                {shown.map(pill)}
                {hidden > 0 && lastOpen && <span className="fin-inst-p more">ещё {hidden} · до {dayLabel(lastOpen.date, true)}</span>}
              </div>
            ) : <span className="hint">Платежей в графике нет</span>}
          </div>
          <div className={`fin-inst-cell bank${bank ? '' : ' none'}`}>
            <span className="cap">{CAP_BANK}</span>
            {bank ? <BankPills bank={bank} onPay={(pp) => onBankPay(bank, pp)} onUndo={onBankUndo} /> : <span className="dash">—</span>}
          </div>
          <div className="fin-inst-tog" />
        </div>
      )}
    </section>
  );
}

/** «Оплатили банку»: расход со счёта по плановому платежу банку — тот же,
 *  что «Оплачено» в «Планировании». Меньше суммы — остаток остаётся в плане. */
function BankPayModal({ bank, pp, onClose }: { bank: any; pp: BankPp; onClose: () => void }) {
  const qc = useQueryClient();
  const accounts = useAccounts();
  const planned = Number(pp.planned ?? pp.amount) || 0;
  const suggested = Math.min(planned, Number(bank.remaining) || planned);
  const [amount, setAmount] = useState<string>(suggested > 0 ? String(suggested) : '');
  const [date, setDate] = useState<string>(todayISO());
  const [accountId, setAccountId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const a = num(amount);
  const over = a > planned + 0.005;
  const part = a > 0 && a < planned - 0.005;
  const future = date > todayISO();
  const valid = a > 0 && !over && !!accountId && !!date && !future;

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await financeApi.receivePlanned(pp.id, { accountId, date, ...(part ? { amount: a } : {}) });
      invalidateFinance(qc);
      toast.success('Платёж банку записан');
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  return (
    <FinModal title={`Оплатили банку · ${bank.bank || 'банк'}`} onClose={onClose} width={560}
      footer={<>
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!valid || busy} onClick={save}>{busy ? 'Записываю…' : 'Записать оплату'}</button>
      </>}>
      <p style={{ margin: 0 }}>{bank.name} · платёж {dayLabel(pp.date)} — <b>{money(planned)}</b> · банку осталось {money(bank.remaining)}</p>
      <div className="form-grid">
        <div className="field"><label>Сумма</label><input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label>Когда оплатили</label><input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} /></div>
      </div>
      {over && <p className="mini neg" style={{ margin: 0 }}>Больше платежа по графику ({money(planned)}). Если платите банку больше — поменяйте платёж в месяц в «изменить».</p>}
      {future && <p className="mini neg" style={{ margin: 0 }}>Дата ещё не наступила — отметьте оплату, когда заплатите.</p>}
      {part && <p className="mini muted" style={{ margin: 0 }}>Остаток {money(planned - a)} останется в графике на {dayLabel(pp.date)}.</p>}
      <div className="field">
        <label>С какого счёта</label>
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="" disabled>Выберите счёт</option>
          {accounts.map((acc: any) => <option key={acc.id} value={acc.id}>{acc.name}</option>)}
        </select>
      </div>
      <span className="mini muted">Запишется расходом со счёта, остаток банку уменьшится. В «Планировании» этот платёж станет оплаченным.</span>
    </FinModal>
  );
}

// ─── Окна ────────────────────────────────────────────────

/** Новая рассрочка / правка: как возвращает, день оплаты и весь график. */
export function InstallmentFormModal({ row, openYm, onClose }: { row: any | null; openYm: string; onClose: () => void }) {
  const qc = useQueryClient();
  const accounts = useAccounts();
  const inst = row?.installment;
  const isEdit = !!inst;
  const { data: employees = [] } = useQuery({ queryKey: ['finref', 'employees'], queryFn: () => financeApi.employees() });
  const activeEmployees = useMemo(
    () => (employees as any[]).filter((e) => e.status === 'active' || e.id === inst?.employeeId)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru')),
    [employees, inst?.employeeId],
  );
  const deducted = (row?.history ?? []).some((h: any) => h.kind === 'salary');

  const [employeeId, setEmployeeId] = useState<string>(inst?.employeeId ?? '');
  const [name, setName] = useState<string>(inst?.name ?? '');
  const [total, setTotal] = useState<string>(inst ? String(inst.totalAmount) : '');
  const [before, setBefore] = useState<string>(inst ? String(inst.paidBefore || '') : '');
  const [monthly, setMonthly] = useState<string>(inst ? String(inst.monthlyAmount) : '');
  const [method, setMethod] = useState<'salary' | 'separate'>(inst?.method === 'separate' ? 'separate' : 'salary');
  const [dueDay, setDueDay] = useState<number>(Number(inst?.dueDay) || 5);
  // Пока первый месяц не выбрали руками, подставляем ближайший подходящий.
  const [startYm, setStartYm] = useState<string | null>(inst?.startYm ?? null);
  const [note, setNote] = useState<string>(inst?.note ?? '');
  // Как компания заплатила за покупку (31.10.2026): один выбор вместо двух
  // галочек. «Сразу деньгами компании» — расход со счёта один раз; «Через
  // банк» — компания сама платит банку в свой день, суммы как у сотрудника;
  // «Не записывать» — только учёт возврата.
  const [payKind, setPayKind] = useState<'company' | 'bank' | 'none'>(
    inst ? (inst.bankName ? 'bank' : inst.purchaseTxId ? 'company' : 'none') : 'company');
  const viaBank = payKind === 'bank';
  const [bankPick, setBankPick] = useState<string>(
    inst?.bankName ? (BANKS.includes(inst.bankName) ? inst.bankName : 'other') : BANKS[0]);
  const [bankOther, setBankOther] = useState<string>(inst?.bankName && !BANKS.includes(inst.bankName) ? inst.bankName : '');
  const [bankDay, setBankDay] = useState<number>(Number(inst?.bankDueDay) || 15);
  const [buyAccount, setBuyAccount] = useState<string>('');
  const [buyDate, setBuyDate] = useState<string>(todayISO());
  const [busy, setBusy] = useState(false);

  // Первый месяц: из зарплаты — с открытой ведомости, отдельно — с текущего;
  // по умолчанию «отдельно» — первый месяц, где дата платежа ещё впереди.
  const firstYm = method === 'separate' ? currentYm() : openYm;
  const monthOptions = useMemo(() => {
    const list = Array.from({ length: 12 }, (_, i) => shiftYm(firstYm, i));
    if (inst?.startYm && !list.includes(inst.startYm)) list.unshift(inst.startYm);
    return list;
  }, [firstYm, inst?.startYm]);
  const autoStart = method === 'separate' && dueDate('separate', firstYm, dueDay) < todayISO() ? shiftYm(firstYm, 1) : firstYm;
  const start = startYm && monthOptions.includes(startYm) ? startYm : autoStart;

  const t = num(total), b = num(before), mo = num(monthly);
  const rest = Math.max(0, t - b);
  const count = mo > 0 ? Math.ceil(rest / mo - 1e-9) : 0;
  const lastAmount = count > 0 ? Math.round((rest - mo * (count - 1)) * 100) / 100 : 0;
  const dates = Array.from({ length: Math.min(count, 120) }, (_, i) => dueDate(method, shiftYm(start, i), dueDay));
  const accountForBuy = buyAccount || accounts[0]?.id || '';
  const bankName = viaBank ? (bankPick === 'other' ? bankOther.trim() : bankPick) : '';
  // Банку — столько же платежей, первый — ближайшее число банка, которое ещё впереди.
  const bankStart = dueDate('separate', currentYm(), bankDay) < todayISO() ? shiftYm(currentYm(), 1) : currentYm();
  const bankDates = Array.from({ length: Math.min(count, 120) }, (_, i) => dueDate('separate', shiftYm(bankStart, i), bankDay));
  // QA 17.12.2026: стёртая «Дата покупки» уходила пустой строкой, и сервер
  // отвечал 400 «purchase.date must match…». Без даты не сохраняем.
  const needBuy = payKind === 'company' && !inst?.purchaseTxId;
  const buyDateMissing = needBuy && !buyDate;
  const valid = !!employeeId && !!name.trim() && t > 0 && mo > 0 && b <= t
    && (!needBuy || (!!accountForBuy && !buyDateMissing)) && (!viaBank || !!bankName);

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const purchase = needBuy ? { accountId: accountForBuy, date: buyDate || undefined } : undefined;
      const body: any = {
        name: name.trim(), totalAmount: t, monthlyAmount: mo, paidBefore: b,
        method, note: note.trim(), purchase,
        bankName: viaBank ? bankName : null,
        ...(viaBank ? { bankDueDay: bankDay } : {}),
      };
      if (method === 'separate') body.dueDay = dueDay;
      if (!isEdit || start !== inst.startYm) body.startYm = start;
      if (isEdit) await financeApi.updateInstallment(inst.id, body);
      else await financeApi.createInstallment({ ...body, employeeId });
      invalidateFinance(qc);
      toast.success(isEdit ? 'Рассрочка сохранена' : 'Рассрочка добавлена');
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!inst || busy) return;
    const ok = await finConfirm(
      `Удалить рассрочку «${inst.name}»? Операции, записанные вместе с ней (покупка, платежи на счёт), отменятся. Удержания из уже выплаченных зарплат останутся в ведомости.`,
      { danger: true, confirmLabel: 'Удалить' },
    );
    if (!ok) return;
    setBusy(true);
    try {
      const res: any = await financeApi.removeInstallment(inst.id);
      invalidateFinance(qc);
      const failed = failedTxCount(res);
      if (failed > 0) toast.error(failedTxText('Рассрочка удалена', failed), { duration: 8000 });
      else toast.success('Рассрочка удалена');
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  return (
    <FinModal title={isEdit ? 'Рассрочка' : 'Новая рассрочка'} onClose={onClose} width={580}
      footer={<>
        {isEdit && <button className="btn danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={remove}>Удалить</button>}
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!valid || busy} onClick={save}>{busy ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить'}</button>
      </>}>
      <div className="form-grid">
        <div className="field">
          <label>Сотрудник</label>
          <select value={employeeId} disabled={isEdit} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">— выберите —</option>
            {activeEmployees.map((e: any) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>
        <div className="field"><label>Что куплено</label><input autoFocus={!isEdit} value={name} maxLength={200} placeholder="например, iPhone 15" onChange={(e) => setName(e.target.value)} /></div>
      </div>
      <div className="form-grid">
        <div className="field"><label>Стоимость</label><input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></div>
        <div className="field"><label>Уже вернули раньше</label><input inputMode="decimal" value={before} placeholder="0" onChange={(e) => setBefore(e.target.value)} /></div>
      </div>
      {b > t && <p className="mini neg" style={{ margin: 0 }}>«Уже вернули» больше стоимости.</p>}

      <div className="field">
        <label>Как возвращает</label>
        <div className="fin-inst-method" role="radiogroup" aria-label="Как возвращает">
          <button type="button" role="radio" aria-checked={method === 'salary'} className={method === 'salary' ? 'on' : ''} onClick={() => setMethod('salary')}>
            <b>Из зарплаты</b><span>удерживаем сами в день выплаты ЗП — {SALARY_PAY_DAY}-го числа</span>
          </button>
          <button type="button" role="radio" aria-checked={method === 'separate'} className={method === 'separate' ? 'on' : ''} onClick={() => setMethod('separate')}>
            <b>Платит отдельно</b><span>вносит деньги к своему числу; вы отмечаете «получено»</span>
          </button>
        </div>
      </div>

      <div className="fin-inst-row3">
        <div className="field"><label>В месяц</label><input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></div>
        <div className="field">
          <label>День оплаты</label>
          {method === 'separate' ? (
            <select value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}-е число</option>)}
            </select>
          ) : (
            <input value={`${SALARY_PAY_DAY}-е — выплата ЗП`} disabled />
          )}
        </div>
        <div className="field">
          <label>{method === 'separate' ? 'Первый платёж' : 'Первое удержание'}</label>
          <select value={start} disabled={deducted && method === 'salary'} onChange={(e) => setStartYm(e.target.value)}>
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {method === 'separate' ? monthLabel(m, true) : `${dayLabel(dueDate('salary', m, dueDay))} · ЗП за ${monthLabel(m, true)}`}
              </option>
            ))}
          </select>
        </div>
      </div>

      {count > 0 && b <= t && dates.length > 0 && (
        <div className="fin-inst-plan">
          <div className="h">
            <b>{pluralRu(count, 'платёж', 'платежа', 'платежей')} по {money(mo)}</b>
            {lastAmount !== mo ? `, последний ${money(lastAmount)}` : ''}
            {' · '}{count > 1 ? `с ${dayLabel(dates[0])} по ${dayLabel(dates[dates.length - 1])}` : dayLabel(dates[0])}
          </div>
          <div className="sl">
            {dates.slice(0, count > 4 ? 3 : 4).map((d, i) => <span key={d}>{dayLabel(d, true)}<b>{money(i === count - 1 ? lastAmount : mo)}</b></span>)}
            {count > 4 && <span>… ещё {count - 3}<b>до {dayLabel(dates[dates.length - 1], true)}</b></span>}
          </div>
          <span className="mini muted">Каждая дата встанет в календарь «Планирование».{method === 'separate' ? ' За день до даты придёт напоминание в Telegram.' : ''}</span>
        </div>
      )}
      {deducted && method === 'salary' && <p className="mini muted" style={{ margin: 0 }}>Из зарплаты уже удерживали — первый месяц не меняется.</p>}

      <div className="field">
        <label>Как компания заплатила за покупку</label>
        <div className="fin-inst-method three" role="radiogroup" aria-label="Как компания заплатила за покупку">
          <button type="button" role="radio" aria-checked={payKind === 'company'} className={payKind === 'company' ? 'on' : ''} onClick={() => setPayKind('company')}>
            <b>Сразу деньгами компании</b><span>расход со счёта один раз, сотрудник возвращает частями</span>
          </button>
          <button type="button" role="radio" aria-checked={payKind === 'bank'} className={payKind === 'bank' ? 'on' : ''} onClick={() => setPayKind('bank')}>
            <b>В рассрочку через банк</b><span>платим банку каждый месяц, сотрудник возвращает нам</span>
          </button>
          <button type="button" role="radio" aria-checked={payKind === 'none'} className={payKind === 'none' ? 'on' : ''} onClick={() => setPayKind('none')}>
            <b>Не записывать</b><span>только учёт возврата, счета не меняются</span>
          </button>
        </div>
      </div>

      {payKind === 'company' && (
        <div className="fin-inst-bank">
          {inst?.purchaseTxId ? (
            <p className="mini muted" style={{ margin: 0 }}>Покупка уже записана в расходы — категория «Рассрочки сотрудникам».</p>
          ) : (
            <>
              <div className="form-grid">
                <div className="field"><label>Со счёта</label>
                  <select value={accountForBuy} onChange={(e) => setBuyAccount(e.target.value)}>
                    {accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
                <div className="field"><label>Дата покупки</label><input type="date" aria-invalid={buyDateMissing} value={buyDate} onChange={(e) => setBuyDate(e.target.value)} /></div>
              </div>
              {buyDateMissing && <p className="mini neg" style={{ margin: 0 }}>Укажите дату покупки</p>}
              <span className="mini">
                {t > 0 ? <b>{money(t)}</b> : 'Стоимость'} уйдёт расходом со счёта {accounts.find((a: any) => a.id === accountForBuy)?.name ?? ''} {buyDate ? dayLabel(buyDate) : ''}.
                {method === 'salary' ? ' Дальше сотрудник возвращает из зарплаты — к выплате меньше на сумму удержания.' : ' Дальше сотрудник возвращает частями.'}
              </span>
            </>
          )}
        </div>
      )}

      {viaBank && (
        <div className="fin-inst-bank">
          <div className="field">
            <label>Банк</label>
            <div className="fin-inst-banks" role="radiogroup" aria-label="Банк">
              {BANKS.map((b) => (
                <button key={b} type="button" role="radio" aria-checked={bankPick === b} className={bankPick === b ? 'on' : ''} onClick={() => setBankPick(b)}>
                  <AccountMark name={b} compact />{b}
                </button>
              ))}
              <button type="button" role="radio" aria-checked={bankPick === 'other'} className={bankPick === 'other' ? 'on' : ''} onClick={() => setBankPick('other')}>
                <AccountMark name="банк" compact />Другой
              </button>
            </div>
            {bankPick === 'other' && (
              <input autoFocus value={bankOther} maxLength={100} placeholder="название банка" onChange={(e) => setBankOther(e.target.value)} style={{ marginTop: 8 }} />
            )}
          </div>
          <div className="field">
            <label>День оплаты банку</label>
            <select value={bankDay} onChange={(e) => setBankDay(Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}-е число</option>)}
            </select>
          </div>
          {count > 0 && b <= t && bankDates.length > 0 && (
            <div className="fin-inst-plan">
              <div className="h">
                <b>{pluralRu(count, 'платёж', 'платежа', 'платежей')} банку по {money(mo)}</b>
                {lastAmount !== mo ? `, последний ${money(lastAmount)}` : ''}
                {' · '}{bankDay}-го числа, {count > 1 ? `с ${dayLabel(bankDates[0])} по ${dayLabel(bankDates[bankDates.length - 1])}` : dayLabel(bankDates[0])}
              </div>
              <div className="sl">
                {bankDates.slice(0, count > 4 ? 3 : 4).map((d, i) => <span key={d}>{dayLabel(d, true)}<b>{money(i === count - 1 ? lastAmount : mo)}</b></span>)}
                {count > 4 && <span>… ещё {count - 3}<b>до {dayLabel(bankDates[bankDates.length - 1], true)}</b></span>}
              </div>
              <span className="mini muted">Каждый платёж встанет в «Планирование» на {bankDay}-е. «Оплачено» — расход со счёта, остаток банку уменьшится.</span>
            </div>
          )}
          {inst?.purchaseTxId && (
            <p className="mini neg" style={{ margin: 0 }}>Покупка уже записана расходом целиком — с банком деньги посчитаются дважды. Удалите операцию покупки в «Операциях».</p>
          )}
        </div>
      )}

      <div className="field"><label>Комментарий</label><input value={note} maxLength={2000} placeholder="необязательно" onChange={(e) => setNote(e.target.value)} /></div>
    </FinModal>
  );
}

/** Окно месяца: что с платежом сейчас — ожидается, получен, удержан — и что
 *  можно сделать: отметить «Получено» / «Удержано из зарплаты», отменить,
 *  поменять сумму или дату, пропустить. «Отмена» закрывает без изменений. */
function InstallmentEntryModal({ row, entry, openYm, onPay, onClose }: {
  row: any; entry: Entry; openYm: string;
  onPay: (ym: string, amount?: number) => void; onClose: () => void;
}) {
  const qc = useQueryClient();
  const accounts = useAccounts();
  const inst = row.installment;
  const separate = isSeparate(row);
  const plan: Entry[] = row.schedule ?? [];
  const usual = Number(inst.monthlyAmount) || 0;
  const month = monthName(entry.ym);
  const isOpen = entry.status !== 'done' && entry.status !== 'skip';
  const editable = entryEditable(row, entry, openYm);
  const isCustom = inst.overrides?.[entry.ym] != null;
  const isMoved = !!inst.dueDates?.[entry.ym];
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<'amount' | 'date' | null>(null);
  const [amount, setAmount] = useState<string>(String(entry.status === 'skip' ? usual : entry.amount || usual));
  const [date, setDate] = useState<string>(entry.date);
  const [got, setGot] = useState<string>(entry.outstanding > 0 ? String(entry.outstanding) : '');
  const [gotDate, setGotDate] = useState<string>(todayISO());
  const [accountId, setAccountId] = useState<string>('');
  const payments: any[] = (inst.payments ?? []).filter((p: any) => entry.paymentIds?.includes(p.id));
  const payout = (row.history ?? []).find((h: any) => h.key === `s-${entry.ym}`)?.date as string | undefined;

  async function run(fn: () => Promise<any>, done: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res: any = await fn();
      invalidateFinance(qc);
      // QA 17.12.2026: отмена получения — если операция на счёте не отменилась, говорим об этом.
      const failed = failedTxCount(res);
      if (failed > 0) toast.error(failedTxText(done, failed), { duration: 8000 });
      else toast.success(done);
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  const a = num(amount);
  const g = num(got);
  const gotOver = g > (Number(row.remaining) || 0) + 0.005;
  // Будущей датой платёж не записываем — сервер отклонит (15.11.2026).
  const gotFuture = !!gotDate && gotDate > todayISO();
  const saveAmount = () => run(() => financeApi.setInstallmentMonth(inst.id, { ym: entry.ym, amount: a }), 'Сумма месяца сохранена');
  const resetAmount = () => run(() => financeApi.setInstallmentMonth(inst.id, { ym: entry.ym, amount: null }), 'Вернули как было');
  const saveDate = () => run(() => financeApi.setInstallmentDue(inst.id, { ym: entry.ym, date }), 'Дата перенесена');
  const resetDate = () => run(() => financeApi.setInstallmentDue(inst.id, { ym: entry.ym, date: null }), 'Вернули число');
  const skip = () => run(() => financeApi.setInstallmentMonth(inst.id, { ym: entry.ym, amount: 0 }), 'Месяц пропущен — срок сдвинулся');
  const mark = (on: boolean) => run(() => financeApi.setInstallmentMark(inst.id, { ym: entry.ym, on }),
    on ? 'Отмечено: получил' : 'Отметка снята');
  const held = awaitingMark(entry);
  const markedAt: string | null = inst.marks?.[entry.ym]?.date ?? null;
  const receive = () => run(() => financeApi.addInstallmentPayment(inst.id, { amount: g, date: gotDate, accountId, ym: entry.ym }), 'Платёж записан');
  const undo = (p: any) => run(() => financeApi.removeInstallmentPayment(inst.id, p.id), 'Получение отменено');

  // Что с месяцем сейчас.
  let badge: { cls: string; text: string };
  let value: string;
  let sub: string;
  if (entry.status === 'skip') {
    badge = { cls: 'skip', text: 'Пропуск' };
    value = '—';
    sub = separate ? 'платежа в этом месяце нет — срок сдвинулся' : `из зарплаты за ${month} не удерживаем — срок сдвинулся`;
  } else if (held) {
    badge = { cls: 'wait', text: 'На рассрочку' };
    value = money(entry.amount);
    sub = `удержано из зарплаты за ${month}${payout ? `, выплачена ${dayLabel(payout)}` : ''} — получение не отмечено`;
  } else if (entry.status === 'done' && (entry.frozen || entry.marked)) {
    badge = { cls: 'ok', text: '✓ Удержано' };
    value = money(entry.amount);
    sub = entry.frozen
      ? `из зарплаты за ${month}${payout ? `, выплачена ${dayLabel(payout)}` : ''}${markedAt ? ` · отмечено ${dayLabel(markedAt)}` : ''}`
      : `из зарплаты за ${month}${entry.paidAt ? ` · отмечено ${dayLabel(entry.paidAt)}` : ''}`;
  } else if (entry.status === 'done') {
    badge = { cls: 'ok', text: '✓ Получено' };
    value = money(entry.cash);
    sub = separate ? `получено ${dayLabel(entry.paidAt || entry.date)}` : `из зарплаты за ${month} не удержится`;
  } else {
    const part = entry.cash > 0 ? ` · внесено ${money(entry.cash)} из ${money(entry.amount)}` : '';
    value = money(entry.outstanding);
    if (entry.status === 'overdue') {
      badge = { cls: 'late', text: 'Просрочено' };
      sub = `срок был ${dayLabel(entry.date)}${part}`;
    } else if (entry.status === 'waiting') {
      badge = { cls: 'wait', text: 'Ждёт выплаты' };
      sub = `удержится, когда выплатят зарплату за ${month}${part}`;
    } else {
      badge = { cls: '', text: 'Ожидается' };
      sub = separate ? `платит отдельно · до ${dayLabel(entry.date)}${part}` : `удержится из зарплаты за ${month} · ${dayLabel(entry.date)}${part}`;
    }
  }
  const coveredBy = (p: any) => plan.filter((x) => x.paymentIds?.includes(p.id));

  return (
    <FinModal title={`${firstLastName(row.employee?.name) || 'Рассрочка'} · ${separate ? dayLabel(entry.date) : `ЗП за ${month}`}`} onClose={onClose} width={620}
      footer={<button className="btn ghost" onClick={onClose}>{isOpen || entry.status === 'skip' ? 'Отмена' : 'Закрыть'}</button>}>
      <div className={`fin-inst-state ${badge.cls}`}>
        <span className={`fin-inst-badge ${badge.cls}`}>{badge.text}</span>
        <div className="tx"><div className="v">{value}</div><div className="s">{sub}</div></div>
      </div>

      {/* Месяц «из зарплаты»: отметить «получил» — до выплаты или после. */}
      {((isOpen && !separate && !entry.frozen) || held) && (
        <div className="fin-inst-got">
          <b>{held ? 'Деньги получили?' : 'Удержали из зарплаты?'}</b>
          <button type="button" className="btn fin-inst-ok solid" disabled={busy} onClick={() => mark(true)}>✓ Получил</button>
          <span className="hint">
            {held
              ? 'Месяц станет зелёным, в зарплате и у сотрудника — «удержано». Суммы не изменятся.'
              : `Месяц станет зелёным, в зарплате и у сотрудника — «удержано». Удержание ${money(entry.outstanding)} в ведомости за ${month} остаётся.`}
          </span>
        </div>
      )}

      {/* Открытый месяц «платит отдельно»: деньги пришли. */}
      {isOpen && separate && (
        <div className="fin-inst-got">
          <b>Деньги уже внесли?</b>
          <div className="form-grid">
            <div className="field"><label>Сумма</label><input inputMode="decimal" value={got} onChange={(e) => setGot(e.target.value)} /></div>
            <div className="field"><label>Когда</label><input type="date" value={gotDate} max={todayISO()} onChange={(e) => setGotDate(e.target.value)} /></div>
          </div>
          <div className="field">
            <label>Куда пришли деньги</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="" disabled>Выберите счёт</option>
              {accounts.map((acc: any) => <option key={acc.id} value={acc.id}>{acc.name} — доход «Возврат долга»</option>)}
            </select>
          </div>
          <button type="button" className="btn fin-inst-ok solid" disabled={busy || !(g > 0) || gotOver || gotFuture || !accountId} onClick={receive}>
            Получено{g > 0 ? ` ${money(g)}` : ''}
          </button>
          <span className={`hint${gotOver || gotFuture ? ' neg' : ''}`}>
            {gotOver ? `Больше остатка: осталось ${money(row.remaining)}`
              : gotFuture ? 'Дата ещё не наступила — отметьте, когда деньги придут.'
              : !accountId ? 'Выберите счёт — деньги запишутся доходом «Возврат долга».'
                : g > entry.outstanding + 0.005 ? 'Месяц станет зелёным, лишнее закроет следующие месяцы.'
                  : 'Месяц станет зелёным.'}
          </span>
        </div>
      )}

      {/* Поменять сумму, дату, пропустить. */}
      {(isOpen || entry.status === 'skip') && !edit && (
        <div className="fin-inst-links">
          {entry.status === 'skip' ? (
            editable && <button type="button" className="fin-inst-link" disabled={busy} onClick={resetAmount}>{separate ? 'Вернуть платёж' : 'Удерживать как обычно'}</button>
          ) : (
            <>
              {!separate && <button type="button" className="fin-inst-link" onClick={() => onPay(entry.ym, entry.outstanding)}>Внесли деньгами</button>}
              {editable && <button type="button" className="fin-inst-link" onClick={() => setEdit('amount')}>Изменить сумму месяца</button>}
              {separate && <button type="button" className="fin-inst-link" onClick={() => setEdit('date')}>Перенести дату</button>}
              {editable && <button type="button" className="fin-inst-link" disabled={busy} onClick={skip}>Пропустить месяц</button>}
            </>
          )}
        </div>
      )}
      {edit === 'amount' && (
        <>
          <div className="fin-inst-edit">
            <div className="field">
              <label>{separate ? 'Сумма за месяц' : `Удержать из зарплаты за ${month}`}</label>
              <input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <button type="button" className="btn primary" disabled={busy || !(a > 0)} onClick={saveAmount}>Сохранить</button>
            {isCustom && <button type="button" className="btn ghost" disabled={busy} onClick={resetAmount}>Как было · {money(usual)}</button>}
          </div>
          <p className="mini muted" style={{ margin: 0 }}>Больше обычного — рассрочка закроется раньше, меньше — срок сдвинется. Осталось {money(row.remaining)}</p>
        </>
      )}
      {edit === 'date' && (
        <div className="fin-inst-edit">
          <div className="field"><label>Дата платежа</label><input autoFocus type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <button type="button" className="btn primary" disabled={busy || !date || date === entry.date} onClick={saveDate}>Сохранить</button>
          {isMoved && <button type="button" className="btn ghost" disabled={busy} onClick={resetDate}>Вернуть {inst.dueDay}-е число</button>}
        </div>
      )}

      {/* Чем закрыт месяц — и отмена. */}
      {payments.length > 0 && (
        <div className="fin-inst-by">
          <div className="cap">Чем закрыто</div>
          {payments.map((p) => (
            <div key={p.id} className="row">
              <span>{dayLabel(p.date)} · платёж {money(p.amount)}{p.note ? ` · ${p.note}` : ''}</span>
              {payments.length > 1
                ? <button type="button" className="btn ghost sm danger" disabled={busy} onClick={() => undo(p)}>Отменить</button>
                : <span className="muted">{p.txId ? 'на счёт' : 'только учёт'}</span>}
            </div>
          ))}
          {(payments.length > 1 || Number(payments[0].amount) !== entry.cash) && (
            <div className="row"><span className="muted">{payments.length > 1 ? 'на этот месяц' : 'из него на этот месяц'}</span><b>{money(entry.cash)}</b></div>
          )}
        </div>
      )}
      {payments.length === 1 && (() => {
        const p = payments[0];
        const covered = coveredBy(p);
        return (
          <>
            <button type="button" className="btn danger fin-inst-undo" disabled={busy} onClick={() => undo(p)}>Отменить получение</button>
            <span className="fin-inst-undo-note">
              Отменится платёж {dayLabel(p.date)} целиком — {money(p.amount)}
              {covered.length > 1 ? `: ${listRu(covered.map((x) => dayLabel(x.date, true)))} снова станут «ожидается».` : ''}
              {p.txId ? ' Доход на счёт тоже отменится.' : ''}
            </span>
          </>
        );
      })()}
      {entry.marked && (
        <>
          <button type="button" className="btn danger fin-inst-undo" disabled={busy} onClick={() => mark(false)}>Снять отметку</button>
          <span className="fin-inst-undo-note">Месяц снова станет «ожидается». Удержание в ведомости не меняется.</span>
        </>
      )}
      {entry.frozen && !held && markedAt && (
        <>
          <button type="button" className="btn danger fin-inst-undo" disabled={busy} onClick={() => mark(false)}>Снять отметку</button>
          <span className="fin-inst-undo-note">Снова будет «на рассрочку». Суммы не изменятся.</span>
        </>
      )}
      {entry.frozen && (
        <p className="fin-inst-undo-note" style={{ margin: 0 }}>
          Эти деньги удержаны при выплате зарплаты. Отменить можно только вместе с выплатой: «Зарплата» → {month} → «Отменить выплату».
        </p>
      )}
    </FinModal>
  );
}

/** Деньги внесли отдельно: доход «Возврат долга» на счёт (счёт обязателен).
 *  Платёж закрывает выбранный месяц, потом ближайшие — окно сразу показывает
 *  какие; месяцы «из зарплаты», закрытые деньгами, из зарплаты не удержатся. */
function InstallmentPaymentModal({ row, amount: suggestedRaw, ym, onClose }: {
  row: any; amount?: number; ym?: string; onClose: () => void;
}) {
  const qc = useQueryClient();
  const accounts = useAccounts();
  const inst = row.installment;
  const separate = isSeparate(row);
  const suggested = Math.min(Number(suggestedRaw) || Number(inst.monthlyAmount) || 0, Number(row.remaining) || 0);
  const [amount, setAmount] = useState<string>(suggested > 0 ? String(suggested) : '');
  const [date, setDate] = useState<string>(todayISO());
  const [accountId, setAccountId] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const a = num(amount);
  const over = a > (Number(row.remaining) || 0) + 0.005;
  // Будущей датой платёж не записываем — сервер отклонит (15.11.2026).
  const future = !!date && date > todayISO();
  const preview = useMemo(() => (a > 0 && !over ? allocPreview(row.schedule ?? [], a, ym) : []), [row.schedule, a, over, ym]);

  // «Из зарплаты за декабрь и январь ничего не удержится, за февраль — 630 с.»
  let salaryNote = '';
  if (!separate && preview.length) {
    const full = preview.filter((x) => x.full).map((x) => monthName(x.entry.ym));
    const part = preview.find((x) => !x.full);
    const rest = part ? money(part.entry.outstanding - part.amount) : '';
    salaryNote = full.length
      ? `Из зарплаты за ${listRu(full)} ничего не удержится${part ? `, за ${monthName(part.entry.ym)} — ${rest}` : '.'}`
      : part ? `Из зарплаты за ${monthName(part.entry.ym)} удержится ${rest} вместо ${money(part.entry.outstanding)}` : '';
  }

  async function save() {
    if (busy || !(a > 0) || over || future || !accountId) return;
    setBusy(true);
    try {
      await financeApi.addInstallmentPayment(inst.id, { amount: a, date, note: note.trim() || undefined, accountId, ym });
      invalidateFinance(qc);
      toast.success('Платёж записан');
      onClose();
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  return (
    <FinModal title={`Получено · ${firstLastName(row.employee?.name)}`} onClose={onClose} width={620}
      footer={<>
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={busy || !(a > 0) || over || future || !accountId} onClick={save}>{busy ? 'Записываю…' : 'Записать платёж'}</button>
      </>}>
      <p style={{ margin: 0 }}>{inst.name} · осталось <b>{money(row.remaining)}</b></p>
      <div className="form-grid">
        <div className="field"><label>Сумма</label><input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label>Дата</label><input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} /></div>
      </div>
      {over && <p className="mini neg" style={{ margin: 0 }}>Больше остатка: осталось {money(row.remaining)}</p>}
      {future && <p className="mini neg" style={{ margin: 0 }}>Дата ещё не наступила — запишите платёж, когда деньги придут.</p>}
      {preview.length > 0 && (
        <div className="fin-inst-will">
          <span className="lb">{ym ? 'Закроет:' : 'Закроет ближайшие месяцы:'}</span>
          <div className="fin-inst-chips">
            {preview.map((x) => (
              <span key={x.entry.ym} className={`fin-inst-chip${x.full ? '' : ' part'}`}>
                <span>{dayLabel(x.entry.date, true)}</span>
                <b>{x.full ? `✓ ${moneyBare(x.amount)}` : `${moneyBare(x.amount)} из ${moneyBare(x.entry.outstanding)}`}</b>
              </span>
            ))}
          </div>
          {salaryNote && <span className="sb">{salaryNote}</span>}
        </div>
      )}
      <div className="field">
        <label>Куда пришли деньги</label>
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="" disabled>Выберите счёт</option>
          {accounts.map((acc: any) => <option key={acc.id} value={acc.id}>{acc.name} — доход «Возврат долга»</option>)}
        </select>
      </div>
      <div className="field"><label>Комментарий</label><input value={note} maxLength={300} placeholder="например, наличными" onChange={(e) => setNote(e.target.value)} /></div>
    </FinModal>
  );
}

// ─── Блок в раскрытой строке зарплатной ведомости ─────────────

/** Сумма «не списано» по строке ведомости — недобор рассрочки (02.12.2026). */
const missedOfRow = (row: any): number =>
  Math.round(((row?.installmentParts || []) as any[]).reduce((s, p) => s + (Number(p.missed?.amount) || 0), 0) * 100) / 100;

/** Удержание месяца подтверждено: каждую рассрочку с суммой отметили «получил». */
export function installmentReceived(row: any): boolean {
  const parts = ((row?.installmentParts || []) as any[]).filter((p) => p.amount > 0);
  return parts.length > 0 && parts.every((p) => p.received);
}

/** Итог рассрочек по ведомости: на рассрочку (не отмечено), удержано
 *  (отмечено «получил»), не списано (недобор). */
export function installmentTotals(rows: any[]): { pending: number; received: number; missed: number } {
  let pending = 0, received = 0, missed = 0;
  for (const r of rows) {
    for (const p of (r.installmentParts || []) as any[]) {
      const a = Number(p.amount) || 0;
      if (p.received) received += a; else pending += a;
    }
    missed += missedOfRow(r);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { pending: r2(pending), received: r2(received), missed: r2(missed) };
}

/** Ячейка «Рассрочка» в ведомости (02.12.2026): сумма и что с ней. Пока
 *  владелец не отметил «получил» на странице рассрочек — «на рассрочку»,
 *  потом «✓ удержано»; недобор — «не списано». */
export function InstallmentPayCell({ row }: { row: any }) {
  const total = Number(row.installment) || 0;
  const missed = missedOfRow(row);
  if (!(total > 0) && !(missed > 0)) return <span className="muted">—</span>;
  const ok = installmentReceived(row);
  const names = ((row.installmentParts || []) as any[]).map((p) => p.name).join(', ');
  return (
    <span className="fin-inst-cellv" title={names}>
      {total > 0 && <b style={{ color: ok ? 'var(--green)' : INSTALLMENT_COLOR }}>{money(total)}</b>}
      {total > 0 && <small className={ok ? 'ok' : ''}>{ok ? '✓ удержано' : 'на рассрочку'}</small>}
      {missed > 0 && <small className="miss">не списано {money(missed)}</small>}
    </span>
  );
}

/** «Рассрочка» в месяце сотрудника: что удерживаем, сколько осталось;
 *  в открытом месяце — пропустить или поменять сумму прямо отсюда.
 *  02.12.2026: «на рассрочку» / «✓ удержано» и недобор прошлого месяца —
 *  «Удержать и эти N с.» поднимает сумму этого месяца. */
export function InstallmentSalaryField({ row, ym, frozen }: { row: any; ym: string; frozen: boolean }) {
  const qc = useQueryClient();
  const parts: any[] = row.installmentParts || [];
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  if (!parts.length) return null;
  const total = Number(row.installment) || 0;

  async function setMonth(p: any, amount: number | null, done: string) {
    try {
      await financeApi.setInstallmentMonth(p.id, { ym, amount });
      invalidateFinance(qc);
      setEditing(null);
      toast.success(done);
    } catch (e) { toast.error(apiErr(e)); }
  }

  return (
    <div className="fld fin-inst-fld">
      <div className="cap"><span className="lbl">Рассрочка</span>{total > 0 && <span className="tot" style={{ color: INSTALLMENT_COLOR }}>{money(total)}</span>}</div>
      {parts.map((p) => {
        const pct = p.total > 0 ? Math.min(100, Math.round((p.paid / p.total) * 100)) : 0;
        return (
          <div key={p.id} className="fin-inst-part">
            <div className="t">
              <b title={p.name}>{p.name}</b>
              <span>{p.amount > 0 ? money(p.amount) : p.skipped ? 'пропуск' : '—'}</span>
            </div>
            {p.amount > 0 && (
              <div className={`fin-inst-state-line${p.received ? ' ok' : ''}`}>
                {p.received
                  ? `✓ удержано${p.receivedAt ? ` · отмечено ${dayLabel(p.receivedAt, true)}` : ''}`
                  : `на рассрочку за ${monthName(ym)} · «Получил» отмечают в «Рассрочках» на плашке «${salaryMonthShort(ym)}»`}
              </div>
            )}
            {p.missed && (
              <div className="fin-inst-missed">
                Не списано{frozen ? '' : ` за ${monthName(p.missed.ym)}`}: <b>{money(p.missed.amount)}</b>
                {' '}(удержали {money(p.missed.got)} из {money(p.missed.got + p.missed.amount)}){frozen ? ' — осталось в долге' : ''}
              </div>
            )}
            {p.caughtUp && (
              <div className="mini muted">в том числе {money(p.caughtUp.amount)} не списанных за {monthName(p.caughtUp.ym)}</div>
            )}
            {p.total > 0 && <div className="progress"><i style={{ width: `${pct}%`, background: INSTALLMENT_COLOR }} /></div>}
            {p.total > 0 && (
              <div className="mini muted">
                вернули {money(p.paid)} из {money(p.total)}{p.remaining > 0 ? ` · осталось ${money(p.remaining)}` : ''}
              </div>
            )}
            {!frozen && !p.done && !p.skipped && editing !== p.id && (p.missed || p.caughtUp) && (
              <div className="acts">
                {p.missed && (
                  <button type="button" className="btn sm fin-inst-catch"
                    onClick={() => setMonth(p, Math.round(((Number(p.planned) || 0) + p.missed.amount) * 100) / 100, `Удержим и ${money(p.missed.amount)} за ${monthName(p.missed.ym)}`)}>
                    Удержать и эти {money(p.missed.amount)}
                  </button>
                )}
                {p.caughtUp && (
                  <button type="button" className="btn ghost sm" onClick={() => setMonth(p, null, 'Вернули как было')}>Как обычно · {money(p.monthly)}</button>
                )}
              </div>
            )}
            {!frozen && !p.done && editing !== p.id && (
              <div className="acts">
                {p.skipped
                  ? <button type="button" className="btn ghost sm" onClick={() => setMonth(p, null, 'Удержание вернули')}>Удержать как обычно</button>
                  : <button type="button" className="btn ghost sm" onClick={() => setMonth(p, 0, 'Месяц пропущен — срок сдвинулся')}>Пропустить месяц</button>}
                <button type="button" className="btn ghost sm" onClick={() => { setEditing(p.id); setValue(String(p.amount || p.monthly || '')); }}>Изменить сумму</button>
              </div>
            )}
            {editing === p.id && (
              <div className="in">
                <input autoFocus inputMode="decimal" value={value} aria-label="Сумма удержания за месяц"
                  onChange={(e) => setValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); const n = num(value); if (n > 0) setMonth(p, n, 'Сумма месяца сохранена'); }
                    if (e.key === 'Escape') setEditing(null);
                  }} />
                <button type="button" className="issue" title="Сохранить" onClick={() => { const n = num(value); if (n > 0) setMonth(p, n, 'Сумма месяца сохранена'); }}>
                  <FinIcon name="check" size={15} />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
