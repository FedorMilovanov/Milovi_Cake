# AGENTS.md — Milovi Cake

## ENGINEERING FIRST — общий принцип работы (25.11.2026)

**Меньше координационной суеты — больше проверенной инженерной работы за одну волну.** Каноническая модель: [AuditRepo Operating Model — ENGINEERING FIRST](https://github.com/FedorMilovanov/AuditRepo/blob/main/AUDITREPO_OPERATING_MODEL.md). Прямые поручения владельца действуют немедленно в разрешённой зоне, не дожидаясь слияния документации.

- По умолчанию агент самостоятельно ведёт назначенный scope от диагностики до исправления и пропорциональной проверки. Связанные мелочи закрывает вместе; не создаёт роли, очереди, согласования и документы ради процесса.
- «Продолжай» означает следующий полезный блок работы в текущем доступном сеансе. Не выдумывать фоновые действия, не повторять неизменный статус и не перезапускать CI без нового основания. При HOLD — выполнять независимую разрешённую работу.
- Если поручена сама операция, довести её до проверки результата в точном месте назначения. Issue, PR и handoff не заменяют результат; сохранять действующие разрешения, проверку содержимого и gates.
- MAX — опциональная роль только в явно назначенном или уже действующем направлении. MAX работает как инженер и интегратор, а не диспетчер микрозадач. Делегировать целостные пакеты только при реальной пользе параллельности/специализации/независимой приёмки; сохранять единственного writer и один содержательный handoff на готовый пакет.
- Мера результата — устранённая и проверенная причина, готовая дельта и доказательства на точной ревизии, а не число сообщений, коммитов или агентов. Не расширять scope ради искусственной крупности.

> **Если ты ИИ-агент (Arena, Cursor, Copilot, ChatGPT, Claude, Gemini, любая) — этот файл обязателен к прочтению ДО любого изменения кода.**
>
> Игнорирование = регресс, который придётся откатывать. Это не теория — за полгода уже было >10 откатов из-за нарушений.

**Владелец проекта:** Виктория Милованова
**Технический контакт:** через GitHub Issues / прямую переписку
**Дата документа:** 2026-12-01 | **Версия:** AGENTS-r7

---

## 0. ТЛ;ДР для занятых агентов

1. Запрещено создавать **новые CSS-файлы**. Все правки — в существующие 9 файлов.
2. Запрещено добавлять `!important`, если без него можно обойтись.
3. Запрещено редактировать `prigorody/<city>/index.html` — только `_template.html` + `build.py`. Для изменения данных города обновить его `lastmod` в `_cities.csv`, затем синхронизировать `sitemap.xml` через `scripts/sync_prigorody_sitemap.py`.
4. Запрещено трогать список в [§3 PROTECTED FILES] без письменного разрешения владельца.
5. После правки CSS/JS — обновить revision только изменённых runtime assets и синхронизировать exact asset→revision с `sw.js`.
6. Перед коммитом — прогнать [§7 ОБЯЗАТЕЛЬНЫЕ ПРОВЕРКИ].

---

## Shared workstation and Remote Commander policy

Follow the [canonical shared execution protocol](https://github.com/FedorMilovanov/AuditRepo/blob/main/LOCAL_EXECUTION_RESOURCE_PROTOCOL.md). These minimum rules apply even if the linked document is temporarily unavailable:

- **API-first, not API-only.** Use GitHub/API for structured repository state and hosted CI for full browser matrices. Use Remote Commander for bounded local batches, worktree edits or short probes when it materially improves speed, quality or evidence. Use a browser when rendered/interactive behavior is the evidence required.
- Classify the actual workload: LIGHT (targeted reads/short commands/edits), MEDIUM (bounded transforms or isolated probes), HEAVY (full builds/browser matrices, persistent browser/server trees, bulk media). LIGHT and genuinely bounded MEDIUM work do not need a heavy slot. Never split or relabel HEAVY work to evade admission.
- Before HEAVY work on the shared Windows workstation, obtain fresh Commit/RAM/disk counters and confirm shared admission. Until a cross-process controller is deployed and verified, allow at most one HEAVY job across the workstation; if ownership/admission is unknown, use hosted CI or HOLD. Warn at 75% Commit, deny new HEAVY work at 80%, diagnose at 90%; also deny if free RAM is below 6 GiB or target-disk reserve below 15 GiB. No parallel browser engines.
- Local WebKit and CUDA are disabled by default; use hosted WebKit CI. A local exception requires explicit owner approval, isolation, one slot and memory supervision. Default browser probe deadline is 10 minutes; heavy local build/QA is 20 minutes unless a separately justified bounded deadline is established.
- Track and clean only the job's own processes/children. Never terminate owner tabs or unrelated processes. Preserve exact-head checks, source integrity, visual acceptance and all security, rights and release gates.

---

## 0.1 Текущие инварианты — обязательный контекст

- Production identity определяется **exact Git SHA** в сгенерированном `/release.json`; номер `rXX` не является источником истины релиза.
- Asset cache-bust — **per-asset revision**: разные CSS/JS могут иметь разные `?v=...`, но каждая ссылка обязана точно совпадать с записью того же asset в `sw.js`.
- Режим работы по всему проекту: `Пн–Сб, 10:00–21:00` / JSON-LD `Mo-Sa`.
- **Канонический адрес, индекс и GPS**: `Пулковская ул., 19, Санкт-Петербург` (Московский район, м. Звёздная), почтовый индекс строго **`196158`**, координаты **`59.83494, 30.350265`** (не использовать `196240` и `59.838, 30.323` от Пулковского шоссе, 19).
- **Согласованность цен (`js/main.js` ↔ HTML ↔ JSON-LD ↔ `llms.txt` ↔ `prigorody/_template.html`)**: бисквитный торт `от 2 800 ₽/кг` (от 2 кг), свадебный `от 3 000 ₽/кг`, бенто `от 1 600 ₽` (~350 г), макси-бенто `от 3 000 ₽` (~1 100 г), 3D-торт `от 5 000 ₽/кг` (от 3 кг), меренговый рулет `2 500 ₽` (`1 100 г`), пирожное «Павлова» `от 350 ₽/шт` (от 2 шт), капкейки `от 350 ₽/шт` (от 6 шт одного вкуса).
- **Паритет `FAQPage` JSON-LD ↔ HTML**: вопросы и ответы в разметке должны соответствовать реальным FAQ-блокам страницы; проверка `scripts/faq_contract.py` нормализует пробелы и сущности.
- **Свадебная дегустация и декор**: владелец разрешил предлагать дегустационный сет по запросу, а также торты в стиле Ламбет и с бантами. Состав сета, количество вкусов, стоимость, сроки и возможность изготовления согласуются индивидуально; не выдумывать фиксированные условия и материалы декора.
- **Rutube**: по решению владельца не добавлять канал в публичный сайт, `sameAs` или `llms.txt` без нового согласования.
- **Разметка цены**: не задавать `priceValidUntil` произвольной будущей датой. Это необязательное поле используется только при подтверждённом сроке действия цены.
- **Образовательная граница `french.milovicake.ru` (Patisserie Russe / Milovi School)**: строго образовательный проект; запрещено утверждать или намекать, что `milovicake.ru` выпекает на заказ рецепты французских шефов из энциклопедии.
- Основная проверка перед merge: `npm run qa`.
- Live-проверка: transport/content smoke + exact-SHA release smoke.
- `scripts/a11y_static.py` хранит permanent guards для подтверждённых conformance-регрессий.
- `scripts/release_contract.py` проверяет exact asset→revision, не глобальный набор версий.
- Playwright имеет обычные desktop/mobile проекты и отдельную responsive matrix `360/390/414/561/600/768/900/1024` × light/dark для camel-rule дефектов.
- CSS/JS source-size budget — **legacy concatenated gzip proxy**, не реальный HTTP transfer: сверять отдельные gzip суммы и actual per-route Lighthouse resource transfers. Historical `!important` debt не должен расти.
- **Тема по умолчанию (КРИТИЧНО):** весь сайт — СВЕТЛАЯ тема по умолчанию, КРОМЕ `meringue-roll/`, где дефолт ТЁМНЫЙ; явный выбор пользователя всегда приоритетен.

---

## 1. О проекте

- **Что это:** статический сайт кондитера (HTML + CSS + JS), без сборщика
- **Хостинг:** GitHub Pages (push в `main` = деплой)
- **Адрес:** https://milovicake.ru
- **Стек:** vanilla JS, vanilla CSS, 1 inline-скрипт темы, 0 npm-зависимостей в рантайме

---

## 2. АРХИТЕКТУРА — единственно верная

```
КОРЕНЬ
├── index.html                 ← главная (НЕ ТРОНУТЬ структуру hero)
├── 404.html                   ← страница ошибки
├── manifest.json              ← PWA, версия в имени
├── sw.js                      ← Service Worker, CACHE_NAME == версия
├── robots.txt, sitemap*.xml   ← SEO
├── llms.txt                   ← публичная фактологическая справка (синхронизировать с проверенными данными сайта)
│
├── css/                       ← РОВНО 9 ФАЙЛОВ. БОЛЬШЕ НЕ СОЗДАВАТЬ.
│   ├── fonts.css              ← самохостинг основных начертаний
│   ├── fonts-italic.css       ← отложенный курсив
│   ├── style.css              ← базовая визуальная система (цвета, типографика, лейаут)
│   ├── mc-2026.css            ← премиум-слой (UX, доступность, CWV)
│   ├── premium-overrides.css  ← финальные баг-фиксы и темовые корректировки
│   ├── v20-dark-and-fixes.css ← тёмная тема + специфические фиксы R19
│   ├── v20-fixes.css          ← маленькие точечные хотфиксы (ХРАНИТЬ КОРОТКИМ)
│   ├── final-fixes.css        ← финальные правки hero/CTA (ХРАНИТЬ КОРОТКИМ)
│   └── gallery/gallery-2026.css ← стили только галереи
│
├── js/                        ← runtime allowlist контролирует scripts/audit.py
│   ├── main.js                ← каталог, корзина, калькулятор, отзывы, темы, lightbox
│   ├── nav.js                 ← мобильная навигация
│   ├── mc-2026.js             ← премиум UX-улучшения
│   ├── v20-faq-fix.js         ← фикс FAQ для пригородов/контактов
│   ├── consent-analytics.js    ← единственный privacy-first analytics loader
│   └── gallery/
│       ├── main.js          ← логика галереи
│       └── data.js          ← данные галереи (импортируется через ESM)
│
├── img/                       ← медиа, не трогать
│
├── gallery/, meringue-roll/, certificates/, call/   ← подстраницы
│
└── prigorody/
    ├── _template.html         ← ЕДИНСТВЕННЫЙ источник правды для пригородов
    ├── _cities.csv            ← данные городов
    ├── build.py               ← генератор: ПРАВИТЬ через template+csv, ЗАПУСКАТЬ build.py
    └── <city>/index.html      ← АВТОГЕНЕРАЦИЯ. РУКАМИ НЕ ТРОГАТЬ.
```

### ⛔ ЗАПРЕЩЕНО создавать в корне `css/`:
- `css/fixes-v21.css`, `css/dark-fix.css`, `css/quick-patch.css` и т.п.
- Любые новые CSS-файлы. Все правки — в существующие 9.

### ⛔ ЗАПРЕЩЕНО создавать в корне `js/`:
- `js/main-v2.js`, `js/main-premium.js`, `js/refactored-main.js` и т.п.
- Новые runtime JS-файлы не создавать без явного изменения allowlist/архитектуры; используйте существующие модули.

### ⛔ ЗАПРЕЩЕНО создавать в `js/gallery/`:
- `effects/`, `shuffle.js`, `main-premium.js` и т.п.
- Галерея = `js/gallery/main.js` + `js/gallery/data.js` (данные) + `css/gallery/gallery-2026.css`.

---

## 3. PROTECTED FILES — НЕ ТРОГАТЬ БЕЗ ПИСЬМЕННОГО РАЗРЕШЕНИЯ

Эти куски кода — результат >50 итераций с владельцем. Любая «улучшающая» правка ломает то, что выстраивалось вручную.

### 3.1 Hero-мессенджеры на главной (`index.html` + `css/premium-overrides.css`)

Должны оставаться:
- Круглыми inline-SVG иконками
- С кольцевым названием вокруг (`textPath`)
- При hover — плоское название подлетает вверх, кольцевое уходит
- Цвета строго: WhatsApp `#25D366`, Telegram `#229ED9`, MAX `#7B5EE8` / `#8e74ee`

**Запрещено:**
- Превращать их в pill-кнопки с текстом
- Перекрашивать в белый или любой другой цвет
- Удалять классы: `messenger-group--ring`, `btn-hero-ring`, `.hero-ring-text`, `.hero-flat-text`
- Удалять CSS-блок `AI DO NOT TOUCH — R10 PROTECTED BLOCK` в `premium-overrides.css`
- Удалять CSS-блок `PATCH R9/R10`

**Уточнение владельца, 18.11.2026 (home desktop от 769 px):** на главной разрешён облегчённый вариант без фоновых кругов и видимой рамки. Три фирменных inline-SVG сохраняются; названия строятся SVG textPath и плавно переходят в подпись при hover/focus. Отдельный обработчик работает только на десктопе и при уходе на mobile восстанавливает исходные inline-стили; пригороды и мобильные кнопки остаются в прежней системе. См. функцию desktop hero messenger motion в js/main.js и protected-тест.

### 3.2 Lightbox в пригородах (`prigorody/_template.html`)

```html
<div class="lightbox" id="lightbox">
```

Без него фото тортов в каталоге пригородов не открываются. **Не удалять.**

### 3.3 Иконка телефона в `#contacts`

`#contacts .contact-primary-icon svg` — чисто чёрная с мягкой gold-подсветкой. **Не возвращать белую/случайную заливку.**

### 3.4 Footer-контакты

Спокойные neutral premium chips. **Не раскрашивать в яркие цвета.**

### 3.5 Subtitle-типографика

`.hero-subtitle`, `.section-sub` — Cormorant Garamond normal без курсива. **Не заменять на грубый sans.**

### 3.6 Hero messenger hover JS-fallback (`js/main.js`)

Рядом с комментарием `R15: main page uses class-based SVG text` — поддержка class-based (главная) и id-based (пригороды) SVG. **Не удалять.**

### 3.7 buildCartKey / parseCartKey (`js/main.js`, r18; формат расширен в r35)

Единый формат `id:mode:fill:decor[:biscuit]` для всех товаров. **Не переписывать в "более простой" формат** — это ломает корзину для bento-режимов.

- `biscuit` (`vanilla` | `choco`) пишется только для Бенто/Макси Бенто (id 2) и только когда выбор достоверно известен. Нет выбора — нет сегмента: старые четырёхсегментные ключи остаются валидными, а бисквит «по умолчанию» для них не выдумывается.
- `%` и `:` в названиях экранируются как `%25` и `%3A`. Прежняя запись `replace(/:/g, '\u003A')` была no-op (тот же символ), из-за чего двоеточие в названии ломало разбор ключа.
- `normalizeCartKey()` идемпотентно приводит старые ключи к текущему виду; количество, начинка, декор и цена строки не меняются.
- Разные бисквиты = разные позиции. Смена начинки/количества сохраняет сегмент бисквита.

### 3.8 Автотесты protected UI

Protected UI теперь проверяется двумя слоями:

- статически: `scripts/audit.py` проверяет наличие критичных классов, функций и CSS-маркеров;
- в браузере: `tests/protected-interactions.spec.js` проверяет hover-анимацию WhatsApp / Telegram / MAX, отзывы и модалки.

Если меняешь protected-зону — `npm run qa` обязателен, а не опционален.

### 3.9 Service Worker в тестах (r38)

- Доставку SW проверяет `tests/service-worker.spec.js`: заголовки `/sw.js`, регистрация и scope,
  precache текущего релиза и офлайн-навигация из кэша. Это единственное место, где SW включён.
- `tests/cart-accessibility.spec.js` объявляет `test.use({ serviceWorkers: 'block' })`: корзина
  многократно перезагружает страницу и имитирует отказы Storage, а прерванная на навигации
  загрузка `/sw.js` в WebKit иногда попадает в `pageerror` («… due to access control checks»).
  Проверка «в корзине нет ошибок страницы» не ослаблена — убран только чужой источник шума.
- Нельзя «починить» падение SW-контракта отключением SW в production или удалением проверки.

---

## 4. CSS-ПРАВИЛА — железобетонные

### 4.1 Каскад

Правильный порядок загрузки CSS в `<head>` (НЕ МЕНЯТЬ):

1. `style.css` — базовый
2. `mc-2026.css` — премиум-слой
3. `premium-overrides.css` — финальные правки + защищённые блоки
4. `v20-dark-and-fixes.css` — тёмная тема
5. `v20-fixes.css` — точечные хотфиксы
6. `final-fixes.css` — финальные hero/CTA правки

Каждый последующий перекрывает предыдущий по специфичности или порядку. **Не менять порядок** без анализа последствий.

### 4.2 `!important`

Фактический `!important` debt задаётся **per-file baseline** в `scripts/audit.py` (`IMPORTANT_BUDGET`). Не копируйте сюда агрегатную цифру: executable baseline — единственный источник истины. Новые правки:
- Сначала пытайся обойтись более специфичным селектором
- Если уже есть `!important` на том же селекторе — НЕ добавлять ещё один поверх, а **исправить существующий**
- Если без `!important` никак — оставить комментарий `/* important: причина */` рядом

### 4.3 Тёмная тема

Все цвета — через CSS-переменные в `:root` и `[data-theme="dark"]`:
- `--cream`, `--cream-dark`, `--gold`, `--brown`, `--text`, `--text-muted`, `--white`, `--bg-dark`, `--card-bg`

**Запрещено хардкодить цвета поверх токенов.** Если нужен новый оттенок — добавь токен в обе темы.

### 4.4 Где править — таблица решений

| Что правишь | В какой файл | Не в какой |
|---|---|---|
| Базовая верстка / цвета / шрифты | `style.css` | не делать дубль в `premium-overrides` |
| UX / анимация / accessibility | `mc-2026.css` | не плодить новые fix-файлы |
| Конкретный баг (1 селектор) | `v20-fixes.css` (если коротко) или `premium-overrides.css` | не создавать новый CSS |
| Тёмная тема | `v20-dark-and-fixes.css` | не дублировать в `style.css` |
| Hero / CTA полировка | `final-fixes.css` | не размазывать по другим |
| Галерея | `css/gallery/gallery-2026.css` | не лезть в основные CSS |

### 4.5 CSS/JS budget policy

- `MAX_JS_GZIP=80_000`, `MAX_CSS_GZIP=100_000`, `MAX_TOTAL_GZIP=180_000` в `scripts/audit.py` измеряют **legacy gzip одного общего буфера всех allowlisted файлов**. Это **WARN**, а не `ERROR`, и не фактические байты какого-либо маршрута.
- Аудит дополнительно показывает сумму gzip **отдельных** файлов. И она не равна per-route HTTP transfer: проверять реальные `network-requests.transferSize` по JS/CSS/fonts/images в Lighthouse LHR и main-thread execution отдельно.
- Не сокращать читабельность, обработку ошибок или пользовательские функции ради единиц байтов concat-gzip proxy. Пересмотр caps допустим после независимых пер-route и CPU-trace A/B, не ради исчезновения предупреждений.
- Raw CSS/JS totals в `scripts/audit.py` — INFO/reference, не deploy-blocker.
- `!important` counts зафиксированы baseline-бюджетом в `scripts/audit.py`.
- Новые `!important` сверх baseline — **FAIL/ERROR** в `scripts/audit.py`; повышать baseline можно только отдельным осознанным review, а не вслед за случайно выросшим долгом.
- Массово удалять `!important` запрещено: сначала определить protected-зону, затем маленький патч, затем `npm run qa`.

---

## 5. JS-ПРАВИЛА

### 5.1 Архитектура

- Всё внутри `(function () { 'use strict'; ... })();` IIFE
- Глобал доступ через `window.functionName = functionName` в конце файла
- Inline `onclick="fn(...)"` в HTML работает только через `window.*`

### 5.2 Запреты

- ❌ Не создавать дубликаты функций (после правки — `grep "^function NAME" file.js | wc -l` должно быть `1`)
- ❌ Не «сжимать» функции в однострочники (это сломалось в b0b5ebe — см. историю)
- ❌ Не удалять `window.*` экспорты — это сломает onclick в HTML
- ❌ Не переименовывать функции без замены **во всех** HTML

### 5.3 Перед коммитом JS обязательно:

```bash
node --check js/main.js
node --check js/nav.js
node --check js/mc-2026.js
node --check js/v20-faq-fix.js
node --check js/gallery/main.js
node --check sw.js
```

Если хоть один FAIL — **не коммитить**.

---

## 6. RELEASE IDENTITY И ASSET REVISION

### 6.1 Источник истины релиза

Production release идентифицируется exact Git SHA в `/release.json`, который генерируется `scripts/build_pages_artifact.py`. Не копируйте «текущий rXX» в документацию и не используйте первый найденный `?v=` как release identity.

### 6.2 Asset cache-bust

`?v=` — revision **конкретного файла**, а не глобальная версия сайта. После изменения CSS/JS:

1. поднимите revision этого asset во всех HTML/ESM местах, где он подключён;
2. обновите **тот же asset** в `sw.js` PRECACHE;
3. для изменения Service Worker semantics обновите `CACHE_NAME`;
4. выполните `npm run audit:release`.

Разные неизменённые assets могут сохранять разные исторические revisions. Запрещён только mismatch пары `asset → revision`.

### 6.3 Проверка

```bash
npm run audit:release
grep -E "CACHE_NAME|\?v=" sw.js
```

---

## 7. ОБЯЗАТЕЛЬНЫЕ ПРОВЕРКИ перед коммитом

### 7.1 Основная команда

```bash
npm run qa
```

Она запускает:

1. `npm run audit:js` — синтаксис runtime JS + `sw.js`.
2. `npm run audit:analytics` — privacy/analytics contract.
3. `npm run audit:a11y` — permanent conformance guards.
4. `npm run audit:release` — exact asset→revision contract.
5. `npm run audit:ip-copy` — запрет возврата customer-facing franchise/trademark naming.
6. `npm run audit:video-schema` — provenance/timezone contract для VideoObject.
7. `python3 scripts/check_prigorody_idempotent.py` — генератор пригородов без дрейфа.
8. `npm run audit:security` + `npm run audit` — dependency/security и zero-dependency site audit.
9. `npm run test:playwright` — protected interactions + responsive layout matrix.

### 7.2 Быстрые частичные команды

```bash
npm run audit:js
python3 scripts/check_prigorody_idempotent.py
npm run audit
npm run test:playwright
```

### 7.3 Production после deploy

```bash
npm run smoke:prod:retry
npm run indexnow:dry-run
npm run indexnow:submit
```

### 7.4 Ручная версия-проверка при CSS/JS изменениях

```bash
grep -rohE '\?v=[0-9a-zA-Z]+' --include="*.html" --include="*.js" . | sort -u
grep -E "CACHE_NAME|\?v=" sw.js
```

Если хоть одна проверка не прошла — **откатить и переделать**, не коммитить.

---

## 8. ПРОТОКОЛ ВНЕСЕНИЯ ПРАВОК

### 8.1 Перед любой правкой

1. Прочитать этот файл (`AGENTS.md`)
2. Прочитать `README.md`
3. Прочитать `llms.txt`
4. Если правка касается чего-то из [§3 PROTECTED FILES] — **ОСТАНОВИТЬСЯ и спросить владельца**

### 8.2 При правке

1. Минимально-инвазивно. Не «улучшать», что не просили.
2. Сохранять рабочий стиль кода файла.
3. Не «рефакторить» (переименовывать, перестраивать) без явного запроса.
4. Не сжимать многострочные функции в однострочники.

### 8.3 После правки

1. Прогнать [§7 ОБЯЗАТЕЛЬНЫЕ ПРОВЕРКИ]
2. Если менялся runtime CSS/JS — поднять revision **только изменённого asset** во всех его ссылках и в exact entry этого же asset в `sw.js`
3. В сообщении коммита указать: что и зачем меняли + какие проверки прошли

### 8.4 При откате чужой правки

1. НЕ удалять все правки оптом
2. Понять, какая конкретно правка добавлена, какая нужна, какая лишняя
3. Если непонятно — спросить владельца

---

## 9. КРАСНЫЕ ФЛАГИ (если видишь это в своём плане — стоп)

| Что собираешься сделать | Почему стоп |
|---|---|
| «Создать новый CSS-файл для…» | См. §2 ⛔. Используй существующие 9. |
| «Создать новый JS-файл для…» | См. §2 ⛔. Используй существующий runtime allowlist; новый runtime-файл требует явного архитектурного изменения. |
| «Удалить кучу `!important`» | См. §4.2. Это нужно, но осторожно. Сначала спроси владельца. |
| «Перепишу `buildCartKey` в более понятный вид» | См. §3.7. НЕ ТРОНЬ. |
| «Сделаю hero-мессенджеры красивее» | См. §3.1. НЕ ТРОНЬ. |
| «Поправлю в `prigorody/pushkin/index.html`» | См. §2 ⛔. Правь `_template.html`. |
| «Убираю `R15 fallback` — выглядит устаревшим» | См. §3.6. НЕ ТРОНЬ. |
| «Делаю отдельный premium-effects.js» | См. §2 ⛔. Уже было — закончилось мёртвыми файлами. |
| «Поправил, версию не поднимал» | См. §6. ПОДНИМИ перед коммитом. |
| «Один и тот же asset можно подключить с разными `?v=` на разных страницах» | См. §6.2. НЕЛЬЗЯ: revision должен совпадать для конкретной пары `asset → revision`; разные assets могут иметь разные revisions. |

---

## 10. КАК ПОНЯТЬ, ЧТО ТЫ ЧТО-ТО ИЗМЕНИЛ ПРАВИЛЬНО

✅ Все применимые проверки из §7 — зелёные, включая полный `npm run qa`
✅ В `git diff` минимум строк изменено
✅ Структура файлов осталась той же (нет новых .css/.js файлов без явного изменения архитектуры)
✅ Для каждого изменённого runtime asset его `?v=` одинаков во всех ссылках и точно совпадает с entry этого asset в `sw.js`; разные assets могут иметь разные revisions
✅ Сообщение коммита объясняет, ЧТО и ЗАЧЕМ
✅ Защищённый код [§3] не тронут

---

## 11. ВИЗУАЛЬНЫЙ КОНТРОЛЬ — Playwright НЕ ДОСТАТОЧНО (КРИТИЧНО)

> **Главная боль владельца:** предыдущие агенты прогоняли десятки Playwright-тестов, отчитывались «61 passed», но в реальной мобильной версии оставались **очевидные баги, которые видно невооружённым глазом**: обрезанная кнопка «Добавить в корзину», цена наезжает на кнопку, полупрозрачная нижняя панель поверх текста, дубли элементов. **Так нельзя. Это проходит мимо носа, как верблюд.**

### Arena Sandbox: Chromium для локального QA

Если задача требует реального браузерного свидетельства в Arena Sandbox, сначала следуйте [каноническому Arena Browser Readiness runbook](https://github.com/FedorMilovanov/AuditRepo/blob/main/references/ARENA_BROWSER_READINESS.md): осмотрите среду, переиспользуйте работающий браузер, выполните настоящий smoke-test и только затем проверяйте целевые страницы.

- Известный воспроизводимый fallback: Chromium 153.0.8010.0 + `@sparticuz/chromium@153.0.0` + `playwright@1.64.1`, изолированно под `/tmp/arena-browser`. Не понижайте уже работающий более новый стек. Наблюдение Chromium 158 в отдельной сессии пока не является полностью закреплённой версией.
- Не добавляйте Arena bootstrap в проектные `package.json`, lockfile или CI только ради локального браузера. Не повторяйте заблокированный CDN install; не копируйте весь `Chromium.args` и не включайте `--disable-web-security`.
- Этот fallback даёт Chromium-only evidence. Он не подтверждает WebKit, Firefox, Safari или физическое мобильное устройство. Недоступное покрытие отмечайте как `NOT_TESTED` / `ENVIRONMENT_LIMITATION`, а не как PASS.

### 11.1 Почему Playwright их пропускал
Стандартные проверки типа `expect(locator).toBeVisible()` или сравнение скриншотов с baseline ловят только **регрессии относительно предыдущего состояния**. Они НЕ ловят:
- текст, который **не влезает** в кнопку и обрезается (`overflow` / `text-overflow`);
- элементы, которые **наезжают** друг на друга (overlap), если оба «видимы»;
- полупрозрачные слои, сквозь которые **просвечивает** контент;
- баг, который был в baseline **с самого начала** (сравнение с кривым baseline = «всё ок»);
- проблемы только на конкретной ширине (напр. 561–768px — зона 2-колоночного каталога).

### 11.2 ОБЯЗАТЕЛЬНЫЙ протокол визуальной проверки (каждая правка вёрстки)
1. **Снимай реальные скриншоты на нескольких ширинах**, а не только 375px:
   `360, 390, 414, 561, 600, 768, 900, 1024` (× light/dark). Зона **561–768px особенно коварна** — там каталог = 2 узкие колонки.
2. **Смотри скриншоты глазами**, описывай что видишь, а не только «тест зелёный». Спрашивай себя по каждому экрану:
   - Влезает ли весь текст в кнопки/бейджи? Нет ли `…` обрезки?
   - Не наезжают ли элементы друг на друга? (цена ↔ кнопка, бейдж ↔ иконка)
   - Нет ли просвечивания сквозь фиксированные панели (header, bottom-nav)?
   - Нет ли дублей (две кнопки «наверх», два бейджа)?
   - Ровные ли отступы, одинаковы ли радиусы и тени между карточками?
3. **Добавляй content-aware guard'ы** в `scripts/audit.py` / Playwright, которые проверяют СУТЬ, а не факт видимости:
   - `scrollWidth <= clientWidth` для кнопок (нет обрезки текста);
   - bounding-box'ы цены и кнопки **не пересекаются**;
   - `getComputedStyle(bottomNav).backgroundColor` имеет alpha ≥ 0.94 (approved mobile app-shell token; любое снижение ниже token — regression);
   - в каталоге `≤768px` футер карточки `flex-direction: column` (нет бокового clipping).
4. **Не доверяй baseline вслепую.** Если baseline-скрин сам кривой — сначала почини реальность, потом пересними baseline. Никогда не «фиксируй» баг как эталон.

### 11.3 Правило «верблюда»
Если на скриншоте есть дефект, который **видно с первого взгляда обычному человеку** — он НЕ ДОЛЖЕН пройти ревью, даже если все автотесты зелёные. Зелёные тесты ≠ красивый сайт. **Финальный критерий — глаз, а не счётчик passed.**

### 11.4 Известные коварные зоны (проверять всегда)
| Зона | Что ломается | На что смотреть |
|---|---|---|
| Каталог 561–768px | 2 узкие колонки + горизонтальный футер → обрезка CTA | футер должен быть `column` ≤768px |
| `.mc-nav` (нижняя панель) | прозрачность → просвечивает контент | alpha фона ≥0.94 + `.has-mc-nav` padding на body |
| `.back-to-top` | наезд на нижнюю панель | `bottom: calc(82px + safe-area)` |
| Бейджи «ХИТ»/«ОРЕХИ», цена-цифра | наезд на текст/кнопку | bounding-box не пересекается |
| Длинные слова («Добавить в корзину», названия) | overflow | влезает или переносится, без `…` |
| iPhone notch / Android nav | контент под системными барами | `env(safe-area-inset-*)` |

---

## 12. ЧТО МОЖНО ТРОГАТЬ И В КАКУЮ СТОРОНУ

> Раздел [§3 PROTECTED] — это «не трогать». Здесь — наоборот: **где разрешено и поощряется улучшать**, и в каком направлении. Философия владельца: **тихий премиум-минимализм** — тёплое золото/коричневый, спокойные анимации, ровная «ювелирная» вёрстка. Улучшать ГЛУБИНУ вида, а не громкость эффектов.

### 12.1 Можно трогать (улучшать вид), сохраняя стиль
| Зона | Можно | Направление |
|---|---|---|
| Карточки каталога | отступы, радиусы, тени, ритм | ровнее, спокойнее, одинаковее. Без «парения» |
| Витрина товаров | новые фото, **видео** товара, лучший layout | живее и качественнее (см. §12.3) |
| Tap-feedback | единый `scale`, мягкая пружина | один стиль на всё, без «дёрганья» |
| Типографика | межбуквенный интервал, размеры, line-height | чище, читабельнее |
| Тёмная тема | контраст, ровность токенов | проверять обе темы всегда |
| Микро-переходы | длительность/easing (`--ease-premium`) | плавно, незаметно, дорого |

### 12.2 Нельзя вводить (это «не наш стиль», уже откатывали)
- Холодные/синие акценты КАК ЗАМЕНУ золота (⚠️ синий **wave-text hover** в hero/контактах — это ОРИГИНАЛ владельца с первого коммита, его НЕ удалять и НЕ считать багом; речь о новых чужих синих).
- Shimmer/glow/«блик пробегает», свечение цен, 3D-rotate карточек, magnetic hover на всё, parallax, frosted-glass blur на мобильную навигацию, кастомный золотой скроллбар, View Transitions API, prefetch-on-hover. Всё это — «luxury bloat», уже удаляли в r62–r66.
- Рост `!important`-долга сверх baseline-бюджета (audit это ловит).
- Новые CSS/JS файлы (структура зафиксирована, [§2]).

### 12.3 Премиум-фичи, которые впишутся красиво (идеи на будущее)
Реализовывать **только** в существующих файлах, по согласованию, с проверкой §11.

1. **Бегущая бесшовная видео-полоса** на главной (узкая лента «наши работы в движении»).
   - Постеры по умолчанию (лёгкие `.webp`), реальное `<video>` грузится/играет только у наведённого ролика.
   - «Магнитный» hover: наведённый ролик расширяется, соседи приглушаются. На тач — по тапу.
   - Данные — из готового `js/gallery/data.js` (16 видео уже в `/img/gallery/videos/`).
   - **Рабочий прототип:** `_mockups/video-strip-demo.html` (открыть в браузере). Разметка → `index.html`, стили → `mc-2026.css`, логика → IIFE в `mc-2026.js`.
2. **Витрина товара с видео** — в карточке каталога опционально `<video muted loop playsinline>` вместо/поверх фото (по тапу), постер — текущее фото. Тяжёлые файлы — lazy + только в видимой карточке.
3. **Lightbox с видео** в галерее (если ещё не везде) — плавное открытие, свайп между работами.
4. **Скелетоны загрузки** для медиа — мягкое золотистое мерцание (subtle, не «дискотека»).
5. **Sticky mini-CTA** на длинных лендингах — деликатная кнопка «Заказать», появляется после первого экрана (без перекрытия контента, с safe-area).

> Любая фича сначала — как прототип в `_mockups/` или на отдельной ветке, показать владельцу, и только потом интеграция. «Тихо и дорого» > «громко и дёшево».

---

## История этого документа

| Версия | Дата | Что изменено |
|---|---|---|
| AGENTS-r1 | 2026-05-17 | Создан на основе аудита репо (204 файла, 1458 !important, 7 мёртвых JS) |
| AGENTS-r2 | 2026-05-17 | Версия `?v=20260517r21` синхронизирована (HTML+sw.js). data.js легализован (используется gallery/main.js через ESM-импорт). |
| AGENTS-r2 (обновление) | 2026-05-19 | r40: hero пригородов — убран inline padding-top:0, CSS-компенсация 112px для desktop, лого «авторские торты», H1 реструктурирован (--brand span), wave-text kill для hero-subtitle, SEO-текст главной улучшен. r41: исправлен баг мобильного hero (padding-top:90px создавал пустой зазор), hero-subtitle:hover — !important добавлен чтобы override R5 из premium-overrides. |
| AGENTS-r3 | 2026-06-05 | r51: добавлен commercial/trust SEO-кластер, Playwright QA, production smoke, IndexNow tooling, gzip budget policy, JSON-LD/sitemap/business-hours/protected-UI audit guards. |
| AGENTS-r4 | 2026-06-06 | Добавлены §11 (визуальный контроль — Playwright НЕ достаточно, протокол скриншотов на 8 ширинах, content-aware guard'ы, правило «верблюда», коварные зоны) и §12 (что можно трогать и в какую сторону + список «не нашего стиля» + премиум-фичи: видео-полоса с магнитным hover, прототип в `_mockups/video-strip-demo.html`). Зафиксировано: синий wave-text hover — ОРИГИНАЛ владельца, не баг. |
| AGENTS-r5 | 2026-09-06 | Синхронизированы executable contracts: per-asset revisions, fail-closed `!important` baseline, актуальная QA-цепочка (IP/video-schema), mobile-nav alpha 0.94 и запрет volatile aggregate/version claims. |
| AGENTS-r6 | 2026-10-26 | Зафиксированы SEO/GEO/Schema инварианты: индекс `196158` и GPS `59.83494, 30.350265` (Пулковская ул., 19), синхронизация цен с `js/main.js`, 100% паритет `FAQPage` JSON-LD ↔ видимый HTML и образовательная граница `french.milovicake.ru`. |
| AGENTS-r7 | 2026-12-01 | Сведены ENGINEERING FIRST, общая политика рабочей станции/API-first и Arena Chromium readiness со ссылками на канонические runbook AuditRepo; устаревшие дубли не копируются. |

---

> Этот файл — не «рекомендации». Это правила, которые сохраняют твой труд и труд десятков предыдущих ИИ, договаривавшихся с владельцем по конкретным деталям. Любое нарушение = регресс, который видит конечный пользователь.
>
> Если правило кажется тебе глупым — ты, скорее всего, не знаешь, **почему** оно появилось. Прежде чем нарушать — спроси владельца.
