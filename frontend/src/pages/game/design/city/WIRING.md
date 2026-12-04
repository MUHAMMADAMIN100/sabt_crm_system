# Как подключён `CityDesignView` (Главный город по макету)

Подключено 04.12.2026 в `pages/game/GameCityPage.tsx` (функция `CityBody`).

1. Страница: данные (`gameApi.city`, `gameKeys.city`, свежие 60 с), права и окна. Вид только рисует:
   ```tsx
   const { pop, close, toggle } = useGamePopover<{ kind: PickKind; id: string }>()
   const onPick = useCallback((kind: PickKind, id: string, el: HTMLElement) => toggle(el, { kind, id }), [toggle])
   const openDlg = useCallback(() => { setDlgUsed(true); setDlg(true) }, [])
   <GameStage title="Главный город" formats={['city', 'list']} format={format} onFormat={setFormat}>
     <CityDesignView data={city} isFounder={city.viewer === 'ceo'} onPick={onPick} onOpenCitadel={openDlg}
       listView={format === 'list' ? <CityList city={city} onHouse={…} /> : null} />
   </GameStage>
   ```
   `onPick` и `onOpenCitadel` стабильные (`useCallback`) — сцены в `React.memo`.
2. Окошко над объектом (`GamePopover`): `'house'` и `'npc'` — `HousePop` по `userId` (имя, статус по «Сменам», вклад недели, коммуналка; основателю — «Подробнее» → `/game/team`); `'citadel'` — уровень, готовность в процентах, `c.etaText` и «Подробнее» → окошко закрыть, открыть `CitadelDialog`.
3. На странице остались: `GameTabs`, заголовок, форма фонда (`FundSettingsForm`, основателю при `!c.configured`), `GamePopover`, `CitadelDialog` (ленивые, окно Цитадели подгружается заранее). Полоса клана, «Подробнее» (битва, вклад), лента клана (пустая не рисуется), условные знаки и «Без света» — внутри вида; старые блоки страницы убраны.
4. Формат «Список» — `listView` встаёт на место карты; полоса клана, «Подробнее», лента и лист телефона остаются. Карта и её `usePanZoom` монтируются только в формате «Город» (`DeskMap` / `MobileMap`); `GameStage` своего pan/zoom не добавляет.
5. Обёртка `game-root` на странице осталась: на её переменных (`--g-*`) держится `GamePopover`. У вида свои цвета (`--gc-*`, `city.css`), тёмная и светлая тема — по классу `dark` на `<html>`.
6. Телефон (< 768 px) вид переключает сам. Кнопки масштаба — справа сверху под ресурсами (`!top-[68px]`, слой ниже пояснения ресурса), внизу справа они закрывали дома. Боковые отступы страницы на телефоне не убирали: `-mx-4` сломал бы полный экран `GameStage`.
7. `CityMap.tsx` удалён (`presenceText` нигде больше не нужен). `CityList.tsx` — формат «Список».
8. Тесты — `GameCityPage.test.tsx`: кнопки домов «Имя: на работе. Вклад недели…», Цитадель на карте «Цитадель «…», уровень N…», вывеска «… Открыть окно Цитадели», ресурсы «Золото: …».
9. Вид карты запоминается отдельно: `game:view:city-design` (компьютер) и `game:view:city-design-m` (телефон); формат — `game:format:city`.

## v3 (05.12.2026, п.7–8, п.15)

10. Офис — `CityOffice.tsx` (здание слева от Цитадели, терраса с двумя столами, кофе-точка, переговорная,
    машина «на выезде»). Геометрия и ключевые кадры — `cityArt.ts` (`oiso`, `OFFICE_*`, `strollCss`, `tripCss`,
    `officeTrip`, `mobileOfficeArt`). Слой офиса `OFFICE_Z = 460` — выше Цитадели: её круглая кнопка заходит на террасу.
11. Кто где — `cityActivity.ts`: `activityOf(h)` (сервер `CityHouse.activity`, иначе по `presence`), `spotOf` →
    desk / coffee / meeting / field / home / sleep / vacation. Страница опрашивает `GET /game/city/activity`
    раз в 60 с (`fetchCityActivity`, ошибка — опрос выключается) и сливает в город (`mergeActivity`).
12. Окна страницы: `'npc'` и `'house'` — окно человека (статус, где, сейчас, с какого времени; основателю —
    «Открыть задачу», «Дать задачу», «Похвалить»), `'office'` — кто на смене и чем занят.
13. Денег нет (п.15): кнопки «Счёт фонда» и `FundSettingsForm` на странице больше нет; золото — штуки для всех.
