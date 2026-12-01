import { Injectable, NotFoundException, ForbiddenException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FileAttachment } from './file.entity';
import { Task } from '../tasks/task.entity';
import { Project } from '../projects/project.entity';
import * as fs from 'fs/promises';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityAction } from '../activity-log/activity-log.entity';
import { AppGateway } from '../gateway/app.gateway';
import { assertTaskReadable, canWorkOnTask, loadTaskAccess } from '../tasks/task-access';
import { canSeeProjectFiles, loadAccessRow } from '../projects/project-access';

const PM_ROLES = ['admin', 'founder', 'smm_director'];
const PM_ROLES_SET = new Set(PM_ROLES);

/** PM-доступ по основной ИЛИ второй роли (15.11.2026): руководитель SMM
 *  второй ролью раньше не видел файлы чужих проектов. */
const isPm = (viewer: { role?: string; secondaryRole?: string | null }) =>
  PM_ROLES_SET.has(viewer.role || '') || PM_ROLES_SET.has(viewer.secondaryRole || '');

type Viewer = { id: string; role?: string; secondaryRole?: string | null };

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @InjectRepository(FileAttachment) private repo: Repository<FileAttachment>,
    @InjectRepository(Task) private taskRepo: Repository<Task>,
    @InjectRepository(Project) private projectRepo: Repository<Project>,
    private activityLog: ActivityLogService,
    private gateway: AppGateway,
  ) {}

  /** Реалтайм: вложение появляется у всех, кто смотрит задачу/проект. */
  private notifyChanged(projectId?: string | null, taskId?: string | null) {
    this.gateway.broadcast('files:changed', { projectId, taskId });
  }

  async findByProject(projectId: string, viewer?: Viewer | null) {
    // 28.11.2026: то же правило, что у списка файлов в карточке проекта.
    if (viewer) {
      const row = await loadAccessRow(this.projectRepo.manager, projectId);
      if (!row) throw new NotFoundException('Project not found');
      if (!canSeeProjectFiles(viewer, row, row.memberIds)) {
        throw new ForbiddenException('Нет доступа к файлам этого проекта');
      }
    }
    return this.repo.find({ where: { projectId }, relations: ['uploadedBy'], order: { createdAt: 'DESC' } });
  }

  async findByTask(taskId: string, viewer?: Viewer | null) {
    // Файлы задачи — по тому же правилу, что сама задача, чек-лист и
    // результаты (28.11.2026): раньше соисполнитель из очереди и
    // руководители разработки получали отказ, хотя задачу видели.
    if (viewer && !isPm(viewer)) {
      await assertTaskReadable(this.taskRepo.manager, taskId, viewer);
    }
    return this.repo.find({ where: { taskId }, relations: ['uploadedBy'], order: { createdAt: 'DESC' } });
  }

  /** Убрать с диска файл, который multer уже сохранил, а загрузку отклонили:
   *  иначе отказ в доступе оставлял на диске «ничейные» файлы (15.11.2026). */
  private async discardUpload(file?: Express.Multer.File) {
    if (!file?.filename) return;
    const fsPath = file.path || `./uploads/files/${file.filename}`;
    try {
      await fs.unlink(fsPath);
    } catch (err: any) {
      if (err?.code !== 'ENOENT') this.logger.warn(`Failed to discard rejected upload ${fsPath}: ${err?.message}`);
    }
  }

  async upload(
    file: Express.Multer.File, userId: string, role: string,
    projectId?: string, taskId?: string, secondaryRole?: string | null,
  ) {
    if (!file) throw new BadRequestException('Файл не загружен');
    // multer сохраняет файл на диск ДО проверки прав — при отказе удаляем.
    try {
      if (!isPm({ role, secondaryRole })) {
        if (taskId) {
          const task = await this.taskRepo.findOne({ where: { id: taskId } });
          if (!task) throw new NotFoundException('Task not found');
          // Прикладывать — тем, кто работает с задачей (как с чек-листом и
          // результатом), включая соисполнителя из очереди (28.11.2026).
          const access = await loadTaskAccess(this.taskRepo.manager, taskId, userId);
          if (!access || !canWorkOnTask(access, { id: userId, role, secondaryRole })) {
            throw new ForbiddenException('Нельзя прикреплять файлы к чужой задаче');
          }
          // 27.11.2026: вместе с задачей можно указать только её же проект.
          if (projectId && task.projectId !== projectId) {
            throw new BadRequestException('Задача не относится к этому проекту');
          }
        } else if (projectId) {
          const project = await this.projectRepo.findOne({ where: { id: projectId }, relations: ['members'] });
          if (!project) throw new NotFoundException('Project not found');
          const isMember = project.members?.some(m => m.id === userId);
          if (!isMember && project.managerId !== userId) {
            throw new ForbiddenException('Нельзя прикреплять файлы к проекту, в котором вы не участвуете');
          }
        }
      }
    } catch (e) {
      await this.discardUpload(file);
      throw e;
    }
    // Multer (busboy) decodes the multipart filename as latin1 by default,
    // so UTF-8 names (Cyrillic, emoji, etc.) arrive mangled. Re-decode.
    const fixedName = Buffer.from(file.originalname, 'latin1').toString('utf8');

    const attachment = this.repo.create({
      originalName: fixedName,
      filename: file.filename,
      path: `/uploads/files/${file.filename}`,
      mimetype: file.mimetype,
      size: file.size,
      uploadedById: userId,
      projectId,
      taskId,
    });
    const saved = await this.repo.save(attachment);

    await this.activityLog.log({
      userId,
      action: ActivityAction.FILE_UPLOAD,
      entity: projectId ? 'project' : 'task',
      entityId: projectId || taskId,
      entityName: fixedName,
      details: { filename: file.filename, size: file.size, mimetype: file.mimetype },
    });

    this.notifyChanged(projectId, taskId);
    return saved;
  }

  async remove(id: string, userId?: string, userRole?: string) {
    const file = await this.repo.findOne({ where: { id } });
    if (!file) throw new NotFoundException('File not found');
    if (userId && file.uploadedById !== userId && !['admin', 'founder'].includes(userRole || '')) {
      throw new ForbiddenException('Not allowed to delete this file');
    }

    await this.activityLog.log({
      // Кто удалил, а не кто загружал (15.11.2026): иначе в ленте выглядело,
      // будто автор сам удалил свой файл. Загрузившего оставляем в деталях.
      userId: userId || file.uploadedById,
      action: ActivityAction.FILE_DELETE,
      entity: file.projectId ? 'project' : 'task',
      entityId: file.projectId || file.taskId,
      entityName: file.originalName,
      details: { filename: file.filename, uploadedById: file.uploadedById },
    });

    const fsPath = `./uploads/files/${file.filename}`;
    try {
      await fs.unlink(fsPath);
    } catch (err: any) {
      // ENOENT — файла уже нет на диске, это не ошибка
      if (err?.code !== 'ENOENT') {
        this.logger.warn(`Failed to delete file ${fsPath}: ${err?.message}`);
      }
    }
    const { projectId, taskId } = file;
    await this.repo.remove(file);
    this.notifyChanged(projectId, taskId);
    return { message: 'File deleted' };
  }
}
