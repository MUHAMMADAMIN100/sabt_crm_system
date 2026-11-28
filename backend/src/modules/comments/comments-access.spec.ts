import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CommentsService } from './comments.service';

/** 28.11.2026: комментарии задачи — то же правило, что у карточки задачи
 *  (tasks/task-access). */
const TID = '22222222-2222-4222-8222-222222222222';

function make(row: any) {
  const svc: any = Object.create(CommentsService.prototype);
  const find = jest.fn(async () => [{ id: 'c1' }]);
  svc.taskRepo = { manager: { query: jest.fn(async () => (row ? [row] : [])) } };
  svc.repo = { find };
  return { svc: svc as CommentsService, find };
}

const row = (extra: any = {}) => ({
  assigneeId: 'a', createdById: 'c', scope: 'business', fromFounder: false,
  projectType: 'Лендинг', managerId: 'm', co: false, member: false,
  creatorRole: 'founder', creatorRole2: null, assigneeRole: 'developer', assigneeRole2: null,
  ...extra,
});

describe('Комментарии: доступ как к карточке задачи', () => {
  it('руководитель разработки читает комментарии задачи своего направления', async () => {
    const { svc, find } = make(row());
    await expect(svc.findByTask(TID, { id: 'l', role: 'dev_director' })).resolves.toEqual([{ id: 'c1' }]);
    expect(find).toHaveBeenCalled();
  });

  it('общую задачу от основателя комментарии видит любой сотрудник', async () => {
    const { svc } = make(row({ scope: 'general', fromFounder: true, projectType: null, managerId: null }));
    await expect(svc.findByTask(TID, { id: 'x', role: 'videographer' })).resolves.toEqual([{ id: 'c1' }]);
  });

  it('руководитель разработки в SMM-задаче и посторонний — 403', async () => {
    for (const viewer of [{ id: 'l', role: 'pm_dev' }, { id: 'x', role: 'developer' }]) {
      const { svc, find } = make(row({ projectType: 'SMM' }));
      await expect(svc.findByTask(TID, viewer)).rejects.toBeInstanceOf(ForbiddenException);
      expect(find).not.toHaveBeenCalled();
    }
  });

  it('исполнитель, автор, участник проекта — как раньше', async () => {
    await expect(make(row()).svc.findByTask(TID, { id: 'a', role: 'developer' })).resolves.toBeTruthy();
    await expect(make(row()).svc.findByTask(TID, { id: 'c', role: 'employee' })).resolves.toBeTruthy();
    await expect(make(row({ member: true })).svc.findByTask(TID, { id: 'x', role: 'developer' })).resolves.toBeTruthy();
  });

  it('нет задачи — 404', async () => {
    await expect(make(null).svc.findByTask(TID, { id: 'f', role: 'founder' })).rejects.toBeInstanceOf(NotFoundException);
  });
});
