# AGENTS.md — Milovi Cake

**До правки прочитай обе части:** этот файл (§§0–3) и [практические правила, §§4–12](docs/AGENT-PRACTICE.md). Открой продолжение явно, даже если среда автоматически показала только начало инструкции. Также проверь [README](README.md), [данные сайта](llms.txt) и [защищённые элементы](AI_DO_NOT_TOUCH_GUARDRAILS.md).

- Для точечной правки вёрстки воспроизведи дефект и проверь [результат](https://github.com/FedorMilovanov/AuditRepo/blob/main/references/VISUAL_LOOP_PROTOCOL.md) на всех ширинах и в обеих темах из §11.2. Запреты §3 сохраняются.
- При полной переработке сначала проверь [идею](https://github.com/FedorMilovanov/AuditRepo/blob/main/references/PROTOTYPE_LOOP_PROTOCOL.md) в корневом `lab/`. Возьми сложный сценарий, например выбор начинки и переход к заказу на узком экране. Если старая компоновка мешает завершить действие, сравни другую на тех же товарах. После отказа владельца не возобновляй работу над отвергнутой компоновкой по старому плану. Для переноса решения на сайт соблюдай §12.3.
- Перед коммитом проверь [ревизии ресурсов, §6.2](docs/AGENT-PRACTICE.md#62-asset-cache-bust) и выполни `npm run qa`.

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
**Дата документа:** 2027-01-01 | **Версия:** AGENTS-r9

---

## 0. ТЛ;ДР для занятых агентов

1. Запрещено создавать **новые CSS-файлы**. Используй файлы из перечня в §2. Стили корпоративной страницы ограничены её маршрутом.
2. Запрещено добавлять `!important`, если без него можно обойтись.
3. Запрещено редактировать `prigorody/<city>/index.html` — только `_template.html` + `build.py`. Для изменения данных города обновить его `lastmod` в `_cities.csv`, затем синхронизировать `sitemap.xml` через `scripts/sync_prigorody_sitemap.py`.
4. Запрещено трогать список в [§3 PROTECTED FILES] без письменного разрешения владельца.
5. После правки CSS/JS — обновить revision только изменённых runtime assets и синхронизировать exact asset→revision с `sw.js`.
6. Перед коммитом — прогнать [проверки из §7](docs/AGENT-PRACTICE.md#71-основная-команда).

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
- Режим работы по всему проекту: `Пн, 10:00–22:00 · Вт–Сб, 10:00–21:00` / JSON-LD `Mo 10:00-22:00` и `Tu-Sa 10:00-21:00`.
- **Канонический адрес, индекс и GPS**: `Пулковская ул., 19, Санкт-Петербург` (Московский район, м. Звёздная), почтовый индекс строго **`196158`**, координаты **`59.83494, 30.350265`** (не использовать `196240` и `59.838, 30.323` от Пулковского шоссе, 19).
- **Согласованность цен (`js/main.js` ↔ HTML ↔ JSON-LD ↔ `llms.txt` ↔ `prigorody/_template.html`)**: бисквитный торт `от 3 000 ₽/кг` (от 2 кг), свадебный `от 3 000 ₽/кг`, бенто `от 1 800 ₽` (~350 г; базовая цена, итог зависит от оформления и комплектации), макси-бенто `от 3 000 ₽` (~1 100 г), 3D-торт `от 5 000 ₽/кг` (от 3 кг), меренговый рулет `2 800 ₽` (`1 100 г`), пирожное «Павлова» `от 350 ₽/шт` (от 2 шт), капкейки `от 350 ₽/шт` (от 6 шт одного вкуса).
- **Паритет `FAQPage` JSON-LD ↔ HTML**: вопросы и ответы в разметке должны соответствовать реальным FAQ-блокам страницы; проверка `scripts/faq_contract.py` нормализует пробелы и сущности.
- **Свадебная дегустация и декор**: владелец разрешил предлагать дегустационный сет по запросу, а также торты в стиле Ламбет и с бантами. Состав сета, количество вкусов, стоимость, сроки и возможность изготовления согласуются индивидуально; не выдумывать фиксированные условия и материалы декора.
- **Rutube**: по решению владельца не добавлять канал в публичный сайт, `sameAs` или `llms.txt` без нового согласования.
- **Разметка цены**: не задавать `priceValidUntil` произвольной будущей датой. Это необязательное поле используется только при подтверждённом сроке действия цены.
- **Образовательная граница `french.milovicake.ru` (Patisserie Russe / Milovi School)**: строго образовательный проект; запрещено утверждать или намекать, что `milovicake.ru` выпекает на заказ рецепты французских шефов из энциклопедии.
- `lab/` в корне — изолированные прототипы, не runtime и не Pages. Единая граница `scripts/source_scope.py` используется production-аудитами; публикация lab запрещена сборщиком и проверкой артефакта. Лабораторные прототипы принимаются отдельными проверками; перенос утверждённого варианта в публичный маршрут возвращает его под полный QA, SEO, privacy и release-контракты.
- Основная проверка перед merge: `npm run qa`.
- Live-проверка: transport/content smoke + exact-SHA release smoke.
- `scripts/a11y_static.py` хранит permanent guards для подтверждённых conformance-регрессий.
- `scripts/release_contract.py` проверяет exact asset→revision, не глобальный набор версий.
- Playwright имеет обычные desktop/mobile проекты и отдельную responsive matrix `360/390/414/561/600/768/900/1024` × light/dark для camel-rule дефектов.
- CSS/JS source-size budget — **legacy concatenated gzip proxy**, не реальный HTTP transfer: сверять отдельные gzip суммы и actual per-route Lighthouse resource transfers. Historical `!important` debt не должен расти.
- **Тема по умолчанию (КРИТИЧНО):** весь сайт — СВЕТЛАЯ тема по умолчанию, КРОМЕ `meringue-roll/`, где дефолт ТЁМНЫЙ; явный выбор пользователя всегда приоритетен.

---

## 1. О проекте

- **Что это:** статический сайт кондитера (HTML + CSS + JS), без сборщика интерфейса
- **Хостинг:** GitHub Pages. Публикацию проверяй по успешному [процессу развёртывания](.github/workflows/deploy.yml) и SHA из `/release.json` (§6)
- **Адрес:** https://milovicake.ru
- **Стек:** vanilla JS, vanilla CSS, 1 inline-скрипт темы, 0 npm-зависимостей в рантайме

---

## 2. АРХИТЕКТУРА — единственно верная

```
КОРЕНЬ
├── index.html                 ← главная (НЕ ТРОНУТЬ структуру hero)
├── 404.html                   ← страница ошибки
├── manifest.json              ← манифест PWA
├── sw.js                      ← Service Worker, версия кэша (§6)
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
├── korporativnye-torty/       ← только для этого маршрута
│   ├── corporate.css
│   └── corporate.js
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

Действующий состав CSS и JS проверяют `ALLOWED_CSS` и `ALLOWED_JS` в [scripts/audit.py](scripts/audit.py). Не расширяй их без отдельного согласования архитектуры.

### ⛔ ЗАПРЕЩЕНО создавать в корне `css/`:
- `css/fixes-v21.css`, `css/dark-fix.css`, `css/quick-patch.css` и т.п.
- Любые новые CSS-файлы. Внутри `css/` используй существующие девять.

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
- `normalizeCartKey()` идемпотентно приводит старые ключи к текущему виду; количество, начинка, декор и цена строки не меняются. Если известен бисквит, сохраняются все предыдущие сегменты, включая пустую начинку и декор (`2:regular:Малина::choco`). Не восстанавливать неоднозначный старый ключ по догадке: явные поля записи главнее.
- Диапазон калькулятора (2–10 кг, 3–15 кг) относится к одному расчёту, а `cartQuantityMax` — к кнопкам изменения количества, не к коммерческому максимуму заказа. Не вводить потолок заказа без решения владельца: действующие контракты сохраняют 21 Бенто после объединения и 12 кг после повторных расчётов. Добавление и объединение сохраняют совместимость типа/декора и безопасную арифметику; сохранённое количество не обрезается. У Павловой и капкейков нет искусственного потолка 20 шт.
- Разные бисквиты = разные позиции. Смена начинки/количества сохраняет сегмент бисквита.

### 3.8 Автотесты protected UI

Protected UI теперь проверяется двумя слоями:

- статически: `scripts/audit.py` проверяет наличие критичных классов, функций и CSS-маркеров;
- в браузере: `tests/protected-interactions.spec.js` проверяет hover-анимацию WhatsApp / Telegram / MAX, отзывы и модалки.

Если меняешь protected-зону — `npm run qa` обязателен, а не опционален.

### 3.9 Service Worker в тестах (r38)

- Доставку SW проверяет `tests/service-worker.spec.js`: заголовки `/sw.js`, регистрация и scope,
  precache текущего релиза и офлайн-навигация из кэша.
- `tests/cart-accessibility.spec.js` объявляет `test.use({ serviceWorkers: 'block' })`: корзина
  многократно перезагружает страницу и имитирует отказы Storage, а прерванная на навигации
  загрузка `/sw.js` в WebKit иногда попадает в `pageerror` («… due to access control checks»).
  Проверка «в корзине нет ошибок страницы» не ослаблена — убран только чужой источник шума.
- Нельзя «починить» падение SW-контракта отключением SW в production или удалением проверки.

---

[Дальше — §§4–12. Стили, скрипты, выпуск, проверки и визуальная приёмка](docs/AGENT-PRACTICE.md)
