// Every generated task has exactly one right answer, and a level does not repeat itself.
// The checks do not reuse the game's own rules: rows are compared with every possible repeating unit.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.FUNTECH_PLAYWRIGHT || 'playwright');
const root = path.resolve(process.argv[2] || '.');
const origin = 'http://localhost:18769';
const ROUNDS = 10000;

const UNITS = [];
for (let p = 2; p <= 4; p++) for (let n = 0; n < 4 ** p; n++) UNITS.push([...Array(p)].map((_, i) => 'ABCD'[Math.floor(n / 4 ** i) % 4]));
const rowAnswers = (row, gap) => new Set(UNITS.filter(u => row.every((x, i) => i === gap || u[i % u.length] === x)).map(u => u[gap % u.length]));
const oddCars = cars => new Set(['color', 'type', 'size', 'dir'].flatMap(k => {
  const single = cars.map((c, i) => i).filter(i => cars.filter(x => x[k] === cars[i][k]).length === 1);
  return single;
}));

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.FUNTECH_CHROME ? { executablePath: process.env.FUNTECH_CHROME } : {}) });
  try {
    const page = await (await browser.newContext({ serviceWorkers: 'block', locale: 'ru-RU' })).newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url()), file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
      if (url.origin !== origin) return route.abort();
      return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
    });
    await page.goto(origin);
    const levels = await page.evaluate(rounds => {
      const out = [];
      for (const id of ['next', 'odd', 'color', 'shadow', 'size', 'count', 'memory']) {
        const each = id === 'memory' ? 2 : 5;
        for (let done = 0, L = 1; done < (id === 'next' || id === 'odd' ? rounds : rounds / 10); done += each, L = L % 24 + 1) {
          sigs = [];
          out.push({ id, L, rounds: [...Array(each)].map((_, r) => {
            const c = newRound(id, L, r);
            return { sig: c.sig, row: c.row, gap: c.gap, cars: c.cars, odd: c.odd, answer: c.answer, order: c.order, keys: c.opts.map(o => o.key) };
          }) });
        }
      }
      return out;
    }, ROUNDS);
    const count = { next: 0, odd: 0 };
    for (const { id, L, rounds } of levels) {
      const seen = {};
      for (const [r, c] of rounds.entries()) {
        const where = id + ' level ' + L + ' task ' + (r + 1) + ' ' + JSON.stringify(c);
        if (id === 'next') {
          const fit = rowAnswers(c.row, c.gap);
          assert.deepEqual([...fit], [c.answer], 'one car fits the row: ' + where);
          count.next++;
        }
        if (id === 'odd') { assert.deepEqual([...oddCars(c.cars)], [c.odd], 'one odd car: ' + where); count.odd++; }
        if (c.order) assert.deepEqual([...c.order].sort(), [...c.keys].sort(), where);
        else if (id !== 'memory') assert.equal(c.keys.filter(k => k === c.answer).length, 1, 'one right button: ' + where);
        else for (const k of c.keys) assert.equal(c.keys.filter(x => x === k).length, 2, where);
        if (c.sig) { seen[c.sig] = (seen[c.sig] || 0) + 1; assert.ok(seen[c.sig] <= 2, 'the same task more than twice in a level: ' + where); }
      }
    }
    assert.ok(count.next >= ROUNDS && count.odd >= ROUNDS);
    assert.deepEqual(errors, []);
    console.log('PASS: ' + count.next + ' rows and ' + count.odd + ' odd-one-out tasks, each with one right answer; no task more than twice in a level.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
