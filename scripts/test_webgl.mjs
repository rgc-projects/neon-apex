// Optional local QA: npm run dev, then node scripts/test_webgl.mjs [Playwright package path].
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright');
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
    await page.goto('http://localhost:5173/');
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
    await page.locator('.garage-swatch-card.locked').first().click();
    await page.locator('.garage-toast').waitFor();
    await shot('garage');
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
    if (!mobile) {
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
      await page.locator('.dlab-car-card').filter({ hasText: 'VALKYRIE-GT' }).click();
      await page.click('[data-bg=light]');
      await page.click('#dlab-top-nobloom');
      await click('存 B');
      await click('A↔B');
      assert.ok(await page.locator('[data-bg=dark].active').isVisible());
      await click('A↔B');
      assert.equal(await fov.inputValue(), fovA);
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
      for (const label of ['100× 换翼压测', '25× 换车压测', '15组合巡检']) {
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
      await page.getByText('低画质', { exact: true }).click();
      await page.click('#dlab-top-nobloom');
      assert.equal(await page.locator('#dlab-top-nobloom.accent').count(), 0);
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
