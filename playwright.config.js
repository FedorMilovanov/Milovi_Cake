// Playwright smoke/visual QA for Milovi Cake static site.
// Dev-only tooling: no runtime dependency is added to the website.
const { defineConfig, devices } = require('@playwright/test');

const compatibility = process.env.MILOVI_BROWSER_COMPAT === '1';
const artifact = process.env.MILOVI_PAGES_ARTIFACT === '1';
if (artifact && compatibility) throw new Error('Artifact and compatibility lanes are mutually exclusive');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // Match the ordinary CI lane instead of scaling with every local CPU core.
  workers: 2,
  retries: 1,
  forbidOnly: artifact || !!process.env.CI,
  failOnFlakyTests: artifact || !!process.env.CI,
  ...(artifact ? { outputDir: 'test-results/pages-artifact' } : {}),
  /* На GitHub Actions добавляем reporter github: каждый упавший тест
     превращается в аннотацию к PR. Без него шаги qa и deep-polish пишут в
     проверку только «Process completed with exit code 1», и по логам нельзя
     понять, какой тест и на каком движке упал. */
  reporter: artifact
    ? [['list'], ['json', { outputFile: 'test-results/pages-artifact/report.json' }],
       ...(process.env.GITHUB_ACTIONS === 'true' ? [['github']] : [])]
    : process.env.GITHUB_ACTIONS === 'true'
    ? [['list'], ['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    storageState: 'tests/analytics-denied.storage-state.json',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: artifact
      ? 'python3 scripts/serve_pages_artifact.py --port 4173 --root _site'
      : 'python3 scripts/serve_pages_artifact.py --port 4173 --root .',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 20_000,
  },
  // The ordinary full QA remains Chromium-only. CI opts into a separate
  // cross-engine lane for the user-facing failure and accessibility contracts.
  grep: compatibility
    ? /cart restoration rejects|cart restores unusual|cart restores legacy conflicts|cart stays usable|cart merges matching|cart preserves different|cart refuses incompatible|cart keeps repeated|cart keeps bulk quantities|cart keeps the total honest|cart rejects a quantity|selected calculator decor retains contrast|review modal keeps Google entries|overlay focus contract|hide the bar and give it back|review lists have named keyboard scroll regions|mobile calculator panel stays reachable|mobile calculator fast Tab keeps actions available|wider calculator result keeps its labelled|mobile calculator ignores a stale scroll|mobile calculator after fast scroll|mobile calculator resize clears|gallery lightbox with missing or late CDN assets|video strip fault handling|suburb links and page-specific resilience|catalog image fallback|desktop poster decode stall releases navigation|desktop late MP4 releases poster cover and resumes video|desktop MP4 media failure is not an autoplay denial|mobile viewer traps focus and cancels stale swipe|gallery malformed fragment keeps card navigation functional|gallery native video keyboard arrows do not navigate slides|gallery wish-copy handoff|homepage mobile LCP poster selects AVIF and preserves WebP and JPEG fallbacks|hero keyboard focus ring survives hover|catalog slider dots retain 24px|catalog remains actionable with JavaScript disabled|mobile viewer shows truthful playback retry|mobile viewer keyboard gallery link|mobile viewer pending play has accessible recovery|cart quantity keyboard focus survives rerender|wedding WebKit decodes real moving frames|wedding cross-channel draft preserves|wedding unified enquiry preserves|wedding clipboard success invalidates|meringue first paint is not gated|meringue decorative backgrounds remain lazy|meringue: decorative cutouts preserve alpha|meringue scroll progress skips document height at zero|privacy stylesheet failure|document paints before deferred consent loader|nonproduction bento with persisted consent never loads providers or starts LCP|first-visit bento LCP is buffered but sent exactly once only after opt-in|contact form recovers blocked and oversized WhatsApp drafts privately|corporate enquiry keeps formats|corporate enquiry hands off|corporate guest sizing stays individual outside the calculator and all messengers are in the mobile menu|corporate mobile menu locks the page, exposes all channels and restores focus|contact and wedding fine print stays readable|header restored scroll baseline is not counted as mobile movement|header restored scroll keeps desktop header visible|mobile app bar and sheet preserve closed\/open visibility contract|homepage header restores visibility after browser Back and reload/
    : undefined,
  projects: compatibility ? [
    { name: 'firefox-desktop', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 1100 } } },
    // Firefox cannot use Playwright's isMobile flag; test the narrow viewport instead.
    { name: 'firefox-mobile', use: { ...devices['Desktop Firefox'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit-desktop', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 1100 } } },
    { name: 'webkit-mobile', use: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } } },
  ] : [
    {
      name: 'chromium-desktop',
      grepInvert: /@layout-matrix/,
      grep: artifact ? /(?:^|\s)@pages-artifact(?:-desktop)?(?:\s|$)/ : undefined,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1100 } },
    },
    {
      name: 'chromium-mobile',
      grepInvert: /@layout-matrix/,
      grep: artifact ? /(?:^|\s)@pages-artifact(?:-mobile)?(?:\s|$)/ : undefined,
      use: { ...devices['Pixel 7'] },
    },
    ...(!artifact ? [{
      name: 'layout-matrix',
      grep: /@layout-matrix/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1100 } },
    }] : []),
  ],
});
