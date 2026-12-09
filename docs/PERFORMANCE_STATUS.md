# Performance: текущее состояние и критерии завершения

## Last verified performance baseline — 9 December 2026 — release `f07352fc` (PR #220)

W525 diagnostic integration and release acceptance complete: exact published SHA `f07352fce6fa8dc9f129a1191c6e10fb17df7170`. [Deploy and smoke](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/48222565686), [acceptance](https://github.com/FedorMilovanov/Milovi_Cake/pull/220#issuecomment-7540702360). Main candidate tree matches accepted PR; 939 Chromium tests passed (65 conditional skips), 30/30 exact Pages browser cases, 33 HTML documents audited; 46 live smoke checks OK, zero informational warnings, privacy 200, true 404. No runtime HTML/CSS/JS change in #220.

[Live Lighthouse](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/48227874964) and [published artifact Lighthouse](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/48227874963): original ZIPs 16249018843 and 16249312141, SHA256 and CRC independently verified, 27 reports per environment, 9 routes x 3 (simulate).

| Route | Live LCP median / max ms | Artifact LCP median / max ms | Live TBT max ms | Artifact TBT max ms |
| --- | ---: | ---: | ---: | ---: |
| / | 2533.0 / 2685.1 | 2530.0 / 2657.7 | 809.0 | 934.0 |
| /gallery/ | 1941.9 / 2009.9 | 1873.6 / 1875.7 | 28.5 | 8.5 |
| /svadebnye-torty/ | 2104.7 / 2123.7 | 2094.6 / 2100.5 | 30.0 | 9.5 |
| /meringue-roll/ | 1921.4 / 2405.1 | 2401.8 / 2403.0 | 5.5 | 0.0 |
| /bento-torty/ | 1822.8 / 1978.3 | 1817.3 / 1952.1 | 0.0 | 0.0 |
| /zakazat-tort-spb/ | 1821.9 / 1825.3 | 1820.3 / 1864.3 | 0.0 | 0.0 |
| /o-konditere/ | 1998.3 / 1998.9 | 1985.3 / 2021.9 | 1.5 | 0.0 |
| /prigorody/gatchina/ | 2312.9 / 2708.4 | 2305.1 / 2310.1 | 154.5 | 52.0 |
| /privacy/ | 1053.1 / 1057.6 | 1054.2 / 1069.5 | 0.0 | 0.0 |

LCP medians meet 2500 ms on 8/9 routes in both environments; homepage remains narrowly above budget and has TBT tails. TBT medians meet 300 ms on all nine routes in both simulate matrices. These are lab observations, not field CrUX p75, and cross-release variation is not runtime optimization evidence.

**Terminal DevTools batch completed:** [run 48231106162](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/48231106162), original ZIP 16250547776 SHA256 `44594e8c59cc661ea9d6a71a8c6a9f396b04dc0439c477423ba0dcbc83e1b5cf`, CRC clean, exact before/after release witnesses and nine distinct verified navigation/FCP/LCP anchor triples. No blocklist. Three repeats per route: home LCP median/max 2282.1/2903.0 ms, TBT median/max 393.79/1101.07 ms; Gatchina LCP 2192.8/2196.9 ms, TBT 352.00/368.73 ms; order LCP 2029.6/2056.6 ms, TBT 0/1.87 ms. All nine LCP nodes images, observed FCP=LCP; no consent LCP in this batch. DevTools and Lantern simulate are distinct modes.

[Raw diagnosis](https://github.com/FedorMilovanov/Milovi_Cake/issues/100#issuecomment-7540970562) confirms post-LCP main.js/forced-layout tasks. Further inspection: _syncScrollUi scrollY read triggers Layout 62.8/74.1/76.1 ms in three Gatchina traces; home outlier also contains a pageshow scroll-position read. Existing W31 geometry invalidation and #214 restoration guards already address earlier repeated-read/state defects. A forced layout is not automatically avoidable work; do not remove required scroll/swipe/dock geometry checks or infer additive TBT savings. No specific repeatable LCP fix established. A new TBT-only change would require a distinguishable controlled A/B and unchanged scroll restoration, touch, dock and protected UI contracts, not another speculative edit.

**Disposition:** #100 closed after #220 merge; agreed diagnostic sequence completed, not a claim that every laboratory tail or field p75 meets budget. Keep measured residual explicit; stop repeated unchanged-source experiments. All three raw ZIPs backed up to `E:\MiloviCake_Performance\w525-evidence\release-f07352fc` with verified SHA256 and manifest. This section records the last measured release, not the identity of every subsequent documentation/dependency-only release.

## Historical production - 8 December 2026 - main `1fc60630` - PR #219

Exact published release `1fc606301efdef8bf2c7f3de2033a58232a74a5d`. [Deploy](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/47999655140) and independent [ASTRO acceptance](https://github.com/FedorMilovanov/Milovi_Cake/issues/218#issuecomment-7509606656): exact live SHA, 46 smoke checks, zero informational warnings, privacy 200 and true 404. System integration #218 closed; [AuditRepo #687](https://github.com/FedorMilovanov/AuditRepo/pull/687) merged.

[Live Lighthouse](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/48005370821) and [published artifact Lighthouse](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/48005370746) both SUCCESS. Original artifact 16143482411 SHA256 53d3d44cf94373c6ad8a5a0672dcc4304bc2223b3c7eff158d9ae5c939ce7d46 and 16144091417 SHA256 748b51a41f14b57cc7f6afe5fcff9ed4c334fdf7582d8f5854864a9509c17422 independently verified; ZIP CRC OK, 27 distinct LHRs per environment, 9 routes x 3, Lighthouse 12.6.1 simulate.

| Route | Live LCP median / max ms | Artifact LCP median / max ms | Live TBT max ms | Artifact TBT max ms |
| --- | ---: | ---: | ---: | ---: |
| / | 2268.4 / 2538.0 | 2512.5 / 2546.4 | 140.0 | 84.5 |
| /gallery/ | 1901.0 / 1920.9 | 1858.2 / 1872.7 | 86.5 | 10.5 |
| /svadebnye-torty/ | 2115.3 / 2180.2 | 2082.1 / 2086.6 | 23.0 | 6.5 |
| /meringue-roll/ | 2514.0 / 2667.1 | 2401.9 / 2402.8 | 38.0 | 0.0 |
| /bento-torty/ | 1969.7 / 2038.6 | 1813.9 / 1816.5 | 24.0 | 0.0 |
| /zakazat-tort-spb/ | 1818.5 / 1826.9 | 1820.5 / 1991.0 | 0.0 | 0.0 |
| /o-konditere/ | 1994.5 / 2023.2 | 1984.7 / 1992.3 | 20.5 | 0.0 |
| /prigorody/gatchina/ | 3078.3 / 3079.7 | 2295.2 / 2295.9 | 196.0 | 28.0 |
| /privacy/ | 1051.2 / 1053.1 | 1052.8 / 1053.7 | 0.0 | 0.0 |

LCP medians meet 2500 ms on live 7/9, artifact 8/9; TBT maxima all <=300 ms in both environments. These are laboratory observations, not field CrUX p75 or proof of a causal improvement.

Gatchina LCP candidate identity differs: live 2474.5 ms measured hero picture img; live 3079.7 and 3078.3 ms measured `p#mc-consent-description` (reported render delay 2475 ms both); all three artifact samples measured hero picture img. Do not compare image-only phases across different LCP elements, infer a delay cause from simulated breakdown, suppress consent, or change privacy behavior to improve a metric. The home artifact LCP picture remains the same in all three samples.

**#100 OPEN.** W525 reconstructed strict diagnostic analyzer has passed 60/60 real pairs and rejected 60/60 mismatches; original archives are preserved on the owner workstation. Integration requires mandatory exact-candidate QA. Then execute the existing bounded current-release DevTools batch (home/Gatchina/order, three each, no blocked patterns), recording LCP element identity and measured release; only evidence-supported controlled A/B may justify a runtime fix. No new hiding, threshold relaxation or repeated historical replay.

## Historical production — 6 December 2026 · main `359b2454` · PR #213

PR #213 is merged. Exact published release: `359b2454a4b2c4f82f287278fde147584bde103d`. [Canonical Pages deploy #47593751649](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/47593751649) completed successfully; exact live release proof before and after deployment, transport/content smoke, privacy and true-404 checks all passed.

The post-deploy [live Lighthouse #47596418287](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/47596418287) proved the exact release SHA before and after measurement. It contains 27 original LHRs (9 routes × 3). The separate [immutable Pages artifact #47596418269](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/47596418269) also proves the exact published payload and contains 27 original LHRs. Both ZIP SHA-256 values match GitHub artifact metadata.

### Production live — median / maximum, milliseconds

| URL | LCP median / max | TBT median / max |
| --- | ---: | ---: |
| / | 2338 / 3094 | 72 / 1478 |
| /gallery/ | 1856 / 2442 | 23 / 24 |
| /svadebnye-torty/ | 2107 / 2185 | 14 / 31 |
| /meringue-roll/ | 2425 / 2442 | 14 / 25 |
| /bento-torty/ | 1823 / 1975 | 0 / 0 |
| /zakazat-tort-spb/ | 1819 / 1820 | 0 / 0 |
| /o-konditere/ | 2001 / 2005 | 0 / 2 |
| /prigorody/gatchina/ | 2329 / 2781 | 81 / 108 |
| /privacy/ | 1052 / 1080 | 0 / 0 |

All nine production live route medians meet LCP ≤2500 ms and TBT ≤300 ms. The Pages artifact medians also pass 9/9; homepage 2258/124 ms and Gatchina 2315/137 ms (LCP/TBT). Retain the live homepage and Gatchina tails above; do not hide them behind median-only summaries.

**Issue #100 remains OPEN.** Production Lighthouse medians pass in this laboratory run, but field CrUX p75 is not established. LCP/TBT assertions remain WARN; a green workflow is not proof that every individual sample passes or that field Core Web Vitals pass.

## Historical candidate #214 — W434 · 6 December 2026 · former HOLD (since merged)

Measured runtime source SHA: `ba578e24654f38000ee783448fea5fecf5f08e37`, based on production main `359b2454a4b2c4f82f287278fde147584bde103d`. The W434 runtime change is limited to the homepage header-restoration script and its regression test. The following metadata/documentation sync does not change runtime HTML, CSS, JS, images, or generated suburb pages.

[Exact-source Lighthouse artifact #47654106913](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/47654106913) completed SUCCESS. Artifact `15989359395`, SHA-256 `87d5c1883b57d6fac951512b4356bc01dbf7093e4295d1a48e54d580eeae05c0`, verified against GitHub artifact metadata. The archive contains 27 original LHRs (9 routes × 3), built from the exact source SHA and served over the production-like HTTPS/HTTP2 audit server. This is a candidate artifact audit, not a production deployment.

### Route-level Lighthouse — median / maximum

| URL | LCP ms | TBT ms | CLS max |
| --- | ---: | ---: | ---: |
| / | 2432 / 2510 | 24 / 505 | 0.000000 |
| /gallery/ | 1853 / 1860 | 0.5 / 27 | 0.068818 |
| /svadebnye-torty/ | 2077 / 2081 | 2.5 / 9 | 0.000000 |
| /meringue-roll/ | 2402 / 2702 | 0 / 0 | 0.001881 |
| /bento-torty/ | 1999 / 1999 | 0 / 0 | 0.000000 |
| /zakazat-tort-spb/ | 1817 / 1818 | 0 / 0 | 0.000000 |
| /o-konditere/ | 1983 / 1987 | 0 / 0 | 0.000000 |
| /prigorody/gatchina/ | 2327 / 2328 | 24 / 26 | 0.000021 |
| /privacy/ | 1053 / 1057 | 0 / 0 | 0.000000 |

All nine route medians meet LCP ≤2500 ms and TBT ≤300 ms. Do not hide tails: homepage LCP max 2509.9 ms and TBT max 505 ms; meringue-roll LCP max 2702.4 ms. CLS remains below 0.1 on every route.

### Homepage controlled comparison

| Metric | Production Pages `359b2454` | #214 before W434 `1aee0678` | W434 `ba578e24` |
|---|---:|---:|---:|
| LCP median | 2258 ms | 2535 ms | **2432 ms** |
| TBT median | 124 ms | 103 ms | **24 ms** |
| FCP median | 1656 ms | 1657 ms | 1653 ms |
| LCP render-delay median | 1650 ms | 1832 ms | **1708 ms** |

W434 versus the previous candidate: LCP improved by 103.5 ms, render delay by 123.6 ms, and TBT median by 78.5 ms. The candidate is now below the 2500 ms LCP median budget, but remains 174 ms slower than the production Pages artifact median. One of three homepage LCP samples remains just above 2500 ms, and a 505 ms TBT outlier remains.

The LCP element is `section#home > div.hero-art > picture > img` (`hero-poster-cake.avif`), 790×1087 displayed at 412×567. It is discoverable in the initial document, fetchpriority=high, and not lazy-loaded. In the retained original LHR, image load delay is 0 ms and load time 36–148 ms; render delay is 1689–1758 ms. The remaining signal is predominantly element rendering, not late discovery.

One run estimates ~496 ms of savings from render-blocking `style.css` and `v20-dark-and-fixes.css`; the image-delivery audit estimates 27 KiB of potential savings from responsive sizing. These are Lighthouse opportunities, not measured improvements. No CSS deferral, image replacement, or asset change is authorized by those estimates alone; they require a separate controlled experiment.

### W434 change and disposition

The homepage now skips the redundant `pageshow` animation frame only on a fresh top-of-page navigation. Reload, back/forward, BFCache, hash and nonzero-scroll synchronization remain covered by the focused regression contract. The measurable improvement supports retaining this narrow change for now.

**Historical W434 HOLD (superseded): #214 subsequently merged as \`d19dfb722d6cfec3094f6dde7fbd34af652be355\`.** At the time of this older candidate measurement, The exact-source Lighthouse workflow passed, but the full Cake Sanity and Deep Polish runs on this source SHA stopped at `audit:sitemap-lastmod`: the root HTML fingerprint was stale after the homepage edit. The root fingerprint is synchronized in the metadata-only follow-up; full exact-HEAD CI must pass before release. Browser compatibility checks are also required. Issue #100 remains OPEN because field CrUX p75 is not established. The preceding restrictions described that historical candidate only; the current release verdict is above.

---

## Historical production 28 November 2026 — #190

Точный опубликованный SHA \`624b00d7e8f4ff2717151bdce3fcb67b952794ef\`, [Pages deploy 46132843905](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/46132843905), smoke 46/46, IndexNow 29 URL. [Live 46135505556](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/46135505556) и [artifact 46135505530](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/46135505530): по 27 валидных независимых LHR, 9 URL × 3. Полнота подтверждена новым валидатором.

| URL | Live LCP median | Artifact LCP median | Live TBT median | Artifact TBT median |
| --- | ---: | ---: | ---: | ---: |
| / | 2318 | 2554 | 147 | 34 |
| /meringue-roll/ | 2435 | 2777 | 21 | 0 |
| /prigorody/gatchina/ | 2314 | 2327 | 83 | 14 |
| /gallery/ | 1903 | 1429 | 44 | 0 |
| /bento-torty/ | 1823 | 1817 | 0 | 0 |
| /svadebnye-torty/ | 2121 | 2000 | 26 | 3 |
| /zakazat-tort-spb/ | 1819 | 1987 | 0 | 0 |
| /o-konditere/ | 1970 | 1978 | 0 | 0 |
| /privacy/ | 1051 | 1057 | 0 | 0 |

Все медианы TBT и все CLS в бюджете (max CLS 0.068818); отдельный live TBT главной 2073ms, live max LCP главной 2505ms и рулета 2810ms. **#100 OPEN**: live LCP 9/9, artifact LCP 7/9, field p75 не подтверждён.

Первый полный HTTPS/H2 artifact замер рулета: transfer 617984–618007 B (median/max); новый fail-closed бюджет **620 KiB / 634880 B** (запас 2.73% над наблюдаемым максимумом). Это ограничение регрессии передачи, не доказательство прохождения LCP. Восемь прежних бюджетов и общие пороги не изменены.

W26: контролируемый A/B объединения scroll-height reads 12 сеансов на #191: 7→5 при старте и 20→1 при искусственном burst resize, но median Layout home 586→574ms, Gatchina 610→634ms. Кандидат отклонён, runtime не изменён.

Ниже — исторические серии, а не текущий release verdict.

## Подтверждённый production — 8 ноября 2026

**Published SHA:** `d10c82caacf7a288d9e2174ccf00e69f5b60772a`, [Pages deploy + smoke success](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42447340590); PR #149 (UX карусели) merged, branch deleted. **Performance issue #100 OPEN:** [48 первичных live/artifact LHR для merge SHA](https://github.com/FedorMilovanov/Milovi_Cake/issues/100#issuecomment-6717501238). Медиана LCP live прошла 8/8 URL; Pages-артефакт 7/8 (Гатчина 2619ms). Выбросы: live главная LCP 3205ms/TBT 574ms, live Гатчина LCP 2850ms, artifact Гатчина LCP 4073ms. Ни медиана, ни Lighthouse CI success не доказывают полевые CWV p75.

### Диагностика ограничений CSS/JS (реальные 24 live Lighthouse LHR)

В `scripts/audit.py` лимиты CSS 100000 B / JS 80000 B / суммарно 180000 B имеют **уровень WARN** и считают gzip **одного объединённого буфера всех разрешённых файлов**. Это source-size proxy, а **не сумма отдельных HTTP-ресурсов и не размер загрузки страницы**. На точном merge SHA proxy JS **79735 B** (на 265 B ниже порога) и CSS **88663 B**; сумма отдельных gzip потоков JS **83266 B** и CSS **93583 B** (тоже не per-route). Ранее замеренные 80000/83409 B относились к иной локальной рабочей копии — их нельзя приписывать опубликованному SHA. Формальная погоня за последним байтом способна ухудшить поддерживаемость без ускорения LCP. Новые превышения не игнорировать, но рассматривать вместе с нагрузкой маршрута и runtime CPU; численные caps здесь не изменены.

| Страница | JS transfer | CSS transfer | Font transfer | Image transfer |
|---|---:|---:|---:|---:|
| Главная `/` | 69378 B | 89961 B | 139734 B | 38545 B |
| Гатчина `/prigorody/gatchina/` | 69374 B | 89981 B | 139598 B | **867065 B** |
| Свадебная `/svadebnye-torty/` | 7990 B | 43199 B | 86563 B | 105116 B |
| Галерея `/gallery/` | 24262 B | 21805 B | 29534 B | **1153763 B** |

Это медианы transferSize по типам ресурсов оригинальных LHR, **не field-данные, не raw on-disk bytes**. Скрипты на LCP-проблемных URL занимают порядка 143–157ms Script Evaluation, тогда как Style/Layout ~933–949ms и LCP render delay ~3052–3228ms в соответствующем *другом* artifact-прогоне PR #149 (точные данные и объяснение различия серий — [#100](https://github.com/FedorMilovanov/Milovi_Cake/issues/100#issuecomment-6717603724)). Грубое откладывание всего каталога ранее ухудшало первый ввод и отклонено; не повторять.

**Политика:** запретить тихий drift наборов URL, нарушения a11y/CLS/SEO, сломанные ссылки, потерю release SHA и увеличение защищённого CSS-долга. Для производительности отслеживать route-level transfer JS/CSS/fonts/images, долгие задачи, реальные first interactions и LCP/INP/CLS p75; пороги LCP 2500ms / TBT 300ms не ослаблять без доказательства. Source gzip оставлять диагностическим ориентиром, а не «физическим пределом» качества кода.

## Историческая доказательная точка — релиз 7 ноября 2026

**Issue #100 OPEN.** Подтверждённый опубликованный SHA `243cd00e520521b67e5928b8bca4a37eb46a4f2a` (PR #148, [deploy 42340807637](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42340807637)). Две независимые полные серии 7 ноября: [live 42342062948](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42342062948), [оригинальный Pages artifact 42342062960](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42342062960), каждая 8 URL × 3 Lighthouse 12.6.1 / Chrome 156, mobile simulate CPU×4. Pages аудит подтвердил exact-release identity, без повторного счёта копий LHR.

| URL | Live median LCP, ms | Pages median LCP, ms | Live median TBT, ms | Pages median TBT, ms |
| --- | ---: | ---: | ---: | ---: |
| `/` | **2966** | **3033** | 58 | 71 |
| `/prigorody/gatchina/` | 2341 | **4061** | 18 | 16 |
| `/gallery/` | 1861 | 1546 | 94 | 1 |
| `/bento-torty/` | 1669 | 1803 | 13 | 12 |
| `/svadebnye-torty/` | 1921 | 2106 | 70 | 0 |
| `/zakazat-tort-spb/` | 2316 | 2104 | **1442** | 0 |
| `/o-konditere/` | 2061 | 1953 | 0 | 0 |
| `/privacy/` | 1057 | 1052 | 0 | 0 |

**LCP≤2500 и TBT≤300 не выполнены на всех восьми маршрутах в двух средах; успешный workflow — не закрытие бюджета, поскольку LCP/TBT имеют уровень `warn`.** Индивидуальные TBT хвосты live заказа: 1502/0/1442 ms; свадебной: 0/70/1793 ms. Field CWV p75 не подтверждён. Не подменять реальные CPU/network-throttled измерения значениями Lantern simulate.

**Сильная зависимость результата от среды:** [compare 0456427e…243cd00e](https://github.com/FedorMilovanov/Milovi_Cake/compare/0456427e10266bde9544f0680a475af477b0c878...243cd00e520521b67e5928b8bca4a37eb46a4f2a) показывает неизменность основного HTML/JS/CSS Гатчины, но Pages simulated LCP меняется с 2937 до 4061 ms (+1124), а observed raw LCP с 237 до 225 ms; 37 запросов, 1 214 653 B transfer совпадают. Это не является доказательством ни реального regress, ни превосходства 225ms над 4061ms по пользовательскому CWV: условия измерений различны.

**8 ноября проведён новый причинный A/B на авторизованном Windows-компьютере:** отдельная копия точного SHA, Chromium 156.0.8078.4, CPU×4 и CDP network RTT150ms/1638.4kbps, 412×915 DPR1.75, SW off, 8 холодных запусков поочерёдно A B B A A B B A. Изменение B: двухкадровый `requestAnimationFrame` для `hydrateCatalog()` на пригородах. Медиана фактического LCP **1648→1628ms (-20ms)**; медиана Layout **910→927ms**; один B-выброс LCP 2564ms, JS errors=0, все 6 каталожных фото в каждом прогоне загружались **после FCP**. **B отклонён, в production НЕ вошёл**. Подробности и все восемь первичных чисел: [issue #100, комментарий 6715861106](https://github.com/FedorMilovanov/Milovi_Cake/issues/100#issuecomment-6715861106).

Не возвращать отклонённые `e1241ea` и двухкадровый B, не ослаблять performance assertions и не выдавать исправление других UX-багов за выигрыш LCP. Новая попытка требует изолированного actual A/B с интеракциями **и** официального simulate; при отсутствии устойчивого выигрыша — reject.

---

## Историческое состояние от 6 ноября 2026

Обновлено 6 ноября 2026. Исторические исследования в соседних документах не являются текущим release verdict.

## Проверенный промежуточный выпуск PR #143

PR [#143](https://github.com/FedorMilovanov/Milovi_Cake/pull/143) выпущен как `29b850b282ab39bcc4a704e562a49a5a0cf7f8ab`: точный live SHA, privacy/true-404 и 46 production smoke checks подтверждены. Оба полных PR CI: 507 passed / 9 штатных skipped / 0 failed / 0 flaky; Firefox/WebKit зелёные. Защита main теперь требует все семь source/QA/browser checks, привязанных к GitHub Actions, с сохранением остальных ограничений.

Официальная [live-серия 42142701606](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42142701606): 24 независимых LHR, медиана LCP главной **2844 ms** (выше 2500), Гатчины **2202 ms**. Минимум a11y/BP/SEO=1; max CLS=0.0688179135. Свадебный TBT имеет хвост 1862 ms при медиане 222 ms; его нельзя скрывать. Issue #100 остаётся OPEN.

Первый post-deploy artifact audit [42142701522](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42142701522) остановился до измерений: upload-pages-artifact v5 по умолчанию исключил `.nojekyll`. Скачан исходный неизменённый archive (341 файл, release witness совпадает); он не дополнялся маркером ради зелёного статуса. Следующая правка явно сохраняет hidden files при загрузке **санитизированного** `_site`; единственный скрытый файл этого payload — намеренно созданный `.nojekyll`. Проверка обязательного маркера сохраняется.

## Отложенный каталог пригородов: кандидат отклонён

На baseline `22ac79c` выполнены 3 парных холодных Chrome 156 загрузки Гатчины (CPU×4, CDP latency 150 ms, 1638.4 Kbps, 412×915/DPR1.75, SW off). Исходный сайт во всех трёх запросил 6 фото `cake_biscuit_0…5.webp`: 578124 B transfer, несмотря на отсутствие входа в каталог. Вариант с уже существующим lifecycle главной уменьшил 27 запросов до 21 и исключил эти шесть загрузок в начальном окне. Медианы реального LCP 1756 → 1752 ms; это **не доказанное ускорение LCP**. Парные различия +72/−48/−12 ms, CLS=0, ошибок JS=0. Один Lighthouse screen дал 5642 → 3315 ms для Гатчины; это моделируемый эффект, всё ещё выше бюджета, не field CWV.

Кандидат был реализован в `e1241eacbded4313f1f42a0505ccbd100a39c0ee`: существующие intent/scroll/viewport/hash и bounded 8-second fallback главной распространялись на 14 пригородов. Его функциональный QA прошёл: 513 passed / 9 штатных skipped / 0 failed / 0 flaky, включая 6 новых desktop/mobile проверок и прямой hash. [Source Lighthouse 42145940313](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42145940313) проверил точный SHA и 24 независимых LHR: home 2993 / Gatchina 2454 ms median LCP. Это не опубликованный production payload.

**Дополнительный interaction A/B остановил выпуск.** Три парных холодных входа в каталог при CPU×4/CDP latency 150 ms дали max EventTiming duration первого нажатия: контроль **176/176/160 ms**, кандидат **288/272/192 ms**. Медианы 176 → 272 ms; все парные различия положительны (+112/+96/+32 ms). Интервал от начала действия до готового видимого фото: медианы 2389 → 2652 ms; он включает накладные расходы Playwright и не является field INP/p75. Ошибок JS нет, но перенос работы ухудшает контролируемый первый ввод при практически неизменном actual LCP.

**Оптимизация отклонена:** ранняя передача сокращается, первый вход становится медленнее. Runtime, asset revisions, шаблон/сгенерированные пригороды и исходные браузерные проверки возвращены byte-identical к выпущенному PR #143. Новые cold-load проверки удалены вместе с отклонённой функциональностью; прежние 507 браузерных проверок сохранены. В production отложенный каталог по-прежнему применяется только на главной.

## Исправление упаковки и точности CLS

Также CLS в дополнительном extractor сохраняет 6 знаков: округление до одной десятой превращало реальный 0.0688179135 в 0.1. Для всех бюджетов по-прежнему используется исходный LHR.

Финальная дополнительная правка ограничена сохранением `.nojekyll` при упаковке, точностью CLS и этим журналом исследований. Проверка обязательного маркера и все существующие бюджеты сохраняются.

Повторный полный QA окончательного состава: **507 passed / 9 штатных skipped / 0 failed / 0 flaky**, 70 Python-контрактов, статический аудит 48 passed / 0 warnings / 0 errors. Gzip JS 79978 B при бюджете 80000 B; runtime byte-identical к `29b850b`. Публикация дополнительной правки и её post-deploy результаты проверяются отдельно после merge.

## Дополнительные лабораторные кандидаты отклонены

Вне репозитория сохранены 19 валидных LHR и 16 actual-throttled холодных загрузок, все на baseline `22ac79c`. Из original trace/devtools log повторно рассчитаны optimistic/pessimistic Lantern-графы: итоговые FCP/LCP совпали с исходным LHR в пределах 0.1 ms. В них обнаружены курсивные шрифты нижних разделов и каталог в pessimistic LCP. Это описание модели; не приписывать всю её цепочку фактическому pre-FCP потоку.

Шесть дополнительных холодных interaction probes сопоставили baseline `22ac79c` с точной сборкой `e1241ea`; их отрицательный результат приведён выше.

В шести actual CPU×4/CDP-network traces суммарный Layout **до FCP** составил 435–689 ms; самая длинная первоначальная полная раскладка документа — 424–593 ms. Окно привязано к navigation/FCP той же загрузки; это не сумма Style & Layout за весь аудит.

- Перенос курсива на появление/intent: один screen LCP home 3299 ms, Gatchina 4995 ms — бюджет не выполнен.
- Объединение нормальных Latin/Cyrillic шрифтов тех же upstream versions: проверены покрытие, advances/bounds при весах 300/400/500/600/700; первый вариант увеличил payload и замедлил actual screen (+144/+372 ms), не выпущен. Дополнительная сборка ограничена существующими OpenType features; она также не является автоматически взаимозаменяемым утверждённым шрифтом.
- Совместный вариант fonts/catalog: LCP home 3063 / Gatchina 2989 ms, оба выше 2500; не выпущен.
- Полный critical-first-viewport CSS из шести исходных CSS, 16 viewport/theme профилей, без удаления контента: home LCP 2894 ms, TBT **894 ms** — отклонён. Последующий baseline run завершился protocol timeout до измерения и не считается валидным результатом.

Бюджеты, protected UI и шрифты production не изменены этими экспериментами. В репозиторий не переносились их CSS, изменённые шрифты или загрузчики.

## Историческая точка отсчёта до PR #143

Исходный `main` / production при начале аудита: `22ac79c9e638917be03826c85eb3282f3cf4f49b`.
Issue [#100](https://github.com/FedorMilovanov/Milovi_Cake/issues/100) **OPEN**.

Последние официальные серии: [live 42087571648](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42087571648), [artifact 42087571647](https://github.com/FedorMilovanov/Milovi_Cake/actions/runs/42087571647), 24 независимых LHR каждая, Lighthouse 12.6.1 / Chrome 156 / simulate / mobile 412×915 / CPU×4.

| URL | Live median LCP | Artifact median LCP | Бюджет |
|---|---:|---:|---|
| `/` | 2406 ms | 3188 ms | 2500 ms, artifact превышает |
| `/prigorody/gatchina/` | 2788 ms | 2945 ms | 2500 ms, обе среды превышают |
| `/gallery/` | 2206 ms | 1522 ms | проходит по медиане |
| `/bento-torty/` | 1505 ms | 2030 ms | проходит |

Live TBT главной: 3064 / 78 / 266.5 ms; галереи: 457.5 / 280.5 / 289 ms. Медианы ниже 300 ms, хвосты остаются видимыми. В этих 48 LHR a11y/BP/SEO=1, max CLS=0.07058.

В старом artifact workflow отсутствовал RELEASE_SHA: он проверял source нужного SHA, но создавал witness `development`. Поэтому серия не является доказательством byte-identical production payload. Старый дополнительный extract считал копии LHR как новые прогоны (n=6 вместо 3); первичные архивы содержат 24 уникальных JSON каждый. Метрики выше пересчитаны по первичным файлам, без этих дублей.

## Исправления измерений, выпущенные в PR #143

- Post-deploy artifact workflow скачивает опубликованный `github-pages` payload нужного deploy run. Ручной запуск отдельно проверяет пересборку выбранного source SHA.
- В обоих режимах exact RELEASE_SHA обязателен; CI отвергает `development`.
- Проверяется совпадение HTTP-байтов главной с `_site` и release.json с audit SHA.
- LHR extractor читает configSettings, объединяет одинаковые копии одного `(URL, fetchTime)` и отвергает конфликтующие/неидентифицируемые записи.
- Ошибку извлечения нельзя превратить в успешный пустой отчёт.
- Python-контракты обнаруживаются без shell globbing; пустой набор является ошибкой.
- Обычный локальный Playwright ограничен двумя workers, как основная CI-серия; assertions не ослаблены.
- Тестовый HTTP/1.1-сервер с gzip принимает всплески запросов ресурсов/SW; чужой уже запущенный сервер не переиспользуется. Ответы и границы каталога проверяются отдельно.
- Диагностический пересчёт TBT из округлённых audit items явно обозначен как оценка; бюджет использует reported TBT самого Lighthouse.

Это изменения инструментария, не заявление об исправлении LCP. Подтверждение публикации PR #143 приведено в начале документа.

Локальная валидация PR #143: полный `npm run qa` — 507 passed / 9 штатных skipped / 0 failed / 0 flaky; 69 Python-контрактов; статический аудит — 48 passed / 0 warnings / 0 errors; gzip JS 79978 B при бюджете 80000 B. Pages build/audit — 33 HTML. Его проверки совместимости Firefox/WebKit также завершились успешно.

В ходе QA также воспроизведён и исправлен SyntaxError в обоих обработчиках отсутствующих фото каталога (обычная карточка и макси-бенто). До исправления все три новые fault-проверки падали; после него шесть desktop/mobile проверок проходят без повторов. Фотографии, варианты товара и операции корзины сохранены.

## Что уже выпущено и не потеряно

PR #137 выпустил consent-aware video и batch24 галереи; причинные A/B и визуальные receipts сохранены. Ветка `arena/perf-causal-20261103` содержит исторический диагностический workflow, не скрытое исправление LCP.
PR #140 уменьшил восемь review previews пригородов на 338686 B / 79.1%; full-resolution lightbox сохранён. Сокращение передачи не доказывает ускорение первого кадра.

## Критерий закрытия

Нужен воспроизводимый совместимый A/B на фиксированном SHA: реальный CPU/network-throttled trace и отдельно официальный simulate. Требуется сохранность контента/SEO/hero/cart/якорей, полный QA и визуальный контроль, затем exact-release production smoke и обе официальные серии с LCP≤2500 ms / TBT≤300 ms по текущей медиане всех восьми URL. Пороги, состав URL и сведения о тяжёлых хвостах не скрываются.

Raw native timings, simulated LCP и field p75 — разные величины. Field LCP/INP/CLS сейчас не подтверждены: GSC Wizard блокирует чтение подпиской. Отсутствие данных не означает нулевой трафик или прохождение CWV.

Не повторять без новых доказательств широкие удаления CSS/JS/контента, text-wrap, Ken Burns, font-preload и content-visibility эксперименты из [#100](https://github.com/FedorMilovanov/Milovi_Cake/issues/100). Допустим новый точечный кандидат с измеренным эффектом; неподходящие верхние оценки не выпускаются.
