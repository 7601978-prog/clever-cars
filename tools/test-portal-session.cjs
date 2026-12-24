// The game inside the FUNTECH frame: shared progress, game events, the unfinished level and the portal's house button.
// A small stand-in plays the portal: nothing is sent to FUNTECH.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.FUNTECH_PLAYWRIGHT || 'playwright');
const root = path.resolve(process.argv[2] || 'dist');
const portal = 'https://funtech.kz', game = 'https://clever-cars.funtech.kz';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json' };
const frame = `<!doctype html><meta name="viewport" content="width=device-width"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style><iframe src="${game}/?lang=ru"></iframe>
<script>window.got=[];window.cloud=JSON.parse(sessionStorage.getItem('cloud')||'null');
addEventListener('message',e=>{const m=e.data;if(!m||m.v!==1)return;got.push([m.type,m.payload]);
const answer=payload=>e.source.postMessage({v:1,re:m.id,ok:true,payload},e.origin);
if(m.type==='hello')e.source.postMessage({v:1,type:'init',payload:{lang:'ru',muted:false,mode:'solo',room:null,sdk:1,progress:{enabled:true,where:'cloud'}}},e.origin);
if(m.type==='progress.load')answer(window.cloud);
if(m.type==='progress.save'){window.cloud=m.payload;sessionStorage.setItem('cloud',JSON.stringify(m.payload));answer({saved:'cloud'})}});</script>`;
const sdk = `(()=>{let ctx=null,seq=0;const wait={},on={},init=[];const post=(type,payload,reply)=>{const id=++seq;parent.postMessage({v:1,id,type,payload:payload===undefined?null:payload},'*');return reply?new Promise(r=>wait[id]=r):undefined};
addEventListener('message',e=>{const m=e.data;if(!m||m.v!==1||e.source!==parent)return;if(m.type==='init'){ctx=m.payload;init.splice(0).forEach(r=>r(ctx))}else if(m.re){wait[m.re](m.payload)}else (on[m.type]||[]).forEach(f=>f(m.payload))});
window.FuntechSDK={init:o=>{const p=new Promise(r=>init.push(r));post('hello',o);return p},on(n,f){(on[n]=on[n]||[]).push(f);return this},ready:()=>post('ready'),event:(name,eventId)=>post('event',{name,eventId}),loadProgress:()=>post('progress.load',null,true),saveProgress:d=>post('progress.save',d,true)}})()`;
// What the portal adds to the page of the game: a button that leaves for the portal at once.
const house = `<script>(()=>{const b=document.createElement('button');b.id='ft-native-home';b.className='ibtn';b.style.cssText='width:44px;height:44px';b.textContent='⌂';b.addEventListener('click',()=>parent.postMessage({v:1,type:'portal.home'},'*'));
const place=()=>{const t=document.querySelector('#app>header,#app>.top');if(t&&b.parentNode!==t)t.appendChild(b)};place();new MutationObserver(place).observe(document.body,{childList:true,subtree:true})})()</script></body>`;

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--disable-features=IsolateOrigins,site-per-process'], ...(process.env.FUNTECH_CHROME ? { executablePath: process.env.FUNTECH_CHROME } : {}) });
  const errors = [];
  async function device(records = {}, cloud = null) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'ru-RU', serviceWorkers: 'block' });
    const page = await context.newPage(); page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    const requests = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url()); requests.push(url.pathname);
      if (url.origin === portal) return route.fulfill({ contentType: 'text/html', body: frame });
      if (url.origin !== game) return route.abort();
      if (url.pathname === '/__funtech/sdk-v1.js') return route.fulfill({ contentType: 'text/javascript', body: sdk });
      const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(file, 'utf8').replace(/<\/body>/, house) });
      return route.fulfill({ path: file, contentType: mime[path.extname(file)] || 'application/octet-stream' });
    });
    await page.addInitScript(([records, cloud, host]) => {
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      if (location.host === host) { localStorage.setItem('mm-sound', '0'); for (const k in records) localStorage.setItem(k, records[k]); }
      else if (cloud) sessionStorage.setItem('cloud', JSON.stringify(cloud));
    }, [records, cloud, new URL(game).host]);
    await page.goto(portal);
    const g = page.frameLocator('iframe');
    await g.locator('.tile[data-g="0"]').waitFor();
    const names = () => page.evaluate(() => got.filter(m => m[0] === 'event').map(m => m[1].name));
    const types = () => page.evaluate(() => got.map(m => m[0]));
    const until = async (test, what) => { for (let i = 0; i < 60; i++) { if (await test()) return; await page.waitForTimeout(50); } assert.fail('no ' + what); };
    return { page, context, g, names, types, until, requests };
  }
  const colors = { red: '#e8382f', blue: '#2f6fe8', yellow: '#f6c12b', green: '#2fb55a', orange: '#f5822a', purple: '#8a4fd8' };
  async function solve(d) {
    const src = await d.g.locator('#hero img').getAttribute('src');
    await d.g.locator('.opt').filter({ has: d.page.frameLocator('iframe').locator(`svg polygon[fill="${colors[src.match(/_([a-z]+)\.webp/)[1]]}"]`) }).first().tap();
    await d.g.locator('.opt.ok').waitFor(); await d.g.locator('.opt.ok').waitFor({ state: 'detached' });
  }
  try {
    // Device A: five tasks make a level. The portal hears about the session, the first move and the level, and gets the save.
    const a = await device();
    await a.until(async () => (await a.types()).includes('ready'), 'ready');
    assert.ok(!a.requests.some(x => /polyfills/.test(x)), 'a phone downloads no TV polyfills');
    await a.g.locator('.tile[data-g="0"]').tap();
    await a.g.locator('#hero img').waitFor();
    assert.deepEqual(await a.names(), ['session_start'], 'opening a game is not a move');
    await solve(a);
    assert.deepEqual(await a.names(), ['session_start', 'first_move']);

    // A touch on the house does not leave; the level is still there after a reload.
    await a.g.locator('#ft-native-home').tap();
    assert.equal(await a.g.locator('.holdtip').textContent(), 'Подержи домик, чтобы выйти');
    assert.ok(!(await a.types()).includes('portal.home'), 'a tap in the middle of a task must not leave the game');
    await a.page.reload();
    await a.g.locator('#hero img').waitFor();
    assert.equal(await a.g.locator('.track .ms.got').count(), 1, 'the level goes on from the second task');
    // The game's own house keeps the level too.
    await a.g.locator('#home').tap();
    await a.g.locator('.tile[data-g="0"]').tap();
    await a.g.locator('#hero img').waitFor();
    assert.equal(await a.g.locator('.track .ms.got').count(), 1);
    for (let i = 0; i < 4; i++) await solve(a);
    await a.g.locator('.win').waitFor();
    await a.until(async () => (await a.names()).includes('level_complete'), 'level_complete');
    await a.until(() => a.page.evaluate(() => cloud && cloud.lv && cloud.lv.color === 2), 'saved level');
    const saved = await a.page.evaluate(() => cloud);
    assert.equal(saved.garage.length, 1);

    // Holding the house leaves.
    await a.g.locator('#nextlv').dispatchEvent('click'); await a.g.locator('#hero img').waitFor();
    const box = await a.g.locator('#ft-native-home').boundingBox(), cdp = await a.context.newCDPSession(a.page);
    const at = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
    await a.page.waitForTimeout(1000);
    assert.ok(!(await a.types()).includes('portal.home'));
    await a.until(async () => (await a.types()).includes('portal.home'), 'exit after holding the house');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await a.context.close();

    // Device B has its own progress. Both are kept, on the device and in the cloud.
    // The prize of device A is random: device B must own a different car.
    const own = { lv: { shadow: 3 }, garage: [saved.garage[0] === 'bus_blue' ? 'car_red' : 'bus_blue'], gold: 0, st: { shadow: { 1: 3, 2: 1 } }, ach: ['first'] };
    const b = await device({ mm2: JSON.stringify(own) }, saved);
    await b.g.locator('.tile[data-g="0"] .lvl', { hasText: '2' }).waitFor();
    assert.equal(await b.g.locator('.tile[data-g="1"] .lvl').textContent(), '3');
    await b.until(() => b.page.evaluate(() => cloud.lv.shadow === 3 && cloud.lv.color === 2 && cloud.garage.length === 2), 'merged save')
      .catch(async e => { e.message += ': ' + JSON.stringify({ own, saved, cloud: await b.page.evaluate(() => cloud) }); throw e; });
    // On the home screen the house leaves at once.
    await b.g.locator('#ft-native-home').tap();
    await b.until(async () => (await b.types()).includes('portal.home'), 'exit');
    await b.context.close();
    assert.deepEqual(errors, []);
    console.log('PASS: progress moves between two devices, events, the unfinished level and the guarded house button.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
