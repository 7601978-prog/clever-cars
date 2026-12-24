// Drive every action with keyCode/which only, as on an older TV remote.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const postcss = require('postcss');
const { chromium } = require(process.env.FUNTECH_PLAYWRIGHT || 'playwright');
const root = path.resolve(process.argv[2] || 'dist');
const legacy = !process.argv.includes('--modern');
const mime = {'.html':'text/html','.js':'application/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.woff':'font/woff','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json','.css':'text/css'};
const colors = {red:'#e8382f',blue:'#2f6fe8',yellow:'#f6c12b',green:'#2fb55a',orange:'#f5822a',purple:'#8a4fd8'};
const server = http.createServer((request,response) => {
  const file = path.resolve(root, '.' + (new URL(request.url,'http://localhost').pathname === '/' ? '/index.html' : new URL(request.url,'http://localhost').pathname));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode=404; response.end(); return; }
  response.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
  response.end(fs.readFileSync(file));
});
function legacyCSS(text) {
  const css=postcss.parse(text);
  css.walkDecls(decl=>{
    if(decl.prop.startsWith('--')||/\b(?:var|min|max|clamp)\(/.test(decl.value)||/^(?:inset|gap|aspect-ratio|grid-.+|.+-gap)$/.test(decl.prop)||decl.prop==='display'&&/^(?:grid|contents)$/.test(decl.value)||/\d(?:dvh|dvw|svh|lvh|cqw|cqh)\b/.test(decl.value))decl.remove();
  });
  css.walkRules(rule=>{if(/:has\(|:is\(|:where\(|:focus-visible/.test(rule.selector))rule.remove()});
  return css.toString();
}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin=process.env.CLEVER_CARS_URL||'http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.FUNTECH_CHROME?{executablePath:process.env.FUNTECH_CHROME}:{})});
  try {
    for(const [lang,width,height,device] of [['kk',1280,720,'Sony BRAVIA Vewd'],['ru',1920,1080,'SMART-TV Tizen 2.4'],['en',1280,620,'LG Browser/5.00 NetCast']]){
      const context=await browser.newContext({viewport:{width,height},userAgent:'Mozilla/5.0 (Linux; '+device+') AppleWebKit/537.41 Safari/537.41',locale:'ru-RU',serviceWorkers:'block'});
      const page=await context.newPage(),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.addInitScript(legacy=>{
        if(legacy)for(const [object,key] of [[window,'Promise'],[window,'fetch'],[window,'URLSearchParams'],[Array.prototype,'includes'],[Object,'assign'],[Object,'entries'],[window,'CSS'],[Element.prototype,'closest'],[Element.prototype,'append'],[Element.prototype,'replaceChildren'],[Element.prototype,'animate']])Object.defineProperty(object,key,{value:undefined,configurable:true,writable:true});
        localStorage.setItem('mm-lang','ru');localStorage.setItem('mm-sound','0');
        window.remoteClicks=[];
        window.addEventListener('click',event=>{const b=event.target.closest('button');if(b)window.remoteClicks.push(b.id||b.dataset.g||b.dataset.k||b.dataset.lv||'button')},true);
      },legacy);
      await page.route('**/*',async route=>{
        const url=route.request().url(),type=route.request().resourceType();
        if(new URL(url).origin!==new URL(origin).origin)return route.abort();
        if(legacy&&/\.woff2(?:\?|$)/i.test(url))return route.abort();
        if(!legacy||(type!=='document'&&type!=='stylesheet'))return route.continue();
        const response=await route.fetch(),original=await response.text();
        const body=type==='stylesheet'?legacyCSS(original):original.replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi,(_,attrs,css)=>'<style'+attrs+'>'+legacyCSS(css)+'</style>');
        return route.fulfill({response,body});
      });
      await page.goto(origin+'/?lang='+lang+'&device=tv');
      await page.locator('.tile[data-g="0"]').waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),lang);
      assert.equal(await page.locator('html').getAttribute('data-ft-device'),'tv');
      if(legacy){
        assert.ok(await page.locator('html').evaluate(e=>e.classList.contains('legacy-tv')));
        await page.evaluate(()=>document.fonts.ready);
        assert.ok(await page.evaluate(()=>[...document.fonts].some(f=>f.status==='loaded'&&/ TV/.test(f.family))));
      }
      await page.waitForTimeout(100);
      // Use actual generated focus, no artificial focus or pointer activation.
      const press=(code,repeat=false)=>page.evaluate(({code,repeat})=>{
        for(const type of ['keydown','keyup']){
          const e=new Event(type,{bubbles:true,cancelable:true});
          Object.defineProperty(e,'key',{value:'Unidentified',configurable:true});
          Object.defineProperty(e,'keyCode',{value:code});
          Object.defineProperty(e,'which',{value:code});
          Object.defineProperty(e,'repeat',{value:repeat});
          document.activeElement.dispatchEvent(e);
        }
      },{code,repeat});
      const isFocused=selector=>page.evaluate(selector=>document.activeElement.matches(selector),selector);
      const activate=async selector=>{
        for(let attempt=0;attempt<25;attempt++){
          if(await isFocused(selector)){await press(13);return}
          const direction=await page.evaluate(selector=>{
            const from=document.activeElement.getBoundingClientRect(),to=document.querySelector(selector).getBoundingClientRect();
            const dx=to.left+to.width/2-from.left-from.width/2,dy=to.top+to.height/2-from.top-from.height/2;
            return Math.abs(dx)>Math.abs(dy)?(dx<0?37:39):(dy<0?38:40);
          },selector);
          await press(direction);
        }
        throw Error('Remote could not focus '+selector);
      };
      assert.ok(await isFocused('.tile[data-g="0"]'),'TV initial focus');
      assert.ok(await isFocused('[data-ft-initial-focus]'), 'host can find the primary game action');
      await page.evaluate(()=>{document.activeElement.blur();window.dispatchEvent(new Event('focus'))});
      await page.waitForFunction(()=>document.activeElement.hasAttribute('data-ft-initial-focus'));
      // Simulate the host polyfill, then ordinary Enter, without a synthetic click.
      await page.evaluate(()=>{
        window.addEventListener('keydown',e=>{
          if(e.keyCode===13&&e.key==='Unidentified')Object.defineProperty(e,'key',{value:'Enter'});
        },{capture:true,once:true});
      });
      await press(13);
      await page.waitForTimeout(80);
      assert.ok(await isFocused('.opt'),'normalized OK lands on an answer');
      await press(461);
      await page.waitForTimeout(80);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      assert.ok(await isFocused('.opt'),'named Enter lands on an answer');
      const count=await page.evaluate(()=>window.remoteClicks.length);
      await page.keyboard.down('Enter');
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      assert.equal(await page.evaluate(()=>window.remoteClicks.length),count+1,'third Enter answers exactly once');
      assert.ok(await page.locator('.opt').count()>0,'remains in the round');
      await press(461);
      await page.waitForTimeout(80);
      // A solved first task is kept when the child leaves: the round goes on from the next one.
      const solved=await page.evaluate(()=>{const run=JSON.parse(localStorage.getItem('mm-run')||'null');return run?run.r:0});
      assert.ok(solved===0||solved===1,'one answer solves at most one task');
      // Navigate away and back before opening a game, proving arrows use keyCode.
      await press(39);
      assert.ok(!(await isFocused('.tile[data-g="0"]')),'numeric Right moves focus');
      await activate('.tile[data-g="0"]');
      if(await page.locator('.go').count()){await page.waitForTimeout(20);await activate('.go')}
      await page.locator('#hero img').waitFor();
      await page.waitForTimeout(20);
      const clicks=await page.evaluate(()=>window.remoteClicks.length);
      await press(13,true);
      assert.equal(await page.evaluate(()=>window.remoteClicks.length),clicks,'held OK must not activate first question');
      for(let round=solved;round<5;round++){
        const src=await page.locator('#hero img').getAttribute('src'),color=src.match(/_([a-z]+)\.webp$/)[1];
        const right=page.locator('.opt').filter({has:page.locator('svg polygon[fill="'+colors[color]+'"]')});
        const key=await right.getAttribute('data-k'),before=await page.evaluate(()=>window.remoteClicks.length);
        await activate('.opt[data-k="'+key+'"]');
        assert.equal(await page.evaluate(()=>window.remoteClicks.length),before+1,'exactly one click per numeric OK');
        assert.equal(await right.evaluate(el=>el.classList.contains('ok')),true);
        await page.waitForTimeout(2100);
      }
      await page.locator('#nextlv,#gift').first().waitFor();
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mm2')).lv.color),2);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mm2')).st.color['1']),3);
      await page.waitForTimeout(50);
      const checkReward=async()=>{
        const layout=await page.evaluate(()=>({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,buttons:[...document.querySelectorAll('#app button')].map(b=>{const r=b.getBoundingClientRect();return {id:b.id,left:r.left,top:r.top,right:r.right,bottom:r.bottom}})}));
        assert.ok(layout.w<=width+3&&layout.h<=height+3,'reward screen fits TV '+JSON.stringify(layout)+' in '+width+'x'+height);
        assert.ok(layout.buttons.every(b=>b.left>=0&&b.top>=0&&b.right<=width+2&&b.bottom<=height+2),'all reward actions are visible');
      };
      await checkReward();
      if(await page.locator('#gift').count()){
        await activate('#gift');
        await page.locator('.win .prizebox').waitFor();
        await checkReward();
      }
      const back=lang==='en'?10009:461;
      await press(back);
      await page.locator('.tile[data-g="0"]').waitFor();
      await press(back,true);
      assert.ok(await page.locator('.tile[data-g="0"]').isVisible(),'held Back stays on menu');
      if(!legacy){
        await page.locator('.tile[data-g="0"]').focus();
        const before=await page.evaluate(()=>window.remoteClicks.length);
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(()=>window.remoteClicks.length),before+1,'native Enter must activate exactly once');
      }
      assert.deepEqual(errors,[]);
      console.log('PASS numeric remote',lang,width+'x'+height,legacy?'legacy':'modern','full game, reward, single activation and Back');
      await context.close();
    }
  }finally{await browser.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
