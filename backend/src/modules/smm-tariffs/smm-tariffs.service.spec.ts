import { BadRequestException } from '@nestjs/common';
import { SmmTariffsService, isCanonTariffName } from './smm-tariffs.service';

/** Стандартные тарифы (28.11.2026): их поля при запуске сервера приводятся к
 *  константам, поэтому правку и выключение из интерфейса сервер не принимает
 *  с понятным текстом, а не молча теряет после деплоя. Свои тарифы — как раньше. */

function make(rows: any[]) {
  const repo: any = {
    findOne: jest.fn(async ({ where: { id } }: any) => rows.find(r => r.id === id) ?? null),
    update: jest.fn(async () => undefined),
  };
  const svc = new SmmTariffsService(repo);
  return { svc, repo };
}

const START = { id: 't1', name: 'Start', isActive: true, monthlyPrice: 3499 };
const COPY = { id: 't2', name: 'Start (копия)', isActive: true, monthlyPrice: 3499 };

describe('стандартные тарифы', () => {
  it('узнаём по имени без учёта регистра', () => {
    expect(isCanonTariffName('Start')).toBe(true);
    expect(isCanonTariffName('PREMIUM')).toBe(true);
    expect(isCanonTariffName('Индивидуальный')).toBe(true);
    expect(isCanonTariffName('Start (копия)')).toBe(false);
    expect(isCanonTariffName(null)).toBe(false);
  });

  it('правка стандартного тарифа отклоняется и ничего не пишет', async () => {
    const { svc, repo } = make([START]);
    await expect(svc.update('t1', { reelsPerMonth: 9 } as any, 'founder')).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('выключение стандартного тарифа отклоняется', async () => {
    const { svc, repo } = make([START]);
    await expect(svc.toggleActive('t1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('копию стандартного тарифа править можно', async () => {
    const { svc, repo } = make([COPY]);
    await svc.update('t2', { reelsPerMonth: 9 } as any, 'smm_director');
    expect(repo.update).toHaveBeenCalledWith('t2', { reelsPerMonth: 9 });
    await svc.toggleActive('t2', 'smm_director');
    expect(repo.update).toHaveBeenLastCalledWith('t2', { isActive: false });
  });
});
