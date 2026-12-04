# Человечек за делом (`components/game/roles`)

`RoleScene` — небольшая анимированная сцена «рабочее место» под роль человека (владелец, 05.12.2026).
Чисто игровая: данные CRM не меняет.

```tsx
import RoleScene, { presenceToSceneState } from '@/components/game/roles/RoleScene'

<RoleScene role={…} userId={…} name={…} look={…} gender={…} state="working|break|home" task?={…} onAction?={…} size?={260} />
```

| Сцена | Роли (ключ или подпись по-русски) |
|---|---|
| монтаж: ноутбук, по таймлайну бегут клипы | `video_editor`, `designer`, «Монтажёр», «Дизайнер» |
| съёмка: штатив, мигает REC, человечек водит камеру | `videographer`, «Видеограф» |
| СММ: телефон, вылетают сердечки и «+1» | `smm_specialist`, `targetologist`, `stories_checker`, «СММ…» |
| продажи: звонок, облачко «…», затем «✓ сделка» | `sales_manager_*`, «…продаж…» |
| разработка: бегут строки кода, иногда «✓ build» | `developer`, «Разработчик» |
| PM: доска, карточка переезжает в соседнюю колонку | `pm_dev`, `producer`, `smm_director`, `dev_director`, «Руководитель…», «Продюсер» |
| остальные: стол с бумагами | всё прочее |

- `state`: `working` — работает; `break` — кофе с паром; `home` — ночь, спит в кровати, «z z z».
  `presenceToSceneState()` переводит и `presence` дома («Смены»), и `activity.state` (`work`/`break`/…) — всё, что не работа и не перерыв, — `home`.
- `task` — пузырь над сценой в одну строку (полный текст — в `title`). Без `task` пузыря нет.
- Клик или тап по человечку — меню из 4 кнопок (иконки, подписи в `aria-label` и `title`): «Помахать», «Порадоваться» (прыжок и конфетти), «Перерыв на кофе» (6 с кофе, только картинка), «Сделать дело» (короткий рывок: работа ускоряется, искорка). Esc или клик мимо закрывают меню, фокус возвращается на человечка.
- `onAction(action)` — `'wave' | 'joy' | 'coffee' | 'work'`, если странице нужен звук или счётчик. Ничего не отправляет.
- `menu` + `onMenu(id)` (v3.1) — свои пункты вместо игровых: список над сценой, иконка и подпись, кнопки ≥ 44 px. Выбор — короткий рывок «сделать дело», меню закрывается, фокус — на человечка. Так «Мой город» даёт «Отметить цель», «Магазин», «Сообщить о результате», «Задачи дня».
- `size` — ширина в px (высота = ширина·0,7 плюс пузырь). Растягивается не шире родителя.
- Только transform и opacity, без фильтров; при `prefers-reduced-motion` всё стоит, кадр понятен и так. `React.memo`.

## «Мой город»

Подключено в `pages/game/design/me/MyTownGame.tsx`: снизу слева поверх карты, `size` 210 (телефон — 150),
`state` из `me.activity.state` (иначе — из смены CRM), `task` — `me.activity.task.title`, свои пункты меню.

## Подключение в окно человека в главном городе

Окно над домом — `HousePop` в `pages/game/GameCityPage.tsx` (внутри `GamePopover`). У `CityHouse` нет ключа роли, есть `roleLabel` — `RoleScene` понимает и подпись:

```tsx
<RoleScene
  role={house.roleLabel} userId={house.userId} name={house.name} look={house.look} gender={house.gender}
  state={presenceToSceneState(house.presence)}
  task={house.activity?.task?.title ?? null}   // задача приходит только себе и основателю, остальным null
  size={232}
/>
```

Ширина окна `GamePopover` по умолчанию 264 px, сцена 232 px помещается вместе с отступами. Неизвестная подпись роли даёт сцену «стол с бумагами»; если есть ключ роли (`GamePerson.role`), лучше передать его.
