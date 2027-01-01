# Архитектура и дорожная карта `wod-revised`

Документ фиксирует принятые архитектурные решения, текущее состояние системы и порядок дальнейшей разработки (от простого к сложному) под **Foundry VTT v13/v14** и **World of Darkness Revised** (Смертные, Вампиры, задел под Гулей, Оборотней, Охотников и Тёмные Века).

---

## 1. Зафиксированные архитектурные принципы

### Трёхслойная платформа

1. **Ядро Storyteller Revised (несоздаваемое в Foundry)**
   - `abstract class CharacterDataModel` (`src/data/actor/character.ts`) — **не регистрируется** в `system.json` и `CONFIG.Actor.dataModels`, создать «голого» базового актора нельзя.
   - Содержит 9 атрибутов (`value` + derived `bonus` → `effective`), общий словарь `abilities` + `abilitySet`, трек `health` переменной длины (с производными `value`/`max`), `willpower`, `concept`, `money`, `experience`, `biography`, а также контракты ресурсов (`getResource` / `canSpendResource` / `spendResource`) и `resolveTraitMax()`.
   - Единый движок бросков (`src/dice/`) поверх стандартного `new Roll('Nd10')` ради совместимости с Dice So Nice.
2. **Слой Эпохи и Игры (`src/config.ts`, `src/settings.ts`)**
   - `CONFIG.WOD.eras` (`modern`, `dark-ages`) задаёт дефолтные `abilitySet` по сплатам, стартовое поколение вампиров (`13` vs `12`), Ауры Дорог и валюту по умолчанию.
   - Мировые и клиентские настройки регистрируются в `src/settings.ts`, а в чистые функции (`outcome`, `unskilled`, `wound`, `formula`) передаются параметром — unit-тесты в Vitest работают без моков Foundry.
3. **Слой сплатов: гибрид «Тип актора + Миксины»**
   - Крупный сплат — это отдельный `Actor.type` в `system.json` (`mortal`, `vampire`, позже `ghoul`, `werewolf`, `hunter`) со своим `TypeDataModel extends CharacterDataModel` и `ActorSheet extends WodActorSheet`.
   - Повторяющиеся между частью сплатов механики оформляются композитными блоками-миксинами (`archetypesSchema`, `moralitySchema`, позже `bloodSchema`, `ActionSpec`, `RollModifier`).
   - Под-сплаты без новых статов (например, Смертный с Нуминами) остаются типом `mortal`.

### Ключевые правила WoD Revised и Foundry, заложенные в ядро

- На бросках **Урона** и **Поглощения** (`rollKind: 'damage' | 'soak'`) единицы не отменяют успехи и не дают Botch, Сила воли и специализация не применяются.
- **Штраф ран** не применяется к броскам Силы воли, Добродетелей, Человечности/Пути (настраивается `woundPenaltyOnSoul`), Урона и Поглощения; уровни боли считаются с правого конца трека (бонусные клетки `Bruised` слева не сдвигают штрафы).
- **Derived-статы:** в БД хранится только `value`; `ActiveEffect` пишет в `bonus`, а `prepareDerivedData()` вычисляет `effective = Math.max(0, value + bonus)` (может превышать `traitMax` для Blood Buff и форм).
- **Приватность целей:** силы, зависящие от статов цели (`game.user.targets`), уважают настройку `targetDifficultyMode` (`observer` / `manual` / `blindGM` / `open`) и не раскрывают игрокам скрытые статы NPC.
- **Вторичные способности в силах:** привязываются по `slug` (с фолбэком по имени) и при отсутствии у персонажа подставляют виртуальный `0` с его категорией — правила `resolveUnskilled` работают автоматически.
- **Переключаемые силы (`toggle`):** хранят `ActiveEffect` на самом `Item` (`transfer: true`, переключение `disabled`), чтобы Foundry сама чистила и клонировала эффекты вместе с предметом.
- **Миграции:** изменения существующих схем (`Power.levels[]`, `morality`) поддерживаются через `TypeDataModel.migrateData(source)`.

---

## 2. Что уже сделано

- [x] **Абстрактная база и сплаты `mortal` + `vampire`** (`generation` 3–15 → динамический `traitMax` 5–10 и ширина окна листа).
- [x] **Реестр Эпох (`CONFIG.WOD.eras`) и настройки игры (`src/settings.ts`)** — 12 мировых и 3 клиентские настройки, автодефолты в `_preCreate`, переключатель `abilitySet` в настройках листа.
- [x] **Derived-слой статов** (`value` + `bonus` → `effective`) и бейдж модификатора на листе.
- [x] **Контракт ресурсов** (`getResource` / `canSpendResource` / `spendResource` для `willpower`).
- [x] **Общие поля и токены:** `biography`, `experience: { current, total }`, производные `health.{value,max}` и `willpower.{value,max}`, `CONFIG.Actor.trackableAttributes`, 6 системных WoD-статусов в `CONFIG.statusEffects`.
- [x] **Трек здоровья переменной длины** (`packWoundBoxes`, `woundLevel` с правого края) + настройка видимости иконок ран `showWoundIcons`.
- [x] **Движок бросков Revised:** `rollKind` (`standard`/`damage`/`soak`), `specializationRule` (`reroll`/`double`/`none`), `botchRule` (`revised`/`secondEdition`), `unskilledKnowledge` (`block`/`penalty`/`allow`), `minDifficulty` (`2`/`3`), иммунитет душевных/рефлексивных бросков к ранам.
- [x] **Предметы и компендиумы:** `merit`, `flaw` (с `RollModifier` и паком смертных), `secondaryAbility`, `specialization` (с перепривязкой при `clone`), базовые `background` и `power` (пока без вывода на лист актёра).

---

## 3. Дальше — от простого к сложному

### Уровень 1 — Детали биографии (`Background`) на листе актёра _(очень легко)_

- **Уже есть:** `BackgroundDataModel` и готовый лист предмета `BackgroundItemSheet` (ступени с drag-and-drop и пипсами).
- **Сделать:**
  - [ ] Вывести список `background` во вкладке «Преимущества» (`wod-dots` до `system.max`, `+`/`×`, дабл-клик).
  - [ ] Опционально добавить `background` в `TRAIT_KINDS` / пулы (для Статуса, Союзников, Контактов, Ментора).
  - [ ] Собрать базовый компендиум-пак Деталей биографии по аналогии с `mortals-merits-flaws`.

### Уровень 2 — Опыт (`experience`) и Биография / Заметки на листе _(очень легко)_

- **Уже есть:** поля `experience: { current, total }` и `biography` в `CharacterDataModel`.
- **Сделать:**
  - [ ] Вывести счётчик опыта на лист актёра.
  - [ ] Вывести редактор `prose-mirror` для `biography` (внешность, заметки, убежище).

### Уровень 3 — Запас Крови (`blood`) и универсальный трек ресурсов _(легко)_

- **Уже есть:** `generation`, контракт `spendResource`, слот `.wod-status-strip__splat`, готовый `wod-willpower`.
- **Сделать:**
  - [ ] Вынести миксин `bloodSchema()` (`src/data/actor/blood.ts`) с таблицей `max` и `perTurn` от `generation` (3–15) и поддержать `'blood'` в `VampireDataModel.spendResource`.
  - [ ] Обобщить `wod-willpower` → универсальный Web Component `wod-resource` (одиночные и парные ресурсы: Кровь, СВ, позже Ярость, Гнозис, Убеждённость).
  - [ ] Вывести Запас Крови в `.wod-status-strip__splat` на листе Вампира и в `trackableAttributes.vampire.bar`.

### Уровень 4 — Конфигурируемый Путь / Дорога и Добродетели _(легко–средне)_

- **Уже есть:** `moralitySchema()` и `era.useRoadAuras`.
- **Сделать:**
  - [ ] Добавить Вампиру название Пути/Дороги, переключение 1-й добродетели (`conscience` / `conviction`), 2-й (`selfControl` / `instinct`) и Ауру Дороги (для Dark Ages).
  - [ ] Поддержать `migrateData()` для совместимости с существующими актёрами.

### Уровень 5 — Подкачка кровью (`Blood Buff`) и активные эффекты _(средне)_

- **Уже есть:** derived-слой `value + bonus → effective` и бейдж бонуса на листе.
- **Сделать:**
  - [ ] Кнопка «Подкачка кровью» у Вампира: списывает `1 Кровь` через `spendResource('blood', 1)` и накидывает/обновляет `ActiveEffect` `+1` к `system.attributes.<str|dex|sta>.bonus`.
  - [ ] Утилита ГМа `game.wodRevised.convertActor(actor, type)` («Становление» `mortal → vampire / ghoul`) и действие «Начало новой ночи».

### Уровень 6 — Силы-лестницы: Дисциплины и Нумины (`Power` + `ActionSpec` + кнопки) _(сложно, но лучше делать до оружия!)_

- **Уже есть:** `PowerDataModel`, `PowerItemSheet`, `RollModifier`, настройка `targetDifficultyMode`.
- **Сделать:**
  - [ ] Схема `ActionSpec` (`src/data/feature/action.ts`): `kind` (`none | roll | toggle | use`), `pool` (включая `secondaryAbility:<slug>` с категорией и `power:self`), `difficulty` (`fixed | manual | target`), `cost`, `resist`, `targetCheck`, опциональный `damage` с тегами.
  - [ ] Обновить `PowerDataModel` и `SecondaryAbilityDataModel`: `slug`, стабильный `id` и явный `rank` (не `index + 1`) на уровнях `Power.levels[]`, `modifiers` с `autoApply` и `scaleByRating` (Могущество и т.п.) + `migrateData()`.
  - [ ] Добавить `contextTags` (`action:power`, `powerFamily:*`, `power:<slug>`, `action:soak`, `action:frenzy`) в `modifierChoices()` и сбор модификаторов с включённых `toggle`-сил и `autoApply`-пассивок.
  - [ ] Отвязать `WodPoolDialog` от `WodActorSheet`: единый `openRollDialog(preset)` + `Shift+клик` + `game.wodRevised.usePower(itemUuid, levelId)` + хук `hotbarDrop`.
  - [ ] Виртуальные 0-вторички, таргетинг по `game.user.targets` с соблюдением `targetDifficultyMode` (включая GM-блок для `blindGM`) и кнопка `[Сопротивление]` в чат-карточке.
  - [ ] Отдельная вкладка «Силы» / «Дисциплины» на листе актёра + компактный редактор `ActionSpec` в `power.hbs`.

### Уровень 7 — Снаряжение: `gear`, `armor`, `weapon` _(средне)_

- **Сделать:**
  - [ ] `gear` — простой инвентарь (количество, заметки, описание).
  - [ ] `armor` — рейтинг поглощения (ударный/летальный) + штраф к Ловкости через `ActiveEffect` при экипировке.
  - [ ] `weapon` — атака через `ActionSpec` + урон `{ baseTrait?, bonus, type, tags }` с тегами (`fire`, `silver`, `bullet`, `blade`).

### Уровень 8 — Тэгированный пайплайн Урона и Поглощения (`Damage & Soak`) _(средне–сложно)_

- **Уже есть:** `rollKind: 'damage' | 'soak'`, трек здоровья переменной длины, `woundLevel`.
- **Сделать:**
  - [ ] `DamagePacket { amount, type, tags }` и чистая функция `applyDamageToTrack(boxes, damage)` с правилами переполнения (overflow).
  - [ ] Виртуальные хуки на `CharacterDataModel`: `canSoak`, `soakDice`, `postSoakDamage` (переопределения для Смертного и Вампира: деление ударного пополам, поглощение летального, Стойкость на аггру, предложение проверки Рётшрека при `fire`/`sunlight`).
  - [ ] Чат-карточка урона с кнопкой `[Поглотить и применить]` на стороне владельца цели / ГМа (без `socketlib`).

### Уровень 9 — Не-лестничные силы, Боевой цикл и Новые сплаты _(сложно)_

- **Сделать:**
  - [ ] Тип предмета `technique` (Ритуалы Тауматургии/Некромантии, Дары Оборотней, Грани Охотников, комбо-дисциплины) поверх того же `ActionSpec`.
  - [ ] Инициатива Revised (`1d10 + dex.effective + wits.effective − woundPenalty`) и разделение пула (Multiple Actions) в `WodPoolDialog`.
  - [ ] Опциональный `WodCombatTracker`: обратный порядок заявок (`reverseDeclaration`) + примитив «дополнительное действие в конце раунда» (Стремительность / Ярость).
  - [ ] Новые сплаты поверх готового ядра: **Гуль (`ghoul`)**, **Оборотень (`werewolf`)** (5 форм через `ActiveEffect` на `bonus` + токен, Ярость/Гнозис/Репутация, поглощение всего кроме `silver`), **Охотник (`hunter`)** (Кредо, Убеждённость, добродетели Милосердие/Видение/Рвение 1–10, Грани).

---

## 4. Рекомендуемая последовательность реализации

1. **Уровни 1 → 2 → 3 → 4** (Бэки, Опыт/Биография, Запас Крови, Путь/Добродетели) — быстрые победы, полностью живые листы Смертного и Вампира + готовая Кровь для списания.
2. **Уровень 6 + Уровень 5** (`ActionSpec`, `openRollDialog`, вкладка «Силы», `Blood Buff`) — закрываем кнопки Дисциплин/Нумин, пассивки и `toggle`-эффекты.
3. **Уровни 7 → 8** (Снаряжение + Урон/Поглощение) — переиспользуют уже готовые `ActionSpec`, `openRollDialog` и кнопки в чате.
4. **Уровень 9** (Ритуалы/Дары/Грани, Боевой трекер, Гуль/Оборотень/Охотник).

---

## 5. Сознательно НЕ делаем (YAGNI)

- Не пишем свой сабкласс `Roll` — остаёмся на `new Roll('Nd10')` + `resolvePoolOutcome()` ради Dice So Nice.
- Не строим PF2e-компилятор предикатов — хватает `WodPoolDialog` + `contextTags` + `autoApply`.
- Не завязываемся на сторонний `socketlib` — интерактивные кнопки чата работают на стороне владельца цели / ГМа (и при необходимости через нативный `game.socket`).
- Не строим плагинный фреймворк для внешних пакетов эпох — открытые `CONFIG.WOD.eras` и `CONFIG.WOD.abilitySets` и так позволяют расширение из модулей.
