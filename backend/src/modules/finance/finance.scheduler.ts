import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { FinancePlannedPayment } from './entities/finance-planned-payment.entity';
import { FinanceProject } from './entities/finance-project.entity';
import { FinanceSubscription } from './entities/finance-subscription.entity';
import { FinanceEmployee } from './entities/finance-employee.entity';
import { FinanceTransaction, FinanceTxType } from './finance-transaction.entity';
import { FinanceInstallment } from './entities/finance-installment.entity';
import { capParts, deductionParts, schedule as installmentSchedule, sumParts } from './installments.logic';
import { User } from '../users/user.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification.entity';
import { TelegramService } from '../telegram/telegram.service';
import { hasGrant } from '../auth/permissions';
import {
  isEarningFinanceProject,
  isPostedFinanceTransactionAsOf,
  remainingFinanceAmount,
  salaryForFinanceMonth,
  workedInFinanceMonth,
} from './finance-calculations';
import { payScope } from '../smm-control/smm-payments.logic';
import { escapeHtml } from '../../common/html-escape';
import { CrmFeedbackService } from '../crm-feedback/crm-feedback.service';
import { reportFinanceCronFailure } from './cron-failure';

const SMM_LINK = '/finance/income/smm';
const SUBS_LINK = '/finance/expense/rent_subs';
const SALARY_LINK = '/finance/expense/salary';
const INSTALLMENTS_LINK = '/finance/expense/installments';
/** Страница направления дохода — для ссылки из напоминания об оплате. */
function directionLink(direction?: string | null): string {
  return ['smm', 'development', 'design', 'maintenance'].includes(direction || '') ? `/finance/income/${direction}` : SMM_LINK;
}
/** За сколько дней до срока начинать напоминать. */
const REMIND_BEFORE_DAYS = 3;
/** Сколько просроченных оплат перечислять менеджеру в утреннем списке. */
const MANAGER_LATE_MAX = 5;
/** Числа месяца, по которым напоминаем о невыплаченной ЗП. */
const SALARY_REMIND_DAYS = [10, 15, 20, 25];
const MONTHS_RU_PREP_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

/** Сегодняшняя дата по Душанбе — сервер (Railway) живёт в UTC. */
function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());
}

function addDays(iso: string, delta: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** Разница в днях: date − today (положительное — впереди). */
function daysUntil(today: string, date: string): number {
  return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
}

function formatRu(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

function fmtMoney(n: number): string {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n) || 0)} с.`;
}

/** Напоминания об оплатах проектов: срок второй части (15 дней после первой)
 *  и новый платёж цикла в день контракта. Получатели — все пользователи с
 *  доступом к финансам (founder/co_founder или грант finance.manage):
 *  колокольчик + сокет (NotificationsService) и Telegram, если привязан.
 *  Накануне и в день срока — ещё и ответственный менеджер клиента. */
@Injectable()
export class FinanceScheduler {
  private readonly logger = new Logger(FinanceScheduler.name);

  constructor(
    @InjectRepository(FinancePlannedPayment) private ppRepo: Repository<FinancePlannedPayment>,
    @InjectRepository(FinanceProject) private projRepo: Repository<FinanceProject>,
    @InjectRepository(FinanceSubscription) private subRepo: Repository<FinanceSubscription>,
    @InjectRepository(FinanceEmployee) private empRepo: Repository<FinanceEmployee>,
    @InjectRepository(FinanceTransaction) private txRepo: Repository<FinanceTransaction>,
    @InjectRepository(User) private userRepo: Repository<User>,
    private notifications: NotificationsService,
    private telegram: TelegramService,
    // Последним и необязательным: тесты собирают планировщик по позициям.
    @InjectRepository(FinanceInstallment) private instRepo?: Repository<FinanceInstallment>,
    // QA 17.12.2026: журнал ошибок CRM — сбой напоминаний виден основателю.
    @Optional() private crmErrors?: CrmFeedbackService,
  ) {}

  /** Пользователи с доступом к разделу «Финансы». */
  private async financeUsers(): Promise<User[]> {
    const users = await this.userRepo.find({ where: { isActive: true, isBlocked: false } });
    return users.filter(u => hasGrant(u, 'finance.manage'));
  }

  /** Уведомить всех финансовых пользователей (дедуп по alertKey раз в сутки).
   *  Telegram шлём только когда уведомление реально создано — без спама. */
  async notifyFinanceUsers(opts: { title: string; message: string; alertKey: string; link?: string; dedupHours?: number }): Promise<number> {
    const users = await this.financeUsers();
    let sent = 0;
    for (const u of users) sent += await this.notifyUser(u.id, opts);
    return sent;
  }

  /** Одно напоминание одному сотруднику: колокольчик и Telegram. */
  private async notifyUser(userId: string, opts: { title: string; message: string; alertKey: string; link?: string; dedupHours?: number }): Promise<number> {
    try {
      const created = await this.notifications.createIfNotRecent({
        userId, type: NotificationType.PAYMENT_REMINDER,
        title: opts.title, message: opts.message, link: opts.link ?? SMM_LINK,
        data: { alertKey: opts.alertKey },
      }, opts.dedupHours ?? 20);
      if (!created) return 0;
      // Имена проектов, клиентов и сотрудников — пользовательский текст:
      // в HTML для Telegram только экранированными (15.11.2026), иначе «<» в
      // названии — ошибка 400 и сообщение молча теряется.
      this.telegram.sendToUser(userId, `💰 <b>${escapeHtml(opts.title)}</b>\n${escapeHtml(opts.message)}`).catch(() => {});
      return 1;
    } catch (e: any) {
      this.logger.warn(`finance notify failed for ${userId}: ${String(e?.message || e).slice(0, 120)}`);
      return 0;
    }
  }

  /**
   * Ответственный менеджер по продажам клиента «Финансов» (14.11.2026):
   * у SMM — менеджер связанного проекта CRM (smmData.salesManagerId, та же
   * связь, что у сроков на «Панели»), у остальных — назначенный в «Доходе».
   * Ссылка — карточка SMM-проекта или «Панель» с календарём денег.
   */
  private async clientManagers(clients: FinanceProject[]): Promise<Map<string, { userId: string; name: string; link: string }>> {
    const rows: Array<{ id: string; name: string; smmData: any; isArchived: boolean; status: string | null }> =
      await Promise.resolve()
        .then(() => this.projRepo.manager.query(
          `SELECT id, name, "smmData", COALESCE("isArchived", false) AS "isArchived", status
             FROM projects WHERE "projectType" = 'SMM'`,
        ))
        .catch((e: any) => { this.logger.warn(`smm projects for reminders failed: ${String(e?.message || e).slice(0, 120)}`); return []; });
    const projects = rows.map(p => ({
      id: p.id, name: p.name,
      financeProjectId: typeof p.smmData?.financeProjectId === 'string' ? p.smmData.financeProjectId : null,
      live: !p.isArchived && String(p.status) !== 'archived',
      managerId: typeof p.smmData?.salesManagerId === 'string' ? p.smmData.salesManagerId : null,
    }));
    const out = new Map<string, { userId: string; name: string; link: string }>();
    for (const [clientId, x] of payScope(projects, clients)) {
      if (!x.owner.current || !x.owner.live) continue;
      out.set(clientId, { userId: x.owner.current, name: x.name, link: x.projectId ? `/smm/projects/${x.projectId}` : '/' });
    }
    return out;
  }

  /** Цикл проекта оплачен полностью → сообщаем о следующем платеже. */
  async notifyCycleCompleted(project: FinanceProject, next: FinancePlannedPayment) {
    const when = next.dueDate ? ` к ${formatRu(next.dueDate)}` : '';
    await this.notifyFinanceUsers({
      title: 'Цикл оплачен — запланирован новый платёж',
      message: `${project.name}: услуги за период оплачены полностью. Следующий платёж ${fmtMoney(Number(next.amount))}${when}.`,
      alertKey: `fin-cycle-next:${project.id}:${next.ym}`,
      link: directionLink(project.direction),
    });
  }

  /** Ежедневно в 9:00 Душанбе: оплаты проектов, регулярные платежи и ЗП. */
  @Cron('0 9 * * *', { timeZone: 'Asia/Dushanbe' })
  async remindDuePayments() {
    try {
      const res = await this.runDueCheck();
      if (res.due > 0) this.logger.log(`finance reminders: due=${res.due}, notifications=${res.notified}`);
    } catch (e: any) {
      // QA 17.12.2026: в журнал ошибок CRM, а не только в лог сервера.
      await reportFinanceCronFailure(this.logger, this.crmErrors, 'reminders', 'напоминания в 09:00 не отправлены', e);
    }
  }

  /** Проверка сроков (вызывается кроном и вручную из контроллера).
   *  QA 17.12.2026: каждая проверка — в своём try/catch. Раньше сбой первой
   *  (оплаты проектов) молча отменял остальные: подписки, зарплату, паузы и
   *  рассрочки. Сбой — в журнал ошибок CRM; failed — какие проверки упали. */
  async runDueCheck(): Promise<{ due: number; notified: number; failed: string[] }> {
    const today = todayISO();
    let due = 0, notified = 0;
    const failed: string[] = [];
    const checks: Array<[string, string, () => Promise<{ due: number; notified: number }>]> = [
      ['projects', 'оплаты проектов', () => this.checkProjectPayments(today)],
      ['subscriptions', 'аренда и подписки', () => this.checkSubscriptionsDue(today)],
      ['salary', 'зарплата', () => this.checkSalaryDue(today)],
      ['paused', 'проекты на паузе', () => this.checkPausedRevisions(today)],
      ['installments', 'рассрочки', () => this.checkInstallmentsDue(today)],
    ];
    for (const [key, label, run] of checks) {
      try {
        const res = await run();
        due += res.due;
        notified += res.notified;
      } catch (e: any) {
        failed.push(label);
        await reportFinanceCronFailure(this.logger, this.crmErrors, `reminders/${key}`, `напоминания в 09:00 («${label}») не отправлены`, e);
      }
    }
    return { due, notified, failed };
  }

  /** Ревизия пауз: каждые 14 дней с даты постановки напоминаем уточнить у
   *  клиента, продолжает ли он, — чтобы «заморозка» не стала забвением. */
  private async checkPausedRevisions(today: string): Promise<{ due: number; notified: number }> {
    const paused = (await this.projRepo.find()).filter(p => !p.archived && p.status === 'paused' && p.pausedAt);
    let due = 0, notified = 0;
    for (const p of paused) {
      const days = daysUntil(p.pausedAt as string, today); // прошло дней с паузы
      if (days <= 0 || days % 14 !== 0) continue;
      due++;
      const weeks = Math.round(days / 7);
      notified += await this.notifyFinanceUsers({
        title: 'Проект на паузе — пора уточнить',
        message: `${p.name}: на паузе уже ${weeks} нед. (с ${formatRu(p.pausedAt as string)}, тариф ${fmtMoney(Number(p.tariff))}/мес). Уточните у клиента, продолжаем ли работу.`,
        alertKey: `fin-paused:${p.id}:${days}`,
        link: directionLink(p.direction),
      });
    }
    return { due, notified };
  }

  /** Ожидаемые оплаты проектов со сроком ≤ 3 дней или просроченные. */
  private async checkProjectPayments(today: string): Promise<{ due: number; notified: number }> {
    const horizon = addDays(today, REMIND_BEFORE_DAYS);
    const expected = await this.ppRepo.find({ where: { status: 'expected' } });
    const due = expected.filter(p => p.projectId && p.dueDate && p.dueDate <= horizon);
    if (!due.length) return { due: 0, notified: 0 };

    const projectList = await this.projRepo.find();
    const projects = new Map(projectList.map(p => [p.id, p]));
    // Менеджеру — накануне и в день срока, а просроченные — утренним
    // списком (15.11.2026); у кого есть «Финансы», тот уже получил
    // напоминание выше — второй раз не шлём.
    const near = due.some(pp => daysUntil(today, pp.dueDate as string) <= 1);
    const managers = near ? await this.clientManagers(projectList) : new Map<string, { userId: string; name: string; link: string }>();
    const users = managers.size ? await this.userRepo.find({ where: { isActive: true, isBlocked: false } }) : [];
    const activeIds = new Set(users.map(u => u.id));
    const financeIds = new Set(users.filter(u => hasGrant(u, 'finance.manage')).map(u => u.id));
    let eligibleDue = 0, notified = 0;
    /** Просроченные оплаты клиентов каждого менеджера — для одного списка. */
    const lateByManager = new Map<string, Array<{ name: string; amount: number; dueDate: string; days: number; link: string }>>();
    for (const pp of due) {
      const project = projects.get(pp.projectId as string);
      // Пауза: платежи заморожены — не напоминаем, пока проект не вернут.
      if (!project || !isEarningFinanceProject(project)) continue;
      eligibleDue++;
      const days = daysUntil(today, pp.dueDate as string);
      if (days < 0) {
        const owner = managers.get(project.id);
        if (owner && activeIds.has(owner.userId) && !financeIds.has(owner.userId)) {
          const list = lateByManager.get(owner.userId) || [];
          list.push({ name: owner.name, amount: Number(pp.amount) || 0, dueDate: pp.dueDate as string, days: -days, link: owner.link });
          lateByManager.set(owner.userId, list);
        }
      }
      const what = pp.partNo === 2 ? 'вторая часть' : 'платёж';
      const when = days > 0
        ? `срок ${formatRu(pp.dueDate as string)} — через ${days} дн.`
        : days === 0
          ? `срок сегодня (${formatRu(pp.dueDate as string)})`
          : `просрочен на ${-days} дн. (срок был ${formatRu(pp.dueDate as string)})`;
      notified += await this.notifyFinanceUsers({
        title: days < 0 ? 'Оплата просрочена' : 'Приближается срок оплаты',
        message: `${project.name}: ${what} ${fmtMoney(Number(pp.amount))} — ${when}`,
        alertKey: `fin-pp-due:${pp.id}`,
        link: directionLink(project.direction),
      });
      const mgr = days === 0 || days === 1 ? managers.get(project.id) : undefined;
      if (mgr && activeIds.has(mgr.userId) && !financeIds.has(mgr.userId)) {
        notified += await this.notifyUser(mgr.userId, {
          title: days === 0 ? 'Сегодня клиент должен оплатить' : 'Завтра клиент должен оплатить',
          message: `${mgr.name}: ${what} ${fmtMoney(Number(pp.amount))} — срок ${days === 0 ? 'сегодня' : 'завтра'} (${formatRu(pp.dueDate as string)}). Напомните клиенту.`,
          alertKey: `fin-pp-mgr:${pp.id}:${pp.dueDate}:${days}`,
          link: mgr.link,
        });
      }
    }
    notified += await this.notifyManagersLate(lateByManager, today);
    return { due: eligibleDue, notified };
  }

  /**
   * «Продажи, этап 2» (15.11.2026, SALES_SPEC §6): утром менеджеру по
   * продажам — короткий список просроченных оплат СВОИХ клиентов (тот же
   * ответственный, что у «Завтра/Сегодня клиент должен оплатить»): самые
   * давние первыми, до MANAGER_LATE_MAX строк и «…и ещё N». Одно сообщение
   * в день (alertKey с датой, дедуп 20 ч) — в колокольчик и Telegram.
   */
  private async notifyManagersLate(
    lateByManager: Map<string, Array<{ name: string; amount: number; dueDate: string; days: number; link: string }>>,
    today: string,
  ): Promise<number> {
    let notified = 0;
    for (const [userId, list] of lateByManager) {
      if (!list.length) continue;
      const sorted = [...list].sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, 'ru'));
      const total = Math.round(sorted.reduce((s, x) => s + x.amount, 0) * 100) / 100;
      const lines = sorted.slice(0, MANAGER_LATE_MAX)
        .map(x => `• ${x.name}: ${fmtMoney(x.amount)} — просрочено на ${x.days} дн. (срок ${formatRu(x.dueDate)})`);
      if (sorted.length > MANAGER_LATE_MAX) lines.push(`…и ещё ${sorted.length - MANAGER_LATE_MAX}`);
      notified += await this.notifyUser(userId, {
        title: `Просрочены оплаты клиентов: ${sorted.length}`,
        message: `${lines.join('\n')}\nВсего ${fmtMoney(total)}. Напомните клиентам.`,
        alertKey: `fin-pp-mgr-late:${userId}:${today}`,
        // Один клиент — сразу его проект; разные — «Панель» с календарём денег.
        link: sorted.every(x => x.link === sorted[0].link) ? sorted[0].link : '/',
      });
    }
    return notified;
  }

  /** Аренда/подписки с днём оплаты: не оплачено за месяц (ни операцией,
   *  ни отметкой) и срок ≤ 3 дней или прошёл. */
  private async checkSubscriptionsDue(today: string): Promise<{ due: number; notified: number }> {
    const ym = today.slice(0, 7);
    // Только позиции, живые в этом месяце (как «Расход» и «Планирование»):
    // закончившаяся подписка напоминала каждый день, будущая — заранее (14.11.2026).
    const live = (s: FinanceSubscription) => {
      const startYm = s.dueDate ? String(s.dueDate).slice(0, 7) : null;
      const endYm = s.endDate ? String(s.endDate).slice(0, 7) : null;
      return !(startYm && ym < startYm) && !(endYm && ym > endYm);
    };
    const subs = (await this.subRepo.find()).filter(s => s.active && s.dueDay && live(s));
    if (!subs.length) return { due: 0, notified: 0 };

    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const monthTx = await this.txRepo.find({
      where: { type: FinanceTxType.EXPENSE, date: Between(`${ym}-01`, `${ym}-${String(lastDay).padStart(2, '0')}`) } as any,
    });
    const paidBySubscription = new Map<string, number>();
    for (const tx of monthTx.filter(t =>
      t.subscriptionId && isPostedFinanceTransactionAsOf(t, today))) {
      paidBySubscription.set(
        tx.subscriptionId as string,
        (paidBySubscription.get(tx.subscriptionId as string) || 0) + Number(tx.amount),
      );
    }

    let due = 0, notified = 0;
    for (const s of subs) {
      if ((s.paidMarks || []).some(x => x.ym === ym)) continue;
      const remaining = remainingFinanceAmount(
        Number(s.amount),
        paidBySubscription.get(s.id) || 0,
      );
      if (remaining === 0) continue;
      const dueDate = `${ym}-${String(Math.min(s.dueDay as number, lastDay)).padStart(2, '0')}`;
      // Срок позже даты окончания — в этом месяце платить уже нечего.
      if (s.endDate && dueDate > String(s.endDate).slice(0, 10)) continue;
      const days = daysUntil(today, dueDate);
      if (days > REMIND_BEFORE_DAYS) continue;
      due++;
      const kindLabel = s.kind === 'rent' ? 'Аренда' : 'Подписка';
      const when = days > 0 ? `срок ${formatRu(dueDate)} — через ${days} дн.`
        : days === 0 ? `срок сегодня (${formatRu(dueDate)})`
        : `просрочена на ${-days} дн. (срок был ${formatRu(dueDate)})`;
      notified += await this.notifyFinanceUsers({
        title: days < 0 ? `${kindLabel} не оплачена` : `Приближается срок: ${kindLabel.toLowerCase()}`,
        message: `${s.name}: осталось ${fmtMoney(remaining)} из ${fmtMoney(Number(s.amount))} — ${when}`,
        alertKey: `fin-sub-due:${s.id}:${ym}`,
        link: SUBS_LINK,
      });
    }
    return { due, notified };
  }

  /** Невыплаченная ЗП: напоминаем 10/15/20/25 числа, пока «к выплате» > 0.
   *  Выплаченным считаем месячные расходы с employeeId — ручные операции
   *  «Зарплата» без сотрудника сюда не попадают (допустимая погрешность). */
  private async checkSalaryDue(today: string): Promise<{ due: number; notified: number }> {
    const day = Number(today.slice(8, 10));
    if (!SALARY_REMIND_DAYS.includes(day)) return { due: 0, notified: 0 };
    // 14.11.2026: ЗП за месяц M платят 10-го числа M+1 — значит 10/15/20/25
    // ноября напоминаем про ОКТЯБРЬ. Раньше проверялся текущий месяц: ноябрь
    // «не выплачен» всегда (его время не пришло), а долг за октябрь молчал.
    const [ty, tm] = today.slice(0, 7).split('-').map(Number);
    const prev = new Date(ty, tm - 2, 1);
    const ym = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    const emps = (await this.empRepo.find()).filter(e => workedInFinanceMonth(e, ym));
    if (!emps.length) return { due: 0, notified: 0 };

    // Операция без месяца начисления относится к нему по календарному месяцу
    // даты — так её считает ведомость (salaryTxForMonth) и история выплат
    // (15.11.2026; раньше здесь было окно «11-е M — 10-е M+1», и напоминание
    // расходилось с ведомостью). Новые выплаты всегда несут salaryYm.
    const from = `${ym}-01`;
    const to = `${ym}-${String(new Date(prev.getFullYear(), prev.getMonth() + 1, 0).getDate()).padStart(2, '0')}`;
    // Выплаты месяца НАЧИСЛЕНИЯ (salaryYm, с fallback на дату), без отменённых.
    const monthTx = (await this.txRepo.createQueryBuilder('t')
      .where('t.type = :type', { type: FinanceTxType.EXPENSE })
      .andWhere('t."employeeId" IS NOT NULL')
      .andWhere(`COALESCE(t.status,'completed') = 'completed'`)
      .andWhere('t.date <= :asOf', { asOf: today })
      .andWhere('(t."salaryYm" = :ym OR (t."salaryYm" IS NULL AND t.date BETWEEN :from AND :to))', { ym, from, to })
      .getMany());
    // Остаток к выплате: по каждому сотруднику, закрытые (снапшот) месяцы —
    // пропускаем; аванс/бонус уже входят в выплаты, обязательство = оклад +
    // бонус − штраф (помесячные мапы — «за месяц начисления»).
    const insts = this.instRepo ? await this.instRepo.find({ order: { createdAt: 'ASC' } }) : [];
    let toPay = 0;
    for (const e of emps) {
      if ((e.salarySnapshots || {})[ym]) continue;
      const empTx = monthTx.filter(t => t.employeeId === e.id);
      // Бонус НАКОПИТЕЛЬНЫЙ (выдаётся с зарплатой) — берём из журнала (bonuses),
      // а бонус-операции в «выплачено» не считаем (как в зарплатной таблице).
      // Как в сервисе: «Бонус …» и «Премия …» (раньше «Премия» шла в «выплачено»).
      const isBonusTx = (t: any) => /^(бонус|премия)(?:$|\s|[—–-])/i.test((t.comment || '').trim());
      const paidE = empTx.filter(t => !isBonusTx(t)).reduce((s, t) => s + Number(t.amount), 0);
      const bonus = Number((e.bonuses || {})[ym]) || 0;
      const fine = Number((e.fines || {})[ym]) || 0;
      const vacation = Number((e.vacations || {})[ym]) || 0;
      const owed = Math.max(0, salaryForFinanceMonth(e, ym) + bonus - fine - vacation);
      // Рассрочка удерживается из зарплаты — к выплате меньше на её сумму.
      const mine = insts.filter(i => i.employeeId === e.id);
      const installment = mine.length
        ? sumParts(capParts(deductionParts(mine, e.salarySnapshots, ym, m => workedInFinanceMonth(e, m)), owed))
        : 0;
      toPay += Math.max(0, owed - installment - paidE);
    }
    toPay = Math.round(toPay * 100) / 100;
    if (toPay <= 0) return { due: 0, notified: 0 };

    const notified = await this.notifyFinanceUsers({
      title: `Зарплата за ${MONTHS_RU_PREP_NOM[Number(ym.slice(5, 7)) - 1]} не выплачена полностью`,
      message: `К выплате осталось ${fmtMoney(toPay)} (фонд + бонусы − авансы − выплачено). День выплаты — 10-е число.`,
      alertKey: `fin-salary:${ym}:${day}`,
      link: SALARY_LINK,
    });
    return { due: 1, notified };
  }

  /** Рассрочки «платит отдельно» (27.10.2026): за день до даты — напоминание;
   *  дата прошла, а денег нет — напоминаем каждый день, пока владелец не
   *  отметит «получено». «Из зарплаты» не напоминаем: удерживается само. */
  private async checkInstallmentsDue(today: string): Promise<{ due: number; notified: number }> {
    if (!this.instRepo) return { due: 0, notified: 0 };
    const insts = (await this.instRepo.find()).filter(i => i.method === 'separate');
    if (!insts.length) return { due: 0, notified: 0 };
    const emps = new Map((await this.empRepo.find()).map(e => [e.id, e]));
    const tomorrow = addDays(today, 1);
    let due = 0, notified = 0;
    for (const i of insts) {
      const e = emps.get(i.employeeId);
      const who = e?.name || 'Сотрудник';
      const plan = installmentSchedule(i, e?.salarySnapshots, today, e ? (ym: string) => workedInFinanceMonth(e, ym) : undefined);
      const late = plan.filter(x => x.status === 'overdue');
      if (late.length) {
        due++;
        const sum = late.reduce((s, x) => s + x.outstanding, 0);
        notified += await this.notifyFinanceUsers({
          title: 'Просрочен платёж по рассрочке',
          message: `${who} — ${fmtMoney(sum)}, срок был ${formatRu(late[0].date)} (${i.name}). Отметьте в «Рассрочках», когда деньги придут.`,
          alertKey: `fin-inst-late:${i.id}:${today}`,
          link: INSTALLMENTS_LINK,
        });
      }
      const soon = plan.find(x => x.date === tomorrow && x.outstanding > 0);
      if (soon) {
        due++;
        notified += await this.notifyFinanceUsers({
          title: 'Завтра платёж по рассрочке',
          message: `${who} — ${fmtMoney(soon.outstanding)}, ${formatRu(soon.date)} (${i.name}).`,
          alertKey: `fin-inst-soon:${i.id}:${soon.ym}:${soon.date}`,
          link: INSTALLMENTS_LINK,
        });
      }
    }
    return { due, notified };
  }
}
