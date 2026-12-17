// Отдельная страница сотрудника: полная история ЗП (ставка + выплаты по
// месяцам). Открывается кнопкой «Детальная информация» из ведомости.
import { useParams, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { financeApi } from '@/services/api.service';
import { useBackTarget } from '@/lib/navMemory';
import EmployeeSalaryHistory from './EmployeeSalaryHistory';
import FinIcon from './FinIcon';
import './finance.css';

export default function EmployeeSalaryPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const stateName: string | undefined = (location.state as any)?.name || undefined;
  // QA 17.12.2026: имя приходило только из перехода по кнопке — после
  // обновления страницы или по прямой ссылке было «Сотрудник». Берём его из
  // справочника сотрудников (тот же запрос и ключ, что в ведомости).
  const { data: employees } = useQuery<any[]>({
    queryKey: ['finref', 'employees'],
    queryFn: () => financeApi.employees(),
    enabled: !stateName,
  });
  const name = stateName || (employees ?? []).find((e: any) => e.id === id)?.name || 'Сотрудник';
  // «‹» — на шаг назад, а по прямой ссылке — в ведомость (08.11.2026).
  const back = useBackTarget('/finance/expense/salary', 'Ведомость');

  return (
    <div className="fin-root">
      <button type="button" className="back" onClick={() => back.go()}
        style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }}>
        <FinIcon name="chevronLeft" size={15} /> {back.label}
      </button>
      {id && <EmployeeSalaryHistory employeeId={id} name={name} onClose={() => back.go()} />}
    </div>
  );
}
