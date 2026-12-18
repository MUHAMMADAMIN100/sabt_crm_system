// Доход · направление (SMM / Development / Design). Порт fin-webrand/src/pages/IncomeGroup.tsx.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import './finance.css';
import { money, currentYm, shiftYm, todayISO, formatDate, monthLabel, ymOf, daysLabel, daysUntil, pluralRu, INCOME_GROUPS, apiErr, downloadCsv, useYmParam, withYm, parseAmount } from './finlib';
import FinIcon from './FinIcon';
import MonthNav from './MonthNav';
import { keepMonth, FinLoading, FinLoadError, FinModal, useModalKeys, finConfirm, invalidateFinance, invalidateFinanceAll } from './FinKit';
import { ProjectFormModal } from './FinForms';
import { financeApi } from '@/services/api.service';
import useNarrow from '@/hooks/useNarrow';
import SmmManagerCell, { useSmmManagers } from './SmmManagerCell';
import { splitSmmRows, overdueRows, dueTone, dayMonth, dayMon } from './smmIncome';
import { BackLink } from '@/lib/navMemory'
import { firstLastName } from '@/lib/name';
import { PrepayForm, PrepayToggle, canPrepay } from './SmmPrepay';
import { monthNom, prepayShort, untilLabel } from './smmPrepay';
import { cycleTariff, firstPeriodRange, firstPeriodShort, isFirstPeriodCycle } from './smmFirstPeriod';

function useAccounts(): any[] {
  const { data } = useQuery({ queryKey: ['finref', 'accounts'], queryFn: () => financeApi.accounts() });
  return ((data as any[]) || []).filter((a: any) => !a.archived);
}

/** Пустой список счетов в окне оплаты (18.12.2026): пока грузится — «Загружаем
 *  счета…», не загрузились или их нет — так и пишем, а не пустое поле. */
function NoAccountsOption() {
  const { isLoading, isError } = useQuery({ queryKey: ['finref', 'accounts'], queryFn: () => financeApi.accounts() });
  return <option value="">{isLoading ? 'Загружаем счета…' : isError ? 'Счета не загрузились' : 'Нет счетов — добавьте в «Настройках»'}</option>;
}

// QA 17.12.2026: «В архив» срабатывал одним нажатием — без вопроса и без
// отклика (строка просто исчезала). Теперь спрашиваем и подтверждаем тостом.
async function archiveProjectAsk(qc: QueryClient, p: any) {
  if (!(await finConfirm(`Убрать «${p.name}» в архив? Вернуть можно из «Архива проектов» внизу страницы.`, {
    title: 'В архив', confirmLabel: 'В архив',
  }))) return;
  try {
    await financeApi.updateProject(p.id, { archived: true });
    toast.success(`«${p.name}» в архиве`);
    invalidateFinanceAll(qc);
  } catch (e) { toast.error(apiErr(e)); }
}

// Общий хелпер (15.11.2026): свой обновлял только ['finance'] — окна-разбивки
// ('fin-breakdown') и выплаты ('fin-payouts') показывали старые суммы.
function useInvalidate() {
  const qc = useQueryClient();
  return () => invalidateFinance(qc);
}

export default function FinanceIncomeGroupPage() {
  const { direction } = useParams<{ direction: string }>();
  const g = INCOME_GROUPS.find((x) => x.key === direction);
  // Месяц приходит из адреса (?ym=…) — тот же, что был выбран в «Доходах».
  const [ym, setYm] = useYmParam();
  const [start, setStart] = useState<string | undefined>(undefined);
  const [showNew, setShowNew] = useState(false);
  const smm = direction === 'smm';
  const narrow = useNarrow(720);
  const smmManagers = useSmmManagers(smm);
  // Счета грузим вместе со страницей (проверка на телефоне 18.12.2026): окно
  // «Отметить оплату» открывалось с пустым счётом и красным «Выберите счёт»,
  // пока список счетов догружался.
  useAccounts();

  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ['finance', 'income-direction', direction, ym, start ?? ''],
    queryFn: () => financeApi.incomeDirectionDetail(direction!, ym, start),
    enabled: !!g,
    ...keepMonth,
  });

  // Архив для Development/Design — в детальном ответе его нет, берём из справочника проектов.
  const { data: allProjects } = useQuery({
    queryKey: ['finref', 'projects'],
    queryFn: () => financeApi.projects(),
    enabled: !!g && direction !== 'smm',
  });

  if (!g || !direction) return <div className="fin-root"><div className="empty">Направление не найдено</div></div>;

  const archivedOther = ((allProjects as any[]) || []).filter((p: any) => p.direction === direction && p.archived);
  // «Экспорт CSV» — в шапке, рядом с «+ Проект» (раньше под него была отдана
  // целая пустая полоса над таблицей).
  const exportBtn = smm && data?.kind === 'smm' ? (
    <button className="btn" aria-label="Экспорт CSV"
      onClick={() => exportSmmCsv(data.rows || [], ym, (id) => smmManagers?.clients.find((c) => c.financeProjectId === id)?.manager?.name ?? '')}>
      {narrow ? 'CSV' : 'Экспорт CSV'}
    </button>
  ) : null;
  const shiftStart = (months: string[], delta: number) => setStart(shiftYm(months[0], delta));

  return (
    <div className={'fin-root' + (isPlaceholderData ? ' fin-stale' : '')}>
      <BackLink fallback={withYm('/finance/income', ym)} fallbackLabel="Доход" className="back" icon={<FinIcon name="chevronLeft" size={15} />} />
      <div className={'page-head' + (smm ? ' fin-smm-head' : '')}>
        <div>
          <h1 className="flex" style={{ color: g.color }}><FinIcon name={g.icon} size={22} /> <span style={{ color: 'var(--text)' }}>{g.label}</span></h1>
          <p>{smm
            ? 'Помесячный учёт оплат'
            : direction === 'maintenance'
              ? 'Ежемесячные оплаты за обслуживание сайтов'
              : 'Проекты направления'}</p>
        </div>
        {smm && narrow ? (
          // Телефон: «+ Проект» в строке заголовка, месяц и CSV — строкой ниже.
          <>
            <button className="btn primary fin-smm-new" onClick={() => setShowNew(true)}><FinIcon name="plus" size={16} /> Проект</button>
            <div className="fin-smm-nav">
              <MonthNav ym={ym} onChange={setYm} />
              {exportBtn}
            </div>
          </>
        ) : (
          <div className="flex">
            {smm && <MonthNav ym={ym} onChange={setYm} />}
            {exportBtn}
            <button className="btn primary" onClick={() => setShowNew(true)}><FinIcon name="plus" size={16} /> Проект</button>
          </div>
        )}
      </div>

      {isLoading ? <FinLoading />
        : isError ? <FinLoadError onRetry={refetch} />
        : !data ? null
        : data.kind === 'smm' ? <SmmSection data={data} ym={ym} />
        : data.kind === 'matrix'
          ? (direction === 'maintenance'
              ? <MaintenanceSection data={data} direction={direction} archived={archivedOther} onShift={shiftStart} ym={ym} />
              : <DevSection data={data} direction={direction} archived={archivedOther} onShift={shiftStart} ym={ym} />)
        : <DesignSection data={data} direction={direction} archived={archivedOther} onShift={shiftStart} ym={ym} />}

      {showNew && <ProjectFormModal direction={direction} onClose={() => setShowNew(false)} />}
    </div>
  );
}

function Stat({ label, value, cls, sub }: { label: string; value: string; cls?: string; sub?: string }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className={'value ' + (cls || '')}>{value}</div>
      {sub && <div className="sub" style={{ textTransform: 'capitalize' }}>{sub}</div>}
    </div>
  );
}

/** «Ожидается» и «Получено» за ВЫБРАННЫЙ месяц (11.12.2026): подпись раньше
 *  всегда называла текущий месяц, а суммы были за месяц из адреса.
 *  «Получено» — деньги, пришедшие в месяце (как карточка на «Доходе»), в
 *  том числе без проекта в таблице; «ожидается» — по правилам «Планирования».
 *  В прошлом месяце «ожидается» — то, что так и не пришло; у обслуживания это
 *  сумма красных «просроч.» ячеек месяца (считает сервер, 11.12.2026). */
function MonthStats({ stats, ym }: { stats: any; ym: string }) {
  const month = monthLabel(ym, true);
  const other = Number(stats?.receivedOther) || 0;
  return (
    <>
      <Stat label={ym < currentYm() ? 'Не пришло за месяц' : 'Ожидается за месяц'} value={money(stats?.expected ?? 0)} sub={month} />
      <Stat label="Получено за месяц" value={money(stats?.received ?? 0)} cls="pos"
        sub={other > 0.005 ? `${month} · ${money(other)} — не из таблицы` : month} />
    </>
  );
}

function RowActions({ onEdit, onPause, onArchive, onOps }: { onEdit: () => void; onPause?: () => void; onArchive: () => void; onOps?: () => void }) {
  return (
    <td className="num nowrap">
      {onOps && <button className="btn ghost sm" aria-label="Операции по проекту" title="Операции по проекту (доходы и расходы)" onClick={onOps}><FinIcon name="transactions" size={15} /></button>}
      <button className="btn ghost sm" aria-label="Редактировать" title="Редактировать" onClick={onEdit}><FinIcon name="edit" size={15} /></button>
      {onPause && <button className="btn ghost sm" aria-label="На паузу" title="На паузу (клиент приостановил — деньги и напоминания замораживаются)" onClick={onPause}><FinIcon name="pause" size={15} /></button>}
      <button className="btn ghost sm" aria-label="В архив" title="В архив (больше не работаем)" onClick={onArchive}><FinIcon name="archive" size={15} /></button>
    </td>
  );
}

/** Все операции (доходы и расходы) по проекту — по клику у проекта в «Доходе».
 *  Расходы попадают сюда, если при добавлении указан этот проект. */
function ProjectOperationsModal({ project, onClose }: { project: any; onClose: () => void }) {
  useModalKeys(onClose);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['finance', 'project-ops', project.id],
    queryFn: () => financeApi.transactions({ projectId: project.id, status: 'all', pageSize: 1000 }),
  });
  const items: any[] = ((data as any)?.items || []).filter((t: any) => t.status !== 'cancelled');
  const incTotal = items.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
  const expTotal = items.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="modal-head"><h3>Операции · {project.name}</h3><button className="btn ghost sm" aria-label="Закрыть" onClick={onClose}><FinIcon name="close" size={16} /></button></div>
        <div className="modal-body">
          {/* QA 17.12.2026: при ошибке загрузки было «0 с.» и «Пока нет операций». */}
          {!isLoading && !isError && (
            <div className="proj-ops-summary">
              <div><span className="mini muted">Доход</span><b className="pos">{money(incTotal)}</b></div>
              <div><span className="mini muted">Расход</span><b className="neg">{money(expTotal)}</b></div>
              <div><span className="mini muted">Итог</span><b className={incTotal - expTotal >= 0 ? 'pos' : 'neg'}>{money(incTotal - expTotal)}</b></div>
            </div>
          )}
          {isLoading ? <FinLoading />
            : isError ? <FinLoadError onRetry={() => { void refetch(); }} text="Операции проекта не загрузились." />
            : items.length === 0 ? <div className="empty" style={{ padding: '20px 0' }}>Пока нет операций по проекту. Расходы появятся здесь, если при добавлении указать этот проект.</div>
            : (
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead><tr><th>Дата</th><th>Операция</th><th>Категория / счёт</th><th className="num">Сумма</th></tr></thead>
                <tbody>
                  {items.map((t) => (
                    <tr key={t.id}>
                      <td className="muted nowrap">{formatDate(t.date)}</td>
                      <td>{t.comment || t.categoryName || (t.type === 'income' ? 'Поступление' : 'Расход')}</td>
                      <td className="muted">{[t.categoryName, t.accountName].filter(Boolean).join(' · ') || '—'}</td>
                      <td className={'num nowrap ' + (t.type === 'income' ? 'pos' : 'neg')}>{t.type === 'expense' ? '−' : '+'}{money(t.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="modal-foot"><button className="btn ghost" onClick={onClose}>Закрыть</button></div>
      </div>
    </div>
  );
}

/** Свёрнутая группа «На паузе»: клиент приостановил — проект вне планов,
 *  прогнозов и напоминаний; раз в 2 недели приходит ревизия «уточнить».
 *  Возврат в работу сдвигает сроки замороженных платежей на время паузы. */
function PausedProjects({ direction }: { direction: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data: all = [] } = useQuery({ queryKey: ['finref', 'projects'], queryFn: () => financeApi.projects() });
  const projects = (all as any[]).filter((p) => p.direction === direction && !p.archived && p.status === 'paused');
  if (projects.length === 0) return null;

  async function resume(p: any) {
    try {
      await financeApi.updateProject(p.id, { status: 'active' });
      toast.success(`«${p.name}» возвращён в работу — сроки платежей сдвинуты на время паузы`);
      invalidateFinanceAll(qc);
    } catch (e) { toast.error(apiErr(e)); }
  }

  const pausedFor = (iso?: string | null) => {
    const d = iso ? daysUntil(iso) : null; // отрицательное — дней назад
    if (d === null || d >= 0) return null;
    const weeks = Math.floor(-d / 7);
    return weeks > 0 ? `${weeks} нед.` : `${-d} дн.`;
  };
  const tariffSum = projects.reduce((s, p) => s + (Number(p.tariff) || 0), 0);
  const panelId = `paused-projects-${direction}`;

  return (
    <section className="fin-secondary-table-section paused">
      <button type="button" className="btn ghost sm fin-secondary-table-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId}>
        <FinIcon name="pause" size={14} /> На паузе ({projects.length} · {money(tariffSum)}/мес)
      </button>
      {open && (
        <div id={panelId} className="table-wrap">
          <table>
            <thead><tr><th>Проект</th><th>На паузе с</th><th className="num">Тариф</th><th style={{ width: 200 }} /></tr></thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} style={{ opacity: 0.8 }}>
                  <td><b>{p.name}</b> <span className="badge wait" style={{ marginLeft: 8 }}>на паузе</span></td>
                  <td className="muted nowrap">
                    {p.pausedAt ? formatDate(p.pausedAt) : '—'}
                    {pausedFor(p.pausedAt) ? <span className="mini muted"> · {pausedFor(p.pausedAt)}</span> : null}
                  </td>
                  <td className="num muted">{money(p.tariff)}</td>
                  <td className="num nowrap">
                    <button className="btn ghost sm" title="Вернуть в работу (сроки платежей сдвинутся на время паузы)" onClick={() => resume(p)}>
                      <FinIcon name="play" size={14} /> Вернуть в работу
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function NoteCell({ project }: { project: any }) {
  const qc = useQueryClient();
  return (
    <input
      className="cell-input" placeholder="—" defaultValue={project.note ?? ''}
      onBlur={async (e) => {
        const v = e.target.value.trim();
        if (v === (project.note ?? '')) return;
        try { await financeApi.updateProject(project.id, { note: v }); invalidateFinanceAll(qc); } catch (err) { toast.error(apiErr(err)); }
      }}
    />
  );
}

// ---------- Управление ожидаемым планом: сумма, срок, (частичная) оплата ----------

function PlanManageModal({ title, plan, onClose, onDelete }: {
  title: string;
  plan: { id: string; amount: number; dueDate?: string | null; virtual?: boolean; projectId?: string; ym?: string };
  onClose: () => void;
  onDelete?: () => void;
}) {
  useModalKeys(onClose);
  const accounts = useAccounts();
  const inv = useInvalidate();
  const [planAmount, setPlanAmount] = useState(String(plan.amount));
  const [planDue, setPlanDue] = useState(plan.dueDate ?? '');
  const [payAmount, setPayAmount] = useState(String(plan.amount));
  // Пока сумму оплаты не трогали руками, она следует за суммой плана.
  const [payTouched, setPayTouched] = useState(false);
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<string>(() => accounts[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id); }, [accounts, accountId]);

  const planAmt = parseAmount(planAmount);
  const payAmt = parseAmount(payAmount);
  const planChanged = planAmt !== plan.amount || (planDue || null) !== (plan.dueDate ?? null);
  // Оплата будущей датой не попадает в доход и балансы до этой даты — сервер
  // её отклоняет, здесь не даём отправить (15.11.2026).
  const today = todayISO();
  const futureDate = !!date && date > today;
  const payValid = payAmt > 0 && planAmt > 0 && payAmt <= planAmt + 0.005 && !!accountId && !busy && !futureDate;

  async function persistPlan(): Promise<string> {
    if (!(planAmt > 0)) throw new Error('Укажите сумму плана');
    if (plan.virtual) {
      const created = await financeApi.createPlanned({
        projectId: plan.projectId, ym: plan.ym, amount: planAmt,
        dueDate: planDue || null,
      });
      return created.id;
    }
    if (!planChanged) return plan.id;
    // Шлём только изменённые поля: у матрицы срок мог не прийти с бэка,
    // и безусловный dueDate стирал бы сохранённое значение.
    const patch: any = {};
    if (planAmt !== plan.amount) patch.amount = planAmt;
    if ((planDue || null) !== (plan.dueDate ?? null)) patch.dueDate = planDue || null;
    await financeApi.updatePlanned(plan.id, patch);
    return plan.id;
  }
  async function savePlan() {
    if (!(planAmt > 0) || busy) return;
    setBusy(true);
    try { await persistPlan(); inv(); onClose(); }
    catch (e) { toast.error(apiErr(e)); inv(); }
    finally { setBusy(false); }
  }
  async function receive() {
    if (!payValid) return;
    setBusy(true);
    try {
      const partial = payAmt < planAmt - 0.005;
      if (plan.virtual && !partial) {
        // Полная регулярная оплата создаётся одной серверной командой с
        // защитой от повторного клика; GET до этого БД не изменял.
        await financeApi.payNow({
          projectId: plan.projectId, ym: plan.ym, amount: payAmt, accountId, date,
        });
      } else {
        const planId = await persistPlan();
        await financeApi.receivePlanned(planId, { accountId, date, ...(partial ? { amount: payAmt } : {}) });
      }
      inv();
      onClose();
    } catch (e) {
      // План мог уже сохраниться первым запросом — сбрасываем кэш, чтобы
      // таблица не показывала устаревшие сумму/срок.
      toast.error(apiErr(e));
      inv();
    } finally { setBusy(false); }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 470 }}>
        <div className="modal-head"><h3>{title}</h3><button className="btn ghost sm" aria-label="Закрыть" onClick={onClose}><FinIcon name="close" size={16} /></button></div>
        <div className="modal-body">
          <div className="section-title" style={{ margin: 0 }}>План</div>
          <div className="form-grid">
            <div className="field"><label>Сумма плана</label><input autoFocus inputMode="decimal" value={planAmount} onChange={(e) => { setPlanAmount(e.target.value); if (!payTouched) setPayAmount(e.target.value); }} /></div>
            <div className="field"><label>Срок оплаты</label><input type="date" value={planDue} onChange={(e) => setPlanDue(e.target.value)} /></div>
          </div>
          <div className="section-title" style={{ margin: '4px 0 0' }}>Оплата</div>
          <div className="form-grid">
            <div className="field"><label>Получено, сомони</label><input inputMode="decimal" value={payAmount} onChange={(e) => { setPayTouched(true); setPayAmount(e.target.value); }} /></div>
            <div className="field"><label>Дата оплаты</label><input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </div>
          <div className="field"><label>На счёт</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length ? accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <NoAccountsOption />}</select>
          </div>
          {futureDate && <p className="mini neg" style={{ margin: 0 }}>Дата оплаты не может быть позже сегодняшней.</p>}
          {payAmt > 0 && planAmt > 0 && payAmt < planAmt - 0.005
            ? <p className="mini muted" style={{ margin: 0 }}>Частичная оплата: {money(payAmt)} будет получено, остаток {money(Math.max(0, planAmt - payAmt))} останется запланированным с тем же сроком.</p>
            : payAmt > planAmt + 0.005
              ? <p className="mini neg" style={{ margin: 0 }}>Сумма оплаты больше плана — сначала увеличьте сумму плана.</p>
              : <p className="mini muted" style={{ margin: 0 }}>«Получено» создаёт доход на счёт. Сумму и срок плана можно менять.</p>}
        </div>
        <div className="modal-foot">
          {onDelete && <button className="btn danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={onDelete}>Удалить план</button>}
          <button className="btn ghost" onClick={onClose}>Отмена</button>
          <button className="btn" disabled={!planChanged || !(planAmt > 0) || busy} onClick={savePlan}>Сохранить план</button>
          <button className="btn primary" disabled={!payValid} onClick={receive}>Получено</button>
        </div>
      </div>
    </div>
  );
}

// ---------- Архив проектов ----------

function ArchivedProjects({ projects }: { projects: any[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  if (!projects || projects.length === 0) return null;
  const panelId = 'archived-projects-table';

  async function restore(p: any) {
    try { await financeApi.updateProject(p.id, { archived: false }); invalidateFinanceAll(qc); } catch (e) { toast.error(apiErr(e)); }
  }
  return (
    <section className="fin-secondary-table-section archived">
      <button type="button" className="btn ghost sm fin-secondary-table-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId}>
        <FinIcon name={open ? 'chevronLeft' : 'chevronRight'} size={14} /> Архив проектов ({projects.length})
      </button>
      {open && (
        <div id={panelId} className="table-wrap">
          <table>
            <thead><tr><th>Проект</th><th>Дата контракта</th><th className="num">Тариф</th><th style={{ width: 172 }} /></tr></thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} style={{ opacity: 0.75 }}>
                  <td><b>{p.name}</b></td>
                  <td className="muted nowrap">{p.contractDate ? formatDate(p.contractDate) : '—'}</td>
                  <td className="num muted">{money(p.tariff)}</td>
                  <td className="num nowrap">
                    <button className="btn ghost sm" title="Вернуть из архива" onClick={() => restore(p)}><FinIcon name="undo" size={15} /> Вернуть</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ProjectStateSections({ direction, archived }: { direction: string; archived: any[] }) {
  return (
    <div className="fin-secondary-table-stack">
      <PausedProjects direction={direction} />
      <ArchivedProjects projects={archived} />
    </div>
  );
}

// ---------- SMM ----------

/** CSV для бухгалтерии/архива. Кнопка стоит в шапке страницы, поэтому функция
 *  живёт отдельно от раздела. Прежние колонки сохранены — файл могли
 *  разбирать по ним; срок, остаток и менеджер добавлены в конец. */
function exportSmmCsv(rows: any[], ym: string, managerOf: (financeProjectId: string) => string) {
  const header = ['Проект', 'Дата цикла', 'Тариф', 'Часть 1', 'Часть 2', 'Оплачено за цикл', 'Оплачено всего', 'Срок оплаты', 'Осталось получить', 'Менеджер'];
  const body = rows.map((r) => [
    r.project.name, r.cycleDate, r.project.tariff, r.part1?.amount, r.part2?.amount, r.monthPaid, r.paidLife,
    r.fullyPaid ? '' : (r.due?.date ?? ''), r.remaining ?? '', managerOf(r.project.id),
  ]);
  downloadCsv(`smm-${ym}.csv`, [header, ...body]);
}

/** «+2 000 с. сверх тарифа» (16.12.2026): клиент заплатил за цикл больше
 *  тарифа (Akispharma: тариф 3 500, за декабрь пришло 5 500) — без пометки
 *  итог таблицы не сходился с «Всего за месяц». Проверить: переплата или
 *  тариф изменился без записи. */
function OverTariff({ row }: { row: any }) {
  if (row.prepaid) return null;
  // Первый неполный месяц (18.12.2026): сравниваем с суммой за него, а не с
  // полным тарифом — иначе 4 150 из 8 300 выглядели бы недоплатой.
  const due = row.project ? cycleTariff(row.project, row.cycleYm || '') : 0;
  const over = (Number(row.monthPaid) || 0) - due;
  if (!(Number(row.project?.tariff) > 0) || !(due > 0) || over <= 0.005) return null;
  return (
    <span className="mini nowrap" style={{ color: 'var(--amber)' }} title="За цикл пришло больше тарифа: проверьте тариф или переплату">
      +{money(over)} сверх тарифа
    </span>
  );
}

/** Первый неполный месяц под тарифом строки (18.12.2026): «14–31 дек. —
 *  4 150 с.» — тариф 8 300, а ждём 4 150. */
function FirstPeriodNote({ row }: { row: any }) {
  const p = row?.project;
  if (!p || !isFirstPeriodCycle(p, row.cycleYm)) return null;
  const range = firstPeriodRange(p);
  if (!range) return null;
  return <span className="mini fin-first-note">{firstPeriodShort(range)} — {money(cycleTariff(p, row.cycleYm))}</span>;
}

/** Пометка «оплачено вперёд» у строки SMM (17.12.2026): в первом месяце —
 *  до какого месяца и скидка, в следующих — «заранее» и до какого месяца. */
function PrepayTag({ row }: { row: any }) {
  const g = row.prepaid;
  if (!g) return null;
  const last = g.cycleYm === g.toYm;
  const text = g.isFirst
    ? `вперёд ${untilLabel(g.toYm)}${Number(g.discount) > 0.005 ? ` · скидка ${money(Number(g.discount))}` : ''}`
    : last ? 'последний оплаченный вперёд' : `оплачен заранее · ${untilLabel(g.toYm)}`;
  return (
    <span className="fin-prepay-tag" title={`Оплата вперёд ${prepayShort(g.fromYm, g.toYm)}: ${money(Number(g.total))}${Number(g.discount) > 0.005 ? `, скидка ${money(Number(g.discount))}` : ''}`}>
      {text}
    </span>
  );
}

/** Таблица «менеджер · срок · оплата» (макет владельца 13.10.2026). Вместо
 *  колонок «Часть 1 / Часть 2 / Полная оплата / Комментарий» — одна «Оплата»
 *  и один «Срок»; строки идут по срочности двумя группами. */
function SmmSection({ data, ym }: { data: any; ym: string }) {
  // Шесть колонок в 390 px не помещаются — на телефоне карточка на проект.
  const narrow = useNarrow(720);
  const qc = useQueryClient();
  const inv = useInvalidate();
  const managers = useSmmManagers();
  const [planFor, setPlanFor] = useState<{ row: any; partNo: 1 | 2 } | null>(null);
  const [receive, setReceive] = useState<any>(null); // part {plannedId, amount, ...}
  const [restFor, setRestFor] = useState<any>(null); // row с nextDue (остаток/след. платёж)
  const [editProject, setEditProject] = useState<any>(null);
  const [opsFor, setOpsFor] = useState<any>(null); // операции по проекту

  const rows: any[] = data.rows || [];
  const { totals, stats } = data;
  const { unpaid, paid } = splitSmmRows(rows);
  const late = overdueRows(rows);
  // Сводка приходит с сервера; пока он не обновился после выкладки —
  // показываем прежние цифры, чтобы страница не падала.
  const summary = data.summary || {
    expected: stats?.expected ?? 0, overdue: 0, receivedCash: stats?.receivedCash ?? 0,
    receivedInactive: 0, receivedTable: 0, total: stats?.total ?? 0,
  };
  const receivedSum = rows.reduce((s, r) => s + (Number(r.monthPaid) || 0), 0);
  const remainingSum = rows.reduce((s, r) => s + (Number(r.remaining) || 0), 0);
  // Итог строки «Итого» = получено + осталось (16.12.2026): раньше стояла
  // сумма тарифов (32 000), а рядом «получено 28 500 · осталось 5 500» — в
  // сумме 34 000, как «Всего за месяц» сверху. Тарифы — мелко, если другие.
  const footTotal = receivedSum + remainingSum;
  const tariffDiffers = totals?.tariff != null && Math.abs((Number(totals.tariff) || 0) - footTotal) > 0.005;
  // Плашка просрочки: «менеджер Рохила Шоева» — без отчества (18.12.2026).
  const managerName = (id: string) => firstLastName(managers?.clients.find((c) => c.financeProjectId === id)?.manager?.name) || null;

  async function archiveProject(p: any) {
    await archiveProjectAsk(qc, p);
  }
  async function pauseProject(p: any) {
    try {
      await financeApi.updateProject(p.id, { status: 'paused' });
      toast.success(`«${p.name}» на паузе — вне планов и напоминаний; ревизия раз в 2 недели`);
      invalidateFinanceAll(qc);
    } catch (e) { toast.error(apiErr(e)); }
  }
  // «↩» на полученной части: операция отменяется, платёж снова ожидается.
  // 14.11.2026: сам план больше не удаляем — после частичной оплаты клиент
  // «должен» был меньше, чем на деле (удалялась отменённая часть), а план,
  // который сервер уже убрал при откате, давал ошибку «не найдена».
  async function undoPart(part: any) {
    try { await financeApi.unreceivePlanned(part.plannedId); }
    catch (e) { toast.error(apiErr(e)); }
    finally { inv(); }
  }
  // QA 17.12.2026: пока идёт отмена (и пока открыт вопрос), второе нажатие на
  // ту же оплату ничего не шлёт — раньше уходил второй запрос. Ref — чтобы
  // двойной клик не проскочил до перерисовки; state — чтобы погасить кнопку.
  const undoBusy = useRef(new Set<string>());
  const [undoKeys, setUndoKeys] = useState<string[]>([]);
  const isUndoing = (parts: any[]) => parts.some((p) => undoKeys.includes(String(p.plannedId)));
  async function guardUndo(parts: any[], run: () => Promise<void>) {
    const keys = parts.map((p) => String(p.plannedId));
    if (!keys.length || keys.some((k) => undoBusy.current.has(k))) return;
    keys.forEach((k) => undoBusy.current.add(k));
    setUndoKeys([...undoBusy.current]);
    try { await run(); } finally {
      keys.forEach((k) => undoBusy.current.delete(k));
      setUndoKeys([...undoBusy.current]);
    }
  }
  // На компьютере — тоже с вопросом: это настоящие деньги на счёте.
  // Оплата вперёд отменяется только целиком (17.12.2026): у всех её месяцев
  // одна операция — так и спрашиваем.
  const prepayAsk = (r: any) => finConfirm(
    `Отменить оплату вперёд за ${prepayShort(r.prepaid.fromYm, r.prepaid.toYm)} целиком — ${money(Number(r.prepaid.total) || 0)}, «${r.project.name}»? Операция на счёте тоже отменится.`,
    { danger: true, confirmLabel: 'Отменить всю оплату' },
  );
  async function undoPartAsk(r: any, part: any) {
    await guardUndo([part], async () => {
      if (r.prepaid) {
        if (!(await prepayAsk(r))) return;
        await undoPart(part);
        return;
      }
      if (!(await finConfirm(`Отменить оплату ${money(Number(part.amount) || 0)} — «${r.project.name}»?`, { danger: true, confirmLabel: 'Отменить оплату' }))) return;
      await undoPart(part);
    });
  }
  // На телефоне отмена — по нажатию на «✓ дата», поэтому сначала спрашиваем.
  async function undoAsk(r: any) {
    const parts = receivedParts(r);
    if (!parts.length) return;
    await guardUndo(parts, async () => {
      if (r.prepaid) {
        if (!(await prepayAsk(r))) return;
        await undoPart(parts[0]);
        return;
      }
      if (!(await finConfirm(`Отменить оплату «${r.project.name}»?`, { danger: true, confirmLabel: 'Отменить оплату' }))) return;
      for (const p of parts) await undoPart(p);
    });
  }
  /** «Отметить оплату»: есть ожидаемый план — подтверждаем его; плана нет —
   *  записываем оплату частью, как раньше делал «+». */
  function markPaid(r: any) {
    const plan = [r.part1, r.part2].find((p: any) => p && p.status === 'expected')
      ?? (r.nextDue && r.nextDue.ym <= ym ? { plannedId: r.nextDue.plannedId, amount: r.nextDue.amount } : null);
    if (plan) setReceive({ ...plan, row: r });
    else setPlanFor({ row: r, partNo: r.part1 ? 2 : 1 });
  }

  // Срок одной строкой: «23 сентября» и «просрочено 20 дн.» — нажатие правит
  // сумму и срок ближайшего плана (раньше это делал блок «Полная оплата»).
  const dueCell = (r: any) => {
    const tone = dueTone(r.due);
    return (
      <button type="button" className={'fin-smm-due ' + (tone || '')} disabled={!r.nextDue}
        title={r.nextDue ? 'Изменить сумму или срок' : undefined} onClick={() => r.nextDue && setRestFor(r)}>
        {r.due
          ? <><span className="d">{dayMonth(r.due.date)}</span><span className="s">{daysLabel(r.due.date)}</span></>
          : <span className="s">срок не задан</span>}
      </button>
    );
  };
  const nextCell = (r: any) => (
    <button type="button" className="fin-smm-due next" disabled={!r.nextDue}
      title={r.nextDue ? 'Изменить сумму или срок следующей оплаты' : undefined} onClick={() => r.nextDue && setRestFor(r)}>
      <span className="s">{r.due ? `след. ${dayMonth(r.due.date)}` : '—'}</span>
    </button>
  );

  return (
    <>
      <div className="cards grid-3 fin-smm-stats">
        <div className="card stat">
          <div className="label">Ожидается</div>
          <div className="value">{money(summary.expected)}</div>
          {summary.overdue > 0 && <div className="sub late">{narrow ? '' : 'из них '}просрочено {money(summary.overdue)}</div>}
        </div>
        <div className="card stat">
          <div className="label">Получено на счёт</div>
          <div className="value pos">{money(summary.receivedCash)}</div>
          {summary.receivedInactive > 0 && (
            <div className="sub">
              в таблице {money(summary.receivedCash - summary.receivedInactive)}
              {!narrow && <> · ещё {money(summary.receivedInactive)} от проекта на паузе или в архиве</>}
            </div>
          )}
          {stats?.spentOffAccount > 0 && <div className="sub">освоено вне счёта: {money(stats.spentOffAccount)}</div>}
        </div>
        <div className="card stat total">
          <div className="label">Всего за месяц</div>
          <div className="value">{money(summary.total)}</div>
          <div className="sub">ожидается + получено</div>
        </div>
      </div>

      {late.length > 0 && (
        <div className="fin-smm-alert">
          <FinIcon name="info" size={16} />
          <b>Просрочена оплата: {late.slice(0, 2).map((r) => r.project.name).join(', ')}{late.length > 2 ? ` и ещё ${late.length - 2}` : ''}</b>
          <span>
            {late.length === 1 && <>{narrow ? '· ' : ''}{pluralRu(-(daysUntil(late[0].due.date) ?? 0), 'день', 'дня', 'дней')}</>}
            {!narrow && (
              <>
                {late.length === 1 ? ' · ' : ''}{money(late.reduce((s, r) => s + (Number(r.overdue) || 0), 0))}
                {late.length === 1 && managerName(late[0].project.id) ? ` · менеджер ${managerName(late[0].project.id)}` : ''}
              </>
            )}
          </span>
        </div>
      )}

      {narrow && (
        <div className="fin-smm-cards">
          {unpaid.length > 0 && <div className="fin-smm-group-label wait">Ждём оплату · {unpaid.length}</div>}
          {unpaid.map((r) => {
            const tone = dueTone(r.due);
            const got = receivedParts(r);
            return (
              <div key={r.project.id} className={'fin-smm-card' + (tone === 'late' ? ' late' : '')}>
                <button type="button" className="head" onClick={() => setEditProject(r.project)}>
                  <b>{r.project.name}</b>
                  <span className="num">{money(r.project.tariff)}</span>
                </button>
                {r.project.note && <span className="fin-smm-note">{r.project.note}</span>}
                <FirstPeriodNote row={r} />
                <div className="line">
                  <SmmManagerCell financeProjectId={r.project.id} clientName={r.project.name} data={managers} narrow bordered />
                  <button type="button" className={'fin-smm-due right ' + (tone || '')} disabled={!r.nextDue} onClick={() => r.nextDue && setRestFor(r)}>
                    {r.due
                      ? <><span className="d">{dayMonth(r.due.date)}</span><span className="s">{daysLabel(r.due.date)}</span></>
                      : <span className="s">срок не задан</span>}
                  </button>
                </div>
                {got.length > 0 && (
                  <span className="mini muted">
                    получено {money(got.reduce((s: number, p: any) => s + p.amount, 0))}
                    {r.remaining > 0 ? ` · остаток ${money(r.remaining)}` : ''}
                  </span>
                )}
                <button type="button" className="btn primary pay" onClick={() => markPaid(r)}>Отметить оплату</button>
              </div>
            );
          })}

          {paid.length > 0 && <div className="fin-smm-group-label ok">Оплачено · {paid.length}</div>}
          {paid.map((r) => (
            <div key={r.project.id} className="fin-smm-card paid">
              <button type="button" className="head" onClick={() => setEditProject(r.project)}>
                <b>{r.project.name}</b>
                <span className="num">{money(r.project.tariff)}</span>
              </button>
              <div className="line">
                <SmmManagerCell financeProjectId={r.project.id} clientName={r.project.name} data={managers} narrow bordered />
                <button type="button" className="fin-smm-chip ok push" title="Отменить оплату" disabled={isUndoing(receivedParts(r))} onClick={() => undoAsk(r)}>
                  <FinIcon name="check" size={12} /> {r.paidAt ? dayMon(r.paidAt) : money(r.monthPaid ?? r.project.tariff)}
                </button>
                {r.due && <span className="mini muted nowrap">след. {dayMon(r.due.date)}</span>}
              </div>
              <OverTariff row={r} />
              <PrepayTag row={r} />
            </div>
          ))}

          {rows.length > 0 && (
            <div className="fin-smm-card totals">
              <div className="head static">
                <b>Итого · {pluralRu(rows.length, 'проект', 'проекта', 'проектов')}</b>
                <span className="num">{money(footTotal)}</span>
              </div>
              <div className="fin-smm-total">
                <span className="got">получено {money(receivedSum)}</span>
                <span className="left">осталось {money(remainingSum)}</span>
                {tariffDiffers && <span className="muted">тарифы {money(totals?.tariff ?? 0)}</span>}
              </div>
            </div>
          )}
        </div>
      )}

      {!narrow && (
      <div className="table-wrap fin-smm-table">
        <table>
          <thead>
            <tr>
              <th style={{ minWidth: 200 }}>Проект</th>
              <th style={{ minWidth: 170 }}>Менеджер</th>
              <th className="num" style={{ width: 110 }}>Тариф</th>
              <th style={{ minWidth: 170 }}>Срок</th>
              <th style={{ minWidth: 290 }}>Оплата</th>
              {/* Четыре кнопки: операции, правка, пауза, архив — раньше колонка
                  была под три, и «в архив» обрезалась. */}
              <th style={{ width: 168 }} />
            </tr>
          </thead>
          <tbody>
            {unpaid.length > 0 && <tr className="fin-smm-group wait"><td colSpan={6}>Ждём оплату · {unpaid.length}</td></tr>}
            {unpaid.map((r) => {
              const got = receivedParts(r);
              return (
                <tr key={r.project.id}>
                  <td>
                    <b>{r.project.name}</b>
                    {r.project.note && <div className="fin-smm-note">{r.project.note}</div>}
                  </td>
                  <td><SmmManagerCell financeProjectId={r.project.id} clientName={r.project.name} data={managers} /></td>
                  <td className="num">{money(r.project.tariff)}<FirstPeriodNote row={r} /></td>
                  <td>{dueCell(r)}</td>
                  <td>
                    <div className="fin-smm-pay">
                      {got.map((p: any) => (
                        <span key={p.plannedId} className="flex">
                          <span className="fin-smm-chip ok"><FinIcon name="check" size={13} /> {money(p.amount)}</span>
                          <button className="btn ghost sm" aria-label="Отменить оплату" title="Отменить оплату" disabled={isUndoing([p])} onClick={() => undoPartAsk(r, p)}><FinIcon name="undo" size={15} /></button>
                        </span>
                      ))}
                      {r.remaining > 0 && <span className="fin-smm-chip wait">{got.length > 0 ? 'остаток ' : ''}{money(r.remaining)}</span>}
                      <button className="btn primary sm" onClick={() => markPaid(r)}>Отметить оплату</button>
                    </div>
                  </td>
                  <RowActions onEdit={() => setEditProject(r.project)} onPause={() => pauseProject(r.project)} onArchive={() => archiveProject(r.project)} onOps={() => setOpsFor(r.project)} />
                </tr>
              );
            })}

            {paid.length > 0 && <tr className="fin-smm-group ok"><td colSpan={6}>Оплачено · {paid.length}</td></tr>}
            {paid.map((r) => {
              const got = receivedParts(r);
              return (
                <tr key={r.project.id}>
                  <td>
                    <b>{r.project.name}</b>
                    {r.project.note && <div className="fin-smm-note">{r.project.note}</div>}
                  </td>
                  <td><SmmManagerCell financeProjectId={r.project.id} clientName={r.project.name} data={managers} /></td>
                  <td className="num">{money(r.project.tariff)}<FirstPeriodNote row={r} /></td>
                  <td>{nextCell(r)}</td>
                  <td>
                    <div className="fin-smm-pay">
                      {got.length === 1 ? (
                        <>
                          <span className="fin-smm-chip ok"><FinIcon name="check" size={13} /> {money(got[0].amount)}</span>
                          {r.paidAt && <span className="mini muted nowrap">{r.prepaid && !r.prepaid.isFirst ? `заранее, ${dayMon(r.paidAt)}` : dayMonth(r.paidAt)}</span>}
                          <button className="btn ghost sm" aria-label={r.prepaid ? 'Отменить оплату вперёд' : 'Отменить оплату'} title={r.prepaid ? 'Отменить оплату вперёд целиком' : 'Отменить оплату'} disabled={isUndoing([got[0]])} onClick={() => undoPartAsk(r, got[0])}><FinIcon name="undo" size={15} /></button>
                          <OverTariff row={r} />
                          <PrepayTag row={r} />
                        </>
                      ) : (
                        <>
                          {got.map((p: any) => (
                            <span key={p.plannedId} className="flex">
                              <span className="fin-smm-chip ok"><FinIcon name="check" size={13} /> {money(p.amount)}</span>
                              <button className="btn ghost sm" aria-label="Отменить оплату" title="Отменить оплату" disabled={isUndoing([p])} onClick={() => undoPartAsk(r, p)}><FinIcon name="undo" size={15} /></button>
                            </span>
                          ))}
                          {r.paidAt && <span className="mini muted nowrap">{dayMonth(r.paidAt)}</span>}
                          <OverTariff row={r} />
                        </>
                      )}
                    </div>
                  </td>
                  <RowActions onEdit={() => setEditProject(r.project)} onPause={() => pauseProject(r.project)} onArchive={() => archiveProject(r.project)} onOps={() => setOpsFor(r.project)} />
                </tr>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td><b>Итого · {pluralRu(rows.length, 'проект', 'проекта', 'проектов')}</b></td>
                <td />
                <td className="num">
                  <b>{money(footTotal)}</b>
                  {tariffDiffers && <div className="mini muted nowrap">тарифы {money(totals?.tariff ?? 0)}</div>}
                </td>
                <td />
                <td>
                  <div className="fin-smm-total">
                    <span className="got">получено {money(receivedSum)}</span>
                    <span className="left">осталось {money(remainingSum)}</span>
                  </div>
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      )}

      <p className="mini muted fin-table-note">
        Частичная оплата: остаток встаёт сам со сроком +15 дней. После полной оплаты следующий срок создаётся автоматически.
      </p>

      <ProjectStateSections direction="smm" archived={data.archived || []} />

      {planFor && <PayPartModal row={planFor.row} partNo={planFor.partNo} ym={ym} onClose={() => setPlanFor(null)} />}
      {receive && <ReceiveModal part={receive} onClose={() => setReceive(null)} />}
      {restFor?.nextDue && (
        <PlanManageModal
          title={`${restFor.fullyPaid ? 'Следующая оплата' : 'Остаток'} · ${restFor.project.name}`}
          plan={{ id: restFor.nextDue.plannedId, amount: restFor.nextDue.amount, dueDate: restFor.nextDue.dueDate }}
          onClose={() => setRestFor(null)}
          onDelete={async () => {
            if (!(await finConfirm('Удалить план остатка?', { danger: true, confirmLabel: 'Удалить' }))) return;
            try { await financeApi.removePlanned(restFor.nextDue.plannedId); inv(); setRestFor(null); } catch (e) { toast.error(apiErr(e)); }
          }}
        />
      )}
      {editProject && <ProjectFormModal direction="smm" project={editProject} onClose={() => setEditProject(null)}
        paidLife={rows.find((r) => r.project.id === editProject.id)?.paidLife} />}
      {opsFor && <ProjectOperationsModal project={opsFor} onClose={() => setOpsFor(null)} />}
    </>
  );
}

/** Полученные части отображаемого цикла. Сервер отдаёт их списком; у
 *  прежнего ответа (до выкладки) берём из ячеек частей. */
function receivedParts(r: any): Array<{ plannedId: string; amount: number; txId?: string | null }> {
  if (Array.isArray(r.receivedParts)) return r.receivedParts;
  return [r.part1, r.part2].filter((p: any) => p && p.status === 'received');
}

function PayPartModal({ row, partNo, ym, onClose }: { row: any; partNo: 1 | 2; ym: string; onClose: () => void }) {
  useModalKeys(onClose);
  const accounts = useAccounts();
  const inv = useInvalidate();
  const project = row.project;
  // Оплата вперёд на несколько месяцев (17.12.2026) — с месяца этого цикла.
  const cycleYm: string = row.cycleYm || ym;
  const prepayable = partNo === 1 && canPrepay(row);
  const [prepay, setPrepay] = useState(false);
  // Сколько ждём за цикл (18.12.2026): в первом неполном месяце — его сумма.
  const cycleDue = cycleTariff(project, cycleYm);
  const firstPeriod = isFirstPeriodCycle(project, cycleYm);
  const [amount, setAmount] = useState(String(partNo === 1 ? cycleDue : 0));
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<string>(() => accounts[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id); }, [accounts, accountId]);
  const amt = parseAmount(amount);

  const scheduledMonth = (row.part1?.amount ?? 0) + (row.part2?.amount ?? 0);
  const remaining = cycleDue - scheduledMonth;
  // QA 17.12.2026: без допуска копейки плавающей точки давали «больше
  // остатка» на ровно оставшейся сумме.
  const overLimit = cycleDue > 0 && amt > remaining + 0.005;
  // Будущей датой оплату не записываем — сервер отклонит (15.11.2026).
  const today = todayISO();
  const futureDate = !!date && date > today;

  async function save() {
    if (!(amt > 0) || !accountId || overLimit || futureDate || busy) return;
    setBusy(true);
    try {
      await financeApi.payNow({ projectId: project.id, ym, partNo, amount: amt, accountId, date });
      inv();
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="modal-head"><h3>{prepay ? `Оплата вперёд · ${project.name}` : `Оплата · ${project.name} · часть ${partNo}`}</h3><button className="btn ghost sm" aria-label="Закрыть" onClick={onClose}><FinIcon name="close" size={16} /></button></div>
        {prepayable && <div className="fin-prepay-switch"><PrepayToggle monthName={monthNom(cycleYm)} on={prepay} onChange={setPrepay} /></div>}
        {prepay ? <PrepayForm project={project} startYm={cycleYm} accounts={accounts} onClose={onClose} onSaved={inv} /> : <>
        <div className="modal-body">
          <div className="form-grid">
            <div className="field"><label>Сумма, сомони</label><input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="field"><label>Дата оплаты</label><input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </div>
          <div className="field"><label>На счёт</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length ? accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <NoAccountsOption />}</select>
          </div>
          {futureDate && <p className="mini neg">Дата оплаты не может быть позже сегодняшней.</p>}
          {overLimit
            ? <p className="mini neg">Больше остатка за месяц. Доступно ещё {money(Math.max(0, remaining))} из {firstPeriod ? 'суммы за первый месяц' : 'тарифа'} {money(cycleDue)}</p>
            : <p className="mini muted">Оплата этой части в указанную дату — создаётся доход. Остаток за месяц: {money(Math.max(0, remaining))}</p>}
        </div>
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={busy || !(amt > 0) || !accountId || overLimit || futureDate} onClick={save}>Записать оплату</button>
        </div>
        </>}
      </div>
    </div>
  );
}

function ReceiveModal({ part, onClose }: { part: any; onClose: () => void }) {
  useModalKeys(onClose);
  const accounts = useAccounts();
  const inv = useInvalidate();
  // Оплата вперёд на несколько месяцев (17.12.2026): только SMM-строка, где
  // за цикл ещё ничего не получено.
  const row = part.row;
  const cycleYm: string | null = row?.cycleYm ?? null;
  const prepayable = !!row && !!cycleYm && canPrepay(row);
  const [prepay, setPrepay] = useState(false);
  const [accountId, setAccountId] = useState<string>(() => accounts[0]?.id ?? '');
  const [date, setDate] = useState(todayISO());
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id); }, [accounts, accountId]);
  // Будущей датой оплату не записываем — сервер отклонит (15.11.2026).
  const today = todayISO();
  const futureDate = !!date && date > today;

  // QA 17.12.2026: без счёта «Подтвердить» молча ничего не делал, без даты —
  // уходил пустой запрос. Кнопка гаснет, под полями — что не так.
  const missing = !accountId ? (accounts.length ? 'Выберите счёт' : null) : !date ? 'Укажите дату' : null;

  async function confirmPay() {
    if (!accountId || !date || futureDate || busy) return;
    setBusy(true);
    try {
      await financeApi.receivePlanned(part.plannedId, { accountId, date });
      inv();
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal-head"><h3>{prepay ? `Оплата вперёд · ${row.project.name}` : `Получено · ${money(part.amount)}`}</h3><button className="btn ghost sm" aria-label="Закрыть" onClick={onClose}><FinIcon name="close" size={16} /></button></div>
        {prepayable && <div className="fin-prepay-switch"><PrepayToggle monthName={monthNom(cycleYm!)} on={prepay} onChange={setPrepay} /></div>}
        {prepay ? <PrepayForm project={row.project} startYm={cycleYm!} accounts={accounts} onClose={onClose} onSaved={inv} /> : <>
        <div className="modal-body">
          <div className="field"><label>На счёт</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length ? accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <NoAccountsOption />}</select>
          </div>
          <div className="field"><label>Дата</label><input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          {futureDate && <p className="mini neg" style={{ margin: 0 }}>Дата оплаты не может быть позже сегодняшней.</p>}
          {missing && <p className="mini neg" style={{ margin: 0 }}>{missing}</p>}
        </div>
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={busy || futureDate || !!missing || !accountId} onClick={confirmPay}>Подтвердить</button>
        </div>
        </>}
      </div>
    </div>
  );
}

// ---------- Development (матрица «проект × месяцы») ----------

function DevSection({ data, direction, archived, onShift, ym }: { data: any; direction: string; archived: any[]; onShift: (months: string[], d: number) => void; ym: string }) {
  const rows: any[] = data.rows || [];

  return (
    <>
      {rows.length > 0 ? (
        <>
          <div className="cards grid-3" style={{ marginBottom: 16 }}>
            <MonthStats stats={data.stats} ym={ym} />
            <Stat label="Всего сумма" value={money(data.totals.tariff)} sub={pluralRu(rows.length, 'проект', 'проекта', 'проектов')} />
          </div>
          <MatrixSection rows={rows} months={data.months} totals={data.totals} direction={direction} onShift={onShift} />
        </>
      ) : <div className="card empty">Нет активных проектов</div>}
      <ProjectStateSections direction={direction} archived={archived} />
    </>
  );
}

// ---------- Обслуживание (месячный трекер «сайт × месяц») ----------

const MAINT_MONTH_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

function MaintenanceSection({ data, direction, archived, onShift, ym }: { data: any; direction: string; archived: any[]; onShift: (months: string[], d: number) => void; ym: string }) {
  // «Сайт × шесть месяцев» на телефоне не помещается — там карточка на сайт
  // с полоской месяцев, как у долгов.
  const narrow = useNarrow(720);
  // «Менеджер» клиента (14.11.2026) — как у разработки: деньги идут в его план продаж.
  const managers = useSmmManagers();
  const [openRow, setOpenRow] = useState<string | null>(null);
  const qc = useQueryClient();
  const [cellFor, setCellFor] = useState<{ row: any; ym?: string; plan?: any } | null>(null);
  const [editProject, setEditProject] = useState<any>(null);
  const [opsFor, setOpsFor] = useState<any>(null); // операции по проекту
  const rows: any[] = data.rows || [];
  const months: string[] = data.months || [];
  const cm = currentYm();

  async function archiveProject(p: any) {
    await archiveProjectAsk(qc, p);
  }
  async function pauseProject(p: any) {
    try {
      await financeApi.updateProject(p.id, { status: 'paused' });
      toast.success(`«${p.name}» на паузе — вне планов и напоминаний`);
      invalidateFinanceAll(qc);
    } catch (e) { toast.error(apiErr(e)); }
  }

  const cellOf = (r: any, m: string) => (r.cells || []).find((c: any) => c.ym === m);
  // День оплаты клиента: из даты договора, иначе из dueDate любого плана, иначе 1.
  const dayOf = (r: any) => {
    const cd = r.project.contractDate;
    if (cd && String(cd).length >= 10) return Number(String(cd).slice(8, 10)) || 1;
    const pl = (r.cells || []).flatMap((c: any) => c.plans || []).find((x: any) => x.dueDate);
    return pl ? (Number(String(pl.dueDate).slice(8, 10)) || 1) : 1;
  };

  return (
    <>
      {rows.length > 0 ? (
        <>
          <div className="cards grid-3" style={{ marginBottom: 16 }}>
            <MonthStats stats={data.stats} ym={ym} />
            <Stat label="В месяц (MRR)" value={money(data.totals.tariff)} sub={pluralRu(rows.length, 'сайт', 'сайта', 'сайтов')} />
          </div>

          <div className="toolbar">
            <div className="month-nav">
              <button onClick={() => onShift(months, -1)} title="Раньше">‹</button>
              <span className="label" style={{ minWidth: 170, textTransform: 'none' }}>{monthLabel(months[0])} – {monthLabel(months[5])}</span>
              <button onClick={() => onShift(months, 1)} title="Позже">›</button>
            </div>
            <span className="mini muted">Строка — сайт, столбец — месяц. Нажмите ячейку, чтобы отметить оплату.</span>
          </div>

          {narrow && (
            <div className="fin-debt-cards">
              {rows.map((r: any) => {
                const p = r.project;
                const day = dayOf(r);
                const planOf = (m: string) => ((cellOf(r, m)?.plans || [])[0]);
                const filled = months.map((m) => ({ ym: m, plan: planOf(m) })).filter((x) => x.plan);
                const paidCount = filled.filter((x) => x.plan.status === 'received').length;
                const next = filled.find((x) => x.plan.status !== 'received') || null;
                const open = openRow === p.id;
                const mName = (m: string) => MAINT_MONTH_SHORT[Number(m.slice(5, 7)) - 1];
                return (
                  <div key={p.id} className="fin-debt-card">
                    <button type="button" className="fin-debt-head" onClick={() => setEditProject(p)}>
                      <b>{p.name}</b>
                      <span className="num">{money(p.tariff)}</span>
                    </button>
                    <span className="mini muted">тариф в месяц · оплата до {day}-го числа</span>
                    <div className="fin-pp-mgr">
                      <span className="mini muted">Менеджер</span>
                      <SmmManagerCell financeProjectId={p.id} clientName={p.name} data={managers} narrow />
                    </div>

                    <div className="fin-debt-year">
                      {months.map((m) => {
                        const pl = planOf(m);
                        const st = !pl ? 'none' : pl.status === 'received' ? 'paid' : m < cm ? 'over' : 'plan';
                        return (
                          <span key={m} className={`seg ${st}${m === cm ? ' now' : ''}`}>
                            <i />
                            <em>{mName(m)}</em>
                          </span>
                        );
                      })}
                    </div>

                    <div className="fin-debt-next">
                      {next ? (
                        <>
                          <span className="mini muted">
                            {next.ym < cm ? 'просрочено · ' : 'ожидается · '}{mName(next.ym)}
                          </span>
                          <b className="num">{money(next.plan.amount)}</b>
                          <button className="btn sm" onClick={() => setCellFor({ row: r, ym: next.ym, plan: next.plan })}>Получено</button>
                        </>
                      ) : (
                        <span className="mini muted">все месяцы окна оплачены</span>
                      )}
                    </div>

                    {filled.length > 0 && (
                      <button type="button" className="fin-debt-more" onClick={() => setOpenRow(open ? null : p.id)}>
                        {open ? 'Скрыть месяцы' : `Месяцы · оплачено ${paidCount} из ${filled.length}`}
                      </button>
                    )}

                    {open && (
                      <div className="fin-debt-plan">
                        {filled.map((x) => (
                          <button key={x.ym} type="button" className="fin-debt-plan-row"
                            onClick={() => setCellFor({ row: r, ym: x.ym, plan: x.plan })}>
                            <span className="m">{mName(x.ym)}</span>
                            <span className={'badge ' + (x.plan.status === 'received' ? 'ok' : x.ym < cm ? 'over' : 'wait')}>
                              {x.plan.status === 'received' ? 'оплачено' : x.ym < cm ? 'просрочено' : 'ждёт оплаты'}
                            </span>
                            <span className="num">{money(x.plan.amount)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="table-wrap fin-wide-table" style={narrow ? { display: 'none' } : undefined}>
            <table className="fin-maint">
              <thead>
                <tr>
                  <th style={{ minWidth: 170 }}>Сайт</th>
                  <th style={{ minWidth: 150, textAlign: 'left' }}>Менеджер</th>
                  <th className="num" style={{ width: 104 }}>Тариф/мес</th>
                  <th style={{ width: 110 }}>День оплаты</th>
                  {months.map((m) => <th key={m} className={`num${m === cm ? ' fin-current-month-cell' : ''}`} style={{ textTransform: 'capitalize', minWidth: 86 }}>{monthLabel(m)}{m === cm && <small className="fin-current-month-dot" title="Текущий месяц" />}</th>)}
                  <th style={{ width: 116 }} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = r.project;
                  const day = dayOf(r);
                  return (
                    <tr key={p.id}>
                      <td><b>{p.name}</b></td>
                      <td style={{ textAlign: 'left' }}><SmmManagerCell financeProjectId={p.id} clientName={p.name} data={managers} /></td>
                      <td className="num">{money(p.tariff)}</td>
                      <td className="muted nowrap"><b style={{ color: 'var(--text)' }}>{day}-го</b> числа</td>
                      {months.map((m) => {
                        const cell = cellOf(r, m);
                        const pl = (cell?.plans || [])[0];
                        const isCur = m === cm;
                        if (!pl) return <td key={m} className={`num${isCur ? ' fin-current-month-cell' : ''}`}><span className="muted">—</span></td>;
                        const received = pl.status === 'received';
                        const past = m < cm;
                        const cls = received ? 'paid' : past ? 'over' : isCur ? 'due' : 'soon';
                        const mShort = MAINT_MONTH_SHORT[Number(m.slice(5, 7)) - 1];
                        const dd = pl.dueDate ? String(pl.dueDate).slice(8, 10) : String(day).padStart(2, '0');
                        const paidShort = pl.receivedAt ? `${String(pl.receivedAt).slice(8, 10)}.${String(pl.receivedAt).slice(5, 7)}` : `${dd}.${m.slice(5, 7)}`;
                        const title = received ? `Оплачено ${formatDate(pl.receivedAt || pl.dueDate)}${pl.journal ? ' · из «Транзакций»' : ''}`
                          : past ? `Просрочено — было до ${day} ${mShort}`
                          : isCur ? `Ожидается ${money(pl.amount)} до ${day} ${mShort} — нажмите «Получено»`
                          : `Ожидается ${money(pl.amount)} ${formatDate(pl.dueDate) || ''}`;
                        return (
                          <td key={m} className={`num${isCur ? ' fin-current-month-cell' : ''}`}>
                            <button type="button" className={'mcell ' + cls} title={title} onClick={() => setCellFor({ row: r, ym: m, plan: pl })}>
                              {received
                                ? <><FinIcon name="check" size={14} /><span className="msub">{paidShort}</span></>
                                : past
                                  ? <><span className="mamt">{money(pl.amount).replace(' с.', '')}</span><span className="msub">просроч.</span></>
                                  : isCur
                                    ? <><span className="mamt">{money(pl.amount).replace(' с.', '')}</span><span className="msub">до {day} {mShort}</span></>
                                    : <><span className="mamt" style={{ opacity: .5 }}>·</span><span className="msub">{dd}.{m.slice(5, 7)}</span></>}
                            </button>
                          </td>
                        );
                      })}
                      <RowActions onEdit={() => setEditProject(p)} onPause={() => pauseProject(p)} onArchive={() => archiveProject(p)} onOps={() => setOpsFor(p)} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="fin-maint-legend">
            <span><i className="msw paid" /> оплачено</span>
            <span><i className="msw due" /> текущий месяц — ждём</span>
            <span><i className="msw over" /> просрочено</span>
            <span><i className="msw soon" /> будущий месяц</span>
          </div>
        </>
      ) : <div className="card empty">Нет активных сайтов</div>}
      <ProjectStateSections direction={direction} archived={archived} />
      {cellFor && <CellModal row={cellFor.row} ym={cellFor.ym} plan={cellFor.plan} onClose={() => setCellFor(null)} />}
      {editProject && <ProjectFormModal direction={direction} project={editProject} onClose={() => setEditProject(null)} />}
      {opsFor && <ProjectOperationsModal project={opsFor} onClose={() => setOpsFor(null)} />}
    </>
  );
}

function MatrixSection({ rows, months, totals, direction, onShift }: { rows: any[]; months: string[]; totals: any; direction: string; onShift: (months: string[], d: number) => void }) {
  const qc = useQueryClient();
  // «Менеджер» у клиента разработки (17.10.2026), с 14.11.2026 — и у
  // дизайна: его деньги видны в календаре на «Панели» менеджера по продажам
  // и идут в план продаж.
  const direct = direction !== 'smm';
  const managers = useSmmManagers(direct);
  const narrow = useNarrow(720);
  const [cellFor, setCellFor] = useState<{ row: any; ym?: string; plan?: any; stageId?: string | null } | null>(null);
  const [editProject, setEditProject] = useState<any>(null);
  const [opsFor, setOpsFor] = useState<any>(null); // операции по проекту
  // Этап-доработка (03.12.2026): новый — { row }, правка — { row, stage }.
  const [stageFor, setStageFor] = useState<{ row: any; stage?: any } | null>(null);
  const withStages = direction === 'development';

  async function archiveProject(p: any) {
    await archiveProjectAsk(qc, p);
  }
  async function pauseProject(p: any) {
    try {
      await financeApi.updateProject(p.id, { status: 'paused' });
      toast.success(`«${p.name}» на паузе — вне планов и напоминаний; ревизия раз в 2 недели`);
      invalidateFinanceAll(qc);
    } catch (e) { toast.error(apiErr(e)); }
  }

  /** Части оплаты одной группы (всего проекта или одного этапа). */
  const partRows = (r: any, list: any[]) => (
    <div className="fin-pp-parts">
      {list.map((pl) => {
        const received = pl.status === 'received';
        const overdue = !received && String(pl.effDate) < todayISO();
        const d = String(pl.effDate);
        const short = d.length >= 10 ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(2, 4)}` : d;
        return (
          <button key={pl.id} type="button"
            className={'fin-part-row' + (received ? ' done' : overdue ? ' over' : '')}
            title={formatDate(pl.effDate) + (received ? ' · получено' : overdue ? ' · просрочено' : '')}
            onClick={() => setCellFor({ row: r, plan: pl })}>
            <span className="fin-part-date">{short}</span>
            <span className="fin-part-amount num">{money(pl.amount)}</span>
            <span className={'badge ' + (received ? 'ok' : overdue ? 'over' : 'wait')}>
              {received ? <><FinIcon name="check" size={12} /> получено</> : (daysLabel(pl.effDate) || 'ожидается')}
            </span>
          </button>
        );
      })}
    </div>
  );

  const totReceived = rows.reduce((s, r) => s + Number(r.paidLife || 0), 0);
  const totScheduled = rows.reduce((s, r) => s + Number(r.scheduledLife || 0), 0);

  return (
    <>
      <div className="toolbar">
        <span className="mini muted">Каждая часть оплаты — со своей датой. «Добавить часть» создаёт план или сразу оплату.</span>
      </div>

      <div className="fin-parts-list">
        {rows.map((r) => {
          const p = r.project;
          // Сумма проекта = основной договор + этапы-доработки (03.12.2026).
          const total = Number(p.total ?? p.tariff) || 0;
          const pct = total ? Math.min(100, Math.round((r.paidLife / total) * 100)) : 0;
          const parts: any[] = r.parts || [];
          const stages: any[] = r.stages || [];
          const paid = Number(r.paidLife || 0);
          const toReceive = Math.max(0, total - paid);
          return (
            <div className="card fin-project-parts" key={p.id}>
              <div className="fin-pp-head">
                <b className="fin-pp-name" title={p.name}>{p.name}</b>
                <div className="fin-pp-actions">
                  <button className="btn ghost sm" title="Операции по проекту (доходы и расходы)" onClick={() => setOpsFor(p)}><FinIcon name="transactions" size={15} /></button>
                  <button className="btn ghost sm" aria-label="Редактировать" title="Редактировать" onClick={() => setEditProject(p)}><FinIcon name="edit" size={15} /></button>
                  <button className="btn ghost sm" title="На паузу (клиент приостановил — деньги и напоминания замораживаются)" onClick={() => pauseProject(p)}><FinIcon name="pause" size={15} /></button>
                  <button className="btn ghost sm" title="В архив (больше не работаем)" onClick={() => archiveProject(p)}><FinIcon name="archive" size={15} /></button>
                </div>
              </div>
              {direct && (
                <div className="fin-pp-mgr">
                  <span className="mini muted">Менеджер</span>
                  <SmmManagerCell financeProjectId={p.id} clientName={p.name} data={managers} narrow={narrow} />
                </div>
              )}

              <div className="fin-pp-stat">
                {stages.length > 0 && <span className="mini muted">Всего по проекту {money(total)}</span>}
                <div className="fin-pp-statrow">
                  <span className="fin-pp-pct">{pct}%</span>
                  <div className="fin-pp-nums">
                    <span className="pos">получено {money(paid)}</span>
                    <span className="muted">осталось {money(toReceive)}</span>
                  </div>
                </div>
                <div className="progress"><i style={{ width: pct + '%' }} /></div>
              </div>

              {stages.length > 0 ? (
                // Этапы (03.12.2026): у каждого свои части, процент и «осталось».
                // Оплаченный этап свёрнут — раскрывается нажатием.
                <div className="fin-stages" aria-label={`Этапы проекта ${p.name}`}>
                  {stages.map((st) => {
                    const own = parts.filter((x) => (st.id === null ? !x.stageId || !stages.some((s) => s.id === x.stageId) : x.stageId === st.id));
                    const stPct = st.amount ? Math.min(100, Math.round((st.paid / st.amount) * 100)) : 0;
                    return (
                      <details key={st.id ?? 'main'} className={'fin-stage' + (st.done ? ' done' : '')} open={!st.done}>
                        <summary>
                          <span className="fin-stage-name">{st.name}</span>
                          <span className="fin-stage-sum num">{money(st.amount)}</span>
                          <span className={'fin-stage-state' + (st.done ? ' ok' : '')}>
                            {st.done ? <><FinIcon name="check" size={12} /> оплачен</> : `${stPct}%, осталось ${money(st.remaining)}`}
                          </span>
                        </summary>
                        {own.length > 0 ? partRows(r, own) : <div className="fin-pp-empty mini muted">Частей пока нет.</div>}
                        <div className="fin-stage-actions">
                          <button className="btn ghost sm" onClick={() => setCellFor({ row: r, stageId: st.id })}><FinIcon name="plus" size={14} /> Добавить часть</button>
                          {st.id !== null && <button className="btn ghost sm" onClick={() => setStageFor({ row: r, stage: st })}><FinIcon name="edit" size={14} /> Изменить этап</button>}
                        </div>
                      </details>
                    );
                  })}
                </div>
              ) : parts.length === 0 ? (
                <div className="fin-pp-empty mini muted">Частей пока нет — добавьте первую.</div>
              ) : partRows(r, parts)}

              <div className="fin-pp-foot">
                {stages.length === 0 && <button className="btn ghost sm" onClick={() => setCellFor({ row: r })}><FinIcon name="plus" size={14} /> Добавить часть</button>}
                {withStages && <button className="btn ghost sm" onClick={() => setStageFor({ row: r })}><FinIcon name="plus" size={14} /> Новый этап</button>}
              </div>

              <div className="fin-pp-note"><NoteCell project={p} /></div>
            </div>
          );
        })}
      </div>

      <div className="fin-parts-total">
        <span className="mini muted">Итого по направлению</span>
        <span className="mini">получено <b className="pos">{money(totReceived)}</b> · в плане <b>{money(Math.max(0, totScheduled - totReceived))}</b> · {withStages ? 'сумма проектов с этапами' : 'тариф'} <b>{money(totals.tariff)}</b></span>
      </div>

      {cellFor && <CellModal row={cellFor.row} ym={cellFor.ym} plan={cellFor.plan} stageId={cellFor.stageId} onClose={() => setCellFor(null)} />}
      {stageFor && <StageModal row={stageFor.row} stage={stageFor.stage} onClose={() => setStageFor(null)} />}
      {editProject && <ProjectFormModal direction={direction} project={editProject} onClose={() => setEditProject(null)} />}
      {opsFor && <ProjectOperationsModal project={opsFor} onClose={() => setOpsFor(null)} />}
    </>
  );
}

/** Этап-доработка проекта разработки (решение владельца 03.12.2026): своё
 *  название и сумма. Новый — сумма проекта растёт; удалить можно, только
 *  пока у этапа нет частей оплаты. Всё пишется в историю проекта. */
function StageModal({ row, stage, onClose }: { row: any; stage?: any; onClose: () => void }) {
  const inv = useInvalidate();
  const project = row.project;
  const isEdit = !!stage;
  const [name, setName] = useState<string>(stage?.name ?? '');
  const [amount, setAmount] = useState<string>(stage ? String(stage.amount) : '');
  const [busy, setBusy] = useState(false);
  const amt = parseAmount(amount);
  const valid = name.trim().length > 0 && amt > 0;
  const hasParts = isEdit && Number(stage.scheduled) > 0;

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      if (isEdit) await financeApi.updateProjectStage(project.id, stage.id, { name: name.trim(), amount: amt });
      else await financeApi.addProjectStage(project.id, { name: name.trim(), amount: amt });
      toast.success(isEdit ? 'Этап сохранён' : `Этап «${name.trim()}» добавлен`);
      inv();
      onClose();
    } catch (err) { toast.error(apiErr(err)); setBusy(false); }
  }
  async function remove() {
    if (busy) return;
    if (!(await finConfirm(`Удалить этап «${stage.name}»? Сумма проекта уменьшится на ${money(stage.amount)}`, { danger: true, confirmLabel: 'Удалить этап' }))) return;
    setBusy(true);
    try { await financeApi.removeProjectStage(project.id, stage.id); toast.success('Этап удалён'); inv(); onClose(); }
    catch (err) { toast.error(apiErr(err)); setBusy(false); }
  }

  return (
    <FinModal title={`${project.name}: ${isEdit ? 'этап' : 'новый этап'}`} onClose={onClose} width={440}
      footer={<>
        {isEdit && (
          <button className="btn danger" style={{ marginRight: 'auto' }} disabled={busy || hasParts}
            title={hasParts ? 'Сначала удалите части оплаты этого этапа' : undefined} onClick={remove}>Удалить этап</button>
        )}
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" type="button" disabled={busy || !valid} onClick={() => save()}>{busy ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить этап'}</button>
      </>}>
      <form id="fin-stage-form" onSubmit={save}>
        <div className="field">
          <label htmlFor="fin-stage-name">Название этапа</label>
          <input id="fin-stage-name" name="name" autoFocus required maxLength={120} value={name}
            placeholder="Например: Интеграция с 1С" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="fin-stage-amount">Сумма этапа, сомони</label>
          <input id="fin-stage-amount" name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <p className="mini muted" style={{ margin: 0 }}>
          {isEdit
            ? (hasParts ? 'Удалить этап можно, когда у него нет частей оплаты.' : 'Изменение попадёт в историю проекта.')
            : `Сумма проекта станет ${money((Number(project.total ?? project.tariff) || 0) + (amt > 0 ? amt : 0))}. Части оплаты добавите в самом этапе.`}
        </p>
      </form>
    </FinModal>
  );
}

function CellModal({ row, ym, plan, stageId, onClose }: { row: any; ym?: string; plan?: any; stageId?: string | null; onClose: () => void }) {
  useModalKeys(onClose);
  const accounts = useAccounts();
  const inv = useInvalidate();
  const project = row.project;
  // Этапы (03.12.2026): часть оплаты относится к этапу, остаток — по этапу.
  const stages: any[] = row.stages || [];
  const [stage, setStage] = useState<string>(stageId ?? plan?.stageId ?? '');
  const [amount, setAmount] = useState(String(plan?.amount ?? ''));
  const [paidNow, setPaidNow] = useState(false);
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<string>(() => accounts[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id); }, [accounts, accountId]);
  const amt = parseAmount(amount);
  // Месяц выводим из выбранной даты (ym-пропа при добавлении части нет).
  const effYm = ym ?? plan?.ym ?? ymOf(date);
  const monthName = monthLabel(effYm, true);

  const curStage = stages.find((s) => (s.id ?? '') === stage);
  const limit = curStage ? Number(curStage.amount) : Number(project.total ?? project.tariff);
  const remaining = curStage ? curStage.amount - curStage.scheduled : limit - (row.scheduledLife ?? 0);
  const overLimit = limit > 0 && amt > remaining + 0.005; // QA 17.12.2026: допуск копеек
  // Деньги, полученные будущей датой, сервер не примет; срок плана — может
  // быть любым (15.11.2026).
  const today = todayISO();
  const futureDate = !!date && date > today;

  // Оплата из «Транзакций» без плана (11.12.2026): месяц закрыт ею — править
  // или отменить её можно только там, плана для «Получено» здесь нет.
  if (plan?.journal) {
    const came = plan.status === 'received';
    return (
      <FinModal title={`${project.name} · ${monthName}`} onClose={onClose} width={440}
        footer={<button className="btn ghost" onClick={onClose}>Закрыть</button>}>
        <p style={{ margin: 0 }}>
          {came
            ? <>Оплата <b>{money(plan.amount)}</b> получена{plan.receivedAt ? <> <b>{formatDate(plan.receivedAt)}</b></> : null}.</>
            : <>Оплата <b>{money(plan.amount)}</b> записана на <b>{formatDate(plan.dueDate)}</b> — деньги ещё не пришли.</>}
        </p>
        <p className="mini muted" style={{ margin: 0 }}>Внесена в «Транзакциях» без плана — изменить или отменить её можно там.</p>
      </FinModal>
    );
  }

  // Ожидаемый план: сумма/срок правятся, оплатить можно частично.
  if (plan && plan.status !== 'received') {
    return (
      <PlanManageModal
        title={`${project.name} · ${monthName}`}
        plan={{
          id: plan.id, amount: Number(plan.amount), dueDate: plan.dueDate ?? null,
          virtual: !!plan.virtual, projectId: project.id, ym: plan.ym ?? ym,
        }}
        onClose={onClose}
        onDelete={async () => {
          if (plan.virtual) { onClose(); return; }
          if (!(await finConfirm('Удалить план?', { danger: true, confirmLabel: 'Удалить' }))) return;
          try { await financeApi.removePlanned(plan.id); inv(); onClose(); } catch (e) { toast.error(apiErr(e)); }
        }}
      />
    );
  }

  async function saveNew() {
    if (!(amt > 0) || overLimit || busy || (paidNow && (!accountId || futureDate))) return;
    setBusy(true);
    try {
      const payYm = ymOf(date); // месяц части — по её дате
      const st = stages.length ? (stage || null) : undefined;
      if (paidNow) {
        await financeApi.payNow({ projectId: project.id, ym: payYm, amount: amt, accountId, date, stageId: st });
      } else {
        await financeApi.createPlanned({ projectId: project.id, ym: payYm, amount: amt, dueDate: date, stageId: st });
      }
      inv();
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }
  async function markReceived() {
    if (!plan || !accountId || futureDate || busy) return;
    setBusy(true);
    try { await financeApi.receivePlanned(plan.id, { accountId, date }); inv(); onClose(); } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }
  async function deletePlan() {
    if (!plan || busy) return;
    setBusy(true);
    try { await financeApi.removePlanned(plan.id); inv(); onClose(); } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }
  async function undo() {
    if (!plan || busy) return;
    setBusy(true);
    try { await financeApi.unreceivePlanned(plan.id); inv(); onClose(); } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="modal-head"><h3>{project.name} · {monthName}</h3><button className="btn ghost sm" aria-label="Закрыть" onClick={onClose}><FinIcon name="close" size={16} /></button></div>
        {plan ? (
          <>
            <div className="modal-body">
              {plan.status === 'received' ? (
                <>
                  <p>
                    Поступление <b>{money(plan.amount)}</b> получено
                    {plan.receivedAt ? <> <b>{formatDate(plan.receivedAt)}</b></> : null}.
                  </p>
                  {stages.length > 0 && (
                    <div className="field">
                      <label htmlFor="fin-part-stage">Этап</label>
                      <select id="fin-part-stage" value={stage} disabled={busy}
                        onChange={async (e) => {
                          const v = e.target.value;
                          setStage(v);
                          try { await financeApi.updatePlanned(plan.id, { stageId: v || null }); toast.success('Часть перенесена в этап'); inv(); }
                          catch (err) { toast.error(apiErr(err)); }
                        }}>
                        {stages.map((s) => <option key={s.id ?? 'main'} value={s.id ?? ''}>{s.name}</option>)}
                      </select>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>Запланировано <b>{money(plan.amount)}</b>. Отметить как полученное?</p>
                  <div className="form-grid">
                    <div className="field"><label>Дата оплаты</label><input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
                    <div className="field"><label>На счёт</label><select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length ? accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <NoAccountsOption />}</select></div>
                  </div>
                  {futureDate && <p className="mini neg" style={{ margin: 0 }}>Дата оплаты не может быть позже сегодняшней.</p>}
                </>
              )}
            </div>
            <div className="modal-foot">
              {plan.status === 'received'
                ? <button className="btn danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={undo}>Отменить оплату</button>
                : <button className="btn danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={deletePlan}>Удалить план</button>}
              <button className="btn ghost" onClick={onClose}>Закрыть</button>
              {plan.status === 'expected' && <button className="btn primary" disabled={busy || futureDate} onClick={markReceived}>Отметить полученным</button>}
            </div>
          </>
        ) : (
          <>
            <div className="modal-body">
              {stages.length > 0 && (
                <div className="field">
                  <label htmlFor="fin-new-part-stage">Этап</label>
                  <select id="fin-new-part-stage" value={stage} onChange={(e) => setStage(e.target.value)}>
                    {stages.map((s) => <option key={s.id ?? 'main'} value={s.id ?? ''}>{s.name} — осталось {money(Math.max(0, s.amount - s.scheduled))}</option>)}
                  </select>
                </div>
              )}
              <div className="form-grid">
                <div className="field"><label>Сумма, сомони</label><input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
                <div className="field"><label>{paidNow ? 'Дата оплаты' : 'Срок оплаты'}</label><input type="date" max={paidNow ? today : undefined} value={date} onChange={(e) => setDate(e.target.value)} /></div>
              </div>
              <label className="flex" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} style={{ width: 'auto' }} />
                Уже получено (создать доход)
              </label>
              {paidNow && (
                <div className="field"><label>На счёт</label><select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length ? accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <NoAccountsOption />}</select></div>
              )}
              {paidNow && futureDate && <p className="mini neg">Дата оплаты не может быть позже сегодняшней.</p>}
              {overLimit
                ? <p className="mini neg">Больше остатка {curStage ? `этапа «${curStage.name}»` : 'по проекту'}. Доступно ещё {money(Math.max(0, remaining))} из {money(limit)}.{!curStage || curStage.id === null ? ' Если клиент платит за доработку — добавьте «Новый этап».' : ''}</p>
                : <p className="mini muted">Без галочки — план на {monthName} со сроком {formatDate(date)}. С галочкой — деньги уже получены. Остаток: {money(Math.max(0, remaining))}</p>}
            </div>
            <div className="modal-foot">
              <button className="btn ghost" onClick={onClose}>Отмена</button>
              <button className="btn primary" disabled={busy || !(amt > 0) || overLimit || !date || (paidNow && (!accountId || futureDate))} onClick={saveNew}>{paidNow ? 'Записать оплату' : 'Добавить план'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Design (разовые работы + брендбуки) ----------

function DesignSection({ data, direction, archived, onShift, ym }: { data: any; direction: string; archived: any[]; onShift: (months: string[], d: number) => void; ym: string }) {
  const qc = useQueryClient();
  const [payFor, setPayFor] = useState<any>(null);   // simple row
  const [workFor, setWorkFor] = useState<any>(null); // 'new' | simple row
  const [opsFor, setOpsFor] = useState<any>(null); // операции по проекту
  const simple: any[] = data.simple || [];
  const matrixRows: any[] = data.matrix?.rows || [];
  // «Менеджер» клиента (14.11.2026) — как у разработки: деньги идут в его план продаж.
  const managers = useSmmManagers();
  const narrow = useNarrow(720);

  async function archiveProject(p: any) {
    await archiveProjectAsk(qc, p);
  }

  return (
    <>
      <div className="cards grid-3" style={{ marginBottom: 16 }}>
        <MonthStats stats={data.stats} ym={ym} />
        <Stat label="Всего сумма" value={money(data.stats.total)} sub={pluralRu(simple.length + matrixRows.length, 'проект', 'проекта', 'проектов')} />
      </div>

      <div className="between" style={{ marginTop: 8, marginBottom: 12 }}>
        <div className="section-title" style={{ margin: 0 }}>Разовые работы</div>
        <button className="btn sm" onClick={() => setWorkFor('new')}><FinIcon name="plus" size={14} /> Добавить работу</button>
      </div>

      {simple.length === 0 ? (
        <div className="card empty" style={{ padding: 28 }}>Нет разовых работ — нажмите «＋ Добавить работу»</div>
      ) : (
        /* На телефоне строки становятся карточками (fin-mobile-cards, ≤720px). */
        <div className="table-wrap fin-wide-table fin-mobile-cards fin-simple-table">
          <table>
            <thead>
              <tr>
                <th style={{ minWidth: 160 }}>Название</th>
                <th style={{ minWidth: 150 }}>Менеджер</th>
                <th>Дата</th>
                <th className="num" style={{ width: 96 }}>Сумма</th>
                <th style={{ minWidth: 170 }}>Комментарий</th>
                <th style={{ minWidth: 140 }}>Статус</th>
                <th style={{ width: 90 }} />
              </tr>
            </thead>
            <tbody>
              {simple.map((r) => (
                <tr key={r.project.id} onDoubleClick={() => setWorkFor(r)}>
                  <td data-label="" className="fin-name-cell"><b>{r.project.name}</b></td>
                  <td data-label="Менеджер"><SmmManagerCell financeProjectId={r.project.id} clientName={r.project.name} data={managers} narrow={narrow} /></td>
                  <td data-label="Дата" className="muted">{r.project.contractDate ? formatDate(r.project.contractDate) : '—'}</td>
                  <td data-label="Сумма" className="num">{money(r.project.tariff)}</td>
                  <td data-label="Комментарий"><NoteCell project={r.project} /></td>
                  <td>
                    {/* «Оплачено» — только при полной сумме; частичная оплата оставляет кнопку. */}
                    {r.project.tariff > 0 && (Number(r.paid) || 0) >= r.project.tariff
                      ? <span className="badge ok"><FinIcon name="check" size={13} /> оплачено</span>
                      : <button className="btn primary sm" onClick={() => setPayFor(r)}>Записать оплату</button>}
                  </td>
                  <td className="num nowrap">
                    <button className="btn ghost sm" title="Операции по проекту (доходы и расходы)" onClick={() => setOpsFor(r.project)}><FinIcon name="transactions" size={15} /></button>
                    <button className="btn ghost sm" aria-label="Редактировать" title="Редактировать" onClick={() => setWorkFor(r)}><FinIcon name="edit" size={15} /></button>
                    <button className="btn ghost sm" title="В архив (больше не работаем)" onClick={() => archiveProject(r.project)}><FinIcon name="archive" size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {matrixRows.length > 0 && (
        <>
          <div className="section-title">Брендбуки и логобуки · оплата по месяцам</div>
          <MatrixSection rows={matrixRows} months={data.matrix.months || data.months} totals={data.matrix.totals} direction={direction} onShift={onShift} />
        </>
      )}

      <ProjectStateSections direction={direction} archived={archived} />

      {payFor && <RecordIncomeModal row={payFor} onClose={() => setPayFor(null)} />}
      {workFor && <WorkModal row={workFor === 'new' ? undefined : workFor} onClose={() => setWorkFor(null)} />}
      {opsFor && <ProjectOperationsModal project={opsFor} onClose={() => setOpsFor(null)} />}
    </>
  );
}

function WorkModal({ row, onClose }: { row?: any; onClose: () => void }) {
  useModalKeys(onClose);
  const qc = useQueryClient();
  const inv = useInvalidate();
  const work = row?.project;
  const paid = row?.paidLife ?? 0;
  const [name, setName] = useState(work?.name ?? '');
  const [tariff, setTariff] = useState(work ? String(work.tariff) : '');
  const [date, setDate] = useState(work?.contractDate ?? todayISO());
  const [note, setNote] = useState(work?.note ?? '');
  const [busy, setBusy] = useState(false);
  const amt = parseAmount(tariff);

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    const p: any = {
      name: name.trim(), tariff: amt > 0 ? amt : 0,
      // Стёртая заметка при правке — null, иначе сервер её не очищал.
      contractDate: date || undefined, note: note.trim() || (work ? null : undefined), multiMonth: false,
    };
    try {
      if (work) await financeApi.updateProject(work.id, p);
      else await financeApi.createProject({ direction: 'design', ...p });
      invalidateFinanceAll(qc);
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }
  // Отмена оплаты работы: одной серверной транзакцией отменяет все планы и операции проекта.
  async function cancelPayment() {
    if (!work || busy) return;
    if (!(await finConfirm('Отменить оплату по этой работе? Доход будет удалён.', { danger: true, confirmLabel: 'Отменить оплату' }))) return;
    setBusy(true);
    try {
      await financeApi.cancelProjectPayments(work.id);
      inv();
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }
  async function remove() {
    if (!work || busy) return;
    if (!(await finConfirm('Переместить работу в архив? Доходы и история оплат сохранятся.', { confirmLabel: 'В архив' }))) return;
    setBusy(true);
    try { await financeApi.removeProject(work.id); invalidateFinanceAll(qc); onClose(); } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="modal-head"><h3>{work ? 'Работа' : 'Новая работа'}</h3><button className="btn ghost sm" aria-label="Закрыть" onClick={onClose}><FinIcon name="close" size={16} /></button></div>
        <div className="modal-body">
          <div className="field"><label>Название</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Логотип, флаеры…" /></div>
          <div className="form-grid">
            <div className="field"><label>Сумма, сомони</label><input inputMode="decimal" value={tariff} onChange={(e) => setTariff(e.target.value)} /></div>
            <div className="field"><label>Дата</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </div>
          <div className="field"><label>Комментарий</label><input value={note} onChange={(e) => setNote(e.target.value)} /></div>
          {work && paid > 0 && (
            <div className="flex between" style={{ background: 'var(--green-soft)', padding: '9px 12px', borderRadius: 9 }}>
              <span className="mini pos">Оплачено {money(paid)}</span>
              <button className="btn danger sm" disabled={busy} onClick={cancelPayment}><FinIcon name="undo" size={14} /> Отменить оплату</button>
            </div>
          )}
        </div>
        <div className="modal-foot">
              {work && <button className="btn ghost" style={{ marginRight: 'auto' }} disabled={busy} onClick={remove}>В архив</button>}
          <button className="btn ghost" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={busy || !name.trim()} onClick={save}>{work ? 'Сохранить' : 'Добавить'}</button>
        </div>
      </div>
    </div>
  );
}

function RecordIncomeModal({ row, onClose }: { row: any; onClose: () => void }) {
  useModalKeys(onClose);
  const accounts = useAccounts();
  const inv = useInvalidate();
  const project = row.project;
  const remaining = Math.max(0, project.tariff - (row.paidLife ?? 0));
  const [amount, setAmount] = useState(String(remaining || project.tariff));
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<string>(() => accounts[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id); }, [accounts, accountId]);
  const amt = parseAmount(amount);
  // QA 17.12.2026: без допуска копейки плавающей точки давали «больше
  // остатка» на ровно оставшейся сумме.
  const overLimit = project.tariff > 0 && amt > remaining + 0.005;
  // Будущей датой оплату не записываем — сервер отклонит (15.11.2026).
  const today = todayISO();
  const futureDate = !!date && date > today;

  async function save() {
    if (!(amt > 0) || !accountId || overLimit || futureDate || busy) return;
    setBusy(true);
    try {
      await financeApi.payNow({ projectId: project.id, ym: ymOf(date), amount: amt, accountId, date });
      inv();
      onClose();
    } catch (e) { toast.error(apiErr(e)); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="modal-head"><h3>Оплата · {project.name}</h3><button className="btn ghost sm" aria-label="Закрыть" onClick={onClose}><FinIcon name="close" size={16} /></button></div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="field"><label>Сумма, сомони</label><input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="field"><label>Дата оплаты</label><input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </div>
          <div className="field"><label>На счёт</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length ? accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <NoAccountsOption />}</select>
          </div>
          {futureDate && <p className="mini neg">Дата оплаты не может быть позже сегодняшней.</p>}
          {overLimit && <p className="mini neg">Больше остатка. Доступно ещё {money(remaining)} из {money(project.tariff)}</p>}
        </div>
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={busy || !(amt > 0) || !accountId || overLimit || futureDate} onClick={save}>Записать оплату</button>
        </div>
      </div>
    </div>
  );
}
