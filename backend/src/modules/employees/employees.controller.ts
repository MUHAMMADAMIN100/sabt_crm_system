import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, Request, ForbiddenException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { EmployeesService } from './employees.service';
import { CreateEmployeeDto, UpdateEmployeeDto } from './dto/create-employee.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePerm } from '../auth/guards/permissions.guard';
import { hasGrant } from '../auth/permissions';
import { RolesGuard, Roles } from '../auth/guards/roles.guard';
import { UserRole } from '../users/user.entity';
import { EmployeeStatus } from './employee.entity';

@ApiTags('Employees')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('employees')
export class EmployeesController {
  constructor(private service: EmployeesService) {}

  @Get()
  findAll(
    @Query('search') search?: string,
    @Query('department') department?: string,
    @Query('status') status?: EmployeeStatus,
    @Request() req?,
  ) {
    return this.service.findAll(search, department, status, req?.user);
  }

  @Get('departments')
  getDepartments() { return this.service.getDepartments(); }

  @Get('stats')
  getStats() { return this.service.getStats(); }

  @Get(':id')
  findOne(@Param('id') id: string, @Request() req) {
    return this.service.findOne(id, req.user);
  }

  @Post()
  @RequirePerm('employees.create')
  create(@Body() dto: CreateEmployeeDto, @Request() req) {
    // Оклад при создании задаёт тот же круг, что и при правке (15.11.2026):
    // раньше через создание зарплату мог вписать любой с грантом «добавление».
    if ('salary' in dto && !hasGrant(req.user, 'employees.salary.view')) {
      throw new ForbiddenException('Только основатель или сооснователь может изменять зарплату сотрудника');
    }
    return this.service.create(dto, req.user);
  }

  @Patch(':id')
  @RequirePerm('employees.edit')
  async update(@Param('id') id: string, @Body() dto: UpdateEmployeeDto, @Request() req) {
    if ('salary' in dto && !hasGrant(req.user, 'employees.salary.view')) {
      throw new ForbiddenException('Только основатель или сооснователь может изменять зарплату сотрудника');
    }
    const updated = await this.service.update(id, dto, {
      id: req.user.id, name: req.user.name, role: req.user.role, secondaryRole: req.user.secondaryRole,
    });
    // Ответ — по тем же правилам, что и просмотр карточки (27.11.2026).
    return this.service.forViewer(updated, req.user);
  }

  @Patch(':id/toggle-sub-admin')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER)
  toggleSubAdmin(@Param('id') id: string, @Request() req) {
    // Внутри — только основатель (помощник админа = права admin).
    return this.service.toggleSubAdmin(id, req.user);
  }

  @Patch(':id/toggle-story-maker')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER)
  async toggleStoryMaker(@Param('id') id: string, @Request() req) {
    return this.service.forViewer(await this.service.toggleStoryMaker(id), req.user);
  }

  @Delete(':id')
  @RequirePerm('employees.delete')
  remove(@Param('id') id: string, @Request() req) { return this.service.remove(id, req.user); }
}
