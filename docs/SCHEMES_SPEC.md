# «Схемы бизнеса» — раздел CRM (спецификация, 18.12.2026)

Владелец 18.12.2026: «Прототип мне полностью понравился… начни интеграцию в основной сайт». Доработки владелец
будет говорить по ходу. Источник поведения и вида — прототип
`/Users/boboevmuhammad/sabtcrm/reports/skhemy-biznesa-prototip-2026-12-18.html` (один HTML: CSS + скрипт ~2900 строк,
83 автотеста в браузере). Переносим **как есть**: что работает в прототипе — работает в CRM.

## 1. Кто видит

- Только основатель: `canSeeCeo` на сайте, `CeoGuard` на сервере (как «Кабинет CEO»; под «Войти как» не открывается).
- Пункт меню «Схемы бизнеса» — у основателя, рядом с «Кабинетом CEO».
- **Суммы скрыты по умолчанию** (решение владельца 18.12.2026, только для этого раздела): кнопка «Показать суммы»;
  сами прячутся через минуту без действий и при уходе со вкладки. Уже сделано в прототипе — переносится без изменений.

## 2. Что на доске

Наверху «Всё вместе» (деньги агентства за месяц), под ним проекты: WeBrand (направления СММ и Разработка), Namo
(База лиц, Клиенты), Sabt (Клиенты, Оплаты), Samad (Пилот, Договоры). У направления — своя схема (воронка, деньги,
задачи, цифры из разделов CRM). Доску можно править: двигать, красить, добавлять и удалять проекты, направления,
блоки, фигуры (11 форм), заметки, связи. Месяц переключается стрелками «‹ Декабрь 2026 ›».

## 3. Сервер (`backend/src/modules/schemes`)

Все адреса — `@UseGuards(JwtAuthGuard, CeoGuard)`, префикс `/api/schemes`. Под «Войти как» запись запрещена.

### 3.1 Доска

- `GET /api/schemes/board` → `{ board: SavedBoard | null, updatedAt: string | null }`.
  `null` — доску ещё не сохраняли: сайт строит доску по умолчанию (как прототип).
- `PUT /api/schemes/board`, тело `{ board: SavedBoard }` → `{ updatedAt }`. Последняя запись побеждает.
  `SavedBoard = { v: 2, nodes: object[], links: [string, string][], groups: Record<string, object> }` —
  ровно то, что пишет `persist()` прототипа. Сервер проверяет форму (массивы, ≤ 3000 узлов, ≤ 6000 связей,
  id — строки ≤ 80 символов) и размер (≤ 1 МБ), остальное хранит как есть (jsonb).
  Тело больше 100 КБ — свой парсер в `main.ts` только для этого адреса (лимит 1 МБ; обёртка не `jsonParser`).
- Таблица `business_schemes` (id text PK = 'main', board jsonb, "updatedAt" timestamptz, "updatedBy" uuid).

### 3.2 Живые цифры месяца

`GET /api/schemes/data?ym=YYYY-MM` (по умолчанию — текущий месяц по Asia/Dushanbe) →

```ts
interface SchemesData {
  ym: string;                                   // '2026-12'
  total: { received: number; spent: number; waiting: number };   // всё агентство за месяц, из «Финансов»
  // Цифры для блоков и карточек: источник → область → число. Области: '_' — всё агентство, 'smm', 'dev',
  // 'namo' | 'sabt' | 'samad' — свои проекты (по метке / тегу). Нет данных — ключа нет (на сайте «—»).
  met: Record<MetSrc, Partial<Record<Scope, number>>>;
  funnels: { smm: Funnel; dev: Funnel };
  people: { id: string; name: string; role: string }[];  // активные сотрудники; name — как в «Игре» (только имя, у тёзок + буква фамилии)
  owners: Partial<Record<'smm' | 'dev' | 'namo' | 'sabt' | 'samad', string>>; // id ответственного по умолчанию
}
type Scope = '_' | 'smm' | 'dev' | 'namo' | 'sabt' | 'samad';
type MetSrc = 'fin.in' | 'fin.wait' | 'fin.late' | 'fin.spent' | 'fin.payers' | 'cl.active' | 'cl.pause' | 'cl.tag'
  | 'sl.new' | 'sl.deals' | 'tk.open' | 'smm.content' | 'dev.proj' | 'cast.faces';
type Per = 'm' | 'q' | 'y';                     // месяц ym; 3 месяца по ym включительно; 12 месяцев по ym включительно
interface Funnel {
  // Сколько заявок направления дошли до этапа: Новый, Контакт, Встреча, КП, Договор, Выиграно (созданы в периоде)
  steps: Record<Per, [number, number, number, number, number, number]>;
  got: Record<Per, number | null>;              // получено денег за период (Финансы)
  who: Record<Per, [name: string, leads: number, won: number, received: number][]>;   // кто ведёт заявки
  from: Record<Per, [source: string, leads: number, won: number][]>;                 // откуда заявки (топ-5)
  lost: Record<Per, [reason: string, count: number][]>;                              // причины отказа (топ-5)
  clients: { active: number; pause: number; renewed?: number; prevActive?: number; review?: number };
  money: {
    in: number; plan: number; waiting: number;                       // за месяц ym
    late: { amount: number; count: number; items: { name: string; amount: number; due: string }[] };  // просрочено, due — YYYY-MM-DD
    pauseMonthly?: number;                                           // СММ: сколько в месяц стоят клиенты на паузе
    lostLeads: number;                                               // потеряно заявок за месяц
  };
  owners: Partial<Record<'late' | 'pause' | 'churn' | 'wait' | 'lost', string>>;   // id сотрудника по умолчанию для задачи
}
```

Значения считаются по тем же правилам, что в своих разделах (деньги — как «Доход» в «Финансах», заявки — как
«Продажи»/«Клиенты», анкеты — «Кастинг»), без своих новых правил. Свои проекты агентства (Namo, Sabt, Samad, Webrand)
в «Финансах» не клиенты — для них цифры берутся по метке заявки в «Клиентах» и из «Кастинга».
Логика подсчёта — в `schemes-data.logic.ts` (чистые функции) и покрыта `*.spec.ts`.

### 3.3 Задачи из схем

- `POST /api/schemes/tasks` `{ scheme: string, key: string, title: string, assigneeId: string, dueDate: 'YYYY-MM-DD' }`
  → создаёт обычную задачу CRM (как модуль задач; постановщик — основатель; в описании «Из «Схем бизнеса»: …»)
  и запоминает связь в `business_scheme_tasks` (taskId, scheme, key, "createdAt"). Ответ — задача в виде `SchemeTask`.
- `GET /api/schemes/tasks` → `SchemeTask[]` (последние 200): `{ id, scheme, key, title, assigneeId, assigneeName, dueDate, status, done: boolean }`.
- `tk.open` в `met`: открытые задачи из схем по проекту/направлению (`'_'` — все).

### 3.4 Уточнения сервера (18.12.2026, по коду)

- Все адреса — только основатель (`CeoGuard`), под «Войти как» — 403. Ошибки — 400 с русским текстом
  (`message`); доска больше 1 МБ — 413.
- Доска: лишнее поле верхнего уровня (кроме `v, nodes, links, groups`) — 400; связь — `[from, to]` или
  `[from, to, { c?, dash? }]`; `groups` — объект, не больше 500 областей.
- Цифры месяца сервер держит 30 с (кроме `tk.open` — всегда свежие); новая задача сбрасывает кэш.
- Область `dev` в деньгах и клиентах = направления «Финансов» `development + design + maintenance` (всё, что не СММ);
  `fin.in._` — весь доход месяца из «Обзора» (может быть больше `smm + dev`, если есть доход без направления).
- `tk.open` дополнительно отдаёт число по id каждой схемы (`'smm'`, `'namo_base'`, `'d1x…'`); область новой схемы —
  по началу id или по родителю в сохранённой доске.
- Нет источника — ключа нет: `cl.tag` всегда `{}` (у заявок в «Клиентах» нет поля метки); для `namo/sabt` — только
  `cast.faces.namo` и `tk.open`, для `samad` — ещё цифры «Базы Samad» (ниже). `smm.content` — % публикаций в срок (как в «Компасе»), без
  публикаций — ключа нет.
- **Область Samad — из «Базы Samad»** (19.12.2026, `docs/SAMAD_CLIENTS_SPEC.md`; утром база называлась «База Sabt» и
  питала область Sabt — владелец поправил: база застройщиков принадлежит Samad). Заявки `client_leads.base = 'samad'`
  (`samadLeadCounts`): `sl.deals.samad` — договоры: клиенты на этапе «Выиграно» за всё время (цель «Samad · Договоры
  из 2»), `cl.active.samad` — в работе (не выиграно, не проиграно, не на паузе), `cl.pause.samad` — на паузе,
  `sl.new.samad` — созданы в месяце (день Душанбе). В `'_'` и воронки WeBrand не входят. Выборка не удалась — ключа
  `samad` нет («—»). В схеме Samad блок называется «Договоры Samad», «Открыть в «Базе Samad»» ведёт на
  `/clients/samad`; на карточке «Samad · Договоры» — «N в работе», «M новых заявок». «Пилот» и всё у Sabt — руками.
- `got` воронки — сумма «получено» менеджеров продаж направления по плану продаж (деньги «Финансов» по дню прихода);
  менеджеров нет — `null`. `steps/from/who` — заявки, созданные в периоде (день по Душанбе); `lost` и `lostLeads` —
  проигранные в периоде.
- `SchemeTask.status` — статус задачи CRM (`new | in_progress | done | cancelled`); `dueDate` — день срока по Душанбе
  (задача ставится на 18:00); срок — не раньше сегодня и не дальше года.

## 4. Сайт (`frontend/src/pages/schemes`)

- Маршрут `/schemes`, страница `SchemesPage.tsx` (lazy), правило в `canAccessRoute`, пункт в `navItems.ts`
  (фильтр `canSeeCeo`), иконка из lucide-react 0.288.
- Доска — код прототипа, перенесённый модулем `engine.ts` (`// @ts-nocheck`): `mountSchemes(root, opts) → destroy()`.
  Всё, что прототип вешал на `window`/`document`, снимается в `destroy()`. Свой CSS — `schemes.css` внутри
  `.schemes-root` (как `finance.css` в `.fin-root`). Боковое меню прототипа и плашка «Прототип: …» — не переносятся
  (меню — CRM).
- Данные: `services/schemes.api.ts` (`schemesKeys`, `schemesApi`). Доска грузится с сервера; сохранение — с задержкой
  ~800 мс после изменения (и сразу при уходе со страницы). Не сохранилось — тост «Не сохранилось, повторим» и повтор.
  Вид (открытые схемы, свёрнутые направления, приближение) — как в прототипе, в localStorage.
- Телефон: нижнее меню CRM 62 px + safe-area — плавающие элементы доски (масштаб, панель правки, тосты) выше
  `bottom: ~100px`; кнопка «Сообщить о проблеме» CRM не закрывает масштаб.
- Режим проверки: `localStorage.setItem('schemes-debug', '1')` — `window.__schemes` (доска, цифры, вид, `byId`,
  `render`, `setEdit`, `setSums`… — для проверки из консоли) и **сохранение на сервер и задачи выключены** (плашка
  «Режим проверки — изменения не сохраняются»). eval не используется: на сайте он запрещён политикой безопасности (CSP).
  Без этого ключа отладки нет.
