import assert from "node:assert/strict";
import { chromium } from "playwright";
import postcss from "postcss";

const [base, game] = process.argv.slice(2);
const expected = {
  "altyn-asyk": /Новая игра/i, "clever-cars": /Цвета/i,
  almastan: /Играть/i, bope: /Играть/i,
};
const primary = { almastan:"#menu-play", bope:".fashion-cta", "clever-cars":".tile", "altyn-asyk":".slot[tabindex]" };
function stripModernCSS(text) {
  const css = postcss.parse(text);
  css.walkDecls(decl => {
    if (decl.prop.startsWith("--") || /\b(?:var|min|max|clamp)\(/.test(decl.value) ||
        /^(?:inset|gap|aspect-ratio|grid-.+|.+-gap)$/.test(decl.prop) ||
        decl.prop === "display" && /^(?:grid|contents)$/.test(decl.value) ||
        /\d(?:dvh|dvw|svh|lvh|cqw|cqh)\b/.test(decl.value)) decl.remove();
  });
  css.walkRules(rule => { if (/:has\(|:is\(|:where\(|:focus-visible/.test(rule.selector)) rule.remove(); });
  return css.toString();
}
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
try {
  for (const [width,height,userAgent] of [[1280,720,"LG Browser/5.00 NetCast"],[1920,1080,"SMART-TV; Tizen 2.4"],[1280,620,"LG Browser/5.00 NetCast"]]) {
    const page = await browser.newPage({ viewport:{width,height},userAgent:"Mozilla/5.0 (Linux; "+userAgent+") AppleWebKit/537.41 Safari/537.41", locale:"ru-RU" });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      for (const [object, key] of [[window,"Promise"],[window,"fetch"],[window,"URLSearchParams"],[Array.prototype,"includes"],[Object,"assign"],[Object,"entries"],[window,"CSS"],[Element.prototype,"closest"],[Element.prototype,"append"],[Element.prototype,"replaceChildren"],[Element.prototype,"animate"]]) {
        Object.defineProperty(object,key,{value:undefined,configurable:true,writable:true});
      }
    });
    await page.route("**/*",async route=>{
      const request=route.request();
      if (/\.woff2(?:\?|$)/.test(request.url())) return route.abort();
      if (request.resourceType()!=="document" && request.resourceType()!=="stylesheet") return route.continue();
      const response=await route.fetch();
      const original=await response.text();
      const body=request.resourceType()==="stylesheet"?stripModernCSS(original):original.replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi,(_,attrs,css)=>"<style"+attrs+">"+stripModernCSS(css)+"</style>");
      return route.fulfill({response,body});
    });
    const url=new URL("/",base);
    url.searchParams.set("lang","ru");url.searchParams.set("device","tv");
    const response=await page.goto(url.href,{waitUntil:"load"});
    assert.equal(response.status(),200);
    await page.getByText(expected[game],{exact:false}).first().waitFor({state:"visible",timeout:20000});
    const check=async()=>{
      await page.evaluate(()=>document.fonts.ready);
      const layout=await page.evaluate(()=>{
        const root=document.documentElement;
        return {legacy:root.classList.contains("legacy-tv"),w:root.scrollWidth,h:root.scrollHeight,
          fonts:[...document.fonts].filter(f=>f.status==="loaded"&&/ TV/.test(f.family)).length};
      });
      assert.ok(layout.legacy&&layout.fonts>0, game+" must use the bundled static legacy TV font");
      assert.ok(layout.w<=width+3&&layout.h<=height+3, game+" overflow "+JSON.stringify(layout));
      assert.deepEqual(errors,[]);
    };
    await check();
    const button=page.locator(primary[game]).first();
    await button.waitFor({state:"visible"});
    const box=await button.boundingBox();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+2&&box.y+box.height<=height+2);
    if(game==="altyn-asyk"){await button.focus();await page.keyboard.press("Enter");await page.keyboard.press("Enter")}
    else await button.click();
    await page.waitForTimeout(1000);
    await check();
    console.log("Legacy TV verified",game,width,height);
    await page.close();
  }
} finally {await browser.close()}
