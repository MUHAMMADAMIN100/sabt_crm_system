# Как подключён `MyTownDesignView` («Мой город» по макету)

Подключено 04.12.2026 в `pages/game/MyTownPage.tsx` (функция `MyBody`).

1. Страница: данные (`gameApi.me`, `gameKeys.me`), сундук (`useMutation` → `gameApi.openChest`, тосты) и окошко над объектом. Вид только рисует:
   ```tsx
   const { pop, close, toggle } = useGamePopover<{ kind: PickKind; id: string }>()
   const pick = useCallback((kind: PickKind, id: string, el: HTMLElement) => toggle(el, { kind, id }), [toggle])
   <GameStage title="Мой город" formats={formats} format={format} onFormat={setFormat}>
     <MyTownDesignView data={data} onPick={pick} selected={pop?.data ?? null}
       onOpenChest={openChest} chestPending={chestPending} listView={format === 'list' ? <MyTownList …/> : null} />
   </GameStage>
   <GamePopover anchor={pop?.el ?? null} onClose={close} className="game-root" label="…">…</GamePopover>
   ```
2. Окошко разбирает `kind`: `'house'` — дом-проект (сделано / этаж, стадия, части, этапы сделки, риск, нормы, «Открыть в CRM»; цвет — `houseColorAt(индекс дома)`), `'npc'` — сам человек (смена, энергия с подсказками `energyTip`, главный ход, «Вернуть серию»), `'home'` — коммуналка (`utilItems(me.util)` из gameUi, ссылки «как включить»). Окно рисуется вне `.gm-root`, поэтому в нём цвета `--g-*` из game.css.
3. Внутри вида (v3, 05.12.2026): полоса сверху (уровень на портрете, монеты · серия · сундук, батарейка), «Главный ход», «Сегодня» (до 3 задач и большой сундук — кнопка зовёт `onOpenChest`), «Награды» (цель и магазин — `pages/game/rewards/RewardsShop`), ремесло роли (`meV3.CraftCard`), «Мои бизнесы» (идея, «изучил» — `BusinessNote`) и «Подробнее» (неделя, оснащение, полка, звёзды). Денег и зарплаты в игре нет. На странице остаются `GameTabs`, заголовок (на компьютере — ссылка «В главный город») и окошко.
4. Полный экран и формат — `GameStage` вокруг всего вида. На компьютере «Город / Список» (`useStageFormat('me')`): в «Списке» `listView` встаёт на место карты, полоса и квесты остаются. На телефоне (< 768 px) только «Город» — список проектов и так под мини-картой. Pan/zoom — только свой у вида (`usePanZoom`), `GameStage` своего не добавляет.
5. `pages/game/TownMap.tsx`: страница из него больше ничего не берёт. Хелперы `houseColor`, `houseNums`, `stateColor` ещё нужны `MyTownList` — файл удалить, когда список переведут на `meLogic` (`houseColorAt`, `salesFloors`, `stateColor`).
6. Вид карты запоминается под ключами `game:view:me:design` (компьютер) и `game:view:me:mini` (телефон). Старый `game:view:me` можно не чистить.
7. Стили подключаются сами (`me.css`, `lib/game/motion.css`, `components/game/art/art.css`). Обёртка `game-root` виду не нужна: цвета задаются через `.gm-root`.
8. Вид зависит от `components/game/art/` (NpcArt, BuildingArt) — эти файлы должны быть в том же коммите или раньше.
9. Бизнес-стройки (05.12.2026): зона `ProjectBuilds` (под картой на компьютере, после «Мой город» на телефоне) рисует `MyGameView.projects` — здание через `BuildingArt` по `buildingLook(b, true)`, пустой участок — только плита и табличка. Нажатие — `onPick('build', buildKey(townId, buildingId), el)`; окно — `pages/game/ProjectBuildPop.tsx` («Сообщить о результате», мои заявки, цифра мэра). Мэру — значок «Заявки N» в шапке страницы (`pages/game/RequestsInbox.tsx`).
10. Свой дом растёт с уровнем игрока (`homeStage`): 1 — фундамент, 2 — стены, 3+ — дом, 5+ — флаг. Украшения нет до первой награды — места под него не видно.
11. v3 (05.12.2026): общие куски — `meV3.tsx` (TopStrip, CoinsStat, TodayQuests, BigChest, CraftCard). Подсказки — атрибуты `data-tip`/`data-tip-t` (`rewards/rewardUi.tp`) для общего слоя GameTip; нативных `title` в новом коде нет.
12. v3, правки после ревью (05.12.2026): правая колонка — `StageSide id="me"` («Задачи и награды», кнопка скрыть/показать, `game:panel:me`). Окно карты — общий `MyTownMap` (режимы `desk` / `desk-full` / `phone-full`; insets от панели, «как было» с центром на своём доме — `homeCenter`). Полный экран компьютера: карта на всю высоту, колонка слоем поверх, бизнес-стройки — в ней. Полный экран телефона (`MyTownMobile` → `MobileFull`): большая карта, чипы «монеты · серия · сундук», остальное — в нижнем листе (строка «Сегодня»). Вид помнится под `game:view:me:design`, `…:design:full`, `game:view:me:m-full`.
13. Подсказки карты — `tip()` из `lib/game/tips` на домах (`num.crm`, `level.house`), нормах, стройках, своём доме (`utils`, значки `util.*`), звезде (`stars`), Цитадели (`level.citadel`), человечке. «Мои цели» — `goals/GoalsPanel` (в колонке, в ленте и листе телефона). Денежные здания и нормы (`isMoneyBuild`, `gameNorms`) — без сумм, только процент.
