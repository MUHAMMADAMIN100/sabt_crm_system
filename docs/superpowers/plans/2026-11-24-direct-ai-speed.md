# ИИ в Директе отвечает почти мгновенно — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ответ ИИ клиенту в Instagram за 2–3 с вместо 10–15 с.

**Architecture:** убираем 6-секундную паузу (ход ИИ стартует сразу, а дописанные клиентом сообщения ловятся переписыванием неотправленного ответа), выключаем рассуждение модели только для Директа (опция `fast` в `chatStep`), шлём клиенту «Просмотрено» + «печатает…», профиль нового клиента грузим параллельно с ИИ.

**Tech Stack:** NestJS, TypeORM (raw SQL), Jest, OpenAI Responses API, Instagram Graph API.

**Spec:** `docs/superpowers/specs/2026-11-24-direct-ai-speed-design.md`

## Global Constraints
- Рассуждение выключается ТОЛЬКО для ИИ Директа; голосовой бот (`voice-assistant/agent.ts`) вызывает `chatStep` без опции — поведение прежнее.
- Не больше **2** переписываний подряд (`MAX_REWRITES = 2`).
- Сбой «Просмотрено»/«печатает…» не мешает ответу и передаче.
- Что говорит ИИ (подсказка, цены, номер, распределение) — не меняется.
- Замер 24.11: модель НЕ пишет текст вместе с вызовом инструментов даже по прямой подсказке — пункт «одно обращение вместо двух» из спеки снят (условие спеки «оставляю, только если проходит» не выполнено).

## Review Focus
1. Клиент пишет 3 сообщения за секунду (Meta может прислать их одним вебхуком) — один ответ на все, а не три.
2. Сообщение пришло в миг между проверкой «новых нет» и снятием захвата хода — не теряется (проверка после `release`).
3. Первое сообщение клиента сразу с номером — к передаче профиль (@ник) уже загружен: повторный клиент узнаётся, у лида есть Instagram.
4. Клиент пишет без остановки — ИИ всё равно отвечает (предел переписываний), а не молчит.
5. Instagram отверг mark_seen/typing_on — ответ ИИ всё равно уходит.

---

### Task 1: опция `fast` в `chatStep`

**Files:**
- Modify: `backend/src/modules/voice-assistant/ai/chat.ts`
- Test: `backend/src/modules/voice-assistant/ai/chat.fast.spec.ts` (новый)

**Interfaces:**
- Produces: `chatStep(messages, tools, preferred?, options?: ChatOptions)`, `export interface ChatOptions { fast?: boolean }`, `export function fastestEffort(model: string): '' | 'none' | 'minimal' | 'low'`.

- [ ] Тесты (`global.fetch` подменён, ловим тело запроса; env `OPENAI_API_KEY=x`, без Groq/Gemini):
  - `fastestEffort`: `gpt-5.4-mini`→`none`, `gpt-6`→`none`, `gpt-5-mini`→`minimal`, `gpt-5`→`minimal`, `o4-mini`→`low`, `gpt-4.1-mini`→`''`.
  - Responses API, `fast: true` → `body.reasoning` = `{ effort: 'none' }`; без опции → `{ effort: 'low' }` (как сейчас).
  - `OPENAI_REASONING=medium` + `fast: true` → всё равно `none`.
  - `OPENAI_MODEL=gpt-4.1-mini` + `fast` → в теле нет `reasoning`.
  - `OPENAI_API_MODE=chat` + `fast` → `reasoning_effort: 'none'`.
- [ ] Убедиться, что падают.
- [ ] Реализация: `options` протягивается `chatStep → callProvider → callOnce/callResponses`; при `fast` усилие = `fastestEffort(p.model)` (пусто — параметр не шлём); повтор при 400 «reasoning» сохраняет `options`.
- [ ] Тесты проходят; `voice-assistant.spec.ts` зелёный.

### Task 2: ИИ Директа ходит быстрым режимом

**Files:**
- Modify: `backend/src/modules/direct/ai/direct-ai.agent.ts`
- Test: `backend/src/modules/direct/ai/direct-ai.agent.fast.spec.ts` (новый, `jest.mock('../../voice-assistant/ai/chat')`)

- [ ] Тест: `runAgent(input)` без своего `chat` → `chatStep` вызван с 4-м аргументом `{ fast: true }`.
- [ ] Реализация: `const fastChat: Chat = (m, t) => chatStep(m, t, undefined, { fast: true })`, умолчание `runAgent(input, chat = fastChat)`.
- [ ] `direct-ai.agent.spec.ts` зелёный.

### Task 3: «Просмотрено» + «печатает…», профиль параллельно

**Files:**
- Modify: `backend/src/modules/direct/instagram.api.ts` — `markSeen(account, recipientId): Promise<void>` (`sender_action: 'mark_seen'`).
- Modify: `backend/src/modules/direct/direct.service.ts`
- Test: `backend/src/modules/direct/direct.spec.ts`

**Interfaces:**
- Produces: `DirectService.showAiTyping(conversationId: string): Promise<void>` — mark_seen, затем typing_on; ошибки глотает (debug-лог), никогда не бросает. `DirectService.profileReady(conversationId: string): Promise<void>` — ждёт идущую загрузку профиля, если она есть.

- [ ] Тесты: `showAiTyping` шлёт `markSeen` и `typing` по аккаунту чата; если `markSeen` бросил — `typing` всё равно ушёл и метод не бросил; нет аккаунта — ничего не шлёт. Входящее от нового клиента: `aiTakes` вызывается раньше, чем завершилась загрузка профиля; `profileReady` резолвится только после неё.
- [ ] Реализация: `private profileLoads = new Map<string, Promise<void>>()`; в `applyIncoming` фоном: старт профиля (не ждём) → `releaseStranded` → `aiTakes` → старт `fetchFiles` (с `.catch`) → `await` профиль → `announce` (как раньше, при `!aiTook`) → `await` файлы.
- [ ] Тесты `direct.spec.ts` зелёные.

### Task 4: ход ИИ без паузы, с переписыванием

**Files:**
- Modify: `backend/src/modules/direct/ai/direct-ai.service.ts`
- Test: `backend/src/modules/direct/ai/direct-ai.service.spec.ts`

**Interfaces:**
- Consumes: `direct.showAiTyping`, `direct.profileReady` (Task 3).

- [ ] Тесты:
  - `handleClient` взял сообщение → `direct.showAiTyping('c1')` вызван; если он бросил — `handleClient` всё равно `true`.
  - `schedule` запускает ход без задержки (fake timers: `respond` вызван после `jest.advanceTimersByTime(0)`).
  - Клиент дописал, пока ИИ думал (newClientSince: true, затем false) → `agent` вызван 2 раза, `sendAiText` — 1 раз, ответ — второй.
  - Клиент пишет без остановки (newClientSince всегда true) → `agent` 3 раза (1 + `MAX_REWRITES`), `sendAiText` 1 раз, после `release` назначен следующий ход (`schedule`).
  - Следующий ход назначается ПОСЛЕ `release` (порядок вызовов).
  - Перед отправкой ждём «печатает…» этого чата (ответ не обгоняет typing_on), но не дольше 3 с.
  - `handover` ждёт `direct.profileReady` до чтения чата.
- [ ] Реализация: убрать `AI_DEBOUNCE_MS` (таймер с 0 — чтобы `stop()` по-прежнему снимал запланированный ход и пачка вебхуков схлопывалась в один ход); цикл `think` → проверки → `if (rewrites < MAX_REWRITES && newClientSince(...)) { confirmClaim; rewrites++; continue }` → `confirmClaim` → отправка; проверка «клиент писал после ответа» — после `release`; `presence: Map<string, Promise<void>>` из `handleClient`, `respond` ждёт её (≤ 3 с) перед `sendAiText`; `waitStored` опрашивает каждые 500 мс; `handover` начинается с `await this.direct.profileReady(conversationId)`.
- [ ] Все тесты `src/modules/direct` и `src/modules/voice-assistant` зелёные; `npx tsc --noEmit -p backend` без новых ошибок.
- [ ] Коммит.

### Task 5: проверка как живой клиент

- [ ] Стенд (поддельный Graph API, скрипты из scratchpad сессии b964b12f…/stand или новые): время вебхук → ответ ушёл в Instagram для: одно сообщение; три подряд за 1 с; номер в первом сообщении (у лида есть @ник); вопрос о цене; голосовое. Цель — ≤ 3 с без голосового.
- [ ] В логе поддельного Graph API: `mark_seen` и `typing_on` пришли раньше ответа.
- [ ] Живой OpenAI: сценарии из спеки ИИ (приветствие, номер, неполный номер, цена, таджикский, не про продажи) — ответы по правилам.
- [ ] Выкладка — только после «выкладывай» владельца; после — живой тест владельца с личного Instagram.
