// Verify the portal's initial language, with existing standalone preferences intact.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.FUNTECH_PLAYWRIGHT || 'playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || 'dist');
const mime = { '.html':'text/html', '.js':'application/javascript', '.json':'application/json', '.css':'text/css', '.webp':'image/webp', '.mp3':'audio/mpeg', '.woff2':'font/woff2', '.woff':'font/woff', '.webmanifest':'application/manifest+json' };
const server = http.createServer((req,res) => {
  const filename = path.join(root, new URL(req.url,'http://localhost').pathname);
  try {
    const file = fs.statSync(filename).isDirectory() ? path.join(filename,'index.html') : filename;
    res.setHeader('Content-Type',mime[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  } catch { res.statusCode=404; res.end(); }
});
const cases = [
  { query:'?lang=en&device=phone', saved:'ru', expected:'en' },
  { query:'?lang=kk&device=tv', saved:'en', expected:'kk' },
  { query:'?lang=ru&device=laptop', saved:'kk', expected:'ru' },
  { query:'?lang=kz-KZ', saved:'ru', expected:'kk' },
  { query:'?lang=EN-us', saved:'ru', expected:'en' },
  { query:'?lang=invalid', saved:'kk', expected:'kk' },
  { query:'?lang=%E0%A4%A', saved:'en', expected:'en' },
  { query:'?lang=', saved:'ru', expected:'ru' },
  { query:'?device=phone', saved:'kk', expected:'kk' },
  { query:'?lang=en&device=phone', saved:null, expected:'en' },
];
const titles={kk:'Ақылды көліктер',ru:'Машинки-умники',en:'Clever Cars'};
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin=process.env.CLEVER_CARS_URL || 'http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({headless:true,...(process.env.FUNTECH_CHROME?{executablePath:process.env.FUNTECH_CHROME}:{})});
    for (const {query,saved,expected} of cases) {
      const context=await browser.newContext({viewport:{width:query.includes('tv')?1280:390,height:query.includes('tv')?720:844},locale:'ru-RU',serviceWorkers:'block'});
      const page=await context.newPage(),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await context.addInitScript(({saved})=>{
        if(!sessionStorage.getItem('locale-test')){
          if(saved)localStorage.setItem('mm-lang',saved);
          localStorage.setItem('mm-sound','0');
          sessionStorage.setItem('locale-test','1');
        }
      },{saved});
      await page.goto(origin+'/'+query);
      await page.locator('.tile[data-g="0"]').waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),expected,query);
      assert.equal(await page.title(),titles[expected]);
      assert.equal(await page.locator('[data-lang="'+expected+'"]').getAttribute('aria-pressed'),'true');
      await page.setViewportSize({width:320,height:568});
      const contrast=await page.locator('.langs [aria-pressed="true"]').evaluate(button=>{
        const luminance=color=>color.match(/[0-9]+/g).slice(0,3).reduce((sum,channel,i)=>{
          const c=Number(channel)/255;
          return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
        },0);
        const style=getComputedStyle(button),fg=luminance(style.color),bg=luminance(style.backgroundColor);
        return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      });
      assert.ok(contrast>=4.5,'selected language '+expected+' has contrast '+contrast);
      await page.setViewportSize(query.includes('tv')?{width:1280,height:720}:{width:390,height:844});
      assert.equal(await page.evaluate(()=>localStorage.getItem('mm-lang')),saved);
      const progress=await page.evaluate(()=>localStorage.getItem('mm2'));
      await page.locator('.tile[data-g="0"]').click();
      if(await page.locator('.go').isVisible()) await page.locator('.go').click();
      await page.locator('#hero img').waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),expected);
      await page.locator('#home').click();
      assert.equal(await page.evaluate(()=>localStorage.getItem('mm2')),progress);
      await page.goto(origin+'/');
      assert.equal(await page.locator('html').getAttribute('lang'),saved||'ru');
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS',query,'preference',saved,'→',expected);
    }
  } finally { if(browser)await browser.close(); server.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
