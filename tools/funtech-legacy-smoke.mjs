import assert from "node:assert/strict";
import { chromium } from "playwright";
const [base, game] = process.argv.slice(2);
const party = ["spy-game", "tap-ta"].includes(game);
const expected = {
  "spy-game": /КОД ДЛЯ ПОДКЛЮЧЕНИЯ/i, "tap-ta": /Подключите этот экран|код/i,
  tulpar: /Против компьютера/i, mergen: /Кампания|Дзен/i, parkovka: /Уровень/i,
  "altyn-asyk": /Новая игра/i, "clever-cars": /Цвета/i, almastan: /Играть/i,
  oylan: /Выбери тренировку/i, bope: /Играть/i,
};
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 },
    userAgent: "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.41 Safari/537.41", locale: "ru-RU" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    for (const [object, key] of [[window, "Promise"], [window, "fetch"], [window, "URLSearchParams"], [Array.prototype, "includes"], [Object, "assign"], [Object, "entries"], [window, "CSS"], [Element.prototype, "closest"]]) {
      Object.defineProperty(object, key, { value: undefined, configurable: true, writable: true });
    }
  });
  const url = new URL(party ? "/tv.html" : "/", base);
  url.searchParams.set("lang","ru"); url.searchParams.set("device","tv");
  const response = await page.goto(url.href, { waitUntil: "load" });
  assert.equal(response.status(), 200);
  await page.getByText(expected[game], { exact: false }).first().waitFor({state: "visible", timeout: 20000});
  assert.ok(await page.locator("button,canvas,[role=button]").count() >= 2);
  assert.deepEqual(errors, []);
  console.log("Legacy TV verified", game);
} finally { await browser.close(); }
