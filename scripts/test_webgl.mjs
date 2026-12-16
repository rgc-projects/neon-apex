// Optional local QA: set QA_PORT to the actual dev port (default 5174).
// node scripts/test_webgl.mjs [Playwright package path]
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright');
const port = process.env.QA_PORT || '5174';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
try {
  for (const [width, height] of [[915, 412], [390, 844], [1280, 800]]) {
    const mobile = width < 1000;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'zh-CN' });
    page.on('pageerror', e => { errors.push(e.message); console.error(e); });
    page.on('console', msg => {
      if (msg.type() === 'error' || /WebGL.*(INVALID|error)/i.test(msg.text())) {
        errors.push(msg.text());
        console.error(msg.text().slice(0, 180));
      }
    });
    const shot = name => page.screenshot({ path: `releases/qa240/${width}-${name}.png` });
    await page.addInitScript(() => {
      localStorage.setItem('neon_apex_privacy_consent_v1', 'accepted');
      localStorage.setItem('neon_apex_lang', 'zh');
    });
    await page.goto(`http://localhost:${port}/`);
    await page.waitForSelector('#boot-splash', { state: 'detached', timeout: 90000 });
    const pixels = () => page.locator('#game-canvas').evaluate(canvas => new Promise(resolve => {
      const copy = document.createElement('canvas');
      copy.width = 80; copy.height = 45;
      const ctx = copy.getContext('2d');
      const sample = () => {
        ctx.drawImage(canvas, 0, 0, 80, 45);
        const data = ctx.getImageData(0, 0, 80, 45).data;
        const colors = new Set();
        let hash = 0;
        for (let i = 0; i < data.length; i += 4) {
          colors.add(data[i]);
          hash = (31 * hash + data[i]) | 0;
        }
        if (colors.size < 10) requestAnimationFrame(sample);
        else resolve({ colors: colors.size, hash });
      };
      requestAnimationFrame(sample);
      setTimeout(() => resolve(null), 12000);
    }));
    const a = await pixels();
    await shot('menu');
    await page.click('#btn-open-garage');
    assert.equal(await page.locator('#menu-overlay[inert]').count(), 1);
    assert.ok(await page.locator('#menu-overlay').isHidden());
    await page.click('[data-mode=paint]');
    await page.locator('.garage-swatch-card.locked').first().click();
    await page.locator('.garage-toast').waitFor();
    await shot('garage');
    const bar = page.locator('#garage-cam-bar');
    const bounds = await bar.boundingBox();
    const drawer = await page.locator('.garage-drawer').boundingBox();
    assert.ok(bounds && drawer && bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
    assert.ok(bounds.x >= drawer.x + drawer.width || bounds.y + bounds.height <= drawer.y);
    assert.equal(await bar.locator('[data-garage-bg=bay].active').count(), 1);
    for (const mode of ['dark', 'light', 'track', 'bay']) {
      const selector = '[data-garage-bg=' + mode + ']';
      await bar.locator(selector).click();
      assert.equal(await bar.locator(selector + '.active').count(), 1);
      assert.ok(await pixels(), 'Blank garage: ' + mode);
      if (mode === 'dark') await shot('garage-dark');
    }
    const b = await pixels();
    assert.ok(a && b && a.hash !== b.hash, 'WebGL buffer is blank or static');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    console.log(width, height, a, b, 'errors:', errors.length);
    await page.click('#btn-garage-close');
    if (!mobile) await page.click('[data-laps="2"]');
    const routeText = await page.locator('#launch-sub').textContent();
    await page.keyboard.press('F9');
    await page.waitForSelector('#dev-apex-lab-panel');
    await shot('studio');
    assert.equal(await page.locator('[data-bg=bay].active').count(), 1);
    if (!mobile) {
      const canvas = page.locator('#game-canvas');
      const loseContext = await canvas.evaluate(el => {
        const ext = el.getContext('webgl2')?.getExtension('WEBGL_lose_context');
        if (!ext) return false;
        el.addEventListener('webglcontextlost', () => {
          setTimeout(() => ext.restoreContext(), 150);
        }, { once: true });
        ext.loseContext();
        return true;
      });
      if (loseContext) {
        await page.waitForSelector('#webgl-lost-overlay', { state: 'visible' });
        await page.waitForSelector('#webgl-lost-overlay', { state: 'hidden' });
        assert.ok(await pixels(), 'Blank restored studio');
        await page.click('[data-bg=track]');
        assert.ok(await pixels(), 'Blank restored track');
        await page.click('[data-bg=bay]');
        console.log('[PASS] context restore, studio and track buffers');
      }
      const store = () => page.evaluate(() => localStorage.getItem('neon_apex_cosmetics_v2'));
      const baseline = await store();
      const input = page.locator('#dlab-cmd-input');
      await page.keyboard.press('Control+k');
      await input.pressSequentially('wasd phantom');
      assert.equal(await input.inputValue(), 'wasd phantom');
      await input.fill('phntm');
      assert.match(await page.locator('.dlab-cmd-item.selected').innerText(), /PHANTOM/i);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+k');
      assert.equal(await input.inputValue(), '');
      const selected = page.locator('.dlab-cmd-item.selected');
      await input.press('ArrowDown');
      assert.equal(await selected.getAttribute('data-idx'), '1');
      await input.press('ArrowUp');
      assert.equal(await selected.getAttribute('data-idx'), '0');
      await input.fill('jump');
      await input.press('Enter');
      const hud = page.locator('#dev-apex-live-hud');
      await hud.waitFor();
      assert.equal(await hud.getAttribute('data-racers'), '1');
      await page.keyboard.press('r');
      await hud.locator('[data-pg-zone=jump].active').waitFor();
      await hud.locator('[data-pg-zone=drag]').click();
      await hud.locator('[data-pg-zone=drag].active').waitFor();
      await page.keyboard.down('w');
      await hud.locator('.dlab-pg-timer-status.running').waitFor();
      await page.waitForFunction(() => Number(document.querySelector('#dlab-live-nums b')?.textContent) > 60);
      await hud.locator('#dlab-pg-timer-rst').click();
      await hud.locator('.dlab-pg-timer-status.idle').waitFor();
      await page.keyboard.up('w');
      await page.keyboard.press('5');
      await hud.locator('[data-pg-zone=jump].active').waitFor();
      await page.keyboard.press('Tab');
      await hud.locator('[data-pg-kit=grip]').click();
      assert.equal(await hud.locator('[data-pg-mul]').count(), 7);
      const initialCar = await hud.locator('[data-pg-car].active').getAttribute('data-pg-car');
      const nextCar = initialCar === '1' ? '2' : '1';
      const swap = index => hud.locator('[data-pg-car="' + index + '"]').click();
      await swap(nextCar);
      assert.equal(await hud.locator('[data-pg-car].active').getAttribute('data-pg-car'), nextCar);
      assert.equal(await hud.locator('[data-pg-mul=cruiseMul]').inputValue(), '0.975');
      await hud.locator('[data-pg-look=spoiler][value=gt-carbon]').click();
      await hud.locator('[data-pg-ug]:not([data-pg-ug=off])').first().click();
      assert.equal(await store(), baseline);
      await swap(initialCar);
      assert.equal(await hud.locator('[data-pg-look=spoiler][value=stock].active').count(), 1);
      await swap(nextCar);
      assert.equal(await hud.locator('[data-pg-look=spoiler][value=gt-carbon].active').count(), 1);
      assert.ok(await pixels());
      await shot('practice');
      await page.keyboard.press('F9');
      await page.waitForSelector('#dev-apex-lab-panel');
      assert.equal(await store(), baseline);
      console.log('[PASS] palette input, zone selection, solo practice, hot swap, isolated cosmetics');
      await page.click('[data-subtab=aero]');
      const wings = page.locator('#dlab-body [data-section=aero]');
      await wings.locator('.dlab-sec-toggle').click();
      await page.click('#dlab-dock-hotspots');
      await page.click('[data-hotspot=wing]');
      await wings.locator('button').nth(1).click();
      assert.ok(await wings.locator('button').nth(1).evaluate(el => el.classList.contains('active')));
      await page.click('#dlab-undo');
      assert.ok(await wings.locator('button').first().evaluate(el => el.classList.contains('active')));
      await page.click('#dlab-redo');
      assert.ok(await wings.locator('button').nth(1).evaluate(el => el.classList.contains('active')));
      await page.click('#dlab-undo');
      await page.click('[data-ts="0.5"]');
      const downloads = [];
      page.on('download', file => downloads.push(file));
      const click = name => page.getByRole('button', { name, exact: true }).click();
      await page.click('[data-bg=dark]');
      await click('存 A');
      const fov = page.locator('#dlab-fov-slider');
      const fovA = await fov.inputValue();
      await fov.focus();
      await page.keyboard.press('ArrowRight');
      const fovB = await fov.inputValue();
      assert.notEqual(fovA, fovB);
      await page.locator('#dlab-car-dock .dlab-car-card').filter({ hasText: 'VALKYRIE-GT' }).click();
      await page.click('[data-bg=light]');
      await page.click('#dlab-top-nobloom');
      await click('存 B');
      await click('A↔B');
      assert.ok(await page.locator('[data-bg=dark].active').isVisible());
      await click('A↔B');
      assert.equal(await fov.inputValue(), fovA);
      assert.equal(await page.locator('#dlab-dock-hotspots.active').count(), 1);
      assert.equal(await page.locator('[data-ts="0.5"].active').count(), 1);
      await page.click('#dlab-dock-hotspots');
      await page.click('[data-ts="1"]');
      await click('切 B');
      assert.equal(await fov.inputValue(), fovB);
      assert.ok(await page.locator('[data-bg=light].active').isVisible());
      await click('↓ PNG + JSON');
      await page.click('[data-bg=track]');
      await page.click('#dlab-top-nobloom');
      await click('切 A');
      await page.click('[data-bg=track]');
      assert.equal(downloads.length, 3);
      for (const file of downloads) {
        const path = `releases/qa240/${file.suggestedFilename().replace(/apex-\d+/, 'comparison')}`;
        await file.saveAs(path);
        const bytes = await readFile(path);
        if (path.endsWith('.json')) {
          const { images: [a, b] } = JSON.parse(bytes);
          assert.notEqual(a.carId, b.carId);
          assert.deepEqual(a.camera.position, b.camera.position);
          assert.equal(a.camera.fov, b.camera.fov);
          console.log('A/B export', a.carId, b.carId, a.backdrop, b.backdrop, a.camera.fov);
        } else assert.ok(bytes.length > 25000 && bytes.toString('ascii', 1, 4) === 'PNG');
      }
      await page.click('[data-tab=socket]');
      await page.getByText('五车巡检', { exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('#dlab-body table').length === 5, null, { timeout: 120000 });
      const report = page.locator('#dlab-body section').first();
      console.log(await report.innerText());
      assert.equal((await report.innerText()).match(/· 通过 FL FR RL RR/g)?.length, 5);
      await shot('audit');
      for (const label of ['100× 换件压测', '25× 换车压测', '25× 组合巡检']) {
        await report.getByText(label).click();
        await page.locator('#dev-apex-lab-panel:not([inert])').waitFor({ timeout: 120000 });
        const status = await report.getByText('释放事件').innerText();
        console.log(status);
        assert.ok(status.startsWith('通过'));
      }
      await page.click('#dlab-top-lang');
      for (const id of ['vehicle', 'dyno', 'vfx-audio', 'socket', 'scene']) {
        await page.click(`[data-tab=${id}]`);
        assert.doesNotMatch(await page.locator('#dev-apex-lab-panel').innerText(), /[\u4e00-\u9fff]/);
      }
      await page.click('#dlab-top-lang');
      await page.click('[data-tab=dyno]');
      await page.locator('#dlab-body').getByText('弯道抓地', { exact: true }).click();
      const cruise = page.locator('#dlab-body .dlab-slider').first();
      const range = cruise.locator('input[type=range]');
      assert.equal(await range.inputValue(), '0.975');
      await cruise.locator('b').click();
      const inline = cruise.locator('.dlab-inline-num');
      await inline.fill('');
      await inline.press('Enter');
      assert.equal(await range.inputValue(), '0.975');
      await range.dispatchEvent('wheel', { shiftKey: true, deltaY: -1 });
      assert.equal(await range.inputValue(), '0.976');
      await cruise.locator('span').dblclick();
      assert.equal(await range.inputValue(), '1');
      await page.getByText('携当前参数', { exact: false }).click();
      await page.waitForSelector('#dlab-live-back');
      await page.keyboard.press('F9');
      assert.ok(await page.locator('#dev-apex-lab-panel').isHidden());
      assert.ok(await page.locator('#dev-apex-lab-pill').isHidden());
      await page.click('#dlab-live-back');
      await page.waitForSelector('#dev-apex-lab-panel');
      await page.click('[data-bg=dark]');
      await page.click('[data-tab=scene]');
      await page.locator('#dlab-body section').first().getByRole('button').nth(1).click();
      await page.getByText('黄金日落').click();
      await page.click('[data-bg=light]');
      const quality = page.locator('#dlab-body > section').nth(3);
      if (await quality.evaluate(el => el.classList.contains('collapsed'))) {
        await quality.locator('.dlab-sec-toggle').click();
      }
      await page.getByText('低画质', { exact: true }).click();
      assert.ok(await quality.locator('input[data-precision-ready="1"]').first().isVisible());
      const exposure = quality.locator('input[type=range]').first();
      const prior = await exposure.inputValue();
      await exposure.press('ArrowRight');
      const changed = await exposure.inputValue();
      assert.notEqual(changed, prior);
      await page.click('#dlab-undo');
      assert.equal(await exposure.inputValue(), prior);
      await page.click('#dlab-redo');
      assert.equal(await exposure.inputValue(), changed);
      await page.click('#dlab-top-nobloom');
      assert.equal(await page.locator('#dlab-top-nobloom.accent').count(), 0);
      assert.equal(await store(), baseline);
    }
    await page.keyboard.press('F9');
    assert.equal(await page.locator('#menu-overlay[inert]').count(), 0);
    assert.equal(await page.locator('#launch-sub').textContent(), routeText);
    if (!mobile) assert.equal(await page.locator('[data-laps="2"].active').count(), 1);
    await shot('restored');
    if (!mobile) {
      for (const category of ['逆向', '分段']) {
        await page.locator('.cat-chip:visible').filter({ hasText: category }).first().click();
        await page.locator('.track-card.compact-row').first().click();
        const selected = page.locator('.track-card.compact-row.selected');
        const id = await selected.getAttribute('data-track-id');
        if (category === '逆向') await page.click('[data-laps="2"]');
        const launch = await page.locator('#launch-sub').textContent();
        await page.click('#dev-apex-lab-pill');
        await page.click('[data-tab=scene]');
        await page.click('[data-bg=dark]');
        await page.locator('#dlab-body section').first().getByRole('button').nth(1).click();
        await page.click('[data-bg=light]');
        await page.click('#dlab-top-close');
        assert.equal(await selected.getAttribute('data-track-id'), id);
        assert.equal(await page.locator('#launch-sub').textContent(), launch);
        console.log('Restored:', id, launch);
      }
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
