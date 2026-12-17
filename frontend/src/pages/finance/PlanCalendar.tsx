// Денежный календарь «Планирования» — вариант А (выбор владельца 03.11.2026).
//
// Сверху итоги месяца: сколько придёт и уйдёт, тонкая полоса и одна строка
// «пришло X · ждём Y» (у расхода «ушло · осталось»), янтарное «срок прошёл Z»
// — только если есть. Карточку «Просрочено» владелец убрал 11.12.2026
// («смысла нет») — вместо неё фильтр «Срок прошёл N».
//
// Владелец 11.12.2026 («много текста», макет А2): одна операция — одна
// строка, название слева (длинное — с многоточием, полное — в подсказке),
// сумма справа: приход зелёный «+10 000», расход красный «−300», без «с.».
// Статус — яркостью: сделанное бледнее, ожидаемое обычное, у просроченного
// янтарная точка перед названием; рассрочка из зарплаты (не влияет на
// деньги) — серая строка без знака. Порядок в дне: просроченное → ожидаемое →
// сделанное → рассрочки. Итогов дня, значков ✓ ! ○, слов «ждём», «сегодня» в
// клетке и строки значков над календарём больше нет. Сегодня — число в круге
// и рамка клетки. В дне до пяти строк, дальше «ещё N».
//
// Нажатие на операцию открывает карточку с действиями (PlanItemActions).
// На телефоне (уже 993 px) сетка 7×5 не вмещает строки, поэтому там итоги,
// мини-календарь с точками и список дней из тех же строк (дни, где срок
// прошёл, и дни с сегодняшнего); день открывается шторкой.
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { moneyBare, money, todayISO, pluralRu } from './finlib';
import CalendarItemModal from './CalendarItemModal';
import { FinModal } from './FinKit';
import useNarrow from '@/hooks/useNarrow';
import './finance.css';
import { useHistoryOverlay } from '@/lib/navMemory';

type Status = 'done' | 'wait' | 'late' | 'note';
type Filter = 'all' | 'income' | 'expense' | 'open' | 'late';

/** Строк дня — в клетке и в списке на телефоне; дальше «ещё N» (11.12.2026). */
const DAY_LIMIT = 5;
/** Сколько дней с сегодняшнего показать на телефоне до «Остальные дни». */
const PHONE_NEXT_DAYS = 4;
/** Граница телефона — как у всей CRM (lg = 993 px, нижнее меню). */
const NARROW_MAX = 992;
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WD_LOW = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const MON_SHORT = ['янв', 'февр', 'марта', 'апр', 'мая', 'июня', 'июля', 'авг', 'сент', 'окт', 'нояб', 'дек'];
const MON_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MON_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'Все' },
  { key: 'income', label: 'Приходы' },
  { key: 'expense', label: 'Расходы' },
];
// Порядок в дне (макет А2): просроченное → ожидаемое → сделанное → рассрочки.
const STATUS_ORDER: Record<Status, number> = { late: 0, wait: 1, done: 2, note: 3 };

const titleOf = (t: any) => t.comment || t.categoryName || (t.type === 'income' ? 'Приход' : 'Расход');
const kindOf = (t: any) => (t.type === 'income' ? 'inc' : t.type === 'expense' ? 'exp' : 'note');

/** Сумма в строке: «+10 000» / «−300», у пометки — без знака; без «с.». */
function amountText(t: any): string {
  if (t.type === 'income') return `+${moneyBare(t.amount)}`;
  if (t.type === 'expense') return `−${moneyBare(t.amount)}`;
  return moneyBare(t.amount);
}

/** Янтарная точка: срок прошёл. У рассрочки из зарплаты — по флагу overdue. */
const lateMark = (t: any, s: Status) => s === 'late' || (s === 'note' && !!t.overdue && !t.done);

/** Статус словами — только для подсказки и чтения с экрана, в клетке его нет
 *  (статус не одним цветом). */
function statusWord(t: any, s: Status): string {
  if (s === 'note') return t.overdue && !t.done ? 'не влияет на деньги, срок прошёл' : 'не влияет на деньги';
  if (s === 'late') return 'срок прошёл';
  if (s === 'done') return t.type === 'income' ? 'пришло' : 'оплачено';
  return t.type === 'income' ? 'ждём' : 'к оплате';
}

/** Полное название операции: имя, сумма с «с.», статус. */
function rowLabel(t: any, s: Status): string {
  const sum = t.type === 'income' ? `+${money(t.amount)}` : t.type === 'expense' ? `−${money(t.amount)}` : money(t.amount);
  return `${titleOf(t)}, ${sum}, ${statusWord(t, s)}`;
}

/** Строка операции: янтарная точка у просроченного, название, сумма. */
function RowInner({ t, s }: { t: any; s: Status }) {
  return (
    <>
      {lateMark(t, s) && <i className="pln-dot" aria-hidden="true" />}
      <span className="t">{titleOf(t)}</span>
      <span className="a">{amountText(t)}</span>
    </>
  );
}

export default function PlanCalendar({ ym, txns, lateOther = [], renderStatusControl, onMoveItem, canMoveItem }: {
  ym: string;
  txns: any[];
  /** Просроченное из других месяцев (08.11.2026). В итоги месяца не входит —
   *  только строкой «и ещё N с прошлых месяцев» под итогами. */
  lateOther?: any[];
  renderStatusControl?: (item: any, close: () => void) => any;
  /** Сохранить перенос. Ошибка или `false` (QA 17.12.2026: отказались в
   *  вопросе «перенести каждый месяц?») — строка возвращается на свой день. */
  onMoveItem?: (item: any, dateISO: string) => void | boolean | Promise<void | boolean>;
  canMoveItem?: (item: any) => boolean;
}) {
  const narrow = useNarrow(NARROW_MAX);
  const [detail, setDetail] = useState<any>(null);
  const [sheetIso, setSheetIso] = useState<string | null>(null);
  // «Назад» закрывает окно дня и карточку операции (08.11.2026); ушли из
  // карточки дальше («Открыть долги») — при возврате она снова открыта.
  useHistoryOverlay('pln-day', sheetIso, (v) => setSheetIso(v));
  useHistoryOverlay('pln-op', detail ? String(detail.id) : null, (v) => {
    setDetail(v ? (txns.find((t) => String(t.id) === v) ?? null) : null);
  });
  // Данные обновились, а карточка открыта (11.12.2026) — показываем свежую
  // операцию: иначе после правки в другом окне карточка держала старую сумму
  // и статус, и кнопки отправляли устаревшее. Пропала — оставляем как есть.
  useEffect(() => {
    setDetail((cur: any) => {
      if (!cur) return cur;
      const fresh = txns.find((t) => String(t.id) === String(cur.id));
      return fresh && fresh !== cur ? fresh : cur;
    });
  }, [txns]);
  // Телефон: «Остальные дни …» раскрывает все дни месяца; новый месяц — снова коротко.
  const [showAllDays, setShowAllDays] = useState(false);
  useEffect(() => { setShowAllDays(false); }, [ym]);
  // Сменили месяц — окно дня чужого месяца закрываем (ревью 11.12.2026). День
  // этого месяца не трогаем: его могла вернуть «Назад» из истории.
  useEffect(() => { setSheetIso((cur) => (cur && cur.slice(0, 7) !== ym ? null : cur)); }, [ym]);
  const [filter, setFilter] = useState<Filter>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIso, setOverIso] = useState<string | null>(null);
  // Оптимистичный сдвиг: {id → новая дата}. Операция сразу рисуется на новом
  // дне и держится, пока перезагруженные данные не догонят.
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

  const canMove = (t: any) => !!onMoveItem && (!canMoveItem || canMoveItem(t));
  const effDate = (t: any) => moveOverrides[t.id] || String(t.date || '').slice(0, 10);
  const today = todayISO();
  // overdue — просроченная рассрочка «платит отдельно», перенесённая на
  // сегодня (planItems.ts): по дате срок уже не виден.
  const statusOf = (t: any): Status => {
    if (t.type === 'note') return 'note';
    if (t.done) return 'done';
    return t.overdue || effDate(t) < today ? 'late' : 'wait';
  };

  const [year, monthNo] = ym.split('-').map(Number);
  const firstIdx = (new Date(year, monthNo - 1, 1).getDay() + 6) % 7;   // Пн = 0
  const daysIn = new Date(year, monthNo, 0).getDate();
  const isoOf = (d: number) => `${ym}-${String(d).padStart(2, '0')}`;

  const cells: (string | null)[] = Array(firstIdx).fill(null);
  for (let d = 1; d <= daysIn; d++) cells.push(isoOf(d));
  while (cells.length % 7) cells.push(null);

  const inMonth = useMemo(
    () => txns.filter((t) => t.status !== 'cancelled' && effDate(t).slice(0, 7) === ym),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [txns, ym, moveOverrides],
  );

  // ── Итоги месяца — по всем операциям, фильтр на них не влияет.
  //    Пришло + ждём = всего; «срок прошёл» — часть «ждём» (макет А2).
  const sum = useMemo(() => {
    let inc = 0, incDone = 0, incLate = 0, exp = 0, expDone = 0, expLate = 0, lateCount = 0;
    for (const t of inMonth) {
      if (t.type !== 'income' && t.type !== 'expense') continue;
      const a = Number(t.amount) || 0;
      const s = statusOf(t);
      if (s === 'late') lateCount++;
      if (t.type === 'income') { inc += a; if (s === 'done') incDone += a; else if (s === 'late') incLate += a; }
      else { exp += a; if (s === 'done') expDone += a; else if (s === 'late') expLate += a; }
    }
    // Просроченное прошлых месяцев — отдельной строкой под итогами.
    const monthStart = `${ym}-01`;
    let prevInc = 0, prevExp = 0;
    const seen = new Set(inMonth.map((t) => t.id));
    for (const t of lateOther) {
      if (seen.has(t.id) || t.done || effDate(t) >= today || effDate(t) >= monthStart) continue;
      seen.add(t.id);
      if (t.type === 'income') prevInc += Number(t.amount) || 0;
      else if (t.type === 'expense') prevExp += Number(t.amount) || 0;
    }
    return { inc, incDone, incLate, exp, expDone, expLate, lateCount, prevInc, prevExp };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMonth, lateOther, today, ym]);

  // ── Операции по дням. Порядок — STATUS_ORDER, внутри крупное выше.
  //    Окно дня показывает все операции дня, без фильтра.
  const sortDay = (list: any[]) =>
    list.sort((a, b) => STATUS_ORDER[statusOf(a)] - STATUS_ORDER[statusOf(b)] || (Number(b.amount) || 0) - (Number(a.amount) || 0));
  const allByDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const t of inMonth) {
      const k = effDate(t);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t);
    }
    for (const list of map.values()) sortDay(list);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMonth, today]);
  //    Календарь и список дней — с учётом фильтра.
  const byDay = useMemo(() => {
    const keep = (t: any) => {
      if (filter === 'income') return t.type === 'income';
      if (filter === 'expense') return t.type === 'expense';
      if (filter === 'open') { const s = statusOf(t); return s === 'wait' || s === 'late'; }
      if (filter === 'late') return statusOf(t) === 'late';
      return true;
    };
    const map = new Map<string, any[]>();
    for (const t of inMonth) {
      if (!keep(t)) continue;
      const k = effDate(t);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t);
    }
    for (const list of map.values()) sortDay(list);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMonth, filter, today]);

  // Строка в клетке (компьютер): кнопка, которую можно перетащить. <button>
  // с draggable не тянется в Firefox, поэтому div с role="button": Enter —
  // по нажатию, Пробел — по отпусканию, как у настоящей кнопки.
  const rowNode = (t: any) => {
    const s = statusOf(t);
    const movable = canMove(t);
    const label = rowLabel(t, s);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') { e.preventDefault(); setDetail(t); }
      else if (e.key === ' ') e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === ' ') { e.preventDefault(); setDetail(t); } };
    return (
      <div key={t.id} role="button" tabIndex={0}
        className={`pln-row ${kindOf(t)} ${s}${movable ? ' movable' : ''}${dragId === t.id ? ' dragging' : ''}`}
        aria-label={label}
        title={movable ? `${label}. Перетащите на другой день, чтобы перенести срок` : label}
        draggable={movable}
        onDragStart={movable ? (e) => {
          setDragId(t.id); e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('text/plain', t.id); } catch { /* noop */ }
        } : undefined}
        onDragEnd={() => { setDragId(null); setOverIso(null); }}
        onClick={() => setDetail(t)}
        onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
        <RowInner t={t} s={s} />
      </div>
    );
  };

  const drop = (iso: string) => (e: any) => {
    if (!dragId) return;
    e.preventDefault();
    const it = txns.find((x: any) => x.id === dragId);
    setDragId(null); setOverIso(null);
    if (!it || !onMoveItem || effDate(it) === iso) return;
    startMove(it, iso);
  };

  const moveTo = (t: any, iso: string) => {
    if (!onMoveItem || !iso || effDate(t) === iso) return;
    startMove(t, iso);
  };

  // Сразу рисуем на новом дне; ошибка или отказ — возвращаем назад.
  function startMove(t: any, iso: string) {
    if (!onMoveItem) return;
    const movedId = t.id;
    const revert = () => setMoveOverrides((o) => { const next = { ...o }; delete next[movedId]; return next; });
    setMoveOverrides((o) => ({ ...o, [movedId]: iso }));
    Promise.resolve(onMoveItem(t, iso)).then((ok) => { if (ok === false) revert(); }, revert);
  }

  // ── Окна — общие для компьютера и телефона (11.12.2026). Окно дня
  //    остаётся под карточкой операции: закрыли карточку — снова день со
  //    свежими данными, фокус возвращается на строку, а после окна дня — на
  //    день в календаре.
  const moreLabel = (iso: string, n: number) =>
    `Ещё ${pluralRu(n, 'операция', 'операции', 'операций')} за ${Number(iso.slice(8))} ${MON_GEN[monthNo - 1]}`;
  const overlays = (
    <>
      {sheetIso && (
        <DayModal iso={sheetIso} monthNo={monthNo} list={allByDay.get(sheetIso) ?? []} statusOf={statusOf}
          canMove={canMove} onMove={moveTo} onOpen={(t) => setDetail(t)}
          onClose={() => setSheetIso(null)} />
      )}
      {detail && <CalendarItemModal item={detail} planMode renderStatusControl={renderStatusControl}
        onClose={() => setDetail(null)} />}
    </>
  );

  // ── Итоги и фильтры — общие для компьютера и телефона.
  const pct = (part: number, all: number) => (all > 0 ? Math.max(0, Math.min(100, (part / all) * 100)) : 0);
  const tile = (o: {
    label: string; total: number; done: number; late: number; prev: number;
    kind: 'inc' | 'exp'; doneWord: string; leftWord: string;
  }) => {
    const left = Math.max(0, o.total - o.done);
    const donePct = pct(o.done, o.total);
    const latePct = Math.min(pct(o.late, o.total), 100 - donePct);
    return (
      <section className="card pln-tile" aria-label={o.label}>
        <div className="tl">
          <span className="lb">{o.label} в {MON_PREP[monthNo - 1]}</span>
          <span className={'vl ' + o.kind}>{o.kind === 'inc' ? '+' : '−'}{money(o.total)}</span>
        </div>
        <div className={'pln-meter ' + o.kind} aria-hidden="true">
          <i className="done" style={{ width: `${donePct}%` }} />
          {latePct > 0 && <i className="late" style={{ width: `${latePct}%` }} />}
        </div>
        <div className="sb">
          <span>{o.doneWord} {moneyBare(o.done)} · {o.leftWord} {moneyBare(left)}</span>
          {/* Нажатие — фильтр «Срок прошёл»: вместо карточки «Просрочено». */}
          {o.late > 0.005 && (
            <button type="button" className="pln-late-link" title="Показать только то, где срок прошёл"
              onClick={() => setFilter('late')}>
              <i className="pln-dot" aria-hidden="true" />срок прошёл {moneyBare(o.late)}
            </button>
          )}
        </div>
        {o.prev > 0.005 && <span className="sb prev">и ещё {moneyBare(o.prev)} с прошлых месяцев</span>}
      </section>
    );
  };
  const summary = (
    <div className="pln-sum">
      {tile({ label: 'Придёт', total: sum.inc, done: sum.incDone, late: sum.incLate, prev: sum.prevInc, kind: 'inc', doneWord: 'пришло', leftWord: 'ждём' })}
      {tile({ label: 'Уйдёт', total: sum.exp, done: sum.expDone, late: sum.expLate, prev: sum.prevExp, kind: 'exp', doneWord: 'ушло', leftWord: 'осталось' })}
    </div>
  );
  // «Срок прошёл N» — вместо карточки «Просрочено» (11.12.2026). Видна,
  // пока есть просроченное (или пока фильтр включён — чтобы его можно было
  // выключить); повторное нажатие возвращает «Все».
  const chip = (key: Filter, label: string) => (
    <button key={key} type="button" className={filter === key ? 'on' : ''} aria-pressed={filter === key}
      onClick={() => setFilter(key)}>{label}</button>
  );
  const bar = (
    <div className="pln-bar">
      <div className="pln-chips" role="group" aria-label="Что показать в календаре">
        {FILTERS.map((f) => chip(f.key, f.label))}
        {(sum.lateCount > 0 || filter === 'late') && (
          <button type="button" className={'late-chip' + (filter === 'late' ? ' on' : '')} aria-pressed={filter === 'late'}
            onClick={() => setFilter(filter === 'late' ? 'all' : 'late')}>
            <i className="pln-dot" aria-hidden="true" />Срок прошёл <span className="cnt">{sum.lateCount}</span>
          </button>
        )}
        {chip('open', 'Только не сделанное')}
      </div>
    </div>
  );

  // ── Телефон ──────────────────────────────────────────────────────────
  if (narrow) {
    // Список под мини-календарём (макет А2): дни, где срок прошёл, и
    // несколько дней с операциями с сегодняшнего; «Остальные дни» — все.
    const withOps: string[] = [];
    for (let d = 1; d <= daysIn; d++) if ((byDay.get(isoOf(d)) ?? []).length) withOps.push(isoOf(d));
    let nextLeft = PHONE_NEXT_DAYS;
    const days = showAllDays ? withOps : withOps.filter((iso) => {
      if ((byDay.get(iso) ?? []).some((t) => statusOf(t) === 'late')) return true;
      if (iso >= today && nextLeft > 0) { nextLeft--; return true; }
      return false;
    });
    const dayTitle = (iso: string) => {
      const d = Number(iso.slice(8));
      const wd = WD_LOW[(new Date(year, monthNo - 1, d).getDay() + 6) % 7];
      const rest = `${MON_SHORT[monthNo - 1]}, ${wd}`;
      return iso === today
        ? <><span className="dn">{d}</span> {rest}<span className="sr-only">, сегодня</span></>
        : <>{d} {rest}</>;
    };
    return (
      <div className="pln pln-narrow">
        {summary}
        {bar}
        <div className="pln-mini">
          <div className="pln-mini-head">
            {WD.map((d, i) => <span key={d} className={i >= 5 ? 'wknd' : ''}>{d}</span>)}
          </div>
          <div className="pln-mini-body">
            {cells.map((iso, i) => {
              if (!iso) return <span key={i} className="pln-mini-cell off" />;
              const list = byDay.get(iso) ?? [];
              const incs = list.filter((t) => t.type === 'income');
              const exps = list.filter((t) => t.type === 'expense');
              const late = list.some((t) => statusOf(t) === 'late');
              // Точка бледнее, если всё этого вида уже сделано.
              const dot = (kind: string, xs: any[]) => xs.length > 0 && (
                <i className={kind + (xs.every((t) => t.done) ? ' dim' : '')} />
              );
              return (
                <button key={iso} type="button"
                  className={'pln-mini-cell' + (iso === today ? ' today' : '') + (iso < today ? ' past' : '')}
                  aria-current={iso === today ? 'date' : undefined}
                  onClick={() => setSheetIso(iso)}
                  aria-label={`${Number(iso.slice(8))} ${MON_GEN[monthNo - 1]}${list.length ? `, ${pluralRu(list.length, 'операция', 'операции', 'операций')}` : ''}${late ? ', срок прошёл' : ''}`}>
                  <span className="n">{Number(iso.slice(8))}</span>
                  <span className="dots" aria-hidden="true">{dot('inc', incs)}{dot('exp', exps)}{late && <i className="late" />}</span>
                </button>
              );
            })}
          </div>
        </div>

        {days.length > 0 && (
          <div className="pln-next">
            {days.map((iso) => {
              const list = byDay.get(iso) ?? [];
              const hidden = list.length - DAY_LIMIT;
              return (
                <section key={iso} className={'pln-next-day' + (iso === today ? ' today' : '')}>
                  <h2 className="d">{dayTitle(iso)}</h2>
                  {list.slice(0, DAY_LIMIT).map((t) => {
                    const s = statusOf(t);
                    return (
                      <button key={t.id} type="button" className={`pln-row ${kindOf(t)} ${s}`}
                        aria-label={rowLabel(t, s)} onClick={() => setDetail(t)}>
                        <RowInner t={t} s={s} />
                      </button>
                    );
                  })}
                  {hidden > 0 && (
                    <button type="button" className="pln-more" onClick={() => setSheetIso(iso)}
                      aria-label={moreLabel(iso, hidden)}>
                      ещё {hidden}
                    </button>
                  )}
                </section>
              );
            })}
            {days.length < withOps.length && (
              <button type="button" className="pln-all-days" onClick={() => setShowAllDays(true)}>
                Остальные дни {MON_GEN[monthNo - 1]}
              </button>
            )}
          </div>
        )}

        {overlays}
      </div>
    );
  }

  // ── Компьютер ────────────────────────────────────────────────────────
  return (
    <div className="pln">
      {summary}
      {bar}
      <div className="pln-cal">
        <div className="pln-wd">
          {WD.map((d, i) => <div key={d} className={i >= 5 ? 'wknd' : ''}>{d}</div>)}
        </div>
        <div className="pln-days">
          {cells.map((iso, i) => {
            if (!iso) return <div key={i} className="pln-cell off" />;
            const list = byDay.get(iso) ?? [];
            const hidden = list.length - DAY_LIMIT;
            const isToday = iso === today;
            return (
              <div key={iso}
                className={'pln-cell' + (isToday ? ' today' : iso < today ? ' past' : '') + (i % 7 >= 5 ? ' wknd' : '')
                  + (overIso === iso && dragId ? ' over' : '')}
                aria-current={isToday ? 'date' : undefined}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); if (overIso !== iso) setOverIso(iso); } }}
                onDrop={drop(iso)}>
                <div className="pln-dayhead">
                  <span className="n">{Number(iso.slice(8))}</span>
                </div>
                {list.slice(0, DAY_LIMIT).map((t: any) => rowNode(t))}
                {/* «ещё N» — то же окно дня, что на телефоне (11.12.2026). */}
                {hidden > 0 && (
                  <button type="button" className="pln-more" aria-label={moreLabel(iso, hidden)}
                    aria-haspopup="dialog" onClick={() => setSheetIso(iso)}>
                    ещё {hidden}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {onMoveItem && <p className="mini muted fin-table-note">Нажмите операцию, чтобы отметить оплату или изменить её. Перетащите на другой день, чтобы перенести срок.</p>}

      {overlays}
    </div>
  );
}

// ── Окно дня ──────────────────────────────────────────────────────────
// Владелец 11.12.2026: на телефоне нажатие на день — окно по центру (не
// шторка снизу): «Пт, 11 декабря», те же однострочные строки, что в клетке, в
// том же порядке. Закрывается крестиком, нажатием вне окна и Esc (FinModal).
function DayModal({ iso, monthNo, list, statusOf, canMove, onMove, onOpen, onClose }: {
  iso: string; monthNo: number; list: any[]; statusOf: (t: any) => Status;
  canMove: (t: any) => boolean; onMove: (t: any, iso: string) => void;
  onOpen: (t: any) => void; onClose: () => void;
}) {
  const d = Number(iso.slice(8));
  const ym = iso.slice(0, 7);
  const daysIn = new Date(Number(iso.slice(0, 4)), monthNo, 0).getDate();
  const wd = WD[(new Date(Number(iso.slice(0, 4)), monthNo - 1, d).getDay() + 6) % 7];
  return (
    <FinModal title={`${wd}, ${d} ${MON_GEN[monthNo - 1]}`} onClose={onClose} width={420} className="pln-day-modal">
      <div className="pln-sheet">
        {list.length === 0 && <p className="muted">В этот день операций нет</p>}
        {list.map((t: any) => {
          const s = statusOf(t);
          return (
            <div key={t.id} className="pln-sheet-row">
              <button type="button" className={`pln-row ${kindOf(t)} ${s}`} aria-label={rowLabel(t, s)} onClick={() => onOpen(t)}>
                <RowInner t={t} s={s} />
              </button>
              {canMove(t) && (
                <label className="move">
                  <span className="sr-only">Перенести на другой день</span>
                  {/* Только в пределах месяца, как перетаскивание на компьютере
                      (14.11.2026): план, перенесённый в другой месяц, другие
                      страницы показывали бы в старом. */}
                  <input type="date" value={iso} min={`${ym}-01`} max={`${ym}-${String(daysIn).padStart(2, '0')}`}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v && v.slice(0, 7) === ym) { onMove(t, v); onClose(); }
                    }} />
                </label>
              )}
            </div>
          );
        })}
      </div>
    </FinModal>
  );
}
