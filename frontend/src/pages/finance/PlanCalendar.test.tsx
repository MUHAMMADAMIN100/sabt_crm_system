import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PlanCalendar from './PlanCalendar';

// Сегодня — 14 ноября 2026, суббота (подменяем только дату, таймеры настоящие).
const NOW = new Date('2026-11-14T09:00:00');

const items = [
  { id: 'tx-in', date: '2026-11-05', amount: 5000, type: 'income', status: 'completed', done: true, comment: 'Chrono' },
  { id: 'pp-wait', date: '2026-11-20', amount: 3000, type: 'income', status: 'completed', done: false, comment: 'Сайт' },
  { id: 'sub-rent', date: '2026-11-05', amount: 2000, type: 'expense', status: 'completed', done: false, comment: 'Аренда' },
  { id: 'inst-n', date: '2026-11-10', amount: 500, type: 'note', status: 'completed', done: false, comment: 'Рассрочка · Фарзона' },
];
const lateOther = [
  { id: 'pp-oct', date: '2026-10-15', amount: 1000, type: 'income', status: 'completed', done: false, comment: 'Комерцбанк' },
];

function setNarrow(narrow: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: narrow, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })) as any;
}
function renderCal(props: Partial<Parameters<typeof PlanCalendar>[0]> = {}) {
  return render(
    <MemoryRouter>
      <PlanCalendar ym="2026-11" txns={items} lateOther={lateOther} {...props} />
    </MemoryRouter>,
  );
}
const cellOf = (day: number) => {
  const cell = [...document.querySelectorAll('.pln-cell')].find((c) => c.querySelector('.pln-dayhead .n')?.textContent === String(day));
  if (!cell) throw new Error(`нет клетки ${day}`);
  return cell as HTMLElement;
};
const rowOf = (scope: HTMLElement, name: string) => within(scope).getByText(name).closest('.pln-row') as HTMLElement;
const rowNames = (scope: Element) => [...scope.querySelectorAll('.pln-row .t')].map((x) => x.textContent);
const norm = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ');
/** Одна сумма: пробелы в ней неразрывные (Intl ru-RU и money()). Фразы — через norm. */
const nb = (s: string) => s.replace(/ /g, '\u00a0');
/** Имя для чтения с экрана — сравниваем с любым пробелом (в суммах они неразрывные). */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nm = (s: string) => new RegExp('^' + esc(s).replace(/ /g, '\\s') + '$');
const closeTop = () => {
  const dialogs = screen.getAllByRole('dialog');
  fireEvent.click(within(dialogs[dialogs.length - 1]).getAllByRole('button', { name: 'Закрыть' })[0]);
};

describe('PlanCalendar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    setNarrow(false);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('итоги: всего, полоса и одна строка «пришло · ждём», янтарное «срок прошёл» — если есть', () => {
    renderCal();
    const inc = screen.getByRole('region', { name: 'Придёт' });
    expect(within(inc).getByText('Придёт в ноябре')).toBeInTheDocument();
    expect(inc.querySelector('.vl')?.textContent).toBe(nb('+8 000 с.'));
    expect(inc.querySelector('.vl')).toHaveClass('inc');
    expect(inc.querySelector('.pln-meter')).toHaveAttribute('aria-hidden', 'true');
    // Просроченного прихода в ноябре нет — ни янтарной строки, ни части полосы.
    expect(norm(inc.querySelector('.sb')?.textContent)).toBe('пришло 5 000 · ждём 3 000');
    expect(inc.querySelector('.pln-meter .late')).toBeNull();
    // Прошлые месяцы — коротко, тем же стилем (getByText сводит пробелы к обычным).
    const prev = within(inc).getByText('и ещё 1 000 с прошлых месяцев');
    expect(prev).toHaveClass('sb', 'prev');
    expect(norm(prev.textContent)).toBe('и ещё 1 000 с прошлых месяцев');

    const exp = screen.getByRole('region', { name: 'Уйдёт' });
    // Пометка «не влияет на деньги» в расход не входит; итог красный, как в клетках.
    expect(exp.querySelector('.vl')?.textContent).toBe(nb('−2 000 с.'));
    expect(exp.querySelector('.vl')).toHaveClass('exp');
    // «осталось» — всё, что ещё не ушло; «срок прошёл» — его часть, янтарём.
    expect(norm(exp.querySelector('.sb > span')?.textContent)).toBe('ушло 0 · осталось 2 000');
    const late = within(exp).getByRole('button', { name: nm('срок прошёл 2 000') });
    expect(norm(late.textContent)).toBe('срок прошёл 2 000');
    expect(late.querySelector('.pln-dot')).not.toBeNull();
    expect(exp.querySelector('.pln-meter .late')).toHaveStyle({ width: '100%' });
  });

  it('«срок прошёл» в карточке включает фильтр просроченного', () => {
    renderCal();
    fireEvent.click(within(screen.getByRole('region', { name: 'Уйдёт' })).getByRole('button', { name: nm('срок прошёл 2 000') }));
    expect(screen.getByRole('button', { name: 'Срок прошёл 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(cellOf(5)).queryByText('Chrono')).not.toBeInTheDocument();
    expect(within(cellOf(5)).getByText('Аренда')).toBeInTheDocument();
  });

  it('карточки «Просрочено» нет — ни на компьютере, ни на телефоне (11.12.2026)', () => {
    const { unmount } = renderCal();
    expect(screen.queryByRole('region', { name: 'Просрочено' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('.pln-sum > .pln-tile')).toHaveLength(2);
    unmount();
    setNarrow(true);
    renderCal();
    expect(screen.queryByRole('region', { name: 'Просрочено' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('.pln-sum > .pln-tile')).toHaveLength(2);
  });

  it('одна операция — одна строка: название и сумма без «с.», цвет по классу', () => {
    renderCal();
    const chrono = rowOf(cellOf(5), 'Chrono');
    expect(chrono).toHaveClass('pln-row', 'inc', 'done');
    expect(chrono.querySelector('.t')?.textContent).toBe('Chrono');
    expect(chrono.querySelector('.a')?.textContent).toBe(nb('+5 000'));
    // Статус не одним цветом: для чтения с экрана — словами.
    expect(chrono).toHaveAccessibleName(nm('Chrono, +5 000 с., пришло'));

    const rent = rowOf(cellOf(5), 'Аренда');
    expect(rent).toHaveClass('pln-row', 'exp', 'late');
    expect(rent.querySelector('.a')?.textContent).toBe(nb('−2 000'));
    // Полное название — в подсказке и для чтения с экрана.
    expect(norm(rent.getAttribute('title'))).toBe('Аренда, −2 000 с., срок прошёл');

    const site = rowOf(cellOf(20), 'Сайт');
    expect(site).toHaveClass('inc', 'wait');
    expect(site).not.toHaveClass('done');

    // Рассрочка из зарплаты — серая строка без знака.
    const note = rowOf(cellOf(10), 'Рассрочка · Фарзона');
    expect(note).toHaveClass('note');
    expect(note.querySelector('.a')?.textContent).toBe('500');
    expect(note).toHaveAccessibleName(nm('Рассрочка · Фарзона, 500 с., не влияет на деньги'));

    // В клетках нет «с.».
    for (const day of [5, 10, 20]) expect(cellOf(day).textContent).not.toMatch(/с\./);
  });

  it('просроченное — янтарная точка перед названием, у остальных точки нет', () => {
    renderCal();
    const rent = rowOf(cellOf(5), 'Аренда');
    const dot = rent.querySelector('.pln-dot');
    expect(dot).toHaveAttribute('aria-hidden', 'true');
    expect(rent.firstElementChild).toBe(dot);
    expect(rowOf(cellOf(5), 'Chrono').querySelector('.pln-dot')).toBeNull();
    expect(rowOf(cellOf(20), 'Сайт').querySelector('.pln-dot')).toBeNull();
  });

  it('просроченная рассрочка, перенесённая на сегодня (overdue), — тоже с точкой и в «Срок прошёл»', () => {
    renderCal({ txns: [
      { id: 'inst-x', date: '2026-11-14', amount: 600, type: 'income', status: 'completed', done: false, overdue: true, comment: 'Рассрочка · Бехруз' },
    ], lateOther: [] });
    const row = rowOf(cellOf(14), 'Рассрочка · Бехруз');
    expect(row).toHaveClass('late');
    expect(row.querySelector('.pln-dot')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Срок прошёл 1' })).toBeInTheDocument();
  });

  it('порядок в дне: просроченное → ожидаемое → сделанное → рассрочки', () => {
    const day = (id: string, extra: any) => ({ id, date: '2026-11-14', amount: 100, status: 'completed', ...extra });
    renderCal({ txns: [
      day('n', { type: 'note', done: false, comment: 'Рассрочка' }),
      day('d', { type: 'income', done: true, comment: 'Пришло' }),
      day('w', { type: 'expense', done: false, comment: 'Ждём' }),
      day('l', { type: 'income', done: false, overdue: true, comment: 'Просрочено' }),
    ], lateOther: [] });
    expect(rowNames(cellOf(14))).toEqual(['Просрочено', 'Ждём', 'Пришло', 'Рассрочка']);
  });

  it('нет итогов дня, значков статуса, слов в клетке и строки значков', () => {
    renderCal();
    expect(document.querySelector('.pln-legend')).toBeNull();
    expect(document.querySelector('.pln-st')).toBeNull();
    expect(screen.queryByLabelText('Значки')).not.toBeInTheDocument();
    // В клетке 5: две строки, без «ждём», «прошло», «срок прошёл», итога дня.
    expect(norm(cellOf(5).textContent)).toBe(norm(`5Аренда${nb('−2 000')}Chrono${nb('+5 000')}`));
    // Сегодня — число в круге без слова «сегодня».
    const today = cellOf(14);
    expect(today).toHaveClass('today');
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(today.textContent).not.toMatch(/сегодня/i);
  });

  it('карточка операции показывает дату: «Срок» у ожидаемого', () => {
    renderCal({ renderStatusControl: () => <p>действия</p> });
    fireEvent.click(within(cellOf(20)).getByText('Сайт'));
    const dialog = screen.getByRole('dialog', { name: 'Операция' });
    expect(norm(within(dialog).getByText('Срок').closest('.cal-item-row')?.textContent)).toContain('20 ноября 2026');
  });

  it('фильтр прячет операции в клетках, но не меняет итоги', () => {
    renderCal();
    expect(within(cellOf(5)).getByText('Аренда')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Приходы' }));
    expect(within(cellOf(5)).queryByText('Аренда')).not.toBeInTheDocument();
    expect(within(cellOf(5)).getByText('Chrono')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Уйдёт' }).querySelector('.vl')?.textContent).toBe(nb('−2 000 с.'));

    fireEvent.click(screen.getByRole('button', { name: 'Только не сделанное' }));
    expect(within(cellOf(5)).queryByText('Chrono')).not.toBeInTheDocument();
    expect(within(cellOf(5)).getByText('Аренда')).toBeInTheDocument();
    expect(within(cellOf(20)).getByText('Сайт')).toBeInTheDocument();
  });

  it('«Срок прошёл N» — между «Расходы» и «Только не сделанное»; только просроченное; повторное нажатие — всё', () => {
    renderCal();
    const chips = within(screen.getByRole('group', { name: 'Что показать в календаре' })).getAllByRole('button');
    expect(chips.map((b) => b.textContent)).toEqual(['Все', 'Приходы', 'Расходы', 'Срок прошёл 1', 'Только не сделанное']);
    const chip = screen.getByRole('button', { name: 'Срок прошёл 1' });
    expect(chip.querySelector('.pln-dot')).not.toBeNull();
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(within(cellOf(5)).getByText('Аренда')).toBeInTheDocument();
    expect(within(cellOf(5)).queryByText('Chrono')).not.toBeInTheDocument();
    expect(within(cellOf(20)).queryByText('Сайт')).not.toBeInTheDocument();
    expect(within(cellOf(10)).queryByText('Рассрочка · Фарзона')).not.toBeInTheDocument();
    fireEvent.click(chip);
    expect(within(cellOf(20)).getByText('Сайт')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Все' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('просроченного нет — фильтра «Срок прошёл» нет', () => {
    renderCal({ txns: items.filter((t) => t.id !== 'sub-rent') });
    expect(screen.queryByRole('button', { name: /^Срок прошёл/ })).not.toBeInTheDocument();
  });

  it('перетаскивание переносит операцию сразу, при ошибке возвращает назад', async () => {
    let reject!: (e: unknown) => void;
    const onMoveItem = vi.fn(() => new Promise<void>((_, rej) => { reject = rej; }));
    renderCal({ onMoveItem, canMoveItem: (t: any) => t.id === 'pp-wait' });

    const row = rowOf(cellOf(20), 'Сайт');
    expect(row).toHaveAttribute('draggable', 'true');
    expect(rowOf(cellOf(5), 'Chrono')).toHaveAttribute('draggable', 'false');

    const dt = { effectAllowed: '', setData: vi.fn() };
    fireEvent.dragStart(row, { dataTransfer: dt });
    fireEvent.dragOver(cellOf(24), { dataTransfer: dt });
    fireEvent.drop(cellOf(24), { dataTransfer: dt });

    expect(onMoveItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'pp-wait' }), '2026-11-24');
    expect(within(cellOf(24)).getByText('Сайт')).toBeInTheDocument();
    expect(within(cellOf(20)).queryByText('Сайт')).not.toBeInTheDocument();

    await act(async () => { reject(new Error('нет сети')); });
    expect(within(cellOf(20)).getByText('Сайт')).toBeInTheDocument();
    expect(within(cellOf(24)).queryByText('Сайт')).not.toBeInTheDocument();
  });

  it('нажатие на операцию открывает карточку со статусом', () => {
    const renderStatusControl = vi.fn(() => <p>статус-контрол</p>);
    renderCal({ renderStatusControl });
    fireEvent.click(within(cellOf(20)).getByText('Сайт'));
    const dialog = screen.getByRole('dialog', { name: 'Операция' });
    expect(within(dialog).getByText('статус-контрол')).toBeInTheDocument();
    expect(renderStatusControl).toHaveBeenCalledWith(expect.objectContaining({ id: 'pp-wait' }), expect.any(Function));
  });

  it('клавиатура: строка — кнопка, Enter и Пробел открывают карточку', () => {
    renderCal();
    const row = rowOf(cellOf(20), 'Сайт');
    expect(row).toHaveAttribute('role', 'button');
    expect(row).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: 'Операция' })).toBeInTheDocument();
    closeTop();
    expect(screen.queryByRole('dialog', { name: 'Операция' })).not.toBeInTheDocument();

    // Пробел — по отпусканию, как у настоящей кнопки.
    fireEvent.keyDown(row, { key: ' ' });
    expect(screen.queryByRole('dialog', { name: 'Операция' })).not.toBeInTheDocument();
    fireEvent.keyUp(row, { key: ' ' });
    expect(screen.getByRole('dialog', { name: 'Операция' })).toBeInTheDocument();
  });

  it('больше пяти операций в дне — пять строк и «ещё N», оно открывает окно дня', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      id: `tx-${i}`, date: '2026-11-12', amount: 1000 + i, type: 'expense', status: 'completed', done: true, comment: `Расход ${i}`,
    }));
    renderCal({ txns: many, lateOther: [] });
    expect(cellOf(12).querySelectorAll('.pln-row')).toHaveLength(5);
    const more = within(cellOf(12)).getByRole('button', { name: 'Ещё 2 операции за 12 ноября' });
    expect(more.textContent).toBe('ещё 2');
    fireEvent.click(more);
    const dialog = screen.getByRole('dialog', { name: 'Чт, 12 ноября' });
    expect(dialog.querySelectorAll('.pln-row')).toHaveLength(7);
    // Порядок — как в клетке: крупное выше.
    expect(rowNames(dialog)[0]).toBe('Расход 6');
  });

  it('пять операций — все видны, без «ещё»', () => {
    const five = Array.from({ length: 5 }, (_, i) => ({
      id: `tx-${i}`, date: '2026-11-12', amount: 1000 + i, type: 'income', status: 'completed', done: false, comment: `Приход ${i}`,
    }));
    renderCal({ txns: five, lateOther: [] });
    expect(cellOf(12).querySelectorAll('.pln-row')).toHaveLength(5);
    expect(within(cellOf(12)).queryByRole('button', { name: /^Ещё/ })).not.toBeInTheDocument();
  });

  describe('телефон', () => {
    beforeEach(() => { setNarrow(true); });

    it('мини-календарь с точками: зелёная, красная, янтарная; бледная — если всё сделано', () => {
      renderCal();
      const day5 = screen.getByRole('button', { name: '5 ноября, 2 операции, срок прошёл' });
      // Приход 5-го уже пришёл — бледная зелёная; расход не оплачен — обычная красная.
      expect(day5.querySelector('.dots i.inc.dim')).not.toBeNull();
      expect(day5.querySelector('.dots i.exp:not(.dim)')).not.toBeNull();
      expect(day5.querySelector('.dots i.late')).not.toBeNull();
      const day20 = screen.getByRole('button', { name: '20 ноября, 1 операция' });
      expect(day20.querySelector('.dots i.inc:not(.dim)')).not.toBeNull();
      expect(day20.querySelector('.dots i.late')).toBeNull();
      expect(screen.getByRole('button', { name: '14 ноября' })).toHaveAttribute('aria-current', 'date');
    });

    it('нажатие на день — окно по центру с операциями дня, строки как в клетке', () => {
      renderCal({ renderStatusControl: () => <p>действия</p> });
      fireEvent.click(screen.getByRole('button', { name: '5 ноября, 2 операции, срок прошёл' }));
      const dialog = screen.getByRole('dialog', { name: 'Чт, 5 ноября' });
      expect(dialog).toHaveClass('pln-day-modal');
      expect(rowNames(dialog)).toEqual(['Аренда', 'Chrono']);
      const rent = within(dialog).getByRole('button', { name: nm('Аренда, −2 000 с., срок прошёл') });
      expect(rent).toHaveClass('pln-row', 'exp', 'late');
      expect(rent.querySelector('.pln-dot')).not.toBeNull();
      expect(rent.querySelector('.a')?.textContent).toBe(nb('−2 000'));
      expect(within(dialog).getByRole('button', { name: nm('Chrono, +5 000 с., пришло') })).toHaveClass('inc', 'done');
      // Ни итогов дня, ни слов статуса.
      expect(norm(dialog.querySelector('.pln-sheet')?.textContent)).toBe(norm(`Аренда${nb('−2 000')}Chrono${nb('+5 000')}`));

      // Строка → карточка операции; окно дня остаётся под ней и снова видно после закрытия.
      fireEvent.click(rent);
      expect(within(screen.getByRole('dialog', { name: 'Операция' })).getByText('действия')).toBeInTheDocument();
      closeTop();
      expect(screen.queryByRole('dialog', { name: 'Операция' })).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Чт, 5 ноября' })).toBeInTheDocument();
    });

    it('пустой день — «В этот день операций нет»', () => {
      renderCal();
      fireEvent.click(screen.getByRole('button', { name: '14 ноября' }));
      const dialog = screen.getByRole('dialog', { name: 'Сб, 14 ноября' });
      expect(within(dialog).getByText('В этот день операций нет')).toBeInTheDocument();
      expect(dialog.querySelector('.pln-row')).toBeNull();
    });

    it('сменили месяц — окно дня прошлого месяца закрывается', () => {
      const { rerender } = renderCal();
      fireEvent.click(screen.getByRole('button', { name: '14 ноября' }));
      expect(screen.getByRole('dialog', { name: 'Сб, 14 ноября' })).toBeInTheDocument();
      rerender(
        <MemoryRouter>
          <PlanCalendar ym="2026-12" txns={items} lateOther={lateOther} />
        </MemoryRouter>,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('окно дня показывает все операции дня, даже если фильтр их прячет', () => {
      renderCal();
      fireEvent.click(screen.getByRole('button', { name: 'Расходы' }));
      fireEvent.click(screen.getByRole('button', { name: /^5 ноября/ }));
      expect(rowNames(screen.getByRole('dialog', { name: 'Чт, 5 ноября' }))).toEqual(['Аренда', 'Chrono']);
    });

    it('список дней: где срок прошёл и с сегодняшнего; «Остальные дни ноября» — все', () => {
      renderCal({ renderStatusControl: () => <p>действия</p> });
      const days = () => [...document.querySelectorAll('.pln-next-day .d')].map((d) => norm(d.textContent));
      // 5-е — срок прошёл, 20-е — после сегодня; 10-е (рассрочка) — под «Остальные дни».
      expect(days()).toEqual(['5 нояб, чт', '20 нояб, пт']);
      expect(screen.queryByText('Ближайшие дни')).not.toBeInTheDocument();
      const row = screen.getByRole('button', { name: nm('Сайт, +3 000 с., ждём') });
      expect(row.tagName).toBe('BUTTON');
      expect(row).toHaveClass('pln-row', 'inc', 'wait');
      expect(row.querySelector('.a')?.textContent).toBe(nb('+3 000'));

      fireEvent.click(screen.getByRole('button', { name: 'Остальные дни ноября' }));
      expect(days()).toEqual(['5 нояб, чт', '10 нояб, вт', '20 нояб, пт']);
      expect(screen.queryByRole('button', { name: 'Остальные дни ноября' })).not.toBeInTheDocument();

      fireEvent.click(row);
      expect(within(screen.getByRole('dialog', { name: 'Операция' })).getByText('действия')).toBeInTheDocument();
    });

    it('сегодня в списке — число в круге и «сегодня» для чтения с экрана', () => {
      renderCal({ txns: [...items, { id: 'tx-t', date: '2026-11-14', amount: 700, type: 'expense', status: 'completed', done: false, comment: 'Такси' }] });
      const head = [...document.querySelectorAll('.pln-next-day .d')].find((d) => d.querySelector('.dn')) as HTMLElement;
      expect(head.querySelector('.dn')?.textContent).toBe('14');
      expect(norm(head.textContent)).toBe('14 нояб, сб, сегодня');
      expect(head.querySelector('.sr-only')?.textContent).toBe(', сегодня');
      expect(head.closest('.pln-next-day')).toHaveClass('today');
    });

    it('«Срок прошёл» показывает дни с просроченным', () => {
      renderCal();
      fireEvent.click(screen.getByRole('button', { name: 'Срок прошёл 1' }));
      const row = screen.getByRole('button', { name: nm('Аренда, −2 000 с., срок прошёл') });
      expect(row.querySelector('.pln-dot')).not.toBeNull();
      expect(screen.queryByRole('button', { name: /^Сайт/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Остальные дни/ })).not.toBeInTheDocument();
    });

    it('окно дня: перенос только в пределах месяца', () => {
      const onMoveItem = vi.fn(() => Promise.resolve());
      renderCal({ onMoveItem, canMoveItem: (t: any) => t.id === 'pp-wait' });

      fireEvent.click(screen.getByRole('button', { name: /^20 ноября, 1 операция/ }));
      const dialog = screen.getByRole('dialog', { name: 'Пт, 20 ноября' });
      expect(dialog.querySelector('.pln-sheet-tot')).toBeNull();
      const input = within(dialog).getByLabelText('Перенести на другой день') as HTMLInputElement;
      expect(input.min).toBe('2026-11-01');
      expect(input.max).toBe('2026-11-30');

      fireEvent.change(input, { target: { value: '2026-12-02' } });
      expect(onMoveItem).not.toHaveBeenCalled();
      fireEvent.change(input, { target: { value: '2026-11-27' } });
      expect(onMoveItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'pp-wait' }), '2026-11-27');
    });
  });
});
