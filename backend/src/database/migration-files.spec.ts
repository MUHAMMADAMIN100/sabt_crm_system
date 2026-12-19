import { readdirSync } from 'fs';
import { join } from 'path';

// Авария 19.12.2026: сервер не поднимался 7 минут. TypeORM при старте
// (migrationsRun) загружает из файла миграции КАЖДУЮ экспортированную функцию
// (и функции внутри экспортированных массивов и объектов) как миграцию, создаёт
// её через new и требует 13-значную метку времени в конце имени. Миграция 1854
// экспортировала помощника renameLeadBaseSql — запуск падал ещё до миграций, а
// тесты самого класса этого не видели. Здесь файлы грузятся так же, как TypeORM.

const DIR = join(__dirname, 'migrations');
const FILES: string[] = readdirSync(DIR).filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts') && !f.includes('.spec.'));

/** Что TypeORM возьмёт из файла как миграции (как loadFileClasses в TypeORM). */
function migrationsOf(exported: unknown, out: Array<{ path: string; value: unknown }> = [], path = ''): Array<{ path: string; value: unknown }> {
  if (typeof exported === 'function') out.push({ path, value: exported });
  else if (Array.isArray(exported)) exported.forEach((x, i) => migrationsOf(x, out, `${path}[${i}]`));
  else if (exported && typeof exported === 'object') {
    for (const k of Object.keys(exported)) migrationsOf((exported as Record<string, unknown>)[k], out, path ? `${path}.${k}` : k);
  }
  return out;
}

/** Имя, по которому TypeORM ищет метку времени; ошибка — текстом. */
function typeormName(value: unknown): string {
  try {
    const inst = new (value as new () => { name?: string })();
    return String(inst?.name || inst?.constructor?.name || '');
  } catch (e) {
    return `не создаётся через new: ${String((e as Error)?.message || e)}`;
  }
}

describe('файлы миграций (что TypeORM загрузит при старте)', () => {
  it('файлы найдены', () => {
    expect(FILES.length).toBeGreaterThan(100);
    expect(FILES).toContain('1854000000000-ClientLeadBaseSamad.ts');
  });

  it.each(FILES)('%s — наружу только миграции с меткой времени в имени', (file: string) => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require(join(DIR, file)) as unknown;
    const found = migrationsOf(mod);
    expect(found.length).toBeGreaterThan(0);
    const bad = found
      .map(m => ({ path: m.path, name: typeormName(m.value) }))
      .filter(m => !/\d{13}$/.test(m.name))
      .map(m => `${m.path}: «${m.name}»`);
    expect(bad).toEqual([]);
  });
});
