// Optional local WebGL smoke test: node scripts/test_m3.mjs [path to playwright]
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
try {
  for (const [width,height] of [[1280,800],[915,412],[390,844]]) {
    if (process.env.QA_WIDTH && width !== +process.env.QA_WIDTH) continue;
    const lang = process.env.QA_LANG || (width === 915 ? 'en' : 'zh');
    const page = await browser.newPage({ viewport:{ width,height }, isMobile:width<1000, hasTouch:width<1000 });
    const error = msg => { errors.push(msg); console.error(msg.slice(0,1500)); };
    page.on('pageerror', e => error(e.stack));
    page.on('console', m => { if (m.type()==='error' || /WebGL.*(INVALID|error)/i.test(m.text())) error(m.text()); });
    await page.addInitScript(lang => {
      localStorage.setItem('neon_apex_privacy_consent_v1','accepted');
      localStorage.setItem('neon_apex_lang',lang);
    },lang);
    const click = selector => page.locator(selector).first().click({timeout:15000});
    const shot = async name => {
      const metrics = await page.evaluate(async () => {
        const canvas = document.querySelector('#game-canvas');
        const copy = document.createElement('canvas');
        copy.width=120; copy.height=72;
        const ctx = copy.getContext('2d');
        await new Promise(requestAnimationFrame);
        ctx.drawImage(canvas,0,0,120,72);
        const pixels = ctx.getImageData(0,0,120,72).data;
        const hash = pixels.reduce((n,v) => (n*31+v)|0,0);
        const clipped = [...document.querySelectorAll('#garage-body,.paint-channel,.livery-controls,.livery-patterns button,.race-number,.garage-compact-card,.dlab-sec,.dlab-grid-2 button')]
          .filter(el => el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className);
        const boxes = [...document.querySelectorAll('.garage-drawer,.garage-stage-top,#garage-cam-bar,.dlab-topbar,.dlab-sticky-actions')]
          .map(el=>el.getBoundingClientRect()).filter(r=>r.width && r.height);
        const overlap = boxes.some((a,i)=>boxes.slice(i+1).some(b=>Math.min(a.right,b.right)>Math.max(a.left,b.left) && Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)));
        return { hash, colors:new Set(pixels).size, clipped, overlap, overflow:document.documentElement.scrollWidth-innerWidth, gl:canvas.getContext('webgl2').getError() };
      });
      console.log(width, name, metrics.hash, metrics.colors);
      await page.screenshot({path:`releases/qa-m3/${width}-${lang}-${name}.png`});
      if (metrics.colors<12 || metrics.clipped.length || metrics.overlap || metrics.overflow || metrics.gl) error(JSON.stringify(metrics));
      return metrics.hash;
    };
    await page.goto('http://127.0.0.1:'+(process.env.QA_PORT || 5173)+'/');
    await page.waitForSelector('#boot-splash',{state:'detached',timeout:90000});
    await click('#btn-open-garage');
    await click('[data-mode=paint]');
    const base = page.locator('[data-channel=primaryRgb] input');
    await base.fill('#ff3322');
    assert.equal(await base.inputValue(),'#ff3322');
    await click('[data-category=livery]');
    assert.equal(await page.locator('.livery-patterns button').count(),10);
    await click('[data-pattern=dual-stripes]');
    await click('[data-channel=liverySecondaryRgb] button:nth-child(2)');
    const stripes = await shot('stripes');
    await click('.race-number button:last-child');
    await click('.race-number button:nth-of-type(2)');
    assert.equal(await page.locator('.race-number output').textContent(),'00');
    await click('.race-number button:nth-of-type(5)');
    await page.waitForTimeout(950);
    assert.notEqual(stripes,await shot('race-number'));
    await click('[data-category=finish]');
    assert.equal(await page.locator('.garage-compact-card').count(),9);
    await click('[data-part=brushed-titanium]');
    await shot('finish');
    await click('[data-part=stock]');
    await click('[data-mode=aero]');
    assert.equal(await page.locator('.garage-spoiler-card').count(),8);
    await click('[data-category=exhaustStyle]');
    if (process.env.QA_FLEET) {
      for (const id of ['phantom-x','drift-k','valkyrie-gt','eclipse-evo','apex-v12']) {
        await click(`#garage-car-pills [data-car-id=${id}]`);
        await click('[data-category=spoiler]');
        await click('.garage-spoiler-card:nth-child(6)');
        await click('[data-category=exhaustStyle]');
        await click('[data-part=quad-titanium]');
        await page.waitForTimeout(1550);
        await shot('rear-'+id);
        await click('[data-mode=paint]');
        await click('[data-category=livery]');
        await click('.race-number button:nth-of-type(5)');
        await page.waitForTimeout(1150);
        await shot('door-'+id);
        await click('[data-mode=aero]');
        await click('[data-category=exhaustStyle]');
      }
      await page.close();
      continue;
    }
    await click('[data-part=quad-titanium]');
    await page.waitForTimeout(600);
    await shot('quad');
    await click('[data-part=dual-side-exit]');
    await page.waitForTimeout(600);
    await shot('side-exit');
    await click('#btn-garage-buy-preview');
    const saved = await page.evaluate(()=>JSON.parse(localStorage.getItem('neon_apex_cosmetics_v2')).byCar['apex-v12']);
    assert.equal(saved.exhaustStyle,'dual-side-exit');
    assert.equal(saved.primaryRgb,0xff3322);
    assert.equal(saved.raceNumber,23);
    await click('#btn-garage-close');
    await page.keyboard.press('F9');
    await click('[data-tab=vehicle]');
    await click('[data-subtab=aero]');
    await click('#dlab-body [data-part=center-cannon]');
    await page.waitForTimeout(650);
    await shot('lab-pipes');
    await click('[data-subtab=paint]');
    await click('#dlab-body [data-pattern=apex-chevron]');
    await page.waitForTimeout(800);
    await shot('lab-livery');
    if (width === 1280) {
      await click('[data-tab=socket]');
      await page.getByRole('button',{name:/100×/}).click();
      const status = page.locator('#dlab-body .dlab-info').filter({hasText:/100×|检查未通过|Inspection failed/}).first();
      await status.waitFor({timeout:90000});
      const text = await status.innerText();
      console.log(text);
      assert.match(text,/^(通过|PASS)/);
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
