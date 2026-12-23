// Local Chromium coverage for damaged saves and one real answer after recovery.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.FUNTECH_PLAYWRIGHT || 'playwright');
const root = path.resolve(process.argv[2] || '.');
const origin = 'http://localhost:18769';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json' };

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.FUNTECH_CHROME ? { executablePath: process.env.FUNTECH_CHROME } : {}) });
  async function open(records) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'ru-RU', serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
      if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return route.fulfill({ path: file, contentType: mime[path.extname(file)] || 'application/octet-stream' });
      }
      return route.fulfill({ status: 404, body: '' });
    });
    await page.addInitScript(records => {
      localStorage.setItem('mm-sound', '0');
      if (sessionStorage.getItem('progress-recovery-seeded')) return;
      for (const [key, value] of Object.entries(records)) localStorage.setItem(key, value);
      sessionStorage.setItem('progress-recovery-seeded', '1');
    }, records);
    await page.goto(origin);
    assert.deepEqual(errors, [], 'Damaged local storage must not crash the child-friendly start screen');
    await page.locator('.tile[data-g="0"]').waitFor();
    return { page, context, errors };
  }
  const progress = page => page.evaluate(() => JSON.parse(localStorage.getItem('mm2')));
  try {
    const corrupted = { lv: {color: 2, shadow: -4, size: 'bad', odd: {}, next: 1.5, count: null, ghost: 7},
      garage: ['car_red', 'car_red', 'bus_blue', 'fake_car', { type: 'truck' }], gold: -17,
      st: { color: { '1': 2, '0': 1, '2': 4, '3': -1, x: 3 }, shadow: null, size: ['3'], odd: {1: '3'}, ghost: {1: 2} },
      ach: ['first', 'perfect', 'first', 'phantom', null], unwanted: 'ignored' };
    const damaged = await open({ 'mm2': JSON.stringify(corrupted), 'mm-lang': 'ru' });
    const normalized = await progress(damaged.page);
    assert.equal(normalized.lv.color, 2);
    for (const game of ['shadow', 'size', 'odd', 'next', 'count']) assert.ok((normalized.lv[game] ?? 1) === 1, `Invalid level for ${game} must default safely`);
    assert.equal(Object.hasOwn(normalized.lv, 'ghost'), false);
    assert.deepEqual(normalized.garage, ['car_red', 'bus_blue']);
    assert.deepEqual(normalized.ach, ['first', 'perfect']);
    assert.deepEqual(normalized.st.color, {'1': 2});
    assert.equal(Object.hasOwn(normalized.st, 'ghost'), false);
    for (const [game, stars] of Object.entries(normalized.st)) {
      for (const [level, count] of Object.entries(stars)) {
        assert(/^[1-9]\d*$/.test(level), `Star level must be a positive integer for ${game}`);
        assert(Number.isInteger(count) && count >= 1 && count <= 3, `Invalid star count for ${game}`);
      }
    }
    assert.equal(normalized.gold, 0);
    assert.equal(Object.hasOwn(normalized, 'unwanted'), false);
    await damaged.page.locator('#garage').click();
    assert.equal(await damaged.page.locator('.gargrid .slot[data-car]').count(), 2);
    assert.equal(await damaged.page.locator('.gargrid .slot[data-car="bus_blue"]').count(), 1);
    await damaged.page.locator('#home').click();
    await damaged.page.locator('#awards').click();
    assert.equal(await damaged.page.locator('[data-ach="first"]').count(), 1);
    await damaged.page.locator('#home').click();
    await damaged.page.locator('.tile[data-g="0"]').click();
    assert.equal(await damaged.page.locator('.stop.now').getAttribute('data-lv'), '2');
    await damaged.page.locator('.go').press('Enter');
    await damaged.page.locator('#hero img').waitFor();
    const colors = { red: '#e8382f', blue: '#2f6fe8', yellow: '#f6c12b', green: '#2fb55a', orange: '#f5822a', purple: '#8a4fd8' };
    const car = await damaged.page.locator('#hero img').getAttribute('src');
    const color = car.match(/_([a-z]+)\.webp$/)[1];
    await damaged.page.locator('.opt').filter({ has: damaged.page.locator(`svg polygon[fill="${colors[color]}"]`) }).click();
    await damaged.page.locator('.opt.ok').waitFor();
    await damaged.page.locator('.opt.ok').waitFor({state:'detached', timeout: 5000});
    assert.equal(await damaged.page.locator('.track .ms.got').count(), 1);
    assert.deepEqual(await progress(damaged.page), normalized);
    await damaged.page.reload();
    // A reload keeps the solved tasks: the level goes on from the second one.
    await damaged.page.locator('#hero img').waitFor();
    assert.equal(await damaged.page.locator('.track .ms.got').count(), 1);
    await damaged.page.locator('#home').click();
    await damaged.page.reload();
    await damaged.page.locator('.tile[data-g="0"]').waitFor();
    assert.deepEqual(await progress(damaged.page), normalized);
    assert.deepEqual(damaged.errors, []);
    await damaged.context.close();

    const language = await open({ 'mm-lang': 'constructor' });
    assert.equal(await language.page.locator('html').getAttribute('lang'), 'ru');
    assert.equal(await language.page.locator('button[data-lang="ru"]').getAttribute('aria-pressed'), 'true');
    await language.page.locator('button[data-lang="kk"]').click();
    await language.page.reload();
    assert.equal(await language.page.locator('html').getAttribute('lang'), 'kk');
    assert.deepEqual(language.errors, []);
    await language.context.close();

    const legacy = await open({ 'mm-stars': JSON.stringify({color: 2, shadow: 3, size: -4, next: 'bad', odd: 0, count: {}, invalid: 3}) });
    const migrated = await progress(legacy.page);
    assert.equal(migrated.lv.color, 3);
    assert.equal(migrated.lv.shadow, 4);
    for (const game of ['size', 'next', 'odd', 'count']) assert.ok((migrated.lv[game] ?? 1) === 1, `Invalid old count for ${game} must be ignored`);
    assert.equal(Object.hasOwn(migrated.lv, 'invalid'), false);
    assert.equal(migrated.garage.length, 5);
    assert.equal(new Set(migrated.garage).size, 5);
    await legacy.page.locator('#garage').click();
    assert.equal(await legacy.page.locator('.gargrid .slot[data-car]').count(), 5);
    await legacy.page.reload();
    await legacy.page.locator('.tile[data-g="0"]').waitFor();
    assert.deepEqual(await progress(legacy.page), migrated, 'Legacy migration must be saved and not repeat');
    assert.deepEqual(legacy.errors, []);
    await legacy.context.close();
    console.log('PASS: damaged progress, safe language recovery, accessible map and garage, successful real answer, and one-time legacy migration.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
