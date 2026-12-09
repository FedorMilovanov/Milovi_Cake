# Product-интеграция `/korporativnye-torty/` — патч от `main`

Один чистый патч от актуального `main` (`1f885be`, PR #222). Внутри — только
runtime-часть принятого прототипа «Масштаб»: страница, её стили, скрипт и
изображения. Лабораторной истории, `standalone.html`, `evidence/`, скриншотов
прототипа и ZIP в патче нет.

```
korporativnye-torty.patch   1.4 МБ, git apply от корня репозитория
shots/                      кадры из собранного артефакта (см. ниже)
```

Применение:

```bash
git checkout main && git pull
git checkout -b product/korporativnye-torty
git apply lab/product-integration/korporativnye-torty.patch
```

## Что меняется — 29 файлов

| Файл | Что делает |
|---|---|
| `korporativnye-torty/index.html` | страница: 11 секций + rail, SEO-голова, JSON-LD (WebPage, BreadcrumbList, Service, FAQPage), общий `mc_theme`, консент-загрузчик, регистрация SW |
| `korporativnye-torty/corporate.css` | 2 107 строк, только для этого маршрута; шрифты берёт из `/css/fonts.css`, `!important` — 0 |
| `korporativnye-torty/corporate.js` | 1 295 строк: смета, схема нарезки, бриф, печать, тема; в минификатор не попадает (нет сегмента `/js/`) |
| `img/corporate/*.webp` (19) | только реально используемые кадры (5 неиспользуемых не переносились) |
| `sitemap.xml` | `<loc>https://milovicake.ru/korporativnye-torty/</loc>`, weekly, priority 0.8 |
| `sw.js` | `CACHE_NAME` → `...r210`, в `PRECACHE` маршрут + `?v=20261209r01` для CSS/JS |
| `scripts/build_pages_artifact.py` | маршрут добавлен в `RUNTIME_DIRS` |
| `scripts/audit.py` | `corporate.css` / `corporate.js` внесены в `ALLOWED_CSS` / `ALLOWED_JS` (прецедент — `css/gallery/`, `js/gallery/main.js`) |
| `scripts/production_smoke.py` | `/korporativnye-torty/` под наблюдением после деплоя |
| `index.html` | ссылка «Корпоративным клиентам» в футере, в блоке «Навигация» |
| `llms.txt` | строка о новом разделе |

## Что было приведено к правилам репозитория

- **Telegram по контракту мессенджеров.** Контактные кнопки и подписи ведут на
  `t.me/milovi_cake` (личный аккаунт, куда вставляется текст заявки); канал
  `t.me/MiloviCake` остаётся только для присутствия. Это же снимает вопрос из W8
  о двух ссылках: роли разные, тест `test_messenger_contract` их теперь различает.
- **`[P100]` fast-init.** На странице есть блок `mc-fast-init-css` + скрипт со
  всеми защитами (двойной rAF после FCP, load, таймер 1500 мс, pageshow,
  pointerdown/keydown/wheel/touchstart).
- **SEO.** `audit.py` требовал `twitter:title/description/image` — добавлены.
- **`!important` = 0.** Печать переписана с форсирования каскада на перекрытие
  токенов палитры (`html[data-theme]` в `@media print`), reduced-motion гасит три
  конкретные анимации страницы, `sr-only` — без форсирования.
- **FAQ parity.** `details.faq-item` получил класс `lp-faq-item`, поэтому
  `scripts/faq_contract.py` разбирает разметку: 7 вопросов, 0 расхождений с
  `FAQPage`.
- **Приватность аналитики.** На полях заявки `ym-disable-keys`, на внешних
  ссылках `ym-disable-tracklink`, у печатного блока и формы `ym-hide-content`.
  `wa.me` собирается только по клику, в разметке `href` чистый.
- **Маршрут.** `sitemap.xml`, `RUNTIME_DIRS`, `PREACHE`, футер главной, `llms.txt`,
  `production_smoke.py`.

## Что прогнано на точной копии `main` + патч

Воспроизводимая проверка: `git archive main | tar -x` во временный каталог, туда же
`scripts/`, `tests/`, `package*.json`, затем `git apply` патча.

| Проверка | Результат |
|---|---|
| `python3 -m pytest tests -q` | 131 passed / 13 failed — **ровно базовый набор `main`** в этой среде (`.github/` и `lab/` не входят в архив, тесты браузерных пайплайнов их ждут). Новых падений нет: `diff` со списком падений чистого `main` пуст |
| `python3 scripts/audit.py` | **0 ошибок**, «AUDIT PASSED» (14 предупреждений — те же, что у `main`: gzip-бюджеты и неиспользуемые кадры рулета) |
| `python3 scripts/a11y_static.py` | `OK: 35 HTML documents` |
| `python3 scripts/faq_contract.py` (через `compare_faq`) | 0 расхождений, 7 вопросов |
| `python3 scripts/build_pages_artifact.py` | артефакт собран: `435 source files`, маршрут внутри, SW-кеш `...r210-jsh…-csh…` |
| axe-core (wcag2a/aa, 21a/aa, best-practice) | 0 нарушений |
| Консоль/сеть, 1440 и 390, светлая и тёмная тема | 0 ошибок, 0 неудачных запросов, overflow по X = 0 |
| Согласие на аналитику | до согласия 0 сторонних запросов; после «Разрешить» — `gtag` и `mc.yandex.ru` |
| Печать (обычная и «бриф»), светлая и тёмная | белый фон, чёрный текст, служебные элементы скрыты; бриф печатается один |

Кадры в `shots/`: `01-hero-1440`, `02-scale-1440`, `04-hero-390`,
`05-hero-1440-dark`, `06-print-light`, `07-print-brief-light`.

## Что осталось до merge (не делалось намеренно)

1. **Ветка и PR.** В этой сессии мне разрешена работа только в
   `arena/cd423389-milovi-cake`; создать ветку от `main` и открыть PR я не могу.
   Патч — готовый вход: его достаточно применить на ветке от `main`.
2. **CI-прогоны, которых нет в песочнице:** `npm run test:browsers` (матрица
   Chromium/Firefox/WebKit + SW), Lighthouse-бюджеты на новом маршруте,
   `production_smoke.py` после деплоя.
3. **Подтверждения владельца:** предельная масса корпоративного заказа (в hero
   сейчас «от 15 кг»), доступность мессенджера MAX на странице, права на фото
   работ, сроки «от 2 дней» для больших тиражей.
4. **Merge и deploy** — отдельным согласованием, после независимой приёмки.
