import { pauseLogOf, togglePauseLog } from './smm-pause.logic';

/** Отрезки пауз SMM-проекта (16.12.2026): по ним KPI не считает публикации
 *  проекта на время паузы. */
describe('отрезки пауз проекта', () => {
  it('поставили — открытый отрезок с сегодня; сняли — закрыт вчерашним днём', () => {
    const a = togglePauseLog([], true, '2026-12-09');
    expect(a).toEqual([{ from: '2026-12-09', to: null }]);
    expect(togglePauseLog(a, false, '2026-12-16')).toEqual([{ from: '2026-12-09', to: '2026-12-15' }]);
  });

  it('поставили и сняли в один день — отрезка нет', () => {
    expect(togglePauseLog(togglePauseLog([], true, '2026-12-16'), false, '2026-12-16')).toEqual([]);
  });

  it('повторы ничего не меняют, новая пауза — новый отрезок', () => {
    const a = togglePauseLog([], true, '2026-11-01');
    expect(togglePauseLog(a, true, '2026-11-05')).toEqual(a);
    const b = togglePauseLog(a, false, '2026-11-10');
    expect(togglePauseLog(b, false, '2026-11-12')).toEqual(b);
    expect(togglePauseLog(b, true, '2026-12-01')).toEqual([
      { from: '2026-11-01', to: '2026-11-09' }, { from: '2026-12-01', to: null },
    ]);
  });

  it('из smmData берутся только правильные отрезки', () => {
    expect(pauseLogOf(null)).toEqual([]);
    expect(pauseLogOf({ pauses: 'x' })).toEqual([]);
    expect(pauseLogOf({ pauses: [{ from: '2026-12-01' }, { from: 'мусор' }, { from: '2026-12-02', to: 5 }] }))
      .toEqual([{ from: '2026-12-01', to: null }]);
  });
});
