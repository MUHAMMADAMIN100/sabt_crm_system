# «Мой день CEO» по макету — как подключить в `pages/game/CeoTownPage.tsx`

1. Импорт: `import CeoDesignView from './design/ceo/CeoDesignView'` (стили `ceo.css` вид подключает сам, префикс `gceo-`).
2. В `CeoTown()` оставить: `FounderGate`, `useQuery(gameKeys.ceo)`, скелет и ошибку при `!data`. Всё после `if (!data)`
   (шапка, `ResourceBar`, HUD, «Главный ход», карта, карточка выбранного) заменить на
   `<CeoDesignView data={data} onPick={onPick} lookOf={lookOf} selectedId={pop.pop?.data.id ?? null} />`.
3. `lookOf(userId, name)` — внешность из кэша команды (`qc.getQueryData<TeamView>(gameKeys.team)`); можно не передавать —
   тогда человек рисуется по имени. Сервер сейчас шлёт `userId: null`, поэтому ищите и по `name`.
4. Пан и зум уже внутри: вид кладёт сцену (`CeoScene`, `CEO_SCENE_W × CEO_SCENE_H`, один слой) в окно `usePanZoom`
   (ключ `game:view:ceo-day`) с `PanZoomControls`. Нужна сцена отдельно (например, в `GameStage` на весь экран) —
   экспортированы `CeoScene` и `ceoLayout(data, lookOf)`.
5. Окно над объектом: `const pop = useGamePopover<{ kind: CeoPickKind; id: string }>()`,
   `const onPick = useCallback((kind, id, el) => pop.toggle(el, { kind, id }), [pop.toggle])` — обязательно `useCallback`:
   сцена под `React.memo`. id домов: `p:<id приоритета>`, `f:<taskId пожара>`, `h:<taskId встречи 1:1>`, `hall`, `acad`, `cit`;
   `npc` — человек у дома 1:1 (`userId`, иначе `taskId` встречи). Строитель у стройки открывает её же (`p:<id>`).
6. В окне: стройка — `taskId` приоритета (`/tasks?task=`), пожар — «Делегировать» (задача CRM), 1:1 — «Провести 1:1»
   (кабинет CEO), `hall` — `/game/week`, `cit` — `/game/city`. Ворота в бизнесы и «Главный город» — уже ссылки.
7. «Главный ход», квесты и строки панели «Дома недели» сами двигают карту к дому и зовут `onPick` с кнопкой как якорем.
8. Блок «Главные ходы по портфелю» (`PortfolioMoves`) в макете не было — если нужен, оставьте его над видом.
9. v3 (05.12.2026, п.2): панель «Дома недели» — `StageSide id="ceo" side="bottom"` (`game:panel:ceo`): кнопка «скрыть»
   в шапке, скрытая — кнопка «Дома недели» на её месте. В полном экране GameStage (`useStageFull()` → `.gceo--full`)
   карта во всю высоту, панель — слоем над низом карты; телефон — карта первым экраном, панель — нижний лист; «Подробнее» скрыт.
10. v3.1 (05.12.2026, «под картой ничего»): в оболочке игры (`useStageFull()` = true) шапки нет, карта — на всю высоту;
   уровень, два индекса и одна карточка «Главный ход» — слой `.gceo-ovl` поверх карты слева сверху (телефон — под строкой
   кнопок GameStage, уровень — в подсказке). Строителей, ресурсов клана, квестов, «пятницы» и списка ворот нет.
   Страница кладёт в `actions` GameStage «Мои цели» (лист с `goals/GoalsPanel isFounder`) и «По бизнесам N»
   (лист: задачи основателя в каждом бизнесе — `world.towns[].jobs` с `npc === мой id`, заявки команды, ходы
   `world.moves`; `bizTodos()` в `CeoTownPage.tsx`). Цитадель — `studioOf()` из founderKit, без сумм и «узких мест».
