# «Команда» по макету — как подключить в `pages/game/TeamTownsPage.tsx`

1. Импорт: `import TeamDesignView from './design/team/TeamDesignView'` (стили `team.css` вид подключает сам, префикс `gtm-`).
2. В `TeamTowns()` оставить: `FounderGate`, `useQuery(gameKeys.team)`, `GameTabs`, скелет и ошибку при `!data`, `PraiseDialog`.
3. Всё, что рисуется после `if (!data)` (шапка, `TeamEnergy`, фильтры, сетка `PersonCard`, `Moves`, `More`), заменить на
   `<TeamDesignView data={data} onPick={onPick} filter={filter} onFilter={setFilter} />`. Фильтр — в адресе `?show=`
   (`useUrlState('show', 'all', TEAM_FILTER_KEYS)`; ключи как в ссылках «Бизнесов» и «Итогов недели»: `lowEnergy`, `free`, `help`).
   Без `filter`/`onFilter` вид помнит фильтр сам (`useState`).
4. Окно над человеком: `const pop = useGamePopover<Person>()` и стабильный обработчик
   `const onPick = useCallback((_k: 'person', id: string, el: HTMLElement) => { const p = q.data?.people.find(x => x.id === id); if (p) pop.toggle(el, p) }, [q.data, pop.toggle])`.
5. Рядом с видом: `{pop.pop && <GamePopover anchor={pop.pop.el} onClose={pop.close} label={pop.pop.data.name}>…</GamePopover>}`.
   В окне — то, что раньше было кнопками карточки и «Ходов»: «Похвалить» (`setPraise`), «1:1» (`/ceo?tab=week`), «Задачи» (`/tasks`),
   энергия с советом. Кнопки «Открыть», «Разгрузить», «Назначить 1:1», «Похвалить», «Дать задачу» в виде зовут именно `onPick`.
6. Ходы коммуналки (свет/вода/сад) — обычные ссылки в CRM (`/employee-access`, `/employees`, `/tasks`), обработчик не нужен.
7. После отправленной звезды — `qc.invalidateQueries({ queryKey: gameKeys.team })`: вид сам ничего не хранит.
8. Картинки уже новые: `components/game/art/NpcArt` и `art/BuildingArt`; `EnergyBattery`, `PresenceDot` — как были.
9. Телефон: одна колонка, городок человека сверху карточки на всю ширину, 375 px без горизонтальной прокрутки — отдельной вёрстки не нужно.
10. v3 (05.12.2026): окно над человеком заменено листом `PersonSheet` (справа 420 px, на телефоне снизу): оснащение-переключатели (`PUT /game/people/:id/props`), «+ Свойство», «Похвалить», «Задачу», «1:1», бонус монетами. В шапке вида — `actions` (страница кладёт туда «Награды N» — `rewards/RewardsAdmin`). Зарплаты в карточке больше нет.
- v3, правки после ревью (05.12.2026): колонка «Ходы руководителя» — `StageSide id="team"` (`head={false}`, кнопка — `StageSideToggle` в шапке «Ходов», помнится `game:panel:team`); скрытая — колонка схлопывается. Под видом страница показывает `goals/GoalsApproval` (цели команды на одобрение; пусто — блока нет).
- v3.1 (05.12.2026): в `actions` шапки — `goals/GoalsApproval` → `GoalsApprovalButton` («Цели N», лист одобрения) и
  `rewards/RewardsAdmin` → `RewardsAdminButton` («Магазин N»: лист «Магазин команды» — «Заявки», «Награды», «Здания» =
  `coins/CoinShopAdmin`). Под видом списка целей больше нет. Обмена монет на деньги нет. Цитадель в «Подробнее» —
  одна полоса `studioOf(citadel)` (founderKit): монеты команды, без «узкого места». Страница без карты —
  прокручивается внутри оболочки (`components/game/SHELL.md`), отступы `p-3 sm:p-4`.
- v3.1, правки после тестов (05.12.2026): коммуналки и оснащения нет — ни группы «Коммуналка домов» в «Ходах», ни
  «Свет / Вода / Тепло / Сад» и «Оснащение» в карточке, ни переключателей свойств в `PersonSheet` (п.6 выше больше не
  действует). «Энергия на нуле» в «Ходах» — только как фильтр (на нуле); перегруженные — своя группа «Перегружены».
  Узкий экран (≤1100 px): колонки «Ходов» нет — кнопка «Ходы N» в шапке рядом с «Цели» и «Магазин» открывает лист.
