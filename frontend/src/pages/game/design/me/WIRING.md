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
3. Внутри вида: полоса показателей, «Главный ход», квесты, сундук (кнопка зовёт `onOpenChest`), серия, зарплата (только если `salary` не null) и «Подробнее» (неделя, коммуналка, награды, звёзды). На странице остаются `GameTabs`, заголовок (на компьютере — ссылка «В главный город») и окошко.
4. Полный экран и формат — `GameStage` вокруг всего вида. На компьютере «Город / Список» (`useStageFormat('me')`): в «Списке» `listView` встаёт на место карты, полоса и квесты остаются. На телефоне (< 768 px) только «Город» — список проектов и так под мини-картой. Pan/zoom — только свой у вида (`usePanZoom`), `GameStage` своего не добавляет.
5. `pages/game/TownMap.tsx`: страница из него больше ничего не берёт. Хелперы `houseColor`, `houseNums`, `stateColor` ещё нужны `MyTownList` — файл удалить, когда список переведут на `meLogic` (`houseColorAt`, `salesFloors`, `stateColor`).
6. Вид карты запоминается под ключами `game:view:me:design` (компьютер) и `game:view:me:mini` (телефон). Старый `game:view:me` можно не чистить.
7. Стили подключаются сами (`me.css`, `lib/game/motion.css`, `components/game/art/art.css`). Обёртка `game-root` виду не нужна: цвета задаются через `.gm-root`.
8. Вид зависит от `components/game/art/` (NpcArt, BuildingArt) — эти файлы должны быть в том же коммите или раньше.
9. Бизнес-стройки (05.12.2026): зона `ProjectBuilds` (под картой на компьютере, после «Мой город» на телефоне) рисует `MyGameView.projects` — здание через `BuildingArt` по `buildingLook(b, true)`, пустой участок — только плита и табличка. Нажатие — `onPick('build', buildKey(townId, buildingId), el)`; окно — `pages/game/ProjectBuildPop.tsx` («Сообщить о результате», мои заявки, цифра мэра). Мэру — значок «Заявки N» в шапке страницы (`pages/game/RequestsInbox.tsx`).
10. Свой дом растёт с уровнем игрока (`homeStage`): 1 — фундамент, 2 — стены, 3+ — дом, 5+ — флаг. Украшения нет до первой награды — места под него не видно.
