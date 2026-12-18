// Транзакции /finance/transactions — журнал с Notion-инлайн-редактированием
// (порт fin-webrand/src/pages/Transactions.tsx, ТЗ «Этап 5»).
// Таблица — серверная пагинация/поиск/фильтр; календарь грузит свой месяц.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import './finance.css';
import { TYPE_LABEL, money, moneyBare, currentYm, todayISO, formatDate, monthLabel, apiErr, downloadCsv, pluralRu, useYmParam } from './finlib';
import FinIcon, { CatIcon } from './FinIcon';
import MonthNav from './MonthNav';
import TransactionModal from './TransactionModal';
import TransactionDetailsPanel from './TransactionDetailsModal';
import ImportedArchiveBadge, { IMPORTED_ARCHIVE_HINT, isImportedArchive } from './ImportedArchiveBadge';
import CalendarItemModal from './CalendarItemModal';
import { FinLoading, FinLoadError, finConfirm, invalidateFinance } from './FinKit';
import { financeApi } from '@/services/api.service';
import { AccountLabel } from './AccountIdentity';
import BalanceCurve from './BalanceCurve';
import useNarrow from '@/hooks/useNarrow';
import { firstLastName } from '@/lib/name';

const TYPES = ['income', 'expense', 'transfer', 'saving'];
const PAGE_SIZE = 50;

const CSV_GROUP_LABEL: Record<string, string> = {
  salary: 'Зарплата', rent_subs: 'Аренда и подписки', debts: 'Долги', other: 'Прочее',
  smm: 'SMM', development: 'Development', design: 'Design', maintenance: 'Обслуживание',
};
const CSV_DIR_LABEL: Record<string, string> = { smm: 'SMM', development: 'Development', design: 'Design', maintenance: 'Обслуживание' };

/** Полный CSV операций для детального анализа: все связи (проект, сотрудник,
 *  долг, подписка/аренда), группа расхода/направление, знак суммы, счета,
 *  автор и дата ввода. Разделитель «;», сумма со знаком для сведения. */
export function buildFinanceTransactionCsv(items: any[]): Array<Array<string | number | null>> {
  const header = [
    'ID', 'Дата', 'Статус', 'Тип', 'Группа', 'Категория', 'Описание',
    'Сумма', 'Сумма со знаком', 'Со счёта', 'На счёт',
    'Проект', 'Направление проекта', 'Сотрудник', 'Месяц ЗП',
    'Долг', 'Подписка / аренда', 'Тип подписки', 'Контрагент', 'Способ оплаты',
    'Влияет на баланс', 'Кто внёс', 'Дата создания', 'Источник',
  ];
  return [
    header,
    ...items.map((t: any) => {
      const d = String(t.date || '').slice(0, 10);
      const cancelled = t.status === 'cancelled';
      const status = cancelled ? 'Отменено' : d > todayISO() ? 'Запланировано' : 'Проведено';
      const isTransfer = t.type === 'transfer' || t.type === 'saving';
      const amount = Number(t.amount) || 0;
      // Знаковая сумма — для корректного сведения. Переводы/накопления между
      // своими счетами и отменённые в сумму не идут (пусто).
      const signed = cancelled || isTransfer ? null : (t.type === 'income' ? amount : -amount);
      const subKind = t.subscriptionKind === 'rent' ? 'Аренда' : t.subscriptionKind ? 'Подписка' : null;
      return [
        t.id ?? null,
        d,
        status,
        TYPE_LABEL[t.type] ?? t.type,
        t.group ? (CSV_GROUP_LABEL[t.group] ?? t.group) : null,
        t.categoryName ?? null,
        t.comment ?? null,
        amount,
        signed,
        isTransfer ? (t.fromAccountName ?? null) : (t.type === 'expense' ? (t.accountName ?? null) : null),
        isTransfer ? (t.toAccountName ?? null) : (t.type !== 'expense' ? (t.accountName ?? null) : null),
        t.projectName ?? null,
        t.projectDirection ? (CSV_DIR_LABEL[t.projectDirection] ?? t.projectDirection) : null,
        t.employeeName ?? null,
        t.employeeId ? (t.salaryYm ?? String(t.date || '').slice(0, 7)) : null,
        t.debtName ?? null,
        t.subscriptionName ?? null,
        subKind,
        t.counterparty ?? t.debtCounterparty ?? null,
        t.paymentMethod ?? null,
        t.affectsBalance === false ? 'нет' : 'да',
        t.createdByName ?? null,
        String(t.createdAt || '').slice(0, 10) || null,
        isImportedArchive(t) ? 'Notion · архив' : null,
      ];
    }),
  ];
}

export default function FinanceTransactionsPage() {
  const qc = useQueryClient();
  const [urlParams, setUrlParams] = useSearchParams();
  const [q, setQ] = useState(() => urlParams.get('q') || '');
  const [dq, setDq] = useState(() => urlParams.get('q') || ''); // дебаунс поиска — не дёргаем сервер на каждый символ
  const [typeFilter, setTypeFilter] = useState(() => urlParams.get('type') || '');
  const [statusFilter, setStatusFilter] = useState(() => urlParams.get('status') || '');
  const [page, setPage] = useState(() => Math.max(1, Number(urlParams.get('page')) || 1));
  const [addType, setAddType] = useState<string | null>(null);
  // Вид: журнал-таблица или календарь месяца (карточки операций по дням).
  // По умолчанию открываем Календарь; «Таблица» хранится в URL явно (?view=table).
  const [view, setView] = useState<'table' | 'calendar'>(() => urlParams.get('view') === 'table' ? 'table' : 'calendar');
  const [calYm, setCalYm] = useYmParam();
  const [editTx, setEditTx] = useState<any>(null);
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null);
  const [addDate, setAddDate] = useState<string | null>(null);
  // День под курсором на кривой остатка — подсвечиваем его в календаре.
  const [hoverIso, setHoverIso] = useState<string | null>(null);
  const narrow = useNarrow();

  useEffect(() => {
    // Страница сбрасывается, только если поиск правда изменился (14.11.2026):
    // раньше через 350 мс после открытия «Назад» возвращал на 1-ю страницу.
    const t = setTimeout(() => { const next = q.trim(); if (next !== dq) { setDq(next); setPage(1); } }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  // Back/forward restores the journal exactly as it was: filters, view and page
  // are URL state, while q stays local only during the debounce window.
  useEffect(() => {
    const nextQ = urlParams.get('q') || '';
    setQ(nextQ);
    setDq(nextQ);
    setTypeFilter(urlParams.get('type') || '');
    setStatusFilter(urlParams.get('status') || '');
    setView(urlParams.get('view') === 'table' ? 'table' : 'calendar');
    setPage(Math.max(1, Number(urlParams.get('page')) || 1));
  }, [urlParams]);
  useEffect(() => {
    const next = new URLSearchParams(urlParams);
    const sync = (key: string, value: string) => value ? next.set(key, value) : next.delete(key);
    sync('q', dq); sync('type', typeFilter); sync('status', statusFilter);
    sync('view', view === 'table' ? 'table' : '');
    sync('page', page > 1 ? String(page) : '');
    if (next.toString() !== urlParams.toString()) setUrlParams(next, { replace: true });
  }, [dq, typeFilter, statusFilter, view, page, urlParams, setUrlParams]);

  const txQ = useQuery({
    queryKey: ['finance', 'transactions', { page, dq, typeFilter, statusFilter }],
    queryFn: () => financeApi.transactions({
      page,
      pageSize: PAGE_SIZE,
      search: dq || undefined,
      type: typeFilter || undefined,
      status: statusFilter || undefined,
    }),
    placeholderData: (prev: any) => prev, // при листании не мигаем пустотой
    // Постраничный журнал нужен только таблице; календарь берёт свой месяц.
    enabled: view === 'table',
  });
  // Календарь берёт СВОЙ месяц целиком — в постраничном журнале месяца может не быть.
  const calQ = useQuery({
    queryKey: ['finance', 'transactions', 'month', calYm, statusFilter],
    queryFn: () => {
      const [y, m] = calYm.split('-').map(Number);
      const last = new Date(y, m, 0).getDate();
      return financeApi.transactions({
        from: `${calYm}-01`,
        to: `${calYm}-${String(last).padStart(2, '0')}`,
        pageSize: 1000,
        status: statusFilter || undefined,
      });
    },
    enabled: view === 'calendar',
  });
  const calData = calQ.data;
  // Остаток на счетах на конец каждого дня — кривая над календарём. Только
  // факт: считает сервер по тем же правилам, что и баланс счетов.
  const balQ = useQuery({
    queryKey: ['finance', 'balance-days', calYm],
    queryFn: () => financeApi.balanceDays(calYm),
    enabled: view === 'calendar',
  });
  const factBalance = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const d of (balQ.data?.days ?? []) as Array<{ date: string; balance: number | null }>) map.set(d.date, d.balance);
    return map;
  }, [balQ.data]);
  // Приход и расход дня для подсказки на кривой — по тем же операциям,
  // что двигают остаток: проведённые, без переводов между своими счетами.
  const factDayTotals = useMemo(() => {
    const map = new Map<string, { inc: number; exp: number }>();
    for (const t of (calData?.items ?? []) as any[]) {
      if ((t.status && t.status !== 'completed') || t.affectsBalance === false) continue;
      if (t.type !== 'income' && t.type !== 'expense') continue;
      const k = String(t.date || '').slice(0, 10);
      const cur = map.get(k) ?? { inc: 0, exp: 0 };
      if (t.type === 'income') cur.inc += Number(t.amount) || 0; else cur.exp += Number(t.amount) || 0;
      map.set(k, cur);
    }
    return map;
  }, [calData]);
  const balSince: string = balQ.data?.since || '2026-06-01';
  const curveNote = calYm < balSince.slice(0, 7)
    ? 'Остаток по дням считается с июня 2026 — раньше учёт вёлся в Notion, без остатков по счетам.'
    : calYm > currentYm()
      ? 'Месяц ещё не наступил — здесь только факт, кривая появится с первыми операциями.'
      : 'Кривая появится со второго дня месяца.';
  const txns: any[] = txQ.data?.items ?? [];
  const total: number = txQ.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // QA 17.12.2026: страница за концом журнала (отменили единственную операцию
  // последней страницы, старая ссылка ?page=3) показывала «Нет операций» без
  // листалки. Операции есть — переходим на последнюю страницу.
  const pastEnd = view === 'table' && !!txQ.data && !txQ.isPlaceholderData && total > 0 && page > pages;
  useEffect(() => {
    if (pastEnd) setPage(pages);
  }, [pastEnd, pages]);
  const filtered = !!(dq || typeFilter || statusFilter);
  function resetFilters() {
    setQ(''); setDq(''); setTypeFilter(''); setStatusFilter(''); setPage(1);
  }

  const matches = (t: any) => {
    if (typeFilter && t.type !== typeFilter) return false;
    if (statusFilter === 'cancelled' && t.status !== 'cancelled') return false;
    if (!statusFilter && t.status === 'cancelled') return false;
    if (dq) {
      const hay = [t.comment, t.categoryName].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(dq.toLowerCase())) return false;
    }
    return true;
  };
  const calTxns = ((calData?.items ?? []) as any[]).filter(matches);
  function toggleDetails(t: any) {
    setExpandedTxId((current) => current === t.id ? null : t.id);
  }

  function closeDetails(id: string) {
    setExpandedTxId(null);
    requestAnimationFrame(() => document.getElementById(`finance-tx-row-${id}`)?.focus());
  }

  function editFromDetails(t: any) {
    setExpandedTxId(null);
    setEditTx(t);
  }

  // Перетаскивание операции на другой день календаря — меняем дату операции.
  async function moveTx(item: any, dateISO: string) {
    try {
      await financeApi.updateTransaction(item.id, { date: dateISO });
      invalidateFinance(qc);
    } catch (e: any) { toast.error(apiErr(e)); throw e; }
  }

  async function remove(id: string) {
    try {
      await financeApi.removeTransaction(id);
      invalidateFinance(qc);
    } catch (e: any) {
      toast.error(apiErr(e));
    }
  }

  /** Выгрузка CSV по текущему фильтру — сервер отдаёт все страницы разом. */
  async function exportCsv() {
    try {
      const res = await financeApi.transactions({
        pageSize: 100000,
        search: dq || undefined,
        type: typeFilter || undefined,
        status: statusFilter || undefined,
      });
      const rows = buildFinanceTransactionCsv((res?.items ?? []) as any[]);
      downloadCsv(`transactions-${todayISO()}.csv`, rows);
    } catch (e: any) {
      toast.error(apiErr(e));
    }
  }

  return (
    <div className="fin-root">
      <div className="page-head">
        <div><h1 className="flex"><FinIcon name="transactions" size={22} /> Транзакции</h1><p>Журнал операций — нажмите на строку для подробностей и редактирования</p></div>
        <div className="flex">
          <button className="btn" style={{ color: 'var(--green)' }} onClick={() => setAddType('income')}><FinIcon name="plus" size={15} /> Доход</button>
          <button className="btn" style={{ color: 'var(--red)' }} onClick={() => setAddType('expense')}><FinIcon name="plus" size={15} /> Расход</button>
          <button className="btn" style={{ color: 'var(--accent)' }} onClick={() => setAddType('transfer')}><FinIcon name="plus" size={15} /> Трансфер</button>
        </div>
      </div>
      {addType && <TransactionModal initialType={addType} onClose={() => setAddType(null)} />}

      <div className="toolbar">
        <div className="view-toggle" role="group" aria-label="Вид журнала">
          <button className={view === 'table' ? 'active' : ''} aria-pressed={view === 'table'}
            onClick={() => { setView('table'); setExpandedTxId(null); }}><FinIcon name="transactions" size={13} /> Таблица</button>
          <button className={view === 'calendar' ? 'active' : ''} aria-pressed={view === 'calendar'}
            onClick={() => { setView('calendar'); setExpandedTxId(null); }}><FinIcon name="overview" size={13} /> Календарь</button>
        </div>
        {view === 'calendar' && <MonthNav ym={calYm} onChange={setCalYm} />}
        <input aria-label="Поиск транзакций" className="grow" style={{ maxWidth: 300 }} placeholder="Поиск…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Тип транзакции" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} style={{ width: 150 }}>
          <option value="">Все типы</option>
          {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        <select aria-label="Статус транзакции" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} style={{ width: 160 }}>
          <option value="">Действующие</option>
          <option value="cancelled">Отменённые</option>
          <option value="all">Все статусы</option>
        </select>
        {view === 'table' && (
          <>
            <span className="muted mini fin-tx-count">{pluralRu(total, 'операция', 'операции', 'операций')}{[dq, typeFilter, statusFilter].filter(Boolean).length ? ` · фильтров: ${[dq, typeFilter, statusFilter].filter(Boolean).length}` : ''}</span>
            <button className="btn sm" onClick={exportCsv} title="Выгрузить текущий фильтр в CSV"><FinIcon name="download" size={14} /> CSV</button>
          </>
        )}
      </div>

      {view === 'calendar' && calQ.isLoading ? (
        <FinLoading />
      ) : view === 'calendar' && calQ.isError ? (
        <FinLoadError onRetry={() => calQ.refetch()} text="Не удалось загрузить операции календаря." />
      ) : view === 'calendar' ? (
        <div className="fin-cal-stack">
          {balQ.data && (
            <BalanceCurve ym={calYm} mode="fact" balances={factBalance} narrow={narrow}
              dayTotals={factDayTotals} onHoverDay={setHoverIso} emptyNote={curveNote} />
          )}
          {balQ.isError && <p className="mini muted fin-table-note">Не удалось загрузить остаток по дням — календарь ниже работает как обычно.</p>}
          <TxCalendar ym={calYm} txns={calTxns} onAdd={setAddDate} onEditItem={editFromDetails} highlightIso={hoverIso}
            onMoveItem={moveTx} canMoveItem={(t: any) => t.status !== 'cancelled' && !isImportedArchive(t)} />
        </div>
      ) : txQ.isLoading ? (
        <FinLoading />
      ) : txQ.isError ? (
        <FinLoadError onRetry={() => txQ.refetch()} />
      ) : txns.length === 0 && (pastEnd || txQ.isPlaceholderData) ? (
        // Пустая страница-заглушка, пока грузится последняя: без мигания «Нет операций».
        <FinLoading />
      ) : txns.length === 0 ? (
        filtered ? (
          <div className="card empty">
            <div className="big"><FinIcon name="wallet" size={30} /></div>
            Ничего не нашлось
            <div style={{ marginTop: 10 }}><button type="button" className="btn sm" onClick={resetFilters}>Сбросить фильтры</button></div>
          </div>
        ) : (
          <div className="card empty"><div className="big"><FinIcon name="wallet" size={30} /></div>Нет операций — добавьте кнопками сверху</div>
        )
      ) : (
        <>
          {narrow ? (
            <TxMobileList txns={txns} remove={remove} expandedId={expandedTxId}
              onToggle={toggleDetails} onClose={closeDetails} onEdit={editFromDetails} />
          ) : (
          <div className="table-wrap fin-wide-table fin-mobile-cards fin-transactions-table">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 140 }}>Дата</th>
                  <th style={{ width: 120 }}>Тип</th>
                  <th style={{ width: 170 }}>Категория</th>
                  <th style={{ minWidth: 200 }}>Описание</th>
                  <th className="num" style={{ width: 120 }}>Сумма</th>
                  <th style={{ width: 130 }}>Со счёта</th>
                  <th style={{ width: 130 }}>На счёт</th>
                  <th style={{ width: 120 }} title="Месяц начисления зарплаты — за какой месяц выплата">Месяц ЗП</th>
                  <th style={{ width: 88 }} />
                </tr>
              </thead>
              <tbody>
                {txns.map((t: any) => (
                  <TxRow key={t.id} t={t} remove={remove}
                    expanded={expandedTxId === t.id} onToggle={toggleDetails} onClose={closeDetails} onEdit={editFromDetails} />
                ))}
              </tbody>
            </table>
          </div>
          )}
          {pages > 1 && (
            <div className="flex" style={{ justifyContent: 'center', marginTop: 12, gap: 10 }}>
              <button className="btn sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Новее</button>
              <span className="mini muted">стр. {page} из {pages}</span>
              <button className="btn sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Старее →</button>
            </div>
          )}
        </>
      )}

      {editTx && <TransactionModal initial={editTx} onClose={() => setEditTx(null)} />}
      {addDate && <TransactionModal initialDate={addDate} onClose={() => setAddDate(null)} />}
    </div>
  );
}

/** Календарь месяца: операции строками по дням, итоги дня и месяца.
 *  Клик по строке — подробности, «+» в дне — новая операция этой датой,
 *  длинные дни сворачиваются до 5 строк («ещё N»). */
const CAL_DAY_LIMIT = 5;
const WD_LOW = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const MON_GEN_TX = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export function TxCalendar({ ym, txns, onAdd, hideAdd, planMode, onEditItem, renderStatusControl, onMoveItem, canMoveItem, dayBalance, highlightIso }: {
  ym: string; txns: any[]; onAdd: (iso: string) => void;
  /** Скрыть кнопку «＋ добавить операцию» в дне — для read-only календарей
   *  (например, план выплат на странице «Планирование»). */
  hideAdd?: boolean;
  /** Режим «план»: итог КАЖДОГО дня считается из всех движений (включая
   *  будущие). Без него будущие суммы уходят в месячный «план» и у дня нет
   *  своего +/− итога. Для денежного календаря на «Планировании». */
  planMode?: boolean;
  /** Кнопка «Открыть» в модалке операции — редактирование реальной операции
   *  (только «Транзакции»; на «Планировании» не передаётся). */
  onEditItem?: (t: any) => void;
  /** Блок управления статусом в модалке (Планирование): отметить полученным/
   *  оплаченным / вернуть в план. Возвращает JSX или null. */
  renderStatusControl?: (item: any, close: () => void) => any;
  /** Перетаскивание операции на другой день: сохранить новую дату в записи. */
  onMoveItem?: (item: any, dateISO: string) => void;
  /** Можно ли тащить операцию (по умолчанию — да, если onMoveItem задан). */
  canMoveItem?: (item: any) => boolean;
  /** Остаток денег на конец каждого дня ('YYYY-MM-DD' → сумма). Ради него в
   *  планирование и заходят: видно, в какой день денег не хватит. */
  dayBalance?: Map<string, number>;
  /** День под курсором на кривой остатка — подсветить клетку. */
  highlightIso?: string | null;
}) {
  // Клик по операции в дне открывает модалку с краткой информацией.
  const [detail, setDetail] = useState<any>(null);
  // Drag-and-drop: id перетаскиваемой строки и день-цель под курсором.
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIso, setOverIso] = useState<string | null>(null);
  const canMove = (t: any) => !!onMoveItem && (!canMoveItem || canMoveItem(t));
  // Оптимистичный сдвиг: {id → новая дата}. Элемент сразу рисуется на новом
  // дне и держится, пока перезагруженные данные не догонят (тогда снимаем).
  const [moveOverrides, setMoveOverrides] = useState<Record<string, string>>({});
  useEffect(() => {
    setMoveOverrides((prev) => {
      if (!Object.keys(prev).length) return prev;
      let changed = false; const next = { ...prev };
      for (const t of txns) {
        if (next[t.id] && String(t.date || '').slice(0, 10) === next[t.id]) { delete next[t.id]; changed = true; }
      }
      return changed ? next : prev;
    });
  }, [txns]);
  const effDate = (t: any) => moveOverrides[t.id] || String(t.date || '').slice(0, 10);
  const [y, m] = ym.split('-').map(Number);
  const firstIdx = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Пн = 0
  const daysIn = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = Array(firstIdx).fill(null);
  for (let d = 1; d <= daysIn; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  // Развёрнутость длинных дней; ключ — полная дата, месяцы не пересекаются.
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({});
  const toggleDay = (iso: string) => setOpenDays((s) => ({ ...s, [iso]: !s[iso] }));
  // Телефон: выбранный день компактной сетки (по умолчанию — сегодня).
  const narrow = useNarrow();
  const [selIso, setSelIso] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const t of txns) {
      const k = moveOverrides[t.id] || String(t.date || '').slice(0, 10);
      if (k.slice(0, 7) !== ym) continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t);
    }
    return map;
  }, [txns, ym, moveOverrides]);

  // Итоги дня/месяца — только реальные деньги (доход/расход, без переводов).
  const totals = useMemo(() => {
    const day = new Map<string, { inc: number; exp: number }>();
    let inc = 0, exp = 0, plannedInc = 0, plannedExp = 0, count = 0;
    for (const [k, list] of byDay) {
      const t = { inc: 0, exp: 0 };
      for (const x of list) {
        if (x.status === 'cancelled') continue;
        const amount = Number(x.amount) || 0;
        const future = String(x.date || '').slice(0, 10) > todayISO();
        if (planMode) {
          // «Уже прошло» отделяем по ФЛАГУ done, а не по дате: полученная
          // оплата и оплаченная подписка — уже факт, даже если стоят впереди,
          // а неоплаченный счёт из начала месяца фактом так и не стал.
          // Итог дня по-прежнему считает всё движение — и факт, и план.
          if (x.type === 'income') { t.inc += amount; if (x.done) inc += amount; else plannedInc += amount; }
          else if (x.type === 'expense') { t.exp += amount; if (x.done) exp += amount; else plannedExp += amount; }
        } else if (x.type === 'income') {
          if (future) plannedInc += amount; else { t.inc += amount; inc += amount; }
        } else if (x.type === 'expense') {
          if (future) plannedExp += amount; else { t.exp += amount; exp += amount; }
        }
      }
      day.set(k, t);
      count += list.length;
    }
    return { day, inc, exp, plannedInc, plannedExp, count };
  }, [byDay, planMode]);

  const today = todayISO();
  // В режиме плана итог месяца — это всё движение вместе: то, что уже прошло,
  // плюс то, что ещё должно случиться.
  const net = planMode
    ? (totals.inc + totals.plannedInc) - (totals.exp + totals.plannedExp)
    : totals.inc - totals.exp;

  // ── Телефон (вариант А, 05.11.2026) ─────────────────────────────────
  // Сетка месяца с точками, как в «Планировании», ниже — операции
  // выбранного дня. Широкий календарь (760 px) показывал три дня из семи.
  if (narrow) {
    const firstWithOps = cells.find((c) => c && (byDay.get(c) ?? []).length) ?? `${ym}-01`;
    const sel = selIso && selIso.slice(0, 7) === ym ? selIso : (today.slice(0, 7) === ym ? today : firstWithOps);
    const list = byDay.get(sel) ?? [];
    const dt = totals.day.get(sel);
    const dd = Number(sel.slice(8));
    const wd = WD_LOW[(new Date(y, m - 1, dd).getDay() + 6) % 7];
    return (
      <>
        <div className="tx-mcal">
          <div className="tx-mcal-sums">
            <span className="pos">+{moneyBare(totals.inc)}</span>
            <span className="neg">−{moneyBare(totals.exp)}</span>
            <span className="muted">итог {money(net, true)}</span>
          </div>
          <div className="pln-mini">
            <div className="pln-mini-head">{WD_LOW.map((d) => <span key={d}>{d}</span>)}</div>
            <div className="pln-mini-body">
              {cells.map((iso, i) => {
                if (!iso) return <span key={i} className="pln-mini-cell off" />;
                const l = (byDay.get(iso) ?? []).filter((t) => t.status !== 'cancelled');
                const hasInc = l.some((t) => t.type === 'income');
                const hasExp = l.some((t) => t.type === 'expense');
                const hasMove = l.some((t) => t.type === 'transfer' || t.type === 'saving');
                return (
                  <button key={iso} type="button" aria-pressed={iso === sel}
                    className={'pln-mini-cell' + (iso === today ? ' today' : '') + (iso < today ? ' past' : '') + (iso === sel ? ' sel' : '')}
                    onClick={() => setSelIso(iso)}
                    aria-label={`${Number(iso.slice(8))} ${MON_GEN_TX[m - 1]}${l.length ? `, ${pluralRu(l.length, 'операция', 'операции', 'операций')}` : ''}`}>
                    <span className="n">{Number(iso.slice(8))}</span>
                    <span className="dots">{hasInc && <i className="inc" />}{hasExp && <i className="exp" />}{hasMove && <i className="mov" />}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="tx-mday-head">
            <b>{dd} {MON_GEN_TX[m - 1]}, {wd}</b>
            {dt && (dt.inc > 0 || dt.exp > 0) && (
              <span>
                {dt.inc > 0 && <span className="pos">+{moneyBare(dt.inc)}</span>}
                {dt.inc > 0 && dt.exp > 0 && ' · '}
                {dt.exp > 0 && <span className="neg">−{moneyBare(dt.exp)}</span>}
              </span>
            )}
          </div>
          {list.length === 0 && <p className="mini muted tx-mday-empty">В этот день операций нет.</p>}
          {list.map((t) => (
            <button key={t.id} type="button" aria-haspopup="dialog"
              className={'tx-mday-op ' + t.type + (t.status === 'cancelled' ? ' cancelled' : '')}
              style={t.done ? { opacity: 0.45 } : undefined}
              onClick={() => setDetail(t)}>
              <i className="d" />
              <span className="t">{t.comment || t.categoryName || TYPE_LABEL[t.type]}</span>
              {isImportedArchive(t) && <ImportedArchiveBadge compact />}
              {String(t.date || '').slice(0, 10) > today && <span className="plan">план</span>}
              <span className={'a ' + (t.type === 'income' ? 'pos' : t.type === 'expense' ? 'neg' : 'muted')}>
                {t.type === 'expense' ? '−' : t.type === 'income' ? '+' : ''}{moneyBare(t.amount)}
              </span>
            </button>
          ))}
          {!hideAdd && (
            <button type="button" className="tx-mday-add" onClick={() => onAdd(sel)}>
              + Операция на {dd} {MON_GEN_TX[m - 1]}
            </button>
          )}
        </div>
        {detail && <CalendarItemModal item={detail} planMode={planMode} onEdit={onEditItem}
          renderStatusControl={renderStatusControl} onClose={() => setDetail(null)} />}
      </>
    );
  }

  return (
    <>
      <div className="tx-cal-wrap">
        <div className="tx-cal-top">
          <div className="sums">
            <span className="pos">+{money(totals.inc)}</span>
            <span className="neg">−{money(totals.exp)}</span>
            <span className={'net ' + (net >= 0 ? 'pos' : 'neg')}>{money(net, true)}</span>
            {(totals.plannedInc > 0 || totals.plannedExp > 0) && (
              <span className="muted mini">
                план: +{moneyBare(totals.plannedInc)} / −{moneyBare(totals.plannedExp)}
              </span>
            )}
          </div>
          <span className="mini muted">{pluralRu(totals.count, 'операция', 'операции', 'операций')} за месяц</span>
        </div>
        <div className="tx-cal">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d, i) => (
            <div key={d} className={'tx-cal-h' + (i >= 5 ? ' wknd' : '')}>{d}</div>
          ))}
          {cells.map((iso, i) => {
            const list = iso ? (byDay.get(iso) ?? []) : [];
            const open = iso ? !!openDays[iso] : false;
            // Строго максимум 5 строк в дне — остальное под «ещё N».
            const collapsible = list.length > CAL_DAY_LIMIT;
            const visible = collapsible && !open ? list.slice(0, CAL_DAY_LIMIT) : list;
            const dt = iso ? totals.day.get(iso) : undefined;
            // Остаток на конец дня. Ушёл в минус — обводим день: это день,
            // когда денег не хватит.
            const bal = iso && dayBalance ? dayBalance.get(iso) : undefined;
            const short = bal == null ? null : (bal < 0 ? '−' : '') + moneyBare(Math.abs(bal));
            return (
              <div key={i}
                style={bal != null && bal < 0 ? { boxShadow: 'inset 0 0 0 1px rgba(239,68,68,0.45)' } : undefined}
                className={'tx-cal-cell' + (iso ? '' : ' off') + (iso === today ? ' today' : '') + (i % 7 >= 5 ? ' wknd' : '') + (iso && highlightIso === iso ? ' hl' : '') + (iso && dragId && overIso === iso ? ' drop-over' : '')}
                onDragOver={iso ? (e) => { if (dragId) { e.preventDefault(); if (overIso !== iso) setOverIso(iso); } } : undefined}
                onDrop={iso ? (e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  const it = txns.find((x: any) => x.id === dragId);
                  const target = iso;
                  setDragId(null); setOverIso(null);
                  if (it && onMoveItem && effDate(it) !== target) {
                    const movedId = it.id;
                    setMoveOverrides((o) => ({ ...o, [movedId]: target })); // сразу двигаем визуально
                    Promise.resolve(onMoveItem(it, target)).catch(() => {
                      setMoveOverrides((o) => { const n = { ...o }; delete n[movedId]; return n; }); // откат при ошибке
                    });
                  }
                } : undefined}>
                {iso && (
                  <>
                    <div className="tx-cal-day">
                      <span className="n">{Number(iso.slice(8))}</span>
                      {short != null && (
                        <span className="mini" title={`Остаток на конец дня · ${money(bal as number)}`}
                          style={{ marginLeft: 'auto', fontVariantNumeric: 'tabular-nums', opacity: 0.75, color: (bal as number) < 0 ? '#ef4444' : undefined }}>
                          {short}
                        </span>
                      )}
                      {!hideAdd && <button className="tx-cal-add" title="Добавить операцию этой датой" onClick={() => onAdd(iso)}>＋</button>}
                    </div>
                    {dt && (dt.inc > 0 || dt.exp > 0) && (
                      <div className="tx-day-sum">
                        {dt.inc > 0 && <span className="pos">+{moneyBare(dt.inc)}</span>}
                        {dt.exp > 0 && <span className="neg">−{moneyBare(dt.exp)}</span>}
                      </div>
                    )}
                    {visible.map((t) => {
                      const content = <>
                        <i className="d" />
                        <span className="t">{t.comment || t.categoryName || TYPE_LABEL[t.type]}</span>
                        {isImportedArchive(t) && <ImportedArchiveBadge compact />}
                        <span className={'a ' + (t.type === 'income' ? 'pos' : t.type === 'expense' ? 'neg' : 'muted')}>
                          {t.type === 'expense' ? '−' : t.type === 'income' ? '+' : ''}{moneyBare(t.amount)}
                        </span>
                      </>;
                      const movable = canMove(t);
                      return (
                        // div, а не button: нативный drag на <button> в Chrome не стартует.
                        <div key={t.id} role="button" tabIndex={0}
                          className={'tx-row ' + t.type + (isImportedArchive(t) ? ' imported' : '') + (movable ? ' movable' : '') + (dragId === t.id ? ' dragging' : '')}
                          // «Сделанные» (оплачено/получено) — приглушённо, чтобы отличать от плана.
                          style={t.done ? { opacity: 0.4 } : undefined}
                          id={`finance-tx-row-${t.id}`} aria-haspopup="dialog"
                          draggable={movable}
                          onDragStart={movable ? (e) => { setDragId(t.id); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', t.id); } catch { /* noop */ } } : undefined}
                          onDragEnd={() => { setDragId(null); setOverIso(null); }}
                          title={isImportedArchive(t)
                            ? `${t.comment || t.categoryName || TYPE_LABEL[t.type]} · ${money(t.amount)} · ${IMPORTED_ARCHIVE_HINT}`
                            : `${String(t.date || '').slice(0, 10) > today ? 'Запланировано · ' : ''}${t.comment || t.categoryName || TYPE_LABEL[t.type]} · ${money(t.amount)}${movable ? ' · перетащите на другой день' : ''}`}
                          onClick={() => setDetail(t)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetail(t); } }}>
                          {content}
                        </div>
                      );
                    })}
                    {collapsible && (
                      <button className="tx-cal-more" onClick={() => toggleDay(iso)}>
                        {open ? 'свернуть' : `ещё ${list.length - CAL_DAY_LIMIT}`}
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <p className="mini muted fin-table-note">Нажмите операцию — откроется карточка · «＋» в дне — добавить этой датой.</p>
      {detail && <CalendarItemModal item={detail} planMode={planMode} onEdit={onEditItem}
        renderStatusControl={renderStatusControl} onClose={() => setDetail(null)} />}
    </>
  );
}

/** Краткая карточка операции по клику в календаре (Транзакции и Планирование). */
function TxRow({ t, remove, expanded, onToggle, onClose, onEdit }: {
  t: any; remove: (id: string) => void;
  expanded: boolean; onToggle: (t: any) => void; onClose: (id: string) => void; onEdit: (t: any) => void;
}) {
  if (isImportedArchive(t)) return <ImportedTxRow t={t} expanded={expanded} onToggle={onToggle} onClose={onClose} />;

  const cancelled = t.status === 'cancelled';
  const fromActive = t.type === 'expense' || t.type === 'transfer' || t.type === 'saving';
  const toActive = t.type === 'income' || t.type === 'transfer' || t.type === 'saving';
  const paired = t.type === 'transfer' || t.type === 'saving';
  const fromName = paired ? t.fromAccountName : t.type === 'expense' ? t.accountName : null;
  const toName = paired ? t.toAccountName : t.type === 'income' ? t.accountName : null;

  async function confirmRemove() {
    if (await askCancelTx(t)) remove(t.id);
  }

  return (
    <Fragment>
    <tr id={`finance-tx-row-${t.id}`} tabIndex={0} aria-expanded={expanded}
      aria-controls={expanded ? `finance-tx-details-${t.id}` : undefined}
      aria-label={`${expanded ? 'Свернуть' : 'Открыть'} подробности операции — ${t.comment || t.categoryName || TYPE_LABEL[t.type]}`}
      className={'fin-tx-openable' + (expanded ? ' expanded' : '') + (cancelled ? ' fin-tx-cancelled' : '')}
      onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, summary, details')) onToggle(t); }}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onToggle(t); } }}>
      <td data-label="Дата"><span className="nowrap">{formatDate(t.date)}</span></td>
      <td data-label="Тип"><span className={`badge ${t.type}`}>{TYPE_LABEL[t.type] ?? t.type}</span></td>
      <td data-label="Категория">
        {t.type === 'transfer' ? <span className="muted mini">—</span> : <span className="flex fin-tx-static-category">
          {(t.categoryIcon || t.categoryColor) && <CatIcon icon={t.categoryIcon} color={t.categoryColor} size={24} />}
          <span>{t.categoryName || t.category || 'Без категории'}</span>
        </span>}
      </td>
      <td data-label="Описание"><span>{t.comment || t.description || 'Без описания'}</span></td>
      <td className="num" data-label="Сумма"><b className={t.type === 'income' ? 'pos' : t.type === 'expense' ? 'neg' : ''}>
        {t.type === 'expense' ? '−' : t.type === 'income' ? '+' : ''}{money(t.amount)}
      </b></td>
      <td data-label="Со счёта">{fromActive && fromName ? <AccountLabel name={fromName} compact /> : <span className="muted mini">—</span>}</td>
      <td data-label="На счёт">{toActive && toName ? <AccountLabel name={toName} compact /> : <span className="muted mini">—</span>}</td>
      <td data-label="Месяц ЗП">{t.employeeId ? <span className="nowrap">{monthLabel(t.salaryYm ?? String(t.date || '').slice(0, 7), true)}</span> : <span className="muted mini">—</span>}</td>
      <td className="num" data-label="Действия">
        {cancelled ? <span className="badge wait">Отменено</span> : <details className="fin-row-menu" onClick={(event) => event.stopPropagation()}>
          <summary aria-label={`Действия операции «${t.comment || t.categoryName || TYPE_LABEL[t.type]}»`} title="Действия"><FinIcon name="dots" size={16} /></summary>
          <div className="fin-row-menu-pop">
            <button type="button" onClick={() => onToggle(t)}><FinIcon name="info" size={14} /> {expanded ? 'Свернуть' : 'Подробнее'}</button>
            <button type="button" onClick={() => onEdit(t)}><FinIcon name="edit" size={14} /> Редактировать</button>
            <button type="button" className="danger" onClick={confirmRemove}><FinIcon name="undo" size={14} /> Отменить операцию</button>
          </div>
        </details>}
      </td>
    </tr>
    {expanded && <tr className="fin-tx-details-row"><td colSpan={9}><TransactionDetailsPanel
      id={`finance-tx-details-${t.id}`} transaction={t} onClose={() => onClose(t.id)} onEdit={onEdit} /></td></tr>}
    </Fragment>
  );
}

function askCancelTx(t: any): Promise<boolean> {
  return finConfirm(
    `Отменить операцию «${t.comment || t.categoryName || TYPE_LABEL[t.type]}» на ${money(t.amount)}? Она останется в журнале, а балансы счетов пересчитаются.`,
    { title: 'Отмена операции', danger: true, confirmLabel: 'Отменить операцию' },
  );
}

/** «18 декабря, чт»; год — только если не текущий. */
function txDayLabel(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return iso;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const date = d.toLocaleDateString('ru-RU', sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' })
    .replace(/\s*г\.?$/i, '');
  return `${date}, ${d.toLocaleDateString('ru-RU', { weekday: 'short' })}`;
}

/** «ЗП за ноябрь» — месяц начисления; год, только если он не год выплаты. */
function salaryMonthNote(t: any): string | null {
  if (!t.employeeId) return null;
  const ym = String(t.salaryYm || String(t.date || '').slice(0, 7));
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return null;
  const name = new Date(y, m - 1, 1).toLocaleDateString('ru-RU', { month: 'long' });
  return `ЗП за ${name}${String(t.date || '').slice(0, 4) === String(y) ? '' : ` ${y}`}`;
}

/** Журнал на телефоне — короткие строки по дням (решение владельца 18.12.2026):
 *  карточка «Дата / Тип / Категория / … / Действия» занимала полэкрана,
 *  и половина полей в ней была «—». В строке — значок, статья, кто и описание,
 *  сумма и счёт. Нажатие раскрывает подробности под строкой, там же
 *  «Изменить» и «Отменить». Широкий экран — прежняя таблица. */
function TxMobileList({ txns, remove, expandedId, onToggle, onClose, onEdit }: {
  txns: any[]; remove: (id: string) => void; expandedId: string | null;
  onToggle: (t: any) => void; onClose: (id: string) => void; onEdit: (t: any) => void;
}) {
  const days: Array<{ date: string; items: any[] }> = [];
  for (const t of txns) {
    const date = String(t.date || '').slice(0, 10);
    const last = days[days.length - 1];
    if (last && last.date === date) last.items.push(t);
    else days.push({ date, items: [t] });
  }
  return (
    <div className="fin-txj-list">
      {days.map((day) => (
        <section key={day.date} className="fin-tx-mday-block" aria-label={txDayLabel(day.date)}>
          <h3 className="fin-tx-mday">{txDayLabel(day.date)}</h3>
          <div className="fin-tx-mgroup">
            {day.items.map((t) => (
              <TxMobileRow key={t.id} t={t} expanded={expandedId === t.id}
                onToggle={onToggle} onClose={onClose} onEdit={onEdit}
                onCancel={async (tx) => { if (await askCancelTx(tx)) { onClose(tx.id); remove(tx.id); } }} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function TxMobileRow({ t, expanded, onToggle, onClose, onEdit, onCancel }: {
  t: any; expanded: boolean;
  onToggle: (t: any) => void; onClose: (id: string) => void; onEdit: (t: any) => void; onCancel: (t: any) => void;
}) {
  const imported = isImportedArchive(t);
  const cancelled = t.status === 'cancelled';
  const paired = t.type === 'transfer' || t.type === 'saving';
  const title = t.type === 'transfer' ? 'Перевод' : t.type === 'saving' ? 'Накопления'
    : (t.categoryName || t.category || 'Без категории');
  const desc = String(t.comment || t.description || '').trim();
  // Сотрудник — имя без отчества (18.12.2026); полное — в раскрытой строке.
  const who = firstLastName(t.employeeName) || t.projectName || t.debtName || t.subscriptionName || t.counterparty || null;
  // «Оплата проекта — Ердамчи»: клиент уже в описании — второй раз не пишем.
  const sub = [who && !desc.toLowerCase().includes(String(who).toLowerCase()) ? who : null, desc || null, salaryMonthNote(t)]
    .filter(Boolean).join(' · ');
  const account = paired
    ? [t.fromAccountName, t.toAccountName || (t.type === 'saving' ? t.accountName : null)].filter(Boolean).join(' → ')
    : (t.accountName || t.fromAccountName || t.toAccountName || '');
  const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '−' : '';
  const cls = t.type === 'income' ? 'pos' : t.type === 'expense' ? 'neg' : '';
  const detailsId = `finance-tx-details-${t.id}`;
  return (
    <div className={'fin-txj-row' + (expanded ? ' expanded' : '') + (cancelled ? ' cancelled' : '')}>
      <button id={`finance-tx-row-${t.id}`} type="button" className="fin-tx-mrow"
        aria-expanded={expanded} aria-controls={expanded ? detailsId : undefined}
        title={imported ? IMPORTED_ARCHIVE_HINT : undefined}
        onClick={() => onToggle(t)}>
        {paired
          ? <CatIcon icon={t.type === 'saving' ? 'piggy' : 'transactions'} color={t.type === 'saving' ? 'var(--violet)' : 'var(--accent)'} size={26} />
          : <CatIcon icon={t.categoryIcon} color={t.categoryColor} size={26} />}
        <span className="tx">
          <b>{title}</b>
          {(sub || cancelled || imported) && (
            <span>
              {cancelled && <em className="fin-txj-tag cancelled">Отменено</em>}
              {imported && <em className="fin-txj-tag">Архив</em>}
              {sub}
            </span>
          )}
        </span>
        <span className={'am ' + cls}>{sign}{money(t.amount)}{account && <small>{account}</small>}</span>
      </button>
      {expanded && (
        <TransactionDetailsPanel id={detailsId} transaction={t} onClose={() => onClose(t.id)}
          onEdit={imported ? undefined : onEdit} onCancel={imported ? undefined : onCancel} />
      )}
    </div>
  );
}

/** Архив Notion — только для чтения. Это не банковская проводка CRM:
 *  сохраняем строку в журнале/CSV, но исключаем любые способы её изменить. */
function ImportedTxRow({ t, expanded, onToggle, onClose }: {
  t: any; expanded: boolean; onToggle: (t: any) => void; onClose: (id: string) => void;
}) {
  const paired = t.type === 'transfer' || t.type === 'saving';
  const fromName = paired ? t.fromAccountName : t.type === 'expense' ? t.accountName : null;
  const toName = paired ? t.toAccountName : t.type === 'income' ? t.accountName : null;
  return <Fragment>
    <tr id={`finance-tx-row-${t.id}`} className={'fin-tx-imported fin-tx-openable' + (expanded ? ' expanded' : '')}
      title={`${IMPORTED_ARCHIVE_HINT} · нажмите, чтобы посмотреть подробности`} tabIndex={0}
      aria-expanded={expanded} aria-controls={expanded ? `finance-tx-details-${t.id}` : undefined}
      onClick={() => onToggle(t)}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onToggle(t); } }}>
      <td data-label="Дата"><span className="nowrap">{formatDate(t.date)}</span></td>
      <td data-label="Тип"><span className={`badge ${t.type}`}>{TYPE_LABEL[t.type] ?? t.type}</span></td>
      <td data-label="Категория">
        {t.type === 'transfer'
          ? <span className="muted mini">—</span>
          : (
            <span className="flex fin-tx-static-category">
              {(t.categoryIcon || t.categoryColor) && <CatIcon icon={t.categoryIcon} color={t.categoryColor} size={24} />}
              <span>{t.categoryName || t.category || '—'}</span>
            </span>
          )}
      </td>
      <td data-label="Описание">
        <div className="fin-tx-imported-description">
          <span>{t.comment || t.description || 'Архивная операция'}</span>
          <ImportedArchiveBadge />
        </div>
      </td>
      <td className="num" data-label="Сумма"><b>{money(t.amount)}</b></td>
      <td data-label="Со счёта">{fromName ? <AccountLabel name={fromName} compact /> : <span className="muted mini">—</span>}</td>
      <td data-label="На счёт">{toName ? <AccountLabel name={toName} compact /> : <span className="muted mini">—</span>}</td>
      <td data-label="Месяц ЗП">{t.employeeId && t.salaryYm
        ? <span className="nowrap">{monthLabel(t.salaryYm, true)}</span>
        : <span className="muted mini">—</span>}</td>
      <td className="num" data-label="Действия"><button className="btn ghost sm" title={expanded ? 'Свернуть' : 'Подробнее'}
        aria-label={expanded ? 'Свернуть подробности операции' : 'Подробнее об операции'}
        onClick={(e) => { e.stopPropagation(); onToggle(t); }}><FinIcon name="info" size={14} /></button></td>
    </tr>
    {expanded && <tr className="fin-tx-details-row"><td colSpan={9}><TransactionDetailsPanel
      id={`finance-tx-details-${t.id}`} transaction={t} onClose={() => onClose(t.id)} /></td></tr>}
  </Fragment>;
}
