// Browser proof that retired tasks cannot mutate a newly opened mini-game.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.FUNTECH_PLAYWRIGHT || 'playwright');
const root = path.resolve(process.argv[2] || '.');
const origin = 'http://localhost:18769';
const mime = {'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.woff':'font/woff','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'};
const initial={lv:{},garage:[],gold:0,st:{},ach:[]};

(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.FUNTECH_CHROME?{executablePath:process.env.FUNTECH_CHROME}:{})});
  async function open(record=initial){
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'ru-RU',serviceWorkers:'block'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
      if(file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())
        return route.fulfill({path:file,contentType:mime[path.extname(file)]||'application/octet-stream'});
      return route.fulfill({status:404,body:''});
    });
    await page.addInitScript(record=>{
      localStorage.setItem('mm-sound','0');
      if(!sessionStorage.getItem('round-lifecycle-seeded')){
        localStorage.setItem('mm2',JSON.stringify(record));
        sessionStorage.setItem('round-lifecycle-seeded','1');
      }
    },record);
    await page.clock.install();
    await page.goto(origin);
    await page.locator('.tile[data-g="0"]').waitFor();
    await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
    return {page,context,errors};
  }
  const click=(page,selector)=>page.evaluate(selector=>document.querySelector(selector).click(),selector);
  const advance=(page,ms)=>page.clock.runFor(ms);
  const progress=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('mm2')));
  async function start(page,game){
    await click(page,'.tile[data-g="'+game+'"]');
    if(await page.locator('.go').count())await click(page,'.go');
  }
  const answerColor=page=>page.evaluate(()=>{
    const colors={red:'#e8382f',blue:'#2f6fe8',yellow:'#f6c12b',green:'#2fb55a',orange:'#f5822a',purple:'#8a4fd8'};
    const color=document.querySelector('#hero img').getAttribute('src').match(/_([a-z]+)\.webp$/)[1];
    const button=[...document.querySelectorAll('.opt')].find(b=>b.querySelector('svg polygon[fill="'+colors[color]+'"]'));
    if(!button)throw new Error('No correct colour answer');
    button.click();
  });

  const memoryCards=page=>page.evaluate(()=>[...document.querySelectorAll('.opt.mem:not(.got)')].map(button=>({index:button.dataset.k,key:button.querySelector('img').getAttribute('src')})));
  async function memoryPair(page){
    const cards=await memoryCards(page),first=cards[0],second=cards.find(card=>card!==first&&card.key===first.key);
    assert.ok(second);
    await click(page,'.opt.mem[data-k="'+first.index+'"]');
    await click(page,'.opt.mem[data-k="'+second.index+'"]');
  }
  async function finishColor(page){
    for(let i=0;i<5;i++){
      await answerColor(page);
      if(i<4)await advance(page,1900);
    }
  }
  function assertEarned(record,game){
    assert.equal(record.lv[game],2);
    assert.equal(record.st[game]['1'],3);
    assert.equal(record.garage.length,1);
    assert.ok(record.ach.includes('first'));
    assert.ok(record.ach.includes('perfect'));
    assert.equal(new Set(record.ach).size,record.ach.length);
  }

  try{
    // A correct answer followed by Home used to dereference the cleared G in advanceTrack/next.
    {
      const {page,context,errors}=await open();
      await start(page,0);await answerColor(page);await click(page,'#home');
      await advance(page,2300);
      assert.equal(await page.locator('.tile[data-g="0"]').count(),1);
      assert.deepEqual(errors,[],'Departed feedback callbacks must never run on Home');
      assert.equal(await page.locator('.burst,.fly,.praise,.conf,.toast').count(),0);
      await context.close();
    }
    // A newly opened memory round is still the same round after the departed answer's old deadline.
    {
      const {page,context,errors}=await open();
      await start(page,0);await answerColor(page);await click(page,'#home');await start(page,6);
      await page.evaluate(()=>window.testFirstMemoryCard=document.querySelector('.opt.mem'));
      await advance(page,2000);
      assert.equal(await page.evaluate(()=>window.testFirstMemoryCard===document.querySelector('.opt.mem')),true);
      assert.equal(await page.locator('.opt.mem.open').count(),4);
      await advance(page,650);
      assert.equal(await page.locator('.opt.mem.open').count(),0);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    // A departed preview may not unlock a still-busy colour answer.
    {
      const {page,context,errors}=await open();
      await start(page,6);await advance(page,2000);
      await click(page,'#home');await start(page,0);await answerColor(page);
      await advance(page,700);await answerColor(page);
      assert.equal(await page.locator('.praise').count(),1);
      await advance(page,1300);
      assert.equal(await page.locator('.track .ms.got').count(),1);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    // A delayed match from Memory cannot accept an answer in another mini-game.
    {
      const {page,context,errors}=await open();
      await start(page,6);await advance(page,2600);await memoryPair(page);
      await click(page,'#home');await start(page,0);await advance(page,2400);
      assert.equal(await page.locator('.track .ms.got').count(),0);
      assert.equal(await page.locator('.opt.ok').count(),0);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    // Returning to the same Memory screen is a different round generation.
    {
      const {page,context,errors}=await open({...initial,lv:{memory:4}});
      await start(page,6);
      const old=await memoryCards(page),a=old[0],b=old.find(card=>card.key!==a.key);
      await click(page,'.opt.mem[data-k="'+a.index+'"]');
      await click(page,'.opt.mem[data-k="'+b.index+'"]');
      await click(page,'#home');await start(page,6);
      const cards=await memoryCards(page),first=cards[0],second=cards.find(card=>card!==first&&card.key===first.key);
      await click(page,'.opt.mem[data-k="'+first.index+'"]');
      await advance(page,950);
      await click(page,'.opt.mem[data-k="'+second.index+'"]');
      await advance(page,350);
      assert.equal(await page.locator('.opt.mem.got').count(),2);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    // The guided count from a retired task must not alter the replacement counter.
    {
      const {page,context,errors}=await open({...initial,lv:{count:3}});
      await start(page,5);
      await page.evaluate(()=>{
        const answer=document.querySelectorAll('.cnt[data-m]').length;
        const mistakes=[...document.querySelectorAll('.opt.num')].filter(b=>Number(b.querySelector('b').textContent)!==answer);
        if(mistakes.length!==2)throw new Error('Expected two incorrect numbers');
        mistakes.forEach(b=>b.click());
      });
      await click(page,'#home');await start(page,5);await advance(page,1800);
      await click(page,'.cnt');
      assert.equal(await page.locator('.cnt .badge').textContent(),'1');
      assert.deepEqual(errors,[]);
      await context.close();
    }
    // The last colour answer earns the entire reward before Home or reload.
    {
      const {page,context,errors}=await open();
      await start(page,0);await finishColor(page);
      assert.equal(await page.locator('.opt.ok').count(),1);
      const earned=await progress(page);assertEarned(earned,'color');
      assert.ok(earned.ach.includes('streak5'));
      await click(page,'#home');await advance(page,12000);
      assert.deepEqual(await progress(page),earned);
      await page.reload();assert.deepEqual(await progress(page),earned);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    // The last matched pair also persists the reward before its own 350 ms reveal.
    {
      const {page,context,errors}=await open();
      await start(page,6);await advance(page,2600);
      await memoryPair(page);await advance(page,350);await memoryPair(page);await advance(page,2250);
      await advance(page,2600);await memoryPair(page);await advance(page,350);await memoryPair(page);
      const earned=await progress(page);assertEarned(earned,'memory');
      await click(page,'#home');await advance(page,12000);await page.reload();
      assert.deepEqual(await progress(page),earned);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    // The ordinary win still shows the exact car already granted, once.
    {
      const {page,context,errors}=await open();
      await start(page,0);await finishColor(page);
      const earned=await progress(page);
      await advance(page,1900);
      assert.equal(await page.locator('#gift').count(),1);
      assert.deepEqual(await progress(page),earned);
      await click(page,'#gift');await advance(page,420);
      assert.equal(await page.locator('#prizeSlot .veh img').getAttribute('src'),'img/'+earned.garage[0]+'.webp');
      await advance(page,2200);assert.deepEqual(await progress(page),earned);
      await click(page,'#home');await click(page,'#awards');await advance(page,12000);
      assert.equal(await page.locator('[data-ach="perfect"]:not(.lock)').count(),1);
      assert.equal(await page.locator('.burst,.fly,.praise,.conf,.toast,.parade').count(),0);
      assert.deepEqual(await progress(page),earned);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    console.log('PASS: 9 scenarios for retired rounds, Memory, Home/reload, saved medals and ordinary reward display.');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
