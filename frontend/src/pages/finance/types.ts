// Базовые типы раздела «Финансы» — форма данных, которую отдаёт бэкенд.
// Поля в основном optional: страницы исторически работали с any, типы
// вводятся постепенно (новый код — типизированный, старый мигрирует по мере правок).

export interface FinAccount {
  id: string;
  name: string;
  key?: string | null;
  startBalance?: number;
  color?: string | null;
  kind?: 'bank' | 'cash' | 'savings' | string | null;
  archived?: boolean;
  position?: number;
}

export interface FinCategory {
  id: string;
  name: string;
  type: 'income' | 'expense' | 'transfer' | 'saving' | string;
  key?: string | null;
  builtin?: boolean;
  icon?: string | null;
  color?: string | null;
}

export interface FinProject {
  id: string;
  name: string;
  direction: 'smm' | 'development' | 'design' | 'maintenance' | string;
  tariff?: number;
  contractDate?: string | null;
  cycleAnchor?: string | null;
  archived?: boolean;
  multiMonth?: boolean;
  retentionMonths?: number | null;
  status?: 'lead' | 'active' | 'done' | 'archived' | string;
  note?: string | null;
  // SMM: первый неполный месяц и день, когда ждём деньги (18.12.2026).
  // Все три пусты — суммы и сроки как раньше.
  /** «Ждём первую оплату» ('YYYY-MM-DD'); пусто — день договора. */
  firstDueDate?: string | null;
  /** Сумма за первый неполный месяц (месяц договора); пусто — полный тариф. */
  firstPeriodAmount?: number | null;
  /** «Дальше ждём оплату N-го числа каждого месяца» (1..31); пусто — от даты прошлой оплаты. */
  payDay?: number | null;
}

export interface FinEmployee {
  id: string;
  name: string;
  role?: string | null;
  /** Учётная запись в CRM: по ней сотрудник видит свою ЗП в профиле. */
  userId?: string | null;
  category?: string | null;
  salary?: number;
  salaryHistory?: Record<string, number> | null;
  advance?: number;
  bonuses?: Record<string, number> | null;
  hireDate?: string | null;
  terminationDate?: string | null;
  status?: 'active' | 'fired' | string;
}

export interface FinSubscription {
  id: string;
  name: string;
  kind?: 'rent' | 'subscription' | string;
  amount?: number;
  active?: boolean;
  dueDay?: number | null;
  dueDate?: string | null;
  endDate?: string | null;
  paidMarks?: Array<{ ym: string; date: string }> | null;
}

export interface FinDebt {
  id: string;
  name: string;
  counterparty?: string | null;
  totalAmount?: number;
  monthlyPayment?: number;
  paidBefore?: number;
  remaining?: number;
  dueDay?: number | null;
  note?: string | null;
  /** 'bank' — кредит или рассрочка банка («Рассрочки»), иначе настоящий долг. */
  kind?: 'debt' | 'bank';
  /** «Вернуть до» (YYYY-MM-DD) — у настоящего долга, необязательно. */
  dueDate?: string | null;
  /** Уже отдали через «Отдать» / журнал (без paidBefore). */
  paid?: number;
}

/** Карточка долга на странице «Долги» (31.10.2026). */
export interface FinDebtRow extends FinDebt {
  totalAmount: number;
  paidBefore: number;
  paid: number;
  remaining: number;
  closed: boolean;
  overdue: boolean;
  payments: Array<{ txId: string; date: string; amount: number; account: string | null }>;
  tranches: Array<{ id: string; date: string; amount: number }>;
  unplanned: number;
}

export interface FinAsset {
  id: string;
  name: string;
  category?: string | null;
  purchaseDate?: string | null;
  price?: number;
  serviceMonths?: number;
  status?: 'in_use' | 'repair' | 'written_off' | 'sold' | string;
  assignee?: string | null;
  serial?: string | null;
  warrantyUntil?: string | null;
  note?: string | null;
  // Расчётные поля бэка (decorateAsset):
  residual?: number;
  monthlyDep?: number;
  wornOut?: boolean;
}

/** Decorated-транзакция (listTransactions/overview): имена справочников уже внутри. */
export interface FinTx {
  id: string;
  /** Архивные строки из внешнего учёта доступны для просмотра, но не
   *  редактируются и не участвуют в текущем остатке счетов. */
  source?: string | null;
  externalId?: string | null;
  imported?: boolean;
  affectsBalance?: boolean;
  date: string;
  type: 'income' | 'expense' | 'transfer' | 'saving' | string;
  amount: number;
  status?: string;
  comment?: string | null;
  legacyDescription?: string | null;
  counterparty?: string | null;
  legacyProject?: string | null;
  paymentMethod?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  categoryIcon?: string | null;
  categoryColor?: string | null;
  group?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  projectDirection?: string | null;
  projectTariff?: number | null;
  employeeId?: string | null;
  employeeName?: string | null;
  employeeRole?: string | null;
  employeeCategory?: string | null;
  recipientId?: string | null;
  recipientName?: string | null;
  salaryYm?: string | null;
  debtId?: string | null;
  debtName?: string | null;
  debtCounterparty?: string | null;
  subscriptionId?: string | null;
  subscriptionName?: string | null;
  subscriptionKind?: string | null;
  accountId?: string | null;
  accountName?: string | null;
  fromAccountId?: string | null;
  fromAccountName?: string | null;
  toAccountId?: string | null;
  toAccountName?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface FinBackupMeta {
  id: string;
  kind: 'auto' | 'manual' | 'pre_restore' | string;
  stats?: Record<string, number> | null;
  createdAt: string;
}
