# Product-интеграция `/korporativnye-torty/` — патч от `main`

Один чистый патч от актуального `main` (`1f885be`, PR #222). Внутри — только
runtime-часть принятого прототипа «Масштаб»: страница, её стили, скрипт и
изображения. Лабораторной истории, `standalone.html`, `evidence/`, скриншотов
прототипа и ZIP в патче нет.

```
korporativnye-torty.patch   1.4 МБ, git apply от корня репозитория
PR_DESCRIPTION.md           готовый текст описания PR
shots/                      кадры из собранного артефакта
```

Применение:

```bash
git checkout main && git pull
git checkout -b product/korporativnye-torty
git apply lab/product-integration/korporativnye-torty.patch
gh pr create --base main --title "feat: corporate cakes landing /korporativnye-torty/" --body-file lab/product-integration/PR_DESCRIPTION.md
```

Патч проверен командой `git apply --whitespace=error-all` на чистом `main` —
применяется без предупреждений.

## Что меняется — 29 файлов

| Файл | Что делает |
|---|---|
| `korporativnye-torty/index.html` | 1 209 строк: 11 секций + rail, SEO-голова, JSON-LD (WebPage, BreadcrumbList, Service, FAQPage), общий `mc_theme`, `[P100]`, консент-загрузчик, регистрация SW |
| `korporativnye-torty/corporate.css` | 2 092 строки, только для этого маршрута; шрифты из `/css/fonts.css`, форсирования каскада — 0 |
| `korporativnye-torty/corporate.js` | 1 320 строк: смета, схема, бриф, печать, тема; в минификатор не попадает (нет сегмента `/js/`) |
| `img/corporate/*.webp` (19) | только используемые кадры, 928 КБ; полная страница со всеми изображениями — 749 КБ, DCL 148 мс, load 181 мс (локально) |
| `sitemap.xml` | `<loc>https://milovicake.ru/korporativnye-torty/</loc>`, weekly, priority 0.8 |
| `sw.js` | `CACHE_NAME` → `...r210`, в `PRECACHE` маршрут + `?v=20261209r01` для CSS/JS |
| `scripts/build_pages_artifact.py` | маршрут добавлен в `RUNTIME_DIRS` |
| `scripts/audit.py` | `corporate.css` / `corporate.js` внесены в `ALLOWED_CSS` / `ALLOWED_JS` (прецедент — `css/gallery/`, `js/gallery/main.js`) |
| `scripts/production_smoke.py` | `/korporativnye-torty/` под наблюдением после деплоя |
| `index.html` | ссылка «Корпоративным клиентам» в футере, блок «Навигация» |
| `llms.txt` | строка о новом разделе |

## Правки после согласования с владельцем

- **MAX добавлен.** `max.ru/u/f9LHodD0cOIzRY9VJX8MoyR41H64ULjndbose2aPPrzXJDLW8QEiyKTpqxs`
  в брифе, в контактах футера и в строке контактов печатного брифа — тот же адрес,
  что на главной.
- **Убраны заявленные производственные пределы и замеры.** «От торта на 15 кг»
  в hero, «15 кг ≈ 85–100 порций» в карточке на фото, «плиты до 60 × 40 см»,
  размеры H/L/W и подпись «2 плиты по 45 × 30 см» на схеме, «от двух дней»
  в процессе, FAQ и JSON-LD. Вместо них — «форму, вес и декор согласуем
  индивидуально», «срок согласуем».
  Размеры остались только внутренней геометрией расчёта: флаг
  `SHOW_DIMENSIONS = false` в `corporate.js` отключает их вывод, схема
  по-прежнему показывает форму и число плит/ярусов.
- **Оставлен расчётный ориентир.** Калькулятор «Масштаб» по-прежнему считает вес
  и цену от числа гостей (порция 150–180 г, 2 800 ₽/кг, минимум 2 кг) — это
  арифметика на глазах у посетителя, а не обещание производства; в тексте заявки
  она помечена «Ориентир». Если это тоже лишнее — снимается одной правкой.
- **Убран служебный дисклеймер** «Демонстрационный прототип… Не опубликован»
  из футера и его мёртвые стили.

## Что было приведено к правилам репозитория

- **Telegram по контракту мессенджеров.** Контактные кнопки и подписи ведут на
  `t.me/milovi_cake` (личный аккаунт, куда вставляется текст заявки). Это же
  снимает вопрос W8 про две ссылки: роли разные, тест
  `test_messenger_contract` их различает.
- **`[P100]` fast-init.** Блок `mc-fast-init-css` + скрипт со всеми защитами
  (двойной rAF после FCP, load, таймер 1500 мс, pageshow, pointerdown/keydown/
  wheel/touchstart).
- **SEO.** Добавлены `twitter:title/description/image`; canonical, OG, JSON-LD на
  месте, `FAQPage` совпадает с разметкой (`details.faq-item.lp-faq-item`).
- **`!important` = 0.** Печать переписана с форсирования каскада на перекрытие
  токенов палитры (`html[data-theme]` внутри `@media print`), reduced-motion
  гасит три конкретные анимации страницы, `sr-only` без форсирования.
- **Приватность аналитики.** На полях заявки `ym-disable-keys`, на внешних
  ссылках `ym-disable-tracklink`, у формы и печатного блока `ym-hide-content`.
  `wa.me` собирается только по клику, в разметке `href` чистый.
- **Маршрут.** `sitemap.xml`, `RUNTIME_DIRS`, `PRECACHE`, футер главной,
  `llms.txt`, `production_smoke.py`.

## Проверки на точной копии `main` + патч

`git archive main | tar -x` во временный каталог, туда же `scripts/`, `tests/`,
`package*.json`, затем `git apply`.

| Проверка | Результат |
|---|---|
| `python3 -m pytest tests -q` | 135 passed / 9 failed — это **подмножество базового набора падений `main`**: в архиве нет `.github/` и `lab/`, тесты браузерных пайплайнов их ждут. Сверка со списком падений чистого `main`: новых нет |
| `python3 scripts/audit.py` | **0 ошибок**, «AUDIT PASSED» (предупреждения — те же, что у `main`: gzip-бюджеты и неиспользуемые кадры рулета) |
| `python3 scripts/a11y_static.py` | `OK: 35 HTML documents` |
| `scripts/faq_contract.compare_faq` | 0 расхождений, 7 вопросов |
| `python3 scripts/build_pages_artifact.py` | артефакт собран: `435 source files`, маршрут внутри, SW-кеш `...r210-jsh…-csh…` |
| axe-core (wcag2a/aa, 21a/aa, best-practice) | 0 нарушений |
| Консоль/сеть, 1440 и 390, светлая и тёмная тема | 0 ошибок, 0 неудачных запросов, overflow по X = 0 |
| Согласие на аналитику | до согласия 0 сторонних запросов; после «Разрешить» — `gtag` и `mc.yandex.ru` |
| Печать (обычная и «бриф»), светлая и тёмная | белый фон, чёрный текст, служебные элементы скрыты |

Кадры в `shots/`: hero 1440, схема 1440, бриф 1440 (с MAX), футер 1440,
hero 390, hero 1440 в тёмной теме, печать, печать брифа.

## До merge

1. **CI, которого нет в песочнице:** `npm run test:browsers` (Chromium/Firefox/
   WebKit + SW), Lighthouse-бюджеты на новом маршруте, `production_smoke.py`
   после деплоя.
2. **Ревью человека:** тексты о сроках и форме («индивидуально»), расчётный
   ориентир в брифе, права на фотографии работ.
3. Merge и deploy — отдельным согласованием.
