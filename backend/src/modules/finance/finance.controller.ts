import {
  Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, UseInterceptors, Request, Res,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { FinanceService } from './finance.service';
import { FinanceScheduler } from './finance.scheduler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/guards/roles.guard';
import { PermissionsGuard, RequirePerm } from '../auth/guards/permissions.guard';
import { FinanceAccessGuard, FinanceOwnerGuard } from './finance-access.guard';
import { UserRole } from '../users/user.entity';
import { CreateOperationDto } from './dto/create-operation.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { CreatePlannedPaymentDto } from './dto/create-planned-payment.dto';
import { CreateProjectStageDto, UpdateProjectStageDto } from './dto/project-stage.dto';
import { UpdatePlannedPaymentDto } from './dto/update-planned-payment.dto';
import { ReceivePlannedPaymentDto } from './dto/receive-planned-payment.dto';
import { PayNowDto } from './dto/pay-now.dto';
import { PrepaySmmDto } from './dto/prepay-smm.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { SetEmployeeBonusDto } from './dto/set-employee-bonus.dto';
import { AddDeductionDto, UpdateDeductionNoteDto, RemoveDeductionQueryDto } from './dto/deduction.dto';
import { VacationHintDto, VacationPreviewQueryDto } from './dto/vacation-hint.dto';
import { CreateAssetDto, UpdateAssetDto } from './dto/asset.dto';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { UpdateSubscriptionDto } from './dto/update-subscription.dto';
import { MarkSubscriptionPaidDto } from './dto/mark-subscription-paid.dto';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { RemoveMonthExpensesDto } from './dto/remove-month-expenses.dto';
import { PayDebtDto } from './dto/pay-debt.dto';
import { SetOtherPlanDto } from './dto/other-plan.dto';
import {
  CreateInstallmentDto, InstallmentDueDto, InstallmentMarkDto, InstallmentMonthDto, InstallmentPaymentDto, UpdateInstallmentDto,
} from './dto/installment.dto';
import { FinanceActivityInterceptor } from './finance-activity.interceptor';

/** Финансовый модуль — только основатель и сооснователь (право finance.manage). */
@ApiTags('Finance')
@ApiBearerAuth()
// FinanceAccessGuard обязателен: RolesGuard/PermissionsGuard читают метаданные
// только с обработчиков, поэтому классовые @Roles/@RequirePerm сами по себе
// доступ не ограничивают.
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, FinanceAccessGuard)
@Roles(UserRole.FOUNDER)
@RequirePerm('finance.manage')
// Журнал активности: каждый успешный POST/PATCH/DELETE пишется в
// finance_activity (кто/что/когда) — вкладка «Активность».
@UseInterceptors(FinanceActivityInterceptor)
@Controller('finance')
export class FinanceController {
  constructor(
    private service: FinanceService,
    private scheduler: FinanceScheduler,
  ) {}

  /** Ручной запуск проверки сроков оплат (крон делает это ежедневно в 9:00). */
  @Post('reminders/run')
  runReminders() { return this.scheduler.runDueCheck(); }

  // ─── Дашборды / расчёты ──────────────────────────────────────────
  @Get('overview')
  overview(@Query('ym') ym: string, @Request() req) { return this.service.overview(ym || currentYm(), req.user?.role); }

  @Get('income/directions')
  incomeDirections(@Query('ym') ym: string, @Request() req) { return this.service.incomeDirections(ym || currentYm(), req.user?.role); }

  /** График «Дохода»: линия на каждое направление, факт и план (13.11.2026). */
  @Get('income/chart')
  incomeChart(@Query('ym') ym: string, @Request() req) { return this.service.incomeChart(ym, req.user?.role); }

  @Get('income/directions/:direction')
  incomeDirectionDetail(@Param('direction') direction: string, @Query('ym') ym: string, @Request() req, @Query('start') start?: string) {
    return this.service.incomeDirectionDetail(direction, ym || currentYm(), start, req.user?.role);
  }

  @Get('expense/summary')
  expenseSummary(@Query('ym') ym: string) { return this.service.expenseSummary(ym || currentYm()); }

  /** «3 месяца / 6 месяцев / 1 год» на «Расходе» — по месяцам вперёд (01.11.2026). */
  @Get('expense/plan')
  expensePlan(@Query('months') months?: string) { return this.service.expensePlan(Number(months) || 3); }

  /** График «Расхода»: линия на каждую статью, факт и план (01.11.2026). */
  @Get('expense/chart')
  expenseChart(@Query('ym') ym?: string, @Query('period') period?: string) {
    return this.service.expenseChart(ym, Number(period) || 0);
  }

  /** «Прочее»: среднее и свои цифры на месяцы вперёд. */
  @Get('expense/other-plan')
  otherPlan() { return this.service.otherPlan(); }
  @Post('expense/other-plan')
  setOtherPlan(@Body() dto: SetOtherPlanDto) { return this.service.setOtherPlan(dto); }

  @Get('expense/detail/:kind')
  expenseDetail(@Param('kind') kind: string, @Query('ym') ym: string, @Query('start') start?: string) {
    return this.service.expenseDetail(kind, ym || currentYm(), start);
  }

  @Get('accounts/balances')
  accountsBalances() { return this.service.accountsBalances(); }

  /** Остаток на конец каждого дня месяца — кривая в «Транзакциях». */
  @Get('accounts/balance-days')
  balanceByDay(@Query('ym') ym?: string) { return this.service.balanceByDay(ym); }

  @Get('forecast')
  forecast(@Request() req, @Query('start') start?: string, @Query('months') months?: string, @Query('scenario') scenario?: string) {
    return this.service.forecast(start || currentYm(), Number(months) || 12, scenario || 'base', req.user?.role);
  }
  @Get('forecast/adjustments')
  forecastAdjustments() { return this.service.listForecastAdjustments(); }
  @Post('forecast/adjustments')
  createForecastAdjustment(@Body() dto: any) { return this.service.createForecastAdjustment(dto); }
  @Patch('forecast/adjustments/:id')
  updateForecastAdjustment(@Param('id') id: string, @Body() dto: any) { return this.service.updateForecastAdjustment(id, dto); }
  @Delete('forecast/adjustments/:id')
  removeForecastAdjustment(@Param('id') id: string) { return this.service.removeForecastAdjustment(id); }

  /** Разбивка карточки по под-типам (мини-окно при наведении на категорию). */
  @Get('breakdown')
  breakdown(
    @Request() req,
    @Query('ym') ym: string, @Query('kind') kind: string,
    @Query('id') id?: string, @Query('txType') txType?: string,
  ) {
    return this.service.breakdown(ym || currentYm(), kind || 'category', id || '', txType, req.user?.role);
  }

  // ─── Транзакции ──────────────────────────────────────────────────
  @Get('transactions')
  transactions(
    @Request() req,
    @Query('type') type?: string, @Query('search') search?: string,
    @Query('from') from?: string, @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('projectId') projectId?: string,
    @Query('page') page?: string, @Query('pageSize') pageSize?: string,
  ) {
    return this.service.listTransactions({
      type, search, from, to, status, projectId, viewerRole: req.user?.role,
      page: page ? parseInt(page, 10) || 1 : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) || 100 : 100,
    });
  }

  @Post('operations')
  createOperation(@Body() dto: CreateOperationDto, @Request() req) { return this.service.createOperation(dto, req.user?.id); }

  @Patch('transactions/:id')
  updateTransaction(@Param('id') id: string, @Body() dto: UpdateTransactionDto) { return this.service.updateTransaction(id, dto); }

  @Delete('transactions/:id')
  removeTransaction(@Param('id') id: string) { return this.service.removeTransaction(id); }

  /** Снять расходы месяца по сотруднику/подписке одной транзакцией. */
  @Post('operations/remove-month')
  removeMonthExpenses(@Body() dto: RemoveMonthExpensesDto) { return this.service.removeMonthExpenses(dto); }

  // ─── Плановые оплаты (SMM части, матрицы Dev/Design, график долгов) ──
  @Get('planned-payments')
  listPlanned(@Request() req, @Query('projectId') projectId?: string, @Query('debtId') debtId?: string, @Query('ym') ym?: string) {
    return this.service.listPlannedPayments({ projectId, debtId, ym, viewerRole: req.user?.role });
  }
  @Post('planned-payments')
  createPlanned(@Body() dto: CreatePlannedPaymentDto) { return this.service.createPlannedPayment(dto); }
  /** Правка ожидаемого плана: сумма и/или срок. */
  @Patch('planned-payments/:id')
  updatePlanned(@Param('id') id: string, @Body() dto: UpdatePlannedPaymentDto) { return this.service.updatePlannedPayment(id, dto); }
  @Post('planned-payments/pay-now')
  payNow(@Body() dto: PayNowDto) { return this.service.payNow(dto); }
  /** Оплата SMM вперёд на несколько месяцев со скидкой (17.12.2026). */
  @Post('planned-payments/prepay')
  prepaySmm(@Body() dto: PrepaySmmDto, @Request() req) { return this.service.prepaySmm(dto, req.user); }
  @Post('planned-payments/:id/receive')
  receivePlanned(@Param('id') id: string, @Body() dto: ReceivePlannedPaymentDto) { return this.service.receivePlannedPayment(id, dto); }
  @Post('planned-payments/:id/unreceive')
  unreceivePlanned(@Param('id') id: string, @Request() req) { return this.service.unreceivePlannedPayment(id, req.user); }
  @Delete('planned-payments/:id')
  removePlanned(@Param('id') id: string, @Request() req) { return this.service.removePlannedPayment(id, req.user); }

  // ─── Справочники: Счета ──────────────────────────────────────────
  @Get('accounts') listAccounts() { return this.service.listAccounts(); }
  @Post('accounts') createAccount(@Body() dto: CreateAccountDto) { return this.service.createAccount(dto); }
  @Patch('accounts/:id') updateAccount(@Param('id') id: string, @Body() dto: UpdateAccountDto) { return this.service.updateAccount(id, dto); }
  @Delete('accounts/:id') removeAccount(@Param('id') id: string) { return this.service.removeAccount(id); }

  // ─── Справочники: Категории ──────────────────────────────────────
  @Get('categories') listCategories() { return this.service.listCategories(); }
  @Post('categories') createCategory(@Body() dto: CreateCategoryDto) { return this.service.createCategory(dto); }
  @Patch('categories/:id') updateCategory(@Param('id') id: string, @Body() dto: UpdateCategoryDto) { return this.service.updateCategory(id, dto); }
  @Delete('categories/:id') removeCategory(@Param('id') id: string) { return this.service.removeCategory(id); }

  // ─── Справочники: Проекты/клиенты ────────────────────────────────
  @Get('projects') listProjects(@Request() req) { return this.service.listProjects(req.user?.role); }
  // Кто создал/изменил — в историю проекта (02.12.2026).
  @Post('projects') createProject(@Body() dto: CreateProjectDto, @Request() req) { return this.service.createProject(dto, req.user); }
  @Patch('projects/:id') updateProject(@Param('id') id: string, @Body() dto: UpdateProjectDto, @Request() req) { return this.service.updateProject(id, dto, req.user); }
  @Delete('projects/:id') removeProject(@Param('id') id: string) { return this.service.removeProject(id); }
  /** Этапы проекта разработки — доработки со своим названием и суммой (03.12.2026). */
  @Post('projects/:id/stages') addProjectStage(@Param('id') id: string, @Body() dto: CreateProjectStageDto, @Request() req) { return this.service.addProjectStage(id, dto, req.user); }
  @Patch('projects/:id/stages/:stageId') updateProjectStage(@Param('id') id: string, @Param('stageId') stageId: string, @Body() dto: UpdateProjectStageDto, @Request() req) { return this.service.updateProjectStage(id, stageId, dto, req.user); }
  @Delete('projects/:id/stages/:stageId') removeProjectStage(@Param('id') id: string, @Param('stageId') stageId: string, @Request() req) { return this.service.removeProjectStage(id, stageId, req.user); }
  /** История изменений проекта — новые сверху (02.12.2026). */
  @Get('projects/:id/history') projectHistory(@Param('id') id: string) { return this.service.projectHistory(id); }
  /** Отменить все оплаты проекта (планы + операции) одной транзакцией. */
  @Post('projects/:id/cancel-payments') cancelProjectPayments(@Param('id') id: string) { return this.service.cancelProjectPayments(id); }

  // ─── Справочники: Сотрудники ─────────────────────────────────────
  /** Журнал активности финансов: кто, что и когда менял. */
  @Get('activity')
  listActivity(@Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.service.listActivity(Number(limit) || 50, Number(offset) || 0);
  }

  @Get('employees') listEmployees() { return this.service.listEmployees(); }

  /** Опоздания за день: кто опоздал и что с ним решено. Считает система,
   *  решение — владельца: молча списывать деньги за опоздание нельзя. */
  @Get('late-fines')
  lateFines(@Query('date') date?: string, @Query('amount') amount?: string) {
    // Без суммы — из настроек смен, не жёсткие 100 (15.11.2026).
    const n = Number(amount);
    return this.service.lateOfDay(date, amount && Number.isFinite(n) && n > 0 ? n : undefined);
  }

  @Post('late-fines')
  applyLateFines(@Request() req, @Body() body: { date?: string; amount?: number; userIds?: string[] }) {
    return this.service.applyLateFines(body || {}, req.user?.id);
  }

  /** Простить — день разобран и завтра в списке не всплывёт. */
  @Post('late-fines/forgive')
  forgiveLate(@Request() req, @Body() body: { date?: string; userIds?: string[] }) {
    return this.service.forgiveLate(body || {}, req.user?.id);
  }

  /** Отмена решения: штраф уходит из журнала, человек снова в списке.
   *  Дата и сотрудник обязательны (QA 17.12.2026) — без них сервис отвечает 400. */
  @Delete('late-fines')
  cancelLate(@Query('date') date?: string, @Query('userId') userId?: string) {
    return this.service.cancelLateDecision({ date, userId });
  }

  @Post('employees') createEmployee(@Body() dto: CreateEmployeeDto) { return this.service.createEmployee(dto); }
  @Patch('employees/:id') updateEmployee(@Param('id') id: string, @Body() dto: UpdateEmployeeDto) { return this.service.updateEmployee(id, dto); }
  @Delete('employees/:id') removeEmployee(@Param('id') id: string) { return this.service.removeEmployee(id); }
  /** Бонус сотрудника за месяц (входит в «к выплате»; 0 — снять). */
  @Post('employees/:id/bonus') setEmployeeBonus(@Param('id') id: string, @Body() dto: SetEmployeeBonusDto) { return this.service.setEmployeeBonus(id, dto); }
  /** История оклада и выплат сотруднику. scope=all возвращает всю доступную
   *  историю; иначе months ограничивается безопасным диапазоном 1..1200. */
  @Get('employees/:id/payouts')
  employeePayouts(
    @Param('id') id: string,
    @Query('months') months?: string,
    @Query('scope') scope?: string,
  ) {
    if (scope === 'all') return this.service.employeePayoutHistory(id, 0);
    const parsed = Number(months);
    const bounded = months && Number.isFinite(parsed)
      ? Math.min(1200, Math.max(1, Math.trunc(parsed)))
      : undefined;
    return this.service.employeePayoutHistory(id, bounded);
  }

  /** Аванс за месяц (помесячно, как бонус; 0 — снять). */
  @Post('employees/:id/advance') setEmployeeAdvance(@Param('id') id: string, @Body() dto: SetEmployeeBonusDto) { return this.service.setEmployeeAdvance(id, dto); }
  /** Штраф за месяц (вычитается из «к выплате»; 0 — снять). */
  @Post('employees/:id/fine') setEmployeeFine(@Param('id') id: string, @Body() dto: SetEmployeeBonusDto) { return this.service.setEmployeeFine(id, dto); }
  @Post('employees/:id/vacation') setEmployeeVacation(@Param('id') id: string, @Body() dto: SetEmployeeBonusDto) { return this.service.setEmployeeVacation(id, dto); }
  /** Журнал удержаний (kind: fine|vacation) — запись с датой/суммой/комментарием. */
  @Post('employees/:id/deduction') addDeduction(@Param('id') id: string, @Body() dto: AddDeductionDto) { return this.service.addEmployeeDeduction(id, dto); }
  @Patch('employees/:id/deduction/:entryId') updateDeduction(@Param('id') id: string, @Param('entryId') entryId: string, @Body() dto: UpdateDeductionNoteDto) { return this.service.updateEmployeeDeductionNote(id, entryId, dto); }
  @Delete('employees/:id/deduction/:entryId') removeDeduction(@Param('id') id: string, @Param('entryId') entryId: string, @Query() q: RemoveDeductionQueryDto) { return this.service.removeEmployeeDeduction(id, entryId, q); }
  /** Отпуск «за свой счёт»: «Удержать» (можно своей суммой) или «Не удерживать». */
  @Post('employees/:id/vacation-hint') decideVacationHint(@Param('id') id: string, @Body() dto: VacationHintDto) { return this.service.decideVacationHint(id, dto); }
  /** Сколько отпуск стоит по месяцам — карточка сотрудника, пока выбирают даты. */
  @Get('vacation-preview') vacationPreview(@Query() q: VacationPreviewQueryDto) { return this.service.vacationPreview(q); }
  /** Текущий workflow-период и последний открытый период ведомости. */
  @Get('salary/period') salaryPeriod(@Query('ym') ym?: string) {
    return this.service.salaryPeriodState(ym);
  }

  /** Закрыть период можно только после фактических выплат всем сотрудникам. */
  @Post('salary/close-month') closeSalaryMonth(
    @Body() dto: SetEmployeeBonusDto,
    @Request() req,
  ) {
    return this.service.closeSalaryMonth(dto.ym || currentYm(), req.user?.id);
  }
  /** Переоткрыть месяц: снять заморозку (не удаляя выплаты, без движения
   *  денег) — чтобы поправить авансы/бонусы/штрафы за закрытый месяц. */
  @Post('salary/reopen-month') reopenSalaryMonth(@Body() dto: SetEmployeeBonusDto) { return this.service.reopenSalaryMonth(dto.ym || currentYm()); }
  /** Открыть месяц одного сотрудника для правок — без движения денег. */
  @Post('employees/:id/unlock-month') unlockEmployeeMonth(@Param('id') id: string, @Body() dto: SetEmployeeBonusDto) { return this.service.unlockEmployeeMonth(id, dto.ym); }

  // ─── Справочники: Аренда/подписки ────────────────────────────────
  @Get('subscriptions') listSubscriptions() { return this.service.listSubscriptions(); }
  @Post('subscriptions') createSubscription(@Body() dto: CreateSubscriptionDto) { return this.service.createSubscription(dto); }
  @Patch('subscriptions/:id') updateSubscription(@Param('id') id: string, @Body() dto: UpdateSubscriptionDto) { return this.service.updateSubscription(id, dto); }
  @Delete('subscriptions/:id') removeSubscription(@Param('id') id: string) { return this.service.removeSubscription(id); }
  /** Отметить месяц оплаченным без операции (балансы не меняются). */
  @Post('subscriptions/:id/mark-paid') markSubscriptionPaid(@Param('id') id: string, @Body() dto: MarkSubscriptionPaidDto) { return this.service.markSubscriptionPaid(id, dto); }
  @Post('subscriptions/:id/unmark-paid') unmarkSubscriptionPaid(@Param('id') id: string, @Body() dto: MarkSubscriptionPaidDto) { return this.service.unmarkSubscriptionPaid(id, dto); }

  // ─── Справочники: Долги ──────────────────────────────────────────
  @Get('debts') listDebts() { return this.service.listDebts(); }
  @Post('debts') createDebt(@Body() dto: CreateDebtDto) { return this.service.createDebt(dto); }
  @Patch('debts/:id') updateDebt(@Param('id') id: string, @Body() dto: UpdateDebtDto) { return this.service.updateDebt(id, dto); }
  @Delete('debts/:id') removeDebt(@Param('id') id: string) { return this.service.removeDebt(id); }
  @Post('debts/:id/regenerate-schedule') regenerateSchedule(@Param('id') id: string) { return this.service.regenerateDebtScheduleById(id); }
  /** «Отдать» по долгу — сразу всё или часть (31.10.2026). */
  @Post('debts/:id/pay') payDebt(@Param('id') id: string, @Body() dto: PayDebtDto) { return this.service.payDebt(id, dto); }
  /** Отменить отдачу по долгу (расход отменяется). */
  @Delete('debts/:id/payments/:txId') cancelDebtPayment(@Param('id') id: string, @Param('txId') txId: string) { return this.service.cancelDebtPayment(id, txId); }

  // ─── Рассрочки сотрудников ───────────────────────────────────────
  @Get('installments') installments() { return this.service.installmentsBoard(); }
  /** Платежи по рассрочкам на месяц — для календаря «Планирование». */
  @Get('installments/calendar') installmentsCalendar(@Query('ym') ym: string) { return this.service.installmentsCalendar(ym); }
  @Post('installments') createInstallment(@Body() dto: CreateInstallmentDto, @Request() req) { return this.service.createInstallment(dto, req.user?.id); }
  @Patch('installments/:id') updateInstallment(@Param('id') id: string, @Body() dto: UpdateInstallmentDto, @Request() req) { return this.service.updateInstallment(id, dto, req.user?.id); }
  @Delete('installments/:id') removeInstallment(@Param('id') id: string) { return this.service.removeInstallment(id); }
  /** Своя сумма удержания на месяц (0 — пропустить, без суммы — как обычно). */
  @Post('installments/:id/month') setInstallmentMonth(@Param('id') id: string, @Body() dto: InstallmentMonthDto) { return this.service.setInstallmentMonth(id, dto); }
  /** Перенести дату платежа месяца («платит отдельно»). */
  @Post('installments/:id/due') setInstallmentDue(@Param('id') id: string, @Body() dto: InstallmentDueDto) { return this.service.setInstallmentDue(id, dto); }
  /** «Удержано из зарплаты» за месяц — отметить или снять. */
  @Post('installments/:id/mark') setInstallmentMark(@Param('id') id: string, @Body() dto: InstallmentMarkDto) { return this.service.setInstallmentMark(id, dto); }
  /** Деньги внесли отдельно: доход на счёт, закрывает месяцы. */
  @Post('installments/:id/payments') addInstallmentPayment(@Param('id') id: string, @Body() dto: InstallmentPaymentDto, @Request() req) { return this.service.addInstallmentPayment(id, dto, req.user?.id); }
  @Delete('installments/:id/payments/:paymentId') removeInstallmentPayment(@Param('id') id: string, @Param('paymentId') paymentId: string) { return this.service.removeInstallmentPayment(id, paymentId); }

  // ─── Инвентарь (оборудование + амортизация) ──────────────────────
  @Get('assets') listAssets() { return this.service.listAssets(); }
  @Post('assets') createAsset(@Body() dto: CreateAssetDto) { return this.service.createAsset(dto); }
  @Patch('assets/:id') updateAsset(@Param('id') id: string, @Body() dto: UpdateAssetDto) { return this.service.updateAsset(id, dto); }
  @Delete('assets/:id') removeAsset(@Param('id') id: string) { return this.service.removeAsset(id); }

  // ─── Финансовый отчёт: вся история одним файлом Excel ────────────
  /** 13 листов: проверки, итоги по месяцам, счета, операции, клиенты,
   *  зарплата, долги, рассрочки, подписки, инвентарь, журнал (06.11.2026). */
  @Throttle({ default: { ttl: 60_000, limit: 4 } })
  @Get('export/report')
  async exportReport(@Request() req, @Res() res: Response) {
    const { buffer, filename } = await this.service.financeReport(req.user?.id);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="sabt-finance.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Length', String(buffer.length));
    res.end(buffer);
  }

  // ─── Резервная копия / сброс ─────────────────────────────────────
  // Только основатель (11.12.2026): выгрузка, импорт и сброс меняют или
  // отдают финансы целиком — права finance.manage для этого мало.
  @UseGuards(FinanceOwnerGuard)
  @Get('backup/export') exportAll() { return this.service.exportAll(); }
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  @UseGuards(FinanceOwnerGuard)
  @Post('backup/import') importAll(@Body() data: any) { return this.service.importAll(data); }
  @Throttle({ default: { ttl: 60_000, limit: 1 } })
  @UseGuards(FinanceOwnerGuard)
  @Post('reset') resetAll() { return this.service.resetAll(true); }

  // ─── Снимки данных (автобэкап) ───────────────────────────────────
  // Список и «Создать снимок сейчас» безопасны — открыты всем с finance.manage.
  // Скачать снимок (это та же полная выгрузка) и восстановить — только
  // основатель (11.12.2026).
  @Get('backups') listBackups() { return this.service.listBackups(); }
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('backups') createBackup() { return this.service.createBackupSnapshot('manual'); }
  @UseGuards(FinanceOwnerGuard)
  @Get('backups/:id') getBackup(@Param('id') id: string) { return this.service.getBackup(id); }
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  @UseGuards(FinanceOwnerGuard)
  @Post('backups/:id/restore') restoreBackup(@Param('id') id: string) { return this.service.restoreBackup(id); }
}

/** Текущий месяц по Душанбе — сервер живёт в UTC. */
function currentYm(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date()).slice(0, 7);
}
