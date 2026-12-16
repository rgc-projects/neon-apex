// Run against Vite with QA_PORT=5187. Optional argument: installed Playwright path.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
try {
  for (const [width, height] of [[1280, 800], [915, 412], [390, 844], [1920, 1080]]) {
    if (process.env.QA_WIDTH && !process.env.QA_WIDTH.split(',').includes(String(width))) continue;
    const mobile = width < 1000;
    const lang = process.env.QA_LANG || 'zh';
    const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'zh-CN' });
    const log = msg => { errors.push(msg); console.error(msg.slice(0, 400)); };
    page.on('pageerror', e => log(String(e.stack)));
    page.on('console', m => { if (m.type() === 'error' || /WebGL.*(INVALID|error)/i.test(m.text())) log(m.text()); });
    const shot = async name => {
      const metrics = await page.evaluate(async () => {
        const rect = s => document.querySelector(s)?.getBoundingClientRect();
        const boxes = ['.garage-drawer','.garage-stage-top','#garage-cam-bar','.dlab-topbar','.dlab-sticky-actions','#garage-drive-bar']
          .map(rect).filter(r => r?.width && r.height);
        let overlaps = 0;
        for (const [i,a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
          if (Math.min(a.right,b.right) > Math.max(a.left,b.left) && Math.min(a.bottom,b.bottom) > Math.max(a.top,b.top)) overlaps++;
        }
        const overflow = Math.max(document.documentElement.scrollWidth - innerWidth, ...boxes.map(r => Math.max(-r.left, r.right-innerWidth)));
        const canvas = document.getElementById('game-canvas');
        const sample = document.createElement('canvas');
        sample.width = 96; sample.height = 54;
        const ctx = sample.getContext('2d');
        let hash = 0, colors = new Set();
        for (let j=0; j<30 && colors.size<10; j++) {
          await new Promise(requestAnimationFrame);
          ctx.drawImage(canvas,0,0,96,54);
          const data = ctx.getImageData(0,0,96,54).data;
          for (let i=0;i<data.length;i+=4) { colors.add(data[i]); hash = (31*hash + data[i])|0; }
        }
        const clipped = [...document.querySelectorAll('#garage-body, .garage-drawer, .vehicle-card, .garage-tab-btn, .garage-spoiler-card, .vp-cell,.dlab-sticky-actions')]
          .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className);
        return { overflow, overlaps, clipped, colors: colors.size, hash, gl: canvas.getContext('webgl2').getError() };
      });
      console.log(width, name, JSON.stringify(metrics));
      await page.screenshot({ path: 'releases/qa-m2/' + width + 'x' + height + '-' + (lang==='zh'?'':lang+'-') + name + '.png' });
      if (metrics.overflow || metrics.overlaps || metrics.clipped.length || metrics.gl || metrics.colors<10) log(JSON.stringify(metrics));
      return metrics.hash;
    };
    const click = s => page.locator(s).first().click({ timeout: 30000 });
    const storage = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
    await page.addInitScript(lang => {
      localStorage.setItem('neon_apex_privacy_consent_v1','accepted');
      localStorage.setItem('neon_apex_lang',lang);
    },lang);
    await page.goto('http://127.0.0.1:' + (process.env.QA_PORT || 5187) + '/');
    await page.waitForSelector('#boot-splash',{state:'detached',timeout:90000});
    await page.waitForFunction(() => [...document.querySelectorAll('#car-cards img')].filter(i=>i.naturalWidth===256 && i.naturalHeight===128).length===5);
    await shot('menu');
    await click('#btn-open-garage');
    for (const id of ['phantom-x', 'drift-k', 'valkyrie-gt', 'eclipse-evo', 'apex-v12']) {
      await click('#garage-car-pills [data-car-id=' + id + ']');
      assert.equal(await page.locator('#garage-car-pills .active').getAttribute('data-car-id'),id);
    }
    await click('[data-category=aspiration]');
    await click('[data-part=twin-turbo]');
    await click('[data-category=exhaust]');
    await click('[data-part=anti-lag-race]');
    await click('[data-category=engine]');
    await click('[data-part=swap-ev]');
    await click('.garage-cam-btn.rev');
    await click('#btn-garage-revert-preview');
    await click('[data-part="street-ecu"]');
    await page.waitForTimeout(950);
    const bay = await shot('performance');
    if (width === 1920) { await page.close(); continue; }
    await click('[data-mode="tuning"]');
    await shot('locked');
    await click('[data-upgrade="transmission"]');
    await click('[data-part="race-sequential"]');
    await click('[data-category="tires"]');
    await click('[data-part="drift-compound"]');
    await click('[data-category="nitro"]');
    await click('[data-part="race-dual-stage"]');
    await click('[data-mode="aero"]');
    await click('.garage-spoiler-card:nth-child(2)');
    await click('[data-mode="wheels"]');
    await click('[data-category="stance"]');
    await click('.garage-seg-bar .garage-seg-btn:nth-child(2)');
    await click('[data-mode="performance"]');
    await click('[data-mode="tuning"]');
    await click('[data-preset="grip"]');
    const slider = await page.locator('#tune-finalDrive').elementHandle();
    await slider.press('ArrowLeft');
    assert.ok(await slider.evaluate(el => el.isConnected && el.value==='4'));
    await page.waitForTimeout(950);
    await shot('tuning');
    const save = await storage();
    const preview = await page.locator('#garage-perf-strip').textContent();
    await click('#btn-garage-test-drive');
    await page.waitForSelector('#drive-back');
    await page.keyboard.down('w');
    await page.waitForTimeout(650);
    await page.keyboard.up('w');
    assert.notEqual(bay,await shot('drive'));
    await click('#drive-nitro');
    await click('#drive-reset');
    await click('#drive-back');
    await page.waitForSelector('#garage-perf-strip');
    assert.equal(await page.locator('#garage-perf-strip').textContent(),preview);
    assert.equal(await page.inputValue('#tune-finalDrive'),'4');
    assert.deepEqual(await storage(),save);
    await click('#btn-garage-buy-preview');
    await page.waitForSelector('.garage-toast');
    assert.deepEqual(await storage(),save);
    await click('#btn-garage-revert-preview');
    await click('[data-mode=performance]');
    await click('[data-part=street-ecu]');
    await click('[data-mode=aero]');
    await click('.garage-spoiler-card:nth-child(2)');
    await click('#btn-garage-buy-preview');
    const paid = await storage();
    const mech = JSON.parse(paid.neon_apex_perf_v1).byCar['apex-v12'];
    const look = JSON.parse(paid.neon_apex_cosmetics_v2).byCar['apex-v12'];
    const account = JSON.parse(paid.neon_apex_economy_v1);
    assert.equal(mech.engine, 'street-ecu');
    assert.notEqual(look.spoiler, 'stock');
    assert.ok(account.ownedByCar['apex-v12'].includes('spoiler:' + look.spoiler));
    assert.ok(account.ownedByCar['apex-v12'].includes('engine:street-ecu'));
    await click('#btn-garage-close');
    await page.keyboard.press('F9');
    await page.waitForSelector('#dev-apex-lab-panel');
    await click('[data-tab="vehicle"]');
    await page.waitForTimeout(600);
    await shot('lab');
    assert.equal(await page.locator('#dlab-car-dock .dlab-dock-car').count(), 5);
    for (const sub of ['aero','wheels','paint','effects','pose']) {
      await click('[data-subtab="'+sub+'"]');
      assert.equal(await page.locator('#dlab-perf-card .dlab-perf-row').count(), 5);
      assert.equal(await page.locator('#dlab-perf-card .dlab-perf-bar').count(), 5);
      assert.ok(await page.locator('#dlab-body').evaluate(el => {
        const head = el.querySelector('.dlab-sticky-actions');
        el.scrollTop = el.scrollHeight;
        const visible = head.getBoundingClientRect().top >= el.getBoundingClientRect().top - 1;
        el.scrollTop = 0;
        return visible;
      }));
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
