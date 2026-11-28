import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { FilesService } from './files.service';

/** 27.11.2026: вместе с задачей при загрузке файла принимается только её
 *  же проект. */
function make(task: any, coIds: string[] = []) {
  const svc: any = Object.create(FilesService.prototype);
  // Строка доступа к задаче (task-access.ts): со-исполнители — coIds.
  const query = jest.fn(async (_sql: string, params: any[]) => (task ? [{
    assigneeId: task.assigneeId, createdById: task.createdById, scope: null, fromFounder: false,
    projectType: task.projectType ?? 'SMM', managerId: null,
    co: coIds.includes(params[1]), member: false,
  }] : []));
  const save = jest.fn(async (v: any) => ({ ...v, id: 'file-1' }));
  // Отклонённую загрузку сервис убирает с диска — в тесте диска нет.
  const discardUpload = jest.fn(async () => undefined);
  svc.logger = { warn: jest.fn() };
  svc.taskRepo = { findOne: jest.fn(async () => task), manager: { query } };
  svc.projectRepo = { findOne: jest.fn(async () => null) };
  svc.repo = { create: jest.fn((v: any) => v), save, find: jest.fn(async () => [{ id: 'file-1' }]) };
  svc.activityLog = { log: jest.fn(async () => undefined) };
  svc.gateway = { broadcast: jest.fn() };
  svc.discardUpload = discardUpload;
  return { svc: svc as FilesService, save, discardUpload };
}

const TASK = '11111111-2222-3333-4444-555555555555';

const file = () => ({
  originalname: 'result.pdf', filename: 'aaaa.pdf', path: './uploads/files/aaaa.pdf', mimetype: 'application/pdf', size: 10,
}) as any;

describe('Файлы: загрузка к задаче', () => {
  const task = { id: TASK, assigneeId: 'user-1', createdById: 'pm', projectId: 'project-1' };

  it('своя задача и чужой проект в одном запросе — 400, файл не сохраняется', async () => {
    const { svc, save, discardUpload } = make(task);
    await expect(svc.upload(file(), 'user-1', 'video_editor', 'project-2', TASK))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(save).not.toHaveBeenCalled();
    expect(discardUpload).toHaveBeenCalled();
  });

  it('своя задача (с её же проектом или без проекта) — файл прикрепляется', async () => {
    const withProject = make(task);
    await withProject.svc.upload(file(), 'user-1', 'video_editor', 'project-1', TASK);
    expect(withProject.save).toHaveBeenCalledWith(expect.objectContaining({ taskId: TASK, projectId: 'project-1' }));

    const taskOnly = make(task);
    await taskOnly.svc.upload(file(), 'user-1', 'video_editor', undefined, TASK);
    expect(taskOnly.save).toHaveBeenCalledWith(expect.objectContaining({ taskId: TASK, uploadedById: 'user-1' }));
  });

  it('чужая задача — 403, как раньше', async () => {
    const { svc, save } = make(task);
    await expect(svc.upload(file(), 'user-9', 'video_editor', undefined, TASK))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(save).not.toHaveBeenCalled();
  });

  it('соисполнитель из очереди — файл прикрепляется (28.11.2026)', async () => {
    const { svc, save } = make(task, ['user-2']);
    await svc.upload(file(), 'user-2', 'video_editor', undefined, TASK);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ taskId: TASK, uploadedById: 'user-2' }));
  });
});

describe('Файлы: просмотр файлов задачи (28.11.2026)', () => {
  const task = { id: TASK, assigneeId: 'user-1', createdById: 'pm', projectId: 'project-1' };

  it('соисполнитель видит файлы задачи', async () => {
    const { svc } = make(task, ['user-2']);
    await expect(svc.findByTask(TASK, { id: 'user-2', role: 'video_editor' })).resolves.toEqual([{ id: 'file-1' }]);
  });

  it('посторонний — 403', async () => {
    const { svc } = make(task);
    await expect(svc.findByTask(TASK, { id: 'user-9', role: 'video_editor' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('руководитель разработки видит файлы задачи своего направления, но не SMM', async () => {
    const dev = make({ ...task, projectType: 'Web сайт' });
    await expect(dev.svc.findByTask(TASK, { id: 'lead', role: 'dev_director' })).resolves.toEqual([{ id: 'file-1' }]);
    const smm = make(task);
    await expect(smm.svc.findByTask(TASK, { id: 'lead', role: 'dev_director' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});

// 28.11.2026: список файлов проекта — правило canSeeProjectFiles.
describe('Файлы: список файлов проекта', () => {
  const row = (extra: any = {}) => ({
    id: '11111111-1111-4111-8111-111111111111', projectType: 'Лендинг', managerId: 'm',
    salesManagerId: null, smmData: null, isOneOffSystem: false, memberIds: ['u'], ...extra,
  });
  function list(found: any) {
    const svc: any = Object.create(FilesService.prototype);
    const find = jest.fn(async () => [{ id: 'f1' }]);
    svc.projectRepo = { manager: { query: jest.fn(async () => (found ? [found] : [])) } };
    svc.repo = { find };
    return { svc: svc as FilesService, find };
  }
  const PID = '11111111-1111-4111-8111-111111111111';

  it('участник и руководитель разработки в своём проекте — список отдаётся', async () => {
    for (const viewer of [{ id: 'u', role: 'developer' }, { id: 'l', role: 'dev_director' }]) {
      const { svc, find } = list(row());
      await expect(svc.findByProject(PID, viewer)).resolves.toEqual([{ id: 'f1' }]);
      expect(find).toHaveBeenCalled();
    }
  });

  it('руководитель SMM в проекте разработки и посторонний — 403', async () => {
    for (const viewer of [{ id: 'd', role: 'smm_director' }, { id: 'x', role: 'developer' }]) {
      const { svc, find } = list(row());
      await expect(svc.findByProject(PID, viewer)).rejects.toBeInstanceOf(ForbiddenException);
      expect(find).not.toHaveBeenCalled();
    }
  });

  it('нет проекта — 404', async () => {
    const { svc } = list(null);
    await expect(svc.findByProject(PID, { id: 'f', role: 'founder' })).rejects.toBeInstanceOf(NotFoundException);
  });
});
