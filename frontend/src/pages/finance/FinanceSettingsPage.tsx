// Настройки Fin System: счета, справочники, снимки данных, резервные копии.
// Порт fin-webrand/src/pages/Settings.tsx (Dexie → financeApi + react-query).
import { useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import './finance.css';
import { money, todayISO, formatDate, INCOME_GROUPS, TYPE_LABEL, COLOR_PALETTE, apiErr, parseAmount } from './finlib';
import FinIcon, { CatIcon, PICKER_ICONS } from './FinIcon';
import { FinModal, FinLoading, FinLoadError, finConfirm, invalidateFinanceAll } from './FinKit';
import { ProjectFormModal, EmployeeFormModal, SubFormModal, DebtFormModal } from './FinForms';
import { financeApi, usersApi } from '@/services/api.service';
import { useAuthStore } from '@/store/auth.store';
import { canSeeCeo } from '@/lib/permissions';
import { firstLastName } from '@/lib/name';
import { AccountLabel } from './AccountIdentity';

const SETTINGS_TABS = [
  ['accounts', 'Счета'], ['categories', 'Категории'], ['projects', 'Проекты'],
  ['employees', 'Сотрудники'], ['regular', 'Регулярные расходы'],
  ['debts', 'Долги'], ['backups', 'Резервные копии'],
] as const;

// Кто из сотрудников не видит свою зарплату и чем это лечится.
// Правила ровно те же, что на сервере (matchEmployeeToUser): таджикские
// буквы приводим к русским, порядок слов не важен, «ё» = «е».
const TJ_TO_RU: Record<string, string> = { 'ғ': 'г', 'ӣ': 'и', 'қ': 'к', 'ӯ': 'у', 'ҳ': 'х', 'ҷ': 'ч' };
const nameWords = (v?: string | null): string[] =>
  String(v || '').toLowerCase().replace(/ё/g, 'е')
    .replace(/[ғӣқӯҳҷ]/g, (c) => TJ_TO_RU[c] || c)
    .replace(/[^a-zа-я0-9]+/gi, ' ').trim().split(/\s+/).filter(Boolean);
/** Насколько строка ведомости похожа на аккаунт: чем больше, тем ближе. */
function nameCloseness(userName: string, rowName: string): number {
  const a = nameWords(userName), b = nameWords(rowName);
  if (a.length < 2 || b.length < 2) return 0;
  const shared = a.filter((w) => b.includes(w)).length;
  if (shared === a.length && shared === b.length) return 100;          // полное совпадение
  if (shared === Math.min(a.length, b.length)) return 80;              // одно внутри другого
  return shared >= 2 ? 60 : 0;                                          // фамилия и имя сошлись
}

/** Сначала те, к кому есть похожая строка: их привязывают одной кнопкой. */
function payrollOrder(users: any[], free: any[]): any[] {
  const best = (u: any) => free.reduce((m: number, e: any) => Math.max(m, nameCloseness(u.name, e.name)), 0);
  return [...users].sort((a, b) => best(b) - best(a) || String(a.name).localeCompare(String(b.name), 'ru'));
}

/** Сотрудник без строки в ведомости: выбрать строку и привязать — или завести
 *  новую. Раньше при двух одинаково похожих строках тут было «подходящей
 *  строки нет», а список обрезался на двадцати людях — владелец не мог понять,
 *  что строка есть, и человек оставался без зарплаты в профиле. Угадываем
 *  по-прежнему только единственного кандидата; остальное решает человек. */
function PayrollLinkRow({ user, free, taken, userById, onCreate }: {
  user: any; free: any[]; taken: any[]; userById: Map<string, any>; onCreate: () => void;
}) {
  const qc = useQueryClient();
  // Похожая строка, привязанная к ДРУГОМУ аккаунту, — часто старый аккаунт
  // этого же человека. Раньше её здесь не было видно вовсе, и владелец мог
  // завести вторую строку — тогда зарплата посчиталась бы дважды.
  const elsewhere = taken.filter((e: any) => e.userId !== user.id && nameCloseness(user.name, e.name) >= 60);
  const scored = free
    .map((e: any) => ({ e, score: nameCloseness(user.name, e.name) }))
    .sort((a: any, b: any) => b.score - a.score || String(a.e.name).localeCompare(String(b.e.name), 'ru'));
  const top = scored[0];
  const tie = top && top.score > 0 ? scored.filter((x: any) => x.score === top.score).length : 0;
  const guess = top && top.score > 0 && tie === 1 ? top.e.id : '';
  const [pick, setPick] = useState<string>(guess);
  const [busy, setBusy] = useState(false);
  const hint = elsewhere.length && !guess ? 'Похоже, строка этого человека привязана к другому аккаунту — проверьте и перепривяжите.'
    : !free.length ? 'Свободных строк в ведомости нет — заведите новую.'
    : tie > 1 ? `Похожих строк несколько (${tie}) — выберите нужную.`
      : guess ? 'Похожая строка выбрана — проверьте и нажмите «Привязать».'
        : 'Похожей по имени строки нет — выберите вручную или заведите новую.';

  // Аккаунты CRM в тексте — имя и фамилия без отчества (18.12.2026); строку
  // ведомости показываем как есть: по ней и сверяют.
  const who = firstLastName(user.name) || user.name;

  async function relink(row: any) {
    const owner = userById.get(row.userId);
    const ok = await finConfirm(
      `Строка «${row.name}» сейчас привязана к аккаунту «${firstLastName(owner?.name) || 'другой аккаунт'}». Привязать её к «${who}»? У прежнего аккаунта зарплата в профиле пропадёт.`,
      { title: 'Перепривязать строку', confirmLabel: 'Перепривязать' },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await financeApi.updateEmployee(row.id, { userId: user.id });
      invalidateFinanceAll(qc);
      toast.success(`${who} — зарплата привязана`);
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  async function link() {
    if (!pick || busy) return;
    setBusy(true);
    try {
      await financeApi.updateEmployee(pick, { userId: user.id });
      invalidateFinanceAll(qc);
      qc.invalidateQueries({ queryKey: ['users'] });
      toast.success(`${who} — зарплата привязана`);
    } catch (e) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid var(--border)' }}>
      <span style={{ padding: '4px 9px', borderRadius: 7, background: 'rgba(148,163,184,0.14)', fontWeight: 600, fontSize: 13 }} title={user.name}>{who}</span>
      {free.length > 0 && (
        <select aria-label={`Строка ведомости для ${user.name}`} value={pick} onChange={(e) => setPick(e.target.value)}
          style={{ minWidth: 220, maxWidth: 340, flex: '1 1 220px' }}>
          <option value="">— выберите строку ведомости —</option>
          {scored.map(({ e, score }: any) => (
            <option key={e.id} value={e.id}>{e.name}{e.role ? ` · ${e.role}` : ''}{score > 0 ? ' · похоже' : ''}</option>
          ))}
        </select>
      )}
      {free.length > 0 && (
        <button className="btn sm" disabled={!pick || busy} onClick={link}>{busy ? 'Привязываю…' : 'Привязать'}</button>
      )}
      <button className="btn sm ghost" onClick={onCreate}>Завести строку</button>
      <span className="mini muted" style={{ flexBasis: '100%' }}>{hint}</span>
      {elsewhere.map((row: any) => {
        const owner = userById.get(row.userId);
        return (
          <span key={row.id} style={{ flexBasis: '100%', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="mini" style={{ color: 'var(--amber)' }}>
              Похожая строка «{row.name}» привязана к аккаунту «{firstLastName(owner?.name) || 'другой аккаунт'}»{owner?.isActive === false ? ' — он отключён' : ''}
            </span>
            <button className="btn sm" disabled={busy} onClick={() => relink(row)}>Перепривязать</button>
          </span>
        );
      })}
    </div>
  );
}

export default function FinanceSettingsPage() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = SETTINGS_TABS.some(([key]) => key === requestedTab) ? requestedTab! : 'accounts';
  const selectTab = (tab: string) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    tab === 'accounts' ? next.delete('tab') : next.set('tab', tab);
    return next;
  }, { replace: true });

  const accountsQ = useQuery<any[]>({ queryKey: ['finref', 'accounts'], queryFn: () => financeApi.accounts() });
  const accounts = accountsQ.data ?? [];
  const balancesQ = useQuery<any>({ queryKey: ['finance', 'accounts-balances'], queryFn: () => financeApi.accountsBalances() });
  const categoriesQ = useQuery<any[]>({ queryKey: ['finref', 'categories'], queryFn: () => financeApi.categories() });
  const projectsQ = useQuery<any[]>({ queryKey: ['finref', 'projects'], queryFn: () => financeApi.projects() });
  const employeesQ = useQuery<any[]>({ queryKey: ['finref', 'employees'], queryFn: () => financeApi.employees() });
  const subsQ = useQuery<any[]>({ queryKey: ['finref', 'subscriptions'], queryFn: () => financeApi.subscriptions() });
  const debtsQ = useQuery<any[]>({ queryKey: ['finance', 'debts'], queryFn: () => financeApi.debts() });
  const balances = balancesQ.data;
  const categories = categoriesQ.data ?? [];
  const projects = projectsQ.data ?? [];
  const employees = employeesQ.data ?? [];
  // Кто из сотрудников CRM вообще не заведён в ведомости: они не видят
  // зарплату в профиле, и понять это иначе можно только с их слов.
  const crmUsersQ = useQuery<any[]>({ queryKey: ['users'], queryFn: () => usersApi.list() });
  const noPayroll = (crmUsersQ.data ?? []).filter(
    (u: any) => u.isActive !== false && !employees.some((e: any) => e.userId === u.id));
  // Действующие строки ведомости без аккаунта — кандидаты на привязку.
  const freePayroll = employees.filter((e: any) => !e.userId && e.status === 'active');
  // Занятые строки: похожая может висеть на чужом или старом аккаунте человека.
  const takenPayroll = employees.filter((e: any) => e.userId && e.status === 'active');
  const crmUserById = new Map<string, any>((crmUsersQ.data ?? []).map((u: any) => [u.id, u]));
  const subs = subsQ.data ?? [];
  const debts = debtsQ.data ?? [];
  // QA 17.12.2026: раньше ошибка любого справочника заменяла всю страницу, и
  // до «Резервных копий» было не добраться — как раз когда что-то сломалось.
  // Теперь загрузка и ошибка — только во вкладке, которой нужны эти данные;
  // «Резервные копии» от справочников не зависят.
  type TabQuery = { isLoading: boolean; isError: boolean; refetch: () => Promise<unknown> };
  const tabQueries: TabQuery[] =
    activeTab === 'accounts' ? [accountsQ, balancesQ]
      : activeTab === 'categories' ? [categoriesQ]
        : activeTab === 'projects' ? [projectsQ]
          : activeTab === 'employees' ? [employeesQ]
            : activeTab === 'regular' ? [subsQ]
              : activeTab === 'debts' ? [debtsQ]
                : [];
  const tabLoading = tabQueries.some((q) => q.isLoading);
  const tabError = !tabLoading && tabQueries.some((q) => q.isError);
  const tabReady = !tabLoading && !tabError;

  // Выгрузка, импорт, восстановление и сброс — только основатель, не через
  // «Войти как» (11.12.2026, сервер проверяет то же самое).
  const isOwner = canSeeCeo(useAuthStore((s) => s.user));

  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const [modal, setModal] = useState<ReactNode>(null);
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);

  const invalidate = () => invalidateFinanceAll(qc);
  const empCategories = [...new Set(employees.map((e: any) => e.category).filter(Boolean))] as string[];

  function currentBalance(accountId: string): number {
    const row = balances?.perAccount?.find((p: any) => p.id === accountId);
    return row ? row.balance : 0;
  }

  async function toggleArchived(a: any) {
    if (!a.archived && !(await finConfirm(
      `Архивировать счёт «${a.name}»? Он исчезнет из карточек и селектов, операции и история останутся.`,
      { confirmLabel: 'Архивировать' },
    ))) return;
    try {
      await financeApi.updateAccount(a.id, { archived: !a.archived });
      invalidate();
    } catch (e: any) {
      toast.error(apiErr(e));
    }
  }

  async function exportData() {
    if (maintenanceBusy) return;
    setMaintenanceBusy(true);
    try {
      const dump = await financeApi.exportAll();
      downloadJson(dump, `fin-system-${todayISO()}.json`);
      setMsg('Файл выгружен ✓');
    } catch (e: any) {
      toast.error(apiErr(e));
    } finally {
      setMaintenanceBusy(false);
    }
  }

  async function importData(file: File) {
    if (maintenanceBusy) return;
    let data: any;
    try {
      data = JSON.parse(await file.text());
    } catch {
      toast.error('Некорректный JSON-файл');
      return;
    }
    if (!(await finConfirm(
      'Импорт полностью заменит текущие финансовые данные. Перед заменой система проверит файл и создаст страховочную копию.',
      { danger: true, confirmLabel: 'Импортировать' },
    ))) return;
    setMaintenanceBusy(true);
    try {
      await financeApi.importAll(data);
      setMsg('Импортировано ✓');
      invalidate();
    } catch (e: any) {
      toast.error(apiErr(e));
    } finally {
      setMaintenanceBusy(false);
    }
  }

  async function resetAll() {
    if (maintenanceBusy) return;
    if (!(await finConfirm('Очистить ВСЕ финансовые данные? Перед очисткой система создаст отдельный страховочный снимок, операции можно будет восстановить.', { danger: true, confirmLabel: 'Создать снимок и очистить' }))) return;
    setMaintenanceBusy(true);
    try {
      await financeApi.resetAll();
      invalidate();
      toast.success('Финансы очищены, страховочный снимок сохранён');
    } catch (e: any) {
      toast.error(apiErr(e));
    } finally {
      setMaintenanceBusy(false);
    }
  }

  async function del(fn: () => Promise<any>) {
    try {
      await fn();
      invalidate();
    } catch (e: any) {
      toast.error(apiErr(e));
    }
  }

  return (
    <div className="fin-root">
      <div className="page-head">
        <div><h1 className="flex"><FinIcon name="settings" size={22} /> Настройки</h1><p>Счета, справочники, снимки данных</p></div>
        {/* Решение владельца 02.01.2027: транспорт, инвентарь и активность ушли
            из меню финансов — открываются отсюда (и транспорт — с «Обзора»). */}
        <nav className="flex" aria-label="Другие страницы финансов">
          <Link className="btn ghost" to="/finance/transport"><FinIcon name="car" size={15} /> Транспорт</Link>
          <Link className="btn ghost" to="/finance/inventory"><FinIcon name="box" size={15} /> Инвентарь</Link>
          <Link className="btn ghost" to="/finance/activity"><FinIcon name="activity" size={15} /> Активность</Link>
        </nav>
      </div>

      <nav className="fin-settings-tabs" role="tablist" aria-label="Разделы настроек финансов">
        {SETTINGS_TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={activeTab === key}
            className={activeTab === key ? 'active' : ''} onClick={() => selectTab(key)}>{label}</button>
        ))}
      </nav>

      {tabLoading && <FinLoading />}
      {tabError && <FinLoadError onRetry={() => { void Promise.all(tabQueries.map((q) => q.refetch())); }} />}

      {tabReady && activeTab === 'accounts' && <>
      <div className="section-title">Счета и стартовые балансы</div>
      <div className="card">
        <p className="mini muted" style={{ marginTop: 0 }}>Стартовый баланс = сколько было на счёте на момент запуска. Текущий = старт + операции. Архивные счета скрыты из карточек и селектов.</p>
        {/* На телефоне таблица была шире экрана на 31 px — «В архив» обрезался
            справа (проверка 18.12.2026). Там каждый счёт — две строки, см. finance.css. */}
        <div className="table-wrap fin-table-embedded fin-accounts-table">
        <table>
          <thead><tr><th>Счёт</th><th className="num">Стартовый</th><th className="num">Текущий</th><th /></tr></thead>
          <tbody>
            {accounts.length === 0 && <tr><td colSpan={4} className="empty">Пусто</td></tr>}
            {accounts.map((a: any) => (
              <tr key={a.id} style={a.archived ? { opacity: .55 } : undefined}>
                <td data-label="Счёт">
                  <AccountLabel name={a.name} color={a.color} compact />
                  {a.archived && <span className="mini muted" style={{ marginLeft: 8 }}>архивный</span>}
                </td>
                <td className="num" data-label="Стартовый">
                  <StartBalanceEditor account={a} onSaved={invalidate} />
                </td>
                <td className="num" data-label="Текущий"><b>{money(currentBalance(a.id))}</b></td>
                <td className="num fin-acc-actions"><span className="row-actions">
                  <button className="btn ghost sm" aria-label={`Редактировать счёт «${a.name}»`} title={`Редактировать счёт «${a.name}»`} onClick={() => setModal(<AccountModal account={a} onClose={() => setModal(null)} />)}><FinIcon name="edit" size={15} /></button>
                  <button className="btn ghost sm" aria-label={`${a.archived ? 'Вернуть из архива' : 'Архивировать'} счёт «${a.name}»`} title={a.archived ? 'Вернуть из архива' : 'В архив'} onClick={() => toggleArchived(a)}>
                    <FinIcon name={a.archived ? 'undo' : 'archive'} size={15} />
                  </button>
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <button className="btn sm" style={{ marginTop: 12 }} onClick={() => setModal(<AccountModal onClose={() => setModal(null)} />)}><FinIcon name="plus" size={14} /> Счёт</button>
      </div>
      </>}

      {tabReady && activeTab === 'categories' &&
      <Directory title="Категории" items={categories}
        head={['Название', 'Тип']}
        cols={(c: any) => [<span className="flex" key="n"><CatIcon icon={c.icon} color={c.color} size={24} /> {c.name}</span>, TYPE_LABEL[c.type] ?? c.type]}
        onAdd={() => setModal(<CategoryModal onClose={() => setModal(null)} />)}
        onEdit={(c: any) => setModal(<CategoryModal category={c} onClose={() => setModal(null)} />)}
        canDelete={(c: any) => !c.builtin}
        addLabel="Добавить категорию"
        onDel={async (c: any) => (await finConfirm(`Удалить категорию «${c.name}»?`, { danger: true, confirmLabel: 'Удалить' })) && del(() => financeApi.removeCategory(c.id))} />}

      {tabReady && activeTab === 'projects' &&
      <Directory title="Проекты / клиенты" items={projects}
        head={['Название', 'Направление', 'Тариф', 'Статус']}
        // Лид и завершённый проект раньше подписывались «Активный» (27.11.2026).
        cols={(p: any) => [p.name, INCOME_GROUPS.find((g) => g.key === p.direction)?.label ?? p.direction, money(p.tariff), p.archived ? 'В архиве' : p.status === 'paused' ? 'На паузе' : p.status === 'lead' ? 'Лид' : p.status === 'done' ? 'Завершён' : 'Активный']}
        onAdd={() => setModal(<ProjectFormModal onClose={() => setModal(null)} />)}
        onEdit={(p: any) => setModal(<ProjectFormModal project={p} onClose={() => setModal(null)} />)}
        addLabel="Добавить проект"
        onDel={async (p: any) => (await finConfirm(`Переместить проект «${p.name}» в архив? Все операции и история оплат сохранятся.`, { confirmLabel: 'В архив' })) && del(() => financeApi.removeProject(p.id))} />}

      {tabReady && activeTab === 'employees' &&
      <Directory title="Сотрудники" items={employees}
        head={['Имя', 'Роль', 'Оклад', 'Статус']}
        cols={(e: any) => [
          // Без привязки к аккаунту человек не видит свою зарплату в профиле —
          // показываем это прямо в списке, иначе о проблеме узнаёшь от него.
          <span className="flex" key="n" style={{ alignItems: 'center', gap: 8 }}>
            {e.name}
            {!e.userId && e.status === 'active' && (
              <span className="mini" style={{ padding: '2px 7px', borderRadius: 6, background: 'rgba(238,152,13,0.14)', color: '#e0a458' }}>нет аккаунта</span>
            )}
          </span>,
          e.role || '—', money(e.salary), e.status === 'active' ? 'активный' : 'уволен']}
        onAdd={() => setModal(<EmployeeFormModal categories={empCategories} onClose={() => setModal(null)} />)}
        onEdit={(e: any) => setModal(<EmployeeFormModal employee={e} categories={empCategories} onClose={() => setModal(null)} />)}
        canDelete={(e: any) => e.status === 'active'}
        addLabel="Добавить сотрудника"
        onDel={async (e: any) => (await finConfirm(`Уволить сотрудника «${e.name}» сегодняшним числом? История зарплаты и операций сохранится.`, { confirmLabel: 'Уволить' })) && del(() => financeApi.removeEmployee(e.id))} />
      }
      {tabReady && activeTab === 'employees' && noPayroll.length > 0 && (
        <div className="card" style={{ marginTop: 12 }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Не видят свою зарплату — {noPayroll.length}</div>
          <div className="mini muted" style={{ marginBottom: 6 }}>
            У этих сотрудников в профиле «зарплата не привязана». Выберите их строку в ведомости и нажмите
            «Привязать» — или заведите новую строку, если человека в ведомости ещё нет.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {payrollOrder(noPayroll, freePayroll).map((u: any) => (
              <PayrollLinkRow key={u.id} user={u} free={freePayroll} taken={takenPayroll} userById={crmUserById}
                onCreate={() => setModal(<EmployeeFormModal initial={{ name: u.name, userId: u.id }} categories={empCategories} onClose={() => setModal(null)} />)} />
            ))}
          </div>
        </div>
      )}

      {tabReady && activeTab === 'regular' &&
      <Directory title="Аренда и подписки" items={subs}
        head={['Название', 'Тип', 'Сумма/мес', 'День оплаты']}
        cols={(s: any) => [s.name, s.kind === 'rent' ? 'Аренда' : 'Подписка', money(s.amount), s.dueDay ? `до ${s.dueDay}-го` : '—']}
        onAdd={() => setModal(<SubFormModal onClose={() => setModal(null)} />)}
        onEdit={(s: any) => setModal(<SubFormModal sub={s} onClose={() => setModal(null)} />)}
        addLabel="Добавить регулярный расход"
        onDel={async (s: any) => (await finConfirm(`Удалить «${s.name}»?`, { danger: true, confirmLabel: 'Удалить' })) && del(() => financeApi.removeSubscription(s.id))} />}

      {tabReady && activeTab === 'debts' &&
      // Только настоящие долги: кредиты и рассрочки банков — в «Рассрочках».
      <Directory title="Долги" items={debts.filter((d: any) => d.kind !== 'bank')}
        head={['Кому должны', 'Сумма', 'Осталось', 'Вернуть до']}
        cols={(d: any) => [d.name, money(d.totalAmount), money(Number(d.remaining) || 0), d.dueDate ? String(d.dueDate).slice(0, 10).split('-').reverse().join('.') : '—']}
        onAdd={() => setModal(<DebtFormModal onClose={() => setModal(null)} />)}
        onEdit={(d: any) => setModal(<DebtFormModal debt={d} onClose={() => setModal(null)} />)}
        addLabel="Добавить долг"
        onDel={async (d: any) => (await finConfirm(`Удалить долг «${d.name}»?`, { danger: true, confirmLabel: 'Удалить' })) && del(() => financeApi.removeDebt(d.id))} />}

      {activeTab === 'backups' && <>
      <BackupsSection isOwner={isOwner} />

      {!isOwner && <p className="mini muted">Скачать, загрузить, восстановить или очистить финансы может только основатель.</p>}

      {isOwner && <>
      <div className="section-title">Резервная копия (файл)</div>
      <div className="card flex" style={{ gap: 12, flexWrap: 'wrap' }}>
        <button className="btn" disabled={maintenanceBusy} onClick={exportData}><FinIcon name="download" size={16} /> Экспорт JSON</button>
        <button className="btn" disabled={maintenanceBusy} onClick={() => fileRef.current?.click()}><FinIcon name="upload" size={16} /> Импорт JSON</button>
        <input ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importData(f); e.target.value = ''; }} />
        {msg && <span className="pos mini">{msg}</span>}
      </div>

      <div className="section-title">Опасная зона</div>
      <div className="card fin-danger-zone">
        <div><b>Полная очистка финансов</b><p className="mini muted">Удалит текущие данные после создания страховочного снимка. Используйте только для полного перезапуска.</p></div>
        <button className="btn danger" disabled={maintenanceBusy} onClick={resetAll}>{maintenanceBusy ? 'Выполняется…' : 'Сбросить все данные'}</button>
      </div>
      </>}
      </>}

      {modal}
    </div>
  );
}

function downloadJson(data: any, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  // QA 17.12.2026: ссылка вне страницы и мгновенный revoke ломали скачивание
  // в Safari на iPhone и в Firefox — ссылку кладём в документ, а адрес файла
  // освобождаем через секунду, когда браузер уже начал загрузку.
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function StartBalanceEditor({ account, onSaved }: { account: any; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(account.startBalance ?? 0));
  const [busy, setBusy] = useState(false);
  // «3 500» и «1,234.56» (15.11.2026): общий разбор суммы; пусто — 0, как раньше.
  const parsed = value.trim() === '' ? 0 : parseAmount(value);
  const changed = Number.isFinite(parsed) && parsed !== Number(account.startBalance);

  function cancel() {
    setValue(String(account.startBalance ?? 0));
    setEditing(false);
  }

  async function save() {
    if (!changed || busy) return;
    if (!(await finConfirm(
      `Изменить стартовый баланс счёта «${account.name}» с ${money(account.startBalance)} на ${money(parsed)}? Это пересчитает исторические остатки.`,
      { confirmLabel: 'Изменить баланс' },
    ))) return;
    setBusy(true);
    try {
      await financeApi.updateAccount(account.id, { startBalance: parsed });
      onSaved();
      setEditing(false);
      toast.success('Стартовый баланс обновлён');
    } catch (e: any) {
      toast.error(apiErr(e));
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <button className="btn ghost sm fin-balance-edit" title="Изменить стартовый баланс" onClick={() => setEditing(true)}>
        {money(account.startBalance)} <FinIcon name="edit" size={13} />
      </button>
    );
  }
  return (
    <span className="fin-balance-editor">
      <input className="cell-input" style={{ width: 110, textAlign: 'right' }}
        autoFocus inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') cancel(); if (e.key === 'Enter') save(); }} />
      <button className="btn ghost sm" aria-label="Сохранить стартовый баланс" disabled={!changed || busy} onClick={save}><FinIcon name="check" size={14} /></button>
      <button className="btn ghost sm" aria-label="Отменить изменение" disabled={busy} onClick={cancel}><FinIcon name="close" size={14} /></button>
    </span>
  );
}

/** Снимки данных: ежедневный автобэкап 02:00 + ручные; восстановление обратимо
 *  (перед ним система сохраняет снимок pre_restore). */
function BackupsSection({ isOwner }: { isOwner: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading, isError, isFetching, refetch } = useQuery<any[]>({ queryKey: ['finance', 'backups'], queryFn: () => financeApi.backups() });
  const backups = data ?? [];
  // Ошибка — только если списка нет совсем; при неудачном обновлении
  // показываем уже загруженный список.
  const listFailed = isError && !data;
  const [busy, setBusy] = useState(false);

  const KIND_LABEL: Record<string, string> = {
    auto: 'авто',
    manual: 'ручной',
    pre_restore: 'перед восстановлением',
    pre_import: 'перед импортом',
    pre_reset: 'перед очисткой',
  };

  async function createSnapshot() {
    if (busy) return;
    setBusy(true);
    try {
      await financeApi.createBackup();
      qc.invalidateQueries({ queryKey: ['finance', 'backups'] });
      toast.success('Снимок создан');
    } catch (e: any) {
      toast.error(apiErr(e));
    } finally {
      setBusy(false);
    }
  }

  async function download(b: any) {
    try {
      const full = await financeApi.getBackup(b.id);
      downloadJson(full.data, `fin-backup-${String(b.createdAt).slice(0, 10)}.json`);
    } catch (e: any) {
      toast.error(apiErr(e));
    }
  }

  async function restore(b: any) {
    if (!(await finConfirm(
      `Восстановить данные из снимка от ${formatDate(String(b.createdAt).slice(0, 10))}? Текущее состояние сначала сохранится отдельным снимком.`,
      { danger: true, confirmLabel: 'Восстановить' },
    ))) return;
    if (busy) return;
    setBusy(true);
    try {
      await financeApi.restoreBackup(b.id);
      invalidateFinanceAll(qc);
      toast.success('Данные восстановлены');
    } catch (e: any) {
      toast.error(apiErr(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="section-title">Снимки данных</div>
      <div className="card">
        <p className="mini muted" style={{ marginTop: 0 }}>Автоснимок — каждый день в 02:00 (хранятся последние 30). Перед восстановлением текущее состояние сохраняется — операция обратима.</p>
        {/* QA 17.12.2026: при ошибке загрузки раньше писали «Снимков пока нет» —
            владелец мог решить, что копий нет вовсе. */}
        {isLoading ? <div className="mini muted">Загрузка…</div> : listFailed ? (
          <div className="flex" role="alert" style={{ gap: 10, flexWrap: 'wrap' }}>
            <span className="mini neg">Не удалось загрузить список снимков</span>
            <button type="button" className="btn sm" disabled={isFetching} onClick={() => { void refetch(); }}>
              {isFetching ? 'Загружаю…' : 'Повторить'}
            </button>
          </div>
        ) : backups.length === 0 ? (
          <div className="mini muted">Снимков пока нет — первый появится после 02:00 или по кнопке.</div>
        ) : (
          <div className="table-wrap" style={{ boxShadow: 'none', border: 'none' }}>
            <table>
              <thead><tr><th>Когда</th><th>Тип</th><th className="num">Операций</th><th /></tr></thead>
              <tbody>
                {backups.map((b: any) => (
                  <tr key={b.id}>
                    <td><b>{new Date(b.createdAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</b></td>
                    <td>{KIND_LABEL[b.kind] ?? b.kind}</td>
                    <td className="num">{b.stats?.transactions ?? '—'}</td>
                    <td className="num">{isOwner && <span className="row-actions">
                      <button className="btn ghost sm" aria-label={`Скачать снимок от ${formatDate(String(b.createdAt).slice(0, 10))}`} title="Скачать JSON" onClick={() => download(b)}><FinIcon name="download" size={15} /></button>
                      <button className="btn ghost sm" aria-label={`Восстановить снимок от ${formatDate(String(b.createdAt).slice(0, 10))}`} title="Восстановить из снимка" disabled={busy} onClick={() => restore(b)}><FinIcon name="undo" size={15} /></button>
                    </span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <button className="btn sm" style={{ marginTop: 12 }} disabled={busy} onClick={createSnapshot}><FinIcon name="plus" size={14} /> Создать снимок сейчас</button>
      </div>
    </>
  );
}

function Directory({ title, items, head, cols, onAdd, onEdit, onDel, canDelete, addLabel }: {
  title: string; items: any[]; head: string[]; cols: (x: any) => ReactNode[];
  onAdd: () => void; onEdit: (x: any) => void; onDel: (x: any) => void; canDelete?: (x: any) => boolean; addLabel: string;
}) {
  const [query, setQuery] = useState('');
  const visible = items.filter(item => Object.values(item).some(value => String(value ?? '').toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <>
      <div className="fin-directory-head">
        <div><div className="section-title">{title}</div><span className="mini muted">{visible.length} из {items.length}</span></div>
        <div className="flex"><input aria-label={`Поиск: ${title}`} placeholder="Поиск…" value={query} onChange={event => setQuery(event.target.value)} /><button className="btn primary sm" onClick={onAdd}><FinIcon name="plus" size={14} /> {addLabel}</button></div>
      </div>
      <div className="table-wrap fin-mobile-cards fin-settings-table">
        <table>
          <thead><tr>{head.map((h, i) => <th key={i} className={i > 0 ? 'num' : ''}>{h}</th>)}<th /></tr></thead>
          <tbody>
            {visible.length === 0 && <tr><td colSpan={head.length + 1} className="empty">{items.length ? 'Ничего не найдено' : 'Пусто'}</td></tr>}
            {visible.map((it: any) => (
              <tr key={it.id} onDoubleClick={() => onEdit(it)}>
                {cols(it).map((c, i) => <td data-label={head[i]} key={i} className={i > 0 ? 'num' : ''}>{i === 0 ? <b>{c}</b> : c}</td>)}
                <td data-label="Действия" className="num"><span className="row-actions">
                  <button className="btn ghost sm" aria-label={`Редактировать «${it.name}»`} title={`Редактировать «${it.name}»`} onClick={() => onEdit(it)}><FinIcon name="edit" size={15} /></button>
                  {(!canDelete || canDelete(it)) && (
                    <button className="btn ghost sm danger" aria-label={`Удалить или архивировать «${it.name}»`} title={`Удалить или архивировать «${it.name}»`} onClick={() => onDel(it)}><FinIcon name="trash" size={15} /></button>
                  )}
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Palette({ color, setColor }: { color: string; setColor: (c: string) => void }) {
  const colorNames = ['Синий', 'Фиолетовый', 'Зелёный', 'Бирюзовый', 'Жёлтый', 'Оранжевый', 'Красный', 'Розовый', 'Серый'];
  return (
    <div className="field"><label>Цвет</label>
      <div className="flex" role="radiogroup" aria-label="Цвет счёта" style={{ flexWrap: 'wrap' }}>
        {COLOR_PALETTE.map((c, index) => (
          <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={colorNames[index] || `Цвет ${index + 1}`} title={colorNames[index] || c} onClick={() => setColor(c)}
            style={{ width: 26, height: 26, borderRadius: 7, background: c, cursor: 'pointer', border: color === c ? '2px solid var(--text)' : '2px solid transparent' }} />
        ))}
      </div>
    </div>
  );
}

function AccountModal({ account, onClose }: { account?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState(account?.kind ?? 'bank');
  const [color, setColor] = useState(account?.color ?? COLOR_PALETTE[0]);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const p = { name: name.trim(), kind, color };
      if (account) await financeApi.updateAccount(account.id, p);
      else await financeApi.createAccount({ ...p, startBalance: 0 });
      invalidateFinanceAll(qc);
      onClose();
    } catch (e: any) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }
  return (
    <FinModal title={account ? 'Счёт' : 'Новый счёт'} onClose={onClose} width={440}
      footer={<>
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!name.trim() || busy} onClick={save}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>
      </>}>
      <div className="field"><label>Название</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label>Тип</label>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="bank">Банк</option><option value="cash">Наличные</option><option value="savings">Накопления</option>
        </select>
      </div>
      <Palette color={color} setColor={setColor} />
    </FinModal>
  );
}

function CategoryModal({ category, onClose }: { category?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(category?.name ?? '');
  const [type, setType] = useState(category?.type ?? 'expense');
  const [color, setColor] = useState(category?.color ?? COLOR_PALETTE[4]);
  const [icon, setIcon] = useState<string>(category?.icon ?? 'box');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const p = { name: name.trim(), type, color, icon };
      if (category) await financeApi.updateCategory(category.id, p);
      else await financeApi.createCategory(p);
      invalidateFinanceAll(qc);
      onClose();
    } catch (e: any) {
      toast.error(apiErr(e));
      setBusy(false);
    }
  }
  return (
    <FinModal title={category ? 'Категория' : 'Новая категория'} onClose={onClose} width={440}
      footer={<>
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!name.trim() || busy} onClick={save}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>
      </>}>
      <div className="field"><label>Название</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Реклама, Транспорт, Налоги…" /></div>
      <div className="field"><label>Тип</label>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="income">Доход</option><option value="expense">Расход</option>
          <option value="saving">Накопление</option>
        </select>
      </div>
      <Palette color={color} setColor={setColor} />
      <IconPicker icon={icon} setIcon={setIcon} color={color} />
    </FinModal>
  );
}

function IconPicker({ icon, setIcon, color }: { icon: string; setIcon: (v: string) => void; color: string }) {
  return (
    <div className="field"><label>Иконка</label>
      <div className="flex" style={{ flexWrap: 'wrap', gap: 8 }}>
        {PICKER_ICONS.map((n) => (
          <button key={n} type="button" onClick={() => setIcon(n)}
            title={n} aria-pressed={icon === n}
            className={`fin-icon-choice${icon === n ? ' active' : ''}`}>
            <CatIcon icon={n} color={color} size={30} />
          </button>
        ))}
      </div>
    </div>
  );
}
