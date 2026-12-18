// Журнал операций — общая таблица (порт fin-webrand/src/components/TxTable.tsx).
// txns — decorated-транзакции с бэка: имена счетов/категорий/проектов уже внутри.
import './finance.css';
import { money, formatDate, TYPE_LABEL } from './finlib';
import FinIcon, { CatIcon } from './FinIcon';
import { finConfirm } from './FinKit';
import type { FinTx } from './types';
import { AccountLabel } from './AccountIdentity';
import { firstLastName } from '@/lib/name';

export default function TxTable({ txns, onEdit, onDelete }: {
  txns: FinTx[];
  onEdit?: (t: FinTx) => void;
  onDelete?: (id: string) => void;
}) {
  if (txns.length === 0) {
    return <div className="card empty"><div className="big"><FinIcon name="wallet" size={30} /></div>Нет операций за период</div>;
  }

  const sign = (t: any) =>
    t.type === 'income' ? { s: '+', cls: 'pos' } : t.type === 'expense' ? { s: '−', cls: 'neg' } : { s: '', cls: 'muted' };

  const accountCell = (t: any) => {
    if (t.type === 'saving' && !t.fromAccountId && !t.toAccountId && t.accountId) {
      return <span className="fin-account-flow"><span>Историческое пополнение</span><FinIcon name="arrowRight" size={13} /><AccountLabel name={t.accountName} compact /></span>;
    }
    if (t.type === 'transfer' || t.type === 'saving') return <span className="fin-account-flow"><AccountLabel name={t.fromAccountName} compact /><FinIcon name="arrowRight" size={13} /><AccountLabel name={t.toAccountName} compact /></span>;
    return <AccountLabel name={t.accountName ?? t.fromAccountName ?? t.toAccountName} compact />;
  };

  // На телефоне — список по дням (08.11.2026): таблица обрезалась справа,
  // и сумм, счёта и клиента не было видно. Нажатие открывает операцию.
  const days: Array<{ date: string; items: any[] }> = [];
  for (const t of txns as any[]) {
    const last = days[days.length - 1];
    if (last && last.date === t.date) last.items.push(t);
    else days.push({ date: t.date, items: [t] });
  }
  const dayLabel = (iso: string) => {
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d.getTime())) return iso;
    return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}, ${d.toLocaleDateString('ru-RU', { weekday: 'short' })}`;
  };
  // Сотрудник — имя без отчества (18.12.2026).
  const emp = (t: any) => (t.employeeName ? firstLastName(t.employeeName) : t.employeeName);
  const who = (t: any) => t.projectName ?? emp(t) ?? t.debtName ?? null;
  const shortAccount = (t: any) => (t.type === 'transfer' || t.type === 'saving')
    ? [t.fromAccountName, t.toAccountName].filter(Boolean).join(' → ')
    : (t.accountName ?? t.fromAccountName ?? t.toAccountName ?? '');

  return (
    <>
    <div className="fin-tx-mlist">
      {days.map(day => (
        <div key={day.date} className="fin-tx-mday-block">
          <div className="fin-tx-mday">{dayLabel(day.date)}</div>
          <div className="fin-tx-mgroup">
            {day.items.map((t: any) => {
              const sg = sign(t);
              const title = t.type === 'transfer' ? 'Перевод' : t.type === 'saving' ? 'Накопления' : (t.categoryName ?? 'Без категории');
              const sub = who(t) ?? t.comment ?? '';
              return (
                <button key={t.id} type="button" className="fin-tx-mrow" onClick={() => onEdit?.(t)}>
                  {t.type === 'transfer' || t.type === 'saving'
                    ? <CatIcon icon={t.type === 'saving' ? 'piggy' : 'transactions'} color={t.type === 'saving' ? 'var(--violet)' : 'var(--accent)'} size={26} />
                    : <CatIcon icon={t.categoryIcon} color={t.categoryColor} size={26} />}
                  <span className="tx"><b>{title}</b>{sub && <span>{sub}</span>}</span>
                  <span className={'am ' + sg.cls}>{sg.s} {money(t.amount).replace('+', '')}<small>{shortAccount(t)}</small></span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
    <div className="table-wrap fin-tx-table">
      <table>
        <thead>
          <tr>
            <th style={{ width: 112 }}>Дата</th>
            <th style={{ width: 96 }}>Тип</th>
            <th style={{ minWidth: 220 }}>Статья / описание</th>
            <th style={{ minWidth: 130 }}>Счёт</th>
            <th style={{ minWidth: 130 }}>Клиент</th>
            <th className="num" style={{ width: 120 }}>Сумма</th>
            {(onEdit || onDelete) && <th style={{ width: 84 }} />}
          </tr>
        </thead>
        <tbody>
          {txns.map((t: any) => {
            const sg = sign(t);
            return (
              <tr key={t.id} onDoubleClick={() => onEdit?.(t)}>
                <td className="muted">{formatDate(t.date)}</td>
                <td><span className={'badge ' + t.type}>{TYPE_LABEL[t.type]}</span></td>
                <td>
                  <div className="flex">
                    {t.type === 'transfer' || t.type === 'saving'
                      ? <CatIcon icon={t.type === 'saving' ? 'piggy' : 'transactions'} color={t.type === 'saving' ? 'var(--violet)' : 'var(--accent)'} size={26} />
                      : <CatIcon icon={t.categoryIcon} color={t.categoryColor} size={26} />}
                    <div>
                      <div>{t.categoryName ?? (t.type === 'transfer' ? 'Перевод' : '—')}</div>
                      {t.comment && <div className="mini muted">{t.comment}</div>}
                    </div>
                  </div>
                </td>
                <td className="muted">{accountCell(t)}</td>
                <td className="muted">{t.projectName ?? emp(t) ?? t.debtName ?? '—'}</td>
                <td className={'num ' + sg.cls} style={{ fontWeight: 600 }}>{sg.s} {money(t.amount).replace('+', '')}</td>
                {(onEdit || onDelete) && (
                  <td className="num">
                    <span className="row-actions">
                      {/* QA 17.12.2026: кнопка-значок без подписи — экранный диктор читал «кнопка». */}
                      {onEdit && <button className="btn ghost sm" aria-label="Изменить операцию" title="Изменить операцию" onClick={() => onEdit(t)}><FinIcon name="edit" size={15} /></button>}
                      {onDelete && (
                        <button
                          className="btn ghost sm danger"
                          aria-label="Отменить операцию"
                          title="Отменить операцию"
                          onClick={async () => (
                            await finConfirm(
                              'Отменить операцию? Она останется в журнале аудита, а балансы счетов пересчитаются.',
                              { danger: true, confirmLabel: 'Отменить операцию' },
                            )
                          ) && onDelete(t.id)}
                        >
                          <FinIcon name="undo" size={15} />
                        </button>
                      )}
                    </span>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </>
  );
}
