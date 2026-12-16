// Optional WebGL check: node scripts/test_m4.mjs [path to playwright]
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright');
const browser = await chromium.launch({ channel:'chrome', headless:true });
const errors = [];
try {
  for (const [width,height] of [[1280,800],[915,412],[390,844]]) {
    if (process.env.QA_WIDTH && width!==Number(process.env.QA_WIDTH)) continue;
    const lang = process.env.QA_LANG || (width===915 ? 'en' : 'zh');
    const page = await browser.newPage({ viewport:{width,height}, isMobile:width<1000, hasTouch:width<1000 });
    page.on('pageerror',e=>errors.push(e.stack));
    page.on('console',m=>{ if (m.type()==='error' || /WebGL.*(INVALID|error)/i.test(m.text())) errors.push(m.text()); });
    await page.addInitScript(lang=>{
      localStorage.setItem('neon_apex_privacy_consent_v1','accepted');
      localStorage.setItem('neon_apex_lang',lang);
    },lang);
    const click = sel => page.locator(sel).click({timeout:15000});
    const stores = () => page.evaluate(()=>['economy_v1','cosmetics_v2','perf_v1'].map(k=>localStorage.getItem('neon_apex_'+k)));
    const shot = async (name,ms=0) => {
      if (ms) await page.waitForTimeout(ms); // let the orbit settle, or catch the 1.25s backfire
      const stats = await page.evaluate(async ()=>{
        const canvas = document.querySelector('#game-canvas');
        const copy = document.createElement('canvas');
        copy.width=120; copy.height=72;
        const ctx=copy.getContext('2d');
        await new Promise(requestAnimationFrame);
        ctx.drawImage(canvas,0,0,120,72);
        const pixels=ctx.getImageData(0,0,120,72).data;
        const clipped = [...document.querySelectorAll('.share-panel,.share-line,.share-panel button,.preset-cards button,.garage-actions,.dlab-sticky-actions button')]
          .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>e.className);
        return {hash:pixels.reduce((n,v)=>(n*31+v)|0,0),colors:new Set(pixels).size,clipped,gl:canvas.getContext('webgl2').getError()};
      });
      console.log(width,name,stats.hash,stats.colors);
      await page.screenshot({path:`releases/qa-m4/${width}-${lang}-${name}.png`});
      if (stats.clipped.length || stats.colors<12 || stats.gl) errors.push({width,name,stats});
      return stats.hash;
    };
    await page.goto(`http://127.0.0.1:${process.env.QA_PORT || 5173}/`);
    await page.waitForSelector('#boot-splash',{state:'detached',timeout:90000});
    await click('#btn-open-garage');
    await click('[data-mode=paint]');
    assert.equal(await page.locator('#garage-body [data-livery]').count(),12);
    const paints = new Set();
    for (const id of ['gulf-heritage','lotus-gold','hyper-carbon']) {
      await click(`[data-livery=${id}]`);
      paints.add(await shot(id,750));
    }
    assert.equal(paints.size,3);
    await click('[data-livery=gulf-heritage]');
    await click('[data-mode=wheels]');
    for (const id of ['te37-6spoke','gt3-yspoke','deep-dish-star']) {
      await click(`[data-part=${id}]`);
      await shot(id,950);
    }
    await click('[data-mode=aero]');
    await click('[data-category=exhaustStyle]');
    await click('[data-part=pagani-quad-center]');
    await shot('pagani-quad-center',650);
    await click('#btn-garage-share');
    const fields = page.locator('dialog input[readonly]');
    const liver = await fields.nth(0).inputValue();
    assert.match(liver,/^L-[0-9A-Z-]+$/);
    assert.match(await fields.nth(1).inputValue(),/^T-[0-9A-Z-]+$/);
    await shot('export');
    await page.locator('.share-body button').first().click();
    await page.waitForSelector('dialog output:not(:empty)');
    await click('[data-page=shareSaved]');
    await page.locator('dialog input').fill('Bay 06');
    await click('.share-body .share-line button');
    await click('dialog button:text-is(\'Bay 06\')');
    await shot('saved');
    await click('[data-page=shareImport]');
    await page.locator('dialog input').fill(liver);
    await page.waitForSelector('.share-trial');
    await click('dialog .share-body > .share-line button');
    await shot('official');
    const before = await stores();
    await click('[data-feature=featureDrift]');
    await shot('tune-diff',550);
    assert.ok(await page.locator('.share-pay').isDisabled());
    await click('.share-trial');
    await page.waitForSelector('#drive-back');
    await shot('trial',400);
    await click('#drive-back');
    await page.waitForSelector('#btn-garage-share');
    assert.deepEqual(await stores(),before);
    await click('#btn-garage-share');
    assert.equal(await fields.nth(0).inputValue(),liver);
    await click('[data-page=shareImport]');
    await click('[data-feature=featureBay]');
    await shot('price-diff',450);
    await click('.share-pay');
    const paid = await stores();
    assert.equal(JSON.parse(paid[0]).credits,800);
    await click('#btn-garage-share');
    await click('[data-page=shareImport]');
    await click('[data-feature=featureBay]');
    await shot('free');
    await click('.share-pay');
    assert.deepEqual(await stores(),paid);
    await click('#btn-garage-close');
    await page.keyboard.press('F9');
    await click('[data-tab=vehicle]');
    await click('[data-subtab=paint]');
    await click('#dlab-body [data-livery=lotus-gold]');
    await shot('lab-presets',650);
    await click('#dlab-share');
    await shot('lab-export');
    await click('[data-page=shareImport]');
    await click('[data-feature=featureGold]');
    await shot('lab-diff',550);
    await click('.share-trial');
    await click('#dlab-live-back');
    await page.waitForSelector('#dlab-share');
    assert.equal(await page.locator('#dlab-body [data-livery=lotus-gold]').getAttribute('aria-pressed'),'true');
    assert.deepEqual(await stores(),paid);
    if (width===1280) {
      await click('[data-tab=socket]');
      await page.getByRole('button',{name:/100×/}).click();
      const status = page.locator('#dlab-body .dlab-info').filter({hasText:/100×|检查未通过|Inspection failed/}).first();
      await status.waitFor({timeout:90000});
      const text = await status.innerText();
      console.log(text);
      assert.match(text,/^(通过|PASS)/);
      await shot('gpu-stress');
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('[PASS] M4 browser flows, canvas, console and WebGL');
} finally { await browser.close(); }
