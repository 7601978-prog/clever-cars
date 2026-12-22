// Exercise the actual built browser game, without production requests or data.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.FUNTECH_PLAYWRIGHT || 'playwright');
const mime = {'.html':'text/html','.js':'application/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.m4a':'audio/mp4','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json','.css':'text/css'};
async function run(root, verify) {
  const server=http.createServer((request,response)=>{
    const name=path.join(root, new URL(request.url,'http://localhost').pathname);
    try {
      const file=fs.statSync(name).isDirectory()?path.join(name,'index.html'):name;
      response.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
      response.end(fs.readFileSync(file));
    } catch { response.statusCode=404; response.end(); }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true, ...(process.env.FUNTECH_CHROME?{executablePath:process.env.FUNTECH_CHROME}:{})});
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'ru-RU',serviceWorkers:'block'});
    const page=await context.newPage(), errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    await verify(page);
    assert.deepEqual(errors,[]);
    await context.close();
  } finally {
    if(browser)await browser.close();
    server.close();
  }
}
run(path.resolve(process.argv[2]||'dist'),async page=>{
  const colors={red:'#e8382f',blue:'#2f6fe8',yellow:'#f6c12b',green:'#2fb55a',orange:'#f5822a',purple:'#8a4fd8'};
  await page.locator('.tile[data-g="0"]').click();
  if(await page.locator('.go').isVisible())await page.locator('.go').click();
  await page.locator('#hero img').waitFor();
  const answer=async()=>{
    const src=await page.locator('#hero img').getAttribute('src');
    const color=src.match(/_([a-z]+)\.webp$/)[1];
    return page.locator('.opt').filter({has:page.locator('svg polygon[fill="'+colors[color]+'"]')});
  };
  const right=await answer();
  const rightIndex=await right.getAttribute('data-k');
  const wrong=page.locator('.opt:not([data-k="'+rightIndex+'"])').first();
  await wrong.click();
  assert.equal(await wrong.isDisabled(),true);
  await right.click();
  // The next-round delay must not run while the page is hidden.
  await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('blur'));});
  await page.waitForTimeout(2200);
  assert.equal(await page.locator('.opt.ok').count(),1);
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await page.waitForTimeout(2200);
  assert.equal(await page.locator('.opt.ok').count(),1,'pageshow must not resume a still-unfocused game');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.locator('.opt.ok').waitFor({state:'detached',timeout:5000});
  for(let i=0;i<4;i++){
    await (await answer()).click();
    if(i<3)await page.locator('.opt.ok').waitFor({state:'detached',timeout:5000});
  }
  await page.locator('#nextlv,#gift').first().waitFor({timeout:6000});
  const progress=await page.evaluate(()=>JSON.parse(localStorage.getItem('mm2')));
  assert.ok(progress.lv.color>=2);
  await page.reload();
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('mm2'))),progress);
  console.log('Cars choices, paused timer, level reward and saved progress verified.');
}).catch(error=>{console.error(error);process.exitCode=1});
