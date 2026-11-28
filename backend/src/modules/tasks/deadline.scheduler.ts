import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository, Between, LessThan, Not, In } from 'typeorm'
import { Task, TaskStatus, TASK_CLOSED_FOR_OVERDUE } from '../tasks/task.entity'
import { Employee } from '../employees/employee.entity'
import { User, UserRole } from '../users/user.entity'
import { NotificationsService } from '../notifications/notifications.service'
import { NotificationType } from '../notifications/notification.entity'
import { MailService } from '../mail/mail.service'
import { TelegramService } from '../telegram/telegram.service'
import { ActivityLog, ActivityAction } from '../activity-log/activity-log.entity'
import { TasksService } from './tasks.service'
import { escapeHtml } from '../../common/html-escape'

const STATUS_LABELS: Record<string, string> = {
  new: 'Новая',
  in_progress: 'В работе',
  review: 'На проверке',
  returned: 'Возвращена',
  done: 'Готово',
  cancelled: 'Отменена',
}

const PRIORITY_LABELS: Record<string, string> = {
  low: '🟢 Низкий',
  medium: '🟡 Средний',
  high: '🟠 Высокий',
  critical: '🔴 Критический',
}

const STATUS_ICON: Record<string, string> = {
  new: '🆕',
  in_progress: '⚙️',
  review: '🔍',
  returned: '↩️',
  done: '✅',
  cancelled: '⛔',
}

/**
 * Хвосты кронов по задачам, отключённых 27.06.2026 (495566d, переход на
 * Доску проектов): просрочки, дедлайны, итоги дня, «ожидает проверки».
 * Чистим только их типы и только созданное до отключения.
 *
 * Раньше на каждом старте шло DELETE по link LIKE /tasks% — и с каждой
 * выкладкой пропадали живые уведомления: задачи от руководителя,
 * комментарии, «через час», а «срок прошёл» по голосовым задачам слался
 * заново (его дедуп держится на этих строках). Новые уведомления сюда не
 * попадают по дате, так что запрос безопасен при любом числе рестартов.
 */
export const LEGACY_TASK_NOTIFICATIONS_SQL = `
  DELETE FROM notifications
  WHERE link LIKE '/tasks%'
    AND type::text IN ('task_overdue', 'deadline_approaching', 'deadline_tomorrow', 'daily_uncompleted', 'review_needed')
    AND "createdAt" < '2026-06-28'`

@Injectable()
export class DeadlineScheduler implements OnModuleInit {
  private readonly logger = new Logger(DeadlineScheduler.name)

  /** Run a one-shot cleanup at boot so existing orphan notifications
   *  (created before the cascade-delete fix) get cleared without waiting
   *  for the daily cron. */
  async onModuleInit() {
    try {
      const removed = await this.cleanupOrphanTaskNotifications()
      if (removed > 0) this.logger.log(`Boot cleanup: removed ${removed} orphan task notifications`)
    } catch (e: any) {
      this.logger.warn(`Boot cleanup failed: ${e?.message}`)
    }
    // Хвосты отключённых кронов по задачам — только они (см. выше).
    try {
      const res = await this.taskRepo.manager.query(LEGACY_TASK_NOTIFICATIONS_SQL)
      const cnt = Array.isArray(res) ? Number(res[1] ?? 0) : 0
      if (cnt > 0) this.logger.log(`Removed ${cnt} obsolete task notifications`)
    } catch (e: any) {
      this.logger.warn(`Task-notifications cleanup failed: ${e?.message}`)
    }
  }

  constructor(
    @InjectRepository(Task) private taskRepo: Repository<Task>,
    @InjectRepository(Employee) private employeeRepo: Repository<Employee>,
    @InjectRepository(ActivityLog) private activityLogRepo: Repository<ActivityLog>,
    @InjectRepository(User) private userRepo: Repository<User>,
    private notificationsService: NotificationsService,
    private mailService: MailService,
    private telegramService: TelegramService,
    /** Повтор задач недели живёт в сервисе задач — расписание только
     *  дёргает его по понедельникам. Оба провайдера в одном модуле,
     *  кольцевой зависимости нет. */
    private tasksService: TasksService,
  ) {}

  // ── 1. Deadline reminder (daily at 9am) ───────────────────────────────────
  // ОТКЛЮЧЕНО: напоминания по задачам не шлём (решение владельца). @Cron снят.
  async notifyUpcomingDeadlines() {
    this.logger.log('Checking upcoming deadlines...')

    const now = new Date()
    const in3days = new Date(now)
    in3days.setDate(in3days.getDate() + 3)
    in3days.setHours(23, 59, 59, 999)

    const tomorrow = new Date(now)
    tomorrow.setHours(0, 0, 0, 0)

    const allTasks = await this.taskRepo.find({
      where: {
        deadline: Between(tomorrow, in3days),
        status: Not(In([TaskStatus.DONE, TaskStatus.CANCELLED])),
      },
      relations: ['assignee', 'project'],
    })
    // КП-задачи не рассылаем напоминаниями — они живут только в Онбординге.
    const tasks = allTasks.filter(t => (t as any).originStage !== 'kp_creation')

    let sent = 0
    for (const task of tasks) {
      if (!task.assigneeId || !task.assignee) continue

      const deadlineDate = new Date(task.deadline)
      const msLeft = deadlineDate.getTime() - now.getTime()
      const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24))
      if (daysLeft < 1 || daysLeft > 3) continue

      const deadlineStr = deadlineDate.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
      const projectName = task.project?.name || '—'

      const type = daysLeft === 1 ? NotificationType.DEADLINE_TOMORROW : NotificationType.DEADLINE_APPROACHING

      await this.notificationsService.create({
        userId: task.assigneeId,
        type,
        title: `⏰ Дедлайн через ${daysLeft} ${daysLeft === 1 ? 'день' : 'дня'}`,
        message: `Задача "${task.title}" — дедлайн ${deadlineStr}`,
        link: `/tasks/${task.id}`,
      })

      if (task.assignee.email) {
        await this.mailService.sendDeadlineReminder(
          task.assignee.email,
          task.assignee.name,
          task.title,
          task.id,
          projectName,
          deadlineStr,
          daysLeft,
        )
      }

      // Название и проект — пользовательский текст: в HTML Telegram только
      // через escapeHtml (15.11.2026), иначе «<» в названии ронял сообщение.
      const tgText = `⏰ <b>Напоминание о дедлайне</b>\n\nЗадача: <b>${escapeHtml(task.title)}</b>\nПроект: ${escapeHtml(projectName)}\nДедлайн: <b>${deadlineStr}</b>\nОсталось: <b>${daysLeft} ${daysLeft === 1 ? 'день' : 'дня'}</b>`
      await this.telegramService.sendToUser(task.assigneeId, tgText)

      sent++
    }

    this.logger.log(`Sent ${sent} deadline reminders`)
  }

  // ── 2. Overdue tasks (daily at 18:00 Dushanbe) ────────────────────────────
  // ОТКЛЮЧЕНО: задачные просрочки не рассылаем. @Cron снят.
  async notifyOverdueTasks() {
    this.logger.log('Checking overdue tasks...')

    const now = new Date()
    const overdueRaw = await this.taskRepo.find({
      where: {
        deadline: LessThan(now),
        // Задача в review/approved/published уже не overdue для исполнителя.
        status: Not(In(TASK_CLOSED_FOR_OVERDUE)),
      },
      relations: ['assignee', 'project', 'project.manager'],
    })
    const overdue = overdueRaw.filter(t => (t as any).originStage !== 'kp_creation')

    // Получатели эскалации просрочек: руководитель СММ
    // (основателя по требованию исключили).
    const escalationRecipients = await this.userRepo.find({ where: [
      { role: UserRole.SMM_DIRECTOR, isActive: true },
    ] })

    let sent = 0
    let escalated = 0

    for (const task of overdue) {
      if (!task.assigneeId) continue

      const daysOverdue = Math.max(1, Math.floor((now.getTime() - new Date(task.deadline).getTime()) / 86400000))
      const deadlineStr = new Date(task.deadline).toLocaleDateString('ru-RU')
      const taskLink = `/tasks/${task.id}`
      const projectName = task.project?.name || '—'
      const assigneeName = task.assignee?.name || 'без исполнителя'
      const statusLabel = `${STATUS_ICON[task.status] || ''} ${STATUS_LABELS[task.status] || task.status}`
      const priorityLabel = PRIORITY_LABELS[task.priority] || ''
      const loggedHours = Number(task.loggedHours || 0)
      const daysWord = daysOverdue === 1 ? 'день' : daysOverdue < 5 ? 'дня' : 'дней'

      // Skip email/TG spam for very long overdue — keep only in-app after 14 days
      const sendExternal = daysOverdue <= 14

      // Common Telegram detail block (re-used per recipient)
      const detailBlock =
        `📝 <b>${escapeHtml(task.title)}</b>\n` +
        `📁 Проект: ${escapeHtml(projectName)}\n` +
        `📊 Статус: ${statusLabel}\n` +
        `🎯 Приоритет: ${priorityLabel}\n` +
        `⏱ Залогировано: <b>${loggedHours}ч</b>\n` +
        `📅 Дедлайн был: <b>${deadlineStr}</b>\n` +
        `🔥 Просрочено: <b>${daysOverdue} ${daysWord}</b>`

      // ── Notify ASSIGNEE ─────────────────────────────────────────
      await this.notificationsService.create({
        userId: task.assigneeId,
        type: NotificationType.TASK_OVERDUE,
        title: '🔴 Задача просрочена',
        message: `"${task.title}" — ${daysOverdue} ${daysWord} · ${STATUS_LABELS[task.status]} · ${loggedHours}ч`,
        link: taskLink,
        data: { daysOverdue, taskId: task.id, status: task.status, priority: task.priority, loggedHours },
      })
      if (sendExternal && task.assignee?.email) {
        await this.mailService.sendOverdueTask(
          task.assignee.email, task.assignee.name,
          task.title, task.id, projectName, deadlineStr, daysOverdue, 'assignee',
          undefined, task.status, task.priority, loggedHours,
        )
      }
      if (sendExternal) {
        await this.telegramService.sendToUser(
          task.assigneeId,
          `🔴 <b>Ваша задача просрочена</b>\n\n${detailBlock}\n\n👉 ${this.telegramService.appUrl}${taskLink}`,
        )
      }

      // ── Notify PM ───────────────────────────────────────────────
      const pmId = task.project?.managerId
      if (pmId && pmId !== task.assigneeId) {
        await this.notificationsService.create({
          userId: pmId,
          type: NotificationType.TASK_OVERDUE,
          title: '🔴 Просрочка в команде',
          message: `${assigneeName} — "${task.title}" · ${daysOverdue} ${daysWord} · ${STATUS_LABELS[task.status]} · ${loggedHours}ч`,
          link: taskLink,
          data: { assigneeName, daysOverdue, taskId: task.id, status: task.status, priority: task.priority, loggedHours },
        })
        const pm = task.project?.manager
        if (sendExternal && pm?.email) {
          await this.mailService.sendOverdueTask(
            pm.email, pm.name,
            task.title, task.id, projectName, deadlineStr, daysOverdue, 'manager',
            assigneeName, task.status, task.priority, loggedHours,
          )
        }
        if (sendExternal) {
          await this.telegramService.sendToUser(
            pmId,
            `🔴 <b>Просрочка в команде</b>\n\n` +
            `👤 Исполнитель: <b>${escapeHtml(assigneeName)}</b>\n${detailBlock}\n\n👉 ${this.telegramService.appUrl}${taskLink}`,
          )
        }
      }

      // ── Эскалация (≥3 дней) руководителю СММ + организатору ─────
      if (daysOverdue >= 3 && daysOverdue <= 14) {
        for (const recipient of escalationRecipients) {
          if (recipient.id === task.assigneeId || recipient.id === pmId) continue
          await this.notificationsService.create({
            userId: recipient.id,
            type: NotificationType.TASK_OVERDUE,
            title: '⚠️ Серьёзная просрочка',
            message: `${assigneeName} — "${task.title}" (${projectName}) · ${daysOverdue} ${daysWord} · ${STATUS_LABELS[task.status]}`,
            link: taskLink,
            data: { assigneeName, projectName, daysOverdue, taskId: task.id, status: task.status, priority: task.priority, loggedHours, escalation: true },
          })
          if (recipient.email) {
            await this.mailService.sendOverdueTask(
              recipient.email, recipient.name,
              task.title, task.id, projectName, deadlineStr, daysOverdue, 'founder',
              assigneeName, task.status, task.priority, loggedHours,
            )
          }
          await this.telegramService.sendToUser(
            recipient.id,
            `⚠️ <b>Серьёзная просрочка</b>\n\n` +
            `👤 Исполнитель: <b>${escapeHtml(assigneeName)}</b>\n${detailBlock}\n\n👉 ${this.telegramService.appUrl}${taskLink}`,
          )
        }
        escalated++
      }

      sent++
    }

    this.logger.log(`Sent ${sent} overdue notifications, ${escalated} escalated to SMM-lead/organizer`)
  }

  // ── 3. Inactivity check ───────────────────────────────────────────────────
  // ОТКЛЮЧЕНО 28.11.2026: дата активности сотрудника нигде не обновляется, а
  // повтор не отсекался — уведомление уходило каждые 2 часа. Неактивность
  // ловит ежедневное «неактивен 2 дня» (risk-alerts) с защитой от повторов.
  // @Cron снят.
  async checkInactivity() {
    this.logger.log('Checking employee inactivity...')

    const threshold = new Date()
    threshold.setHours(threshold.getHours() - 24)

    // Find employees with lastActiveAt older than 24h or null (registered > 1 day ago)
    const inactive = await this.employeeRepo
      .createQueryBuilder('e')
      .leftJoin('e.user', 'u')
      .where('e.status = :status', { status: 'active' })
      .andWhere('u.isActive = true')
      .andWhere('(e.lastActiveAt IS NULL OR e.lastActiveAt < :threshold)', { threshold })
      .andWhere('u.createdAt < :threshold', { threshold })
      .leftJoinAndSelect('e.user', 'user')
      .getMany()

    for (const emp of inactive) {
      if (!emp.managerId || !emp.user) continue

      await this.notificationsService.create({
        userId: emp.managerId,
        type: NotificationType.INACTIVITY_24H,
        title: '⚠️ Сотрудник не активен',
        message: `${emp.fullName} не проявлял активности более 24 часов`,
        link: `/employees/${emp.id}`,
        data: { employeeId: emp.id, employeeName: emp.fullName },
      })
    }

    this.logger.log(`Inactivity check done, found ${inactive.length} inactive employees`)
  }

  // ── 4. Recalculate activity scores (daily at 23:50) ───────────────────────
  @Cron('50 23 * * *')
  async recalculateActivityScores() {
    this.logger.log('Recalculating activity scores...')

    const employees = await this.employeeRepo.find({
      where: { status: 'active' as any },
      relations: ['user'],
    })

    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

    for (const emp of employees) {
      if (!emp.userId) continue

      // Count positive actions in last 30 days
      const positiveActions = [
        ActivityAction.TASK_STATUS,
        ActivityAction.TASK_RESULT_SUBMIT,
        ActivityAction.TASK_REVIEW_APPROVE,
        ActivityAction.REPORT_CREATE,
        ActivityAction.FILE_UPLOAD,
      ]

      const negativeActions = [
        ActivityAction.TASK_REVIEW_RETURN,
      ]

      const positive = await this.activityLogRepo.count({
        where: {
          userId: emp.userId,
          action: In(positiveActions),
          createdAt: Between(thirtyDaysAgo, new Date()),
        },
      })

      const negative = await this.activityLogRepo.count({
        where: {
          userId: emp.userId,
          action: In(negativeActions),
          createdAt: Between(thirtyDaysAgo, new Date()),
        },
      })

      // Просрочки — задачи сотрудника с истёкшим дедлайном, ещё не закрытые.
      const overdueCount = await this.taskRepo.count({
        where: {
          assigneeId: emp.userId,
          deadline: LessThan(new Date()),
          status: Not(In(TASK_CLOSED_FOR_OVERDUE)),
        },
      })

      // Score formula: (positive * 10 - negative * 10 - overdue * 20) normalized to 0-100
      const rawScore = positive * 10 - negative * 10 - overdueCount * 20
      const score = Math.max(0, Math.min(100, rawScore))

      // Count completed and overdue tasks (denormalized)
      const tasksCompleted = await this.taskRepo.count({
        where: { assigneeId: emp.userId, status: TaskStatus.DONE },
      })

      await this.employeeRepo.update(emp.id, {
        activityScore: score,
        tasksCompleted,
        tasksOverdue: overdueCount,
      })
    }

    this.logger.log('Activity scores recalculated')
  }

  // ── 5–6. Напоминания об оплате по старым полям проекта — УДАЛЕНЫ ─────────
  // 14.11.2026: «Оплата через 2 недели после создания» (budget/paidAmount) и
  // «Сегодня следующая оплата» (nextPaymentDate + личная задача на 10:00).
  // Данные мёртвые: nextPaymentDate никто не пишет с 17.10.2026 (293b3d2 —
  // убрана таблица продаж), budget/paidAmount правятся только на старой
  // странице /projects/:id. Получатель — projects.salesManagerId, то есть
  // всегда менеджер продаж, а им такие напоминания больше не шлём: оплаты
  // клиентов приходят из «Финансов». Крон без timeZone к тому же срабатывал
  // в 14:00 по Душанбе.
  // ── 7. Daily 18:00 Dushanbe — remind PMs about uncompleted tasks ─────────
  // ОТКЛЮЧЕНО: переведено на Доску проектов. @Cron снят.
  async notifyDailyUncompleted() {
    this.logger.log('Daily 18:00 Dushanbe — collecting uncompleted tasks by project...')

    // "Today" in Dushanbe (UTC+5). Compute explicit window in UTC.
    const now = new Date()
    const dushanbeNow = new Date(now.getTime() + 5 * 60 * 60 * 1000)
    const yyyy = dushanbeNow.getUTCFullYear()
    const mm = dushanbeNow.getUTCMonth()
    const dd = dushanbeNow.getUTCDate()
    // 00:00 Dushanbe today  = yesterday 19:00 UTC
    const dayStart = new Date(Date.UTC(yyyy, mm, dd, 0, 0, 0) - 5 * 60 * 60 * 1000)
    // 23:59:59 Dushanbe today = today 18:59:59 UTC
    const dayEnd = new Date(Date.UTC(yyyy, mm, dd, 23, 59, 59, 999) - 5 * 60 * 60 * 1000)
    const dateStr = dushanbeNow.toLocaleDateString('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
    })

    // Include tasks overdue from earlier AND due today — as long as they weren't finished.
    // КП-задачи и задачи в проверочных статусах в сводку не включаем
    // (исполнитель уже отдал работу, мяч не у него).
    const allTasks = await this.taskRepo.find({
      where: {
        deadline: LessThan(dayEnd),
        status: Not(In(TASK_CLOSED_FOR_OVERDUE)),
      },
      relations: ['assignee', 'project', 'project.manager'],
    })
    const tasks = allTasks.filter(t => (t as any).originStage !== 'kp_creation')

    // Consider only tasks whose deadline is today in Dushanbe (not earlier ones — those
    // are handled by the daily overdue notifier). This job is the end-of-day verdict.
    const dueToday = tasks.filter(t => {
      const d = new Date(t.deadline)
      return d >= dayStart && d <= dayEnd
    })

    if (!dueToday.length) {
      this.logger.log('No uncompleted tasks today — staying silent')
      return
    }

    // Group by project manager
    const byManager = new Map<string, { managerId: string; managerEmail?: string; managerName?: string; projectName: string; items: typeof dueToday }>()
    for (const task of dueToday) {
      const pm = task.project?.manager
      if (!task.project || !pm?.id) continue
      const key = `${pm.id}:${task.project.id}`
      if (!byManager.has(key)) {
        byManager.set(key, {
          managerId: pm.id,
          managerEmail: pm.email,
          managerName: pm.name,
          projectName: task.project.name,
          items: [],
        })
      }
      byManager.get(key)!.items.push(task)
    }

    let sent = 0
    for (const group of byManager.values()) {
      const count = group.items.length
      const byStatus: Record<string, number> = {}
      let totalLogged = 0
      let critical = 0
      for (const t of group.items) {
        byStatus[t.status] = (byStatus[t.status] || 0) + 1
        totalLogged += Number(t.loggedHours || 0)
        if (t.priority === 'critical') critical++
      }
      const statusBreakdown = Object.entries(byStatus)
        .map(([s, n]) => `${STATUS_ICON[s] || '·'} ${STATUS_LABELS[s] || s}: <b>${n}</b>`).join(' · ')

      const visible = group.items.slice(0, 12)
      const overflow = count - visible.length
      const detailedLines = visible.map(t => {
        const prio = PRIORITY_LABELS[t.priority] || ''
        const status = `${STATUS_ICON[t.status] || ''} ${STATUS_LABELS[t.status] || t.status}`
        const hours = Number(t.loggedHours || 0)
        const hoursStr = hours > 0 ? ` · ⏱ ${hours}ч` : ''
        return `• <b>${escapeHtml(t.title)}</b>\n   👤 ${escapeHtml(t.assignee?.name || 'без исполнителя')} · ${status} · ${prio}${hoursStr}`
      }).join('\n')
      const overflowLine = overflow > 0 ? `\n…и ещё ${overflow}` : ''

      const shortMessage = `Проект "${group.projectName}" — не выполнено ${count} задач${count === 1 ? 'а' : ''} за сегодня`

      // In-app notification (+ realtime via gateway inside NotificationsService)
      await this.notificationsService.create({
        userId: group.managerId,
        type: NotificationType.DAILY_UNCOMPLETED,
        title: '📋 Итоги дня: невыполненные задачи',
        message: shortMessage + (critical > 0 ? ` · 🔴 ${critical} критич.` : ''),
        link: `/tasks?overdue=true`,
        data: { projectName: group.projectName, count, date: dateStr, byStatus, totalLogged, critical },
      })

      // Email
      if (group.managerEmail) {
        await this.mailService.sendDailyUncompletedSummary(
          group.managerEmail,
          group.managerName || 'Менеджер',
          group.projectName,
          group.items.map(t => ({
            id: t.id,
            title: t.title,
            assigneeName: t.assignee?.name || 'без исполнителя',
            status: t.status,
            priority: t.priority,
            loggedHours: Number(t.loggedHours || 0),
          })),
          dateStr,
        )
      }

      // Telegram — full detail
      const tgText =
        `📋 <b>Итоги дня — невыполненные задачи</b>\n\n` +
        `📁 Проект: <b>${escapeHtml(group.projectName)}</b>\n` +
        `📅 Дата: ${dateStr}\n` +
        `📊 Не выполнено: <b>${count}</b> · ⏱ потрачено ${totalLogged}ч` +
        (critical > 0 ? ` · 🔴 ${critical} критич.` : '') +
        `\n${statusBreakdown}\n\n` +
        `<b>Подробно:</b>\n${detailedLines}${overflowLine}\n\n` +
        `👉 ${this.telegramService.appUrl}/tasks?overdue=true`
      await this.telegramService.sendToUser(group.managerId, tgText)

      sent++
    }

    this.logger.log(`Daily 20:00 summary sent to ${sent} project manager(s)`)
  }

  // ── 6. Notify PM about IN_PROGRESS tasks stuck > 24h (daily at 10am) ─────────
  //  В упрощённой 4-статусной модели «на проверке» больше нет — берём
  //  все активные задачи которые не обновлялись > 24 часов и шлём PM
  //  напоминание разобраться.
  // ОТКЛЮЧЕНО: переведено на Доску проектов. @Cron снят.
  async notifyPendingReview() {
    this.logger.log('Checking stale in-progress tasks...')

    const oneDayAgo = new Date()
    oneDayAgo.setHours(oneDayAgo.getHours() - 24)

    const pendingReviewRaw = await this.taskRepo.find({
      where: {
        status: TaskStatus.IN_PROGRESS,
        updatedAt: LessThan(oneDayAgo),
      },
      relations: ['project', 'assignee'],
    })
    const pendingReview = pendingReviewRaw.filter(t => (t as any).originStage !== 'kp_creation')

    for (const task of pendingReview) {
      if (!task.project?.managerId) continue

      await this.notificationsService.create({
        userId: task.project.managerId,
        type: NotificationType.REVIEW_NEEDED,
        title: '🔍 Ожидает проверки',
        message: `Задача "${task.title}" ожидает проверки более 24 часов`,
        link: `/tasks/${task.id}`,
      })
    }

    this.logger.log(`Notified about ${pendingReview.length} long-pending reviews`)
  }

  // ── 9. Weekly digest (Monday 08:00 Dushanbe) ─────────────────────────────
  /** Every Monday 08:00 Dushanbe: for every active employee, send their weekly
   *  "what I did last 7 days" digest to them + to all admin/founder/PM users
   *  (one consolidated letter per recipient, employees grouped inside). */
  /**
   * Повторяющиеся задачи: по понедельникам создаём копии на новую неделю.
   * Раньше дайджеста — чтобы в сводке уже были задачи этой недели.
   */
  @Cron('10 6 * * 1', { timeZone: 'Asia/Dushanbe' })
  async weeklyRepeats() {
    try {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dushanbe' })
      const res = await this.tasksService.runWeeklyRepeats(today)
      if (res.created > 0) {
        this.logger.log(`Weekly repeats ${res.week}: создано ${res.created} из ${res.source}`)
      }
    } catch (e: any) {
      this.logger.warn(`Weekly repeats failed: ${e?.message}`)
    }
  }

  @Cron('0 8 * * 1', { timeZone: 'Asia/Dushanbe' })
  async weeklyDigest() {
    this.logger.log('Running weekly digest cron (Monday 08:00 Dushanbe)...')

    const now = new Date()
    const weekAgo = new Date(now.getTime() - 7 * 86400000)

    // Load all active employees with linked user
    const employees = await this.employeeRepo.find({
      where: { status: 'active' as any },
      relations: ['user'],
    })

    // Build per-employee weekly data: done tasks, total logged hours
    const rows = await Promise.all(employees.map(async emp => {
      if (!emp.userId) return null
      const doneTasks = await this.taskRepo
        .createQueryBuilder('t')
        .where('t.assigneeId = :uid', { uid: emp.userId })
        .andWhere('t.status = :s', { s: TaskStatus.DONE })
        .andWhere('t.reviewedAt >= :from', { from: weekAgo })
        .andWhere('t.reviewedAt <= :to', { to: now })
        .select(['t.id', 't.title', 't.loggedHours', 't.projectId'])
        .addSelect(['t.reviewedAt'])
        .getMany()
      const totalHours = doneTasks.reduce((s, t) => s + Number(t.loggedHours || 0), 0)
      return {
        employeeId: emp.id,
        userId: emp.userId,
        fullName: emp.fullName,
        email: emp.user?.email,
        doneCount: doneTasks.length,
        totalHours,
        tasks: doneTasks.map(t => ({ title: t.title, hours: Number(t.loggedHours || 0) })),
      }
    }))
    const stats = rows.filter((r): r is Exclude<typeof r, null> => r !== null)

    // ── 1. Send a personal summary to each employee (email + telegram + in-app)
    for (const row of stats) {
      if (row.doneCount === 0) continue // skip silent weeks
      const taskLines = row.tasks.slice(0, 10)
        .map(t => `• ${escapeHtml(t.title)}${t.hours > 0 ? ` (${t.hours}ч)` : ''}`)
        .join('\n')
      const overflow = row.tasks.length > 10 ? `\n…и ещё ${row.tasks.length - 10}` : ''

      await this.notificationsService.create({
        userId: row.userId,
        type: NotificationType.NEW_REPORT,
        title: '📅 Итоги недели',
        message: `Выполнено задач: ${row.doneCount} · Часов: ${row.totalHours}`,
        // Без ссылки (27.11.2026): страницы «Отчёты» в приложении нет, и
        // «Перейти» молча возвращало на главную.
      })
      if (row.email) {
        await this.mailService.sendWeeklyPersonalDigest(
          row.email, row.fullName, row.doneCount, row.totalHours, row.tasks,
        ).catch(() => {})
      }
      await this.telegramService.sendToUser(
        row.userId,
        `📅 <b>Итоги недели</b>\n\n` +
        `✅ Выполнено: <b>${row.doneCount}</b> задач\n` +
        `⏱ Часов: <b>${row.totalHours}</b>\n\n` +
        (taskLines ? `<b>Задачи:</b>\n${taskLines}${overflow}` : ''),
      ).catch(() => {})
    }

    // ── 2. Сводный недельный отчёт — админу и руководителю СММ
    // (основателя по требованию исключили).
    const supervisors = await this.userRepo.find({
      where: [
        { role: UserRole.ADMIN, isActive: true },
        { role: UserRole.SMM_DIRECTOR, isActive: true },
      ],
    })

    const teamData = stats
      .filter(s => s.doneCount > 0)
      .sort((a, b) => b.doneCount - a.doneCount)

    for (const sup of supervisors) {
      await this.notificationsService.create({
        userId: sup.id,
        type: NotificationType.NEW_REPORT,
        title: '📊 Недельный отчёт по команде',
        message: `Выполнено задач командой: ${teamData.reduce((s, r) => s + r.doneCount, 0)}`,
        // Без ссылки — страницы «Отчёты» нет (27.11.2026).
      })
      if (sup.email) {
        await this.mailService.sendWeeklyTeamDigest(
          sup.email, sup.name, teamData,
        ).catch(() => {})
      }
    }

    this.logger.log(`Weekly digest sent: ${stats.filter(r => r.doneCount > 0).length} employees, ${supervisors.length} supervisors`)
  }

  // ── 8. Cleanup orphan task notifications (daily at 03:00) ────────────────
  /** Removes notifications whose link points to a task that no longer exists.
   *  Returns the number of deleted rows. */
  async cleanupOrphanTaskNotifications(): Promise<number> {
    const result = await this.taskRepo.manager.query(`
      DELETE FROM notifications
      WHERE link LIKE '/tasks/%'
        AND NOT EXISTS (
          SELECT 1 FROM tasks t
          WHERE t.id::text = SUBSTRING(notifications.link FROM '/tasks/(.+)')
        )
    `)
    // pg driver returns [, count] for DELETE
    const count = Array.isArray(result) ? Number(result[1] ?? 0) : 0
    return count
  }

  @Cron('0 3 * * *')
  async dailyOrphanCleanup() {
    try {
      const removed = await this.cleanupOrphanTaskNotifications()
      this.logger.log(`Daily 03:00 cleanup: removed ${removed} orphan task notifications`)
    } catch (e: any) {
      this.logger.warn(`Daily orphan cleanup failed: ${e?.message}`)
    }
  }

  // ── 9. Birthday reminder (daily at 9:30am) ───────────────────────────────
  @Cron('30 9 * * *', { timeZone: 'Asia/Dushanbe' })
  async notifyUpcomingBirthdays() {
    this.logger.log('Checking upcoming birthdays...')

    // Find employees whose birthday is in 3 days
    const in3days = new Date()
    in3days.setDate(in3days.getDate() + 3)
    const targetMonth = in3days.getMonth() + 1
    const targetDay = in3days.getDate()

    const employees = await this.employeeRepo.find({
      where: { status: 'active' as any },
      relations: ['user'],
    })

    const birthdayEmployees = employees.filter(emp => {
      if (!emp.birthDate) return false
      const bd = new Date(emp.birthDate)
      return bd.getMonth() + 1 === targetMonth && bd.getDate() === targetDay
    })

    if (birthdayEmployees.length === 0) {
      this.logger.log('No upcoming birthdays in 3 days')
      return
    }

    // Кому слать о днях рождения: руководитель СММ
    // (основателя по требованию исключили).
    const leaders = await this.userRepo.find({
      where: [
        { role: UserRole.SMM_DIRECTOR, isActive: true },
      ],
    })

    const dateStr = in3days.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long' })

    for (const emp of birthdayEmployees) {
      const birthYear = new Date(emp.birthDate).getFullYear()
      const age = in3days.getFullYear() - birthYear

      for (const leader of leaders) {
        // In-app notification
        try {
          await this.notificationsService.create({
            userId: leader.id,
            type: 'birthday_reminder' as any,
            title: `🎂 День рождения через 3 дня`,
            message: `${emp.fullName} — ${dateStr}${age > 0 ? ` (${age} лет)` : ''}`,
            link: `/employees/${emp.id}`,
          })
        } catch {}

        // Email
        try {
          if (leader.email) {
            await this.mailService.sendGenericNotification(
              leader.email,
              leader.name,
              `🎂 День рождения сотрудника через 3 дня`,
              // bodyHtml экранирует вызывающий (15.11.2026).
              `<b>${escapeHtml(emp.fullName)}</b> отмечает день рождения <b>${dateStr}</b>${age > 0 ? ` (исполняется ${age} лет)` : ''}.<br/><br/>Должность: ${escapeHtml(emp.position || '—')}`,
            )
          }
        } catch {}

        // Telegram
        try {
          await this.telegramService.sendToUser(
            leader.id,
            `🎂 <b>День рождения через 3 дня</b>\n\n` +
            `👤 ${escapeHtml(emp.fullName)}\n` +
            `📅 ${dateStr}${age > 0 ? ` (${age} лет)` : ''}\n` +
            `💼 ${escapeHtml(emp.position || '—')}`,
          )
        } catch {}
      }
    }

    this.logger.log(`Birthday reminders sent for ${birthdayEmployees.length} employee(s) to ${leaders.length} leader(s)`)
  }
}
