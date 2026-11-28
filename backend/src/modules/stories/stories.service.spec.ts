import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StoriesService, storiesHiddenFor } from './stories.service';

/** Отметка сторис (27.11.2026): только у SMM-проектов — и у руководства
 *  тоже; SMM-специалист, как и раньше, отмечает только свой проект. */
const PID = '00000000-0000-4000-8000-0000000000aa';
const DAY = '2026-11-27';

function make(project: any) {
  const svc: any = Object.create(StoriesService.prototype);
  svc.projectRepo = { findOne: jest.fn(async () => project) };
  svc.repo = {
    findOne: jest.fn(async () => null),
    create: jest.fn((x: any) => ({ ...x })),
    save: jest.fn(async (x: any) => x),
  };
  svc.activityLog = { log: jest.fn(async () => undefined) };
  svc.gateway = { broadcast: jest.fn() };
  return svc;
}

const SMM = {
  id: PID, projectType: 'SMM', managerId: 'm', members: [],
  smmData: { smmSpecialistIds: ['spec'] },
};

describe('отметка сторис: какой проект и кто отмечает', () => {
  it('руководитель SMM отмечает любой SMM-проект', async () => {
    const svc = make(SMM);
    await expect(svc.upsert('dir', PID, DAY, 3, { id: 'dir', role: 'smm_director' }))
      .resolves.toMatchObject({ projectId: PID, employeeId: 'dir', date: DAY, storiesCount: 3 });
    expect(svc.gateway.broadcast).toHaveBeenCalledWith('stories:changed', { projectId: PID, employeeId: 'dir', date: DAY });
  });

  it('проекту не из SMM сторис не отмечает и руководство', async () => {
    const svc = make({ ...SMM, projectType: 'Web сайт' });
    await expect(svc.upsert('dir', PID, DAY, 3, { id: 'dir', role: 'smm_director' }))
      .rejects.toThrow('Сторис отмечают только у SMM-проектов');
    await expect(svc.upsert('f', PID, DAY, 3, { id: 'f', role: 'founder' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(svc.repo.save).not.toHaveBeenCalled();
  });

  it('проекта нет или id не похож на id — «Проект не найден»', async () => {
    const none = make(null);
    await expect(none.upsert('dir', PID, DAY, 1, { id: 'dir', role: 'smm_director' }))
      .rejects.toThrow('Проект не найден');
    const bad = make(SMM);
    await expect(bad.upsert('dir', 'not-an-id', DAY, 1, { id: 'dir', role: 'smm_director' }))
      .rejects.toThrow('Проект не найден');
    expect(bad.projectRepo.findOne).not.toHaveBeenCalled();
    expect(bad.repo.save).not.toHaveBeenCalled();
  });

  it('SMM-специалист — только свой проект, как и раньше', async () => {
    await expect(make(SMM).upsert('spec', PID, DAY, 2, { id: 'spec', role: 'smm_specialist' }))
      .resolves.toBeTruthy();
    await expect(make(SMM).upsert('other', PID, DAY, 2, { id: 'other', role: 'smm_specialist' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('число сторис держится в пределах 0–30', async () => {
    await expect(make(SMM).upsert('a', PID, DAY, 99, { id: 'a', role: 'admin' }))
      .resolves.toMatchObject({ storiesCount: 30 });
    await expect(make(SMM).upsert('a', PID, DAY, -5, { id: 'a', role: 'admin' }))
      .resolves.toMatchObject({ storiesCount: 0 });
  });
});

describe('кому не отдаются сторис (28.11.2026)', () => {
  it('только роли разработки — скрыто', () => {
    expect(storiesHiddenFor({ role: 'developer' })).toBe(true);
    expect(storiesHiddenFor({ role: 'pm_dev', secondaryRole: null })).toBe(true);
    expect(storiesHiddenFor({ role: 'dev_director', secondaryRole: 'developer' })).toBe(true);
  });

  it('есть SMM- или продажная роль, руководство и прочие — видят', () => {
    expect(storiesHiddenFor({ role: 'dev_director', secondaryRole: 'sales_manager_smm' })).toBe(false);
    expect(storiesHiddenFor({ role: 'sales_manager_dev', secondaryRole: 'dev_director' })).toBe(false);
    expect(storiesHiddenFor({ role: 'developer', secondaryRole: 'smm_specialist' })).toBe(false);
    expect(storiesHiddenFor({ role: 'founder' })).toBe(false);
    expect(storiesHiddenFor({ role: 'stories_checker' })).toBe(false);
    expect(storiesHiddenFor({ role: 'videographer' })).toBe(false);
    expect(storiesHiddenFor(null)).toBe(false);
  });
});
