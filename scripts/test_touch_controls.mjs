// Chrome integration test: node scripts/test_touch_controls.mjs [Playwright package path]
// Use real touch dispatch, not one synthetic DOM event per finger: Chrome coalesces
// two thumbs into the same changedTouches list and sends it to BOTH pads.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright');

// Mount the actual HUD, settings and input handlers without running WebGL or the physics loop.
const fixture = `<script type="module">
  import { TouchControls } from '/src/ui/TouchControls.ts';
  import { settingsManager } from '/src/settings/SettingsManager.ts';
  import '/src/ui/components/hudLayoutEditor.css';
  document.querySelector('#boot-splash').remove();
  document.querySelector('#menu-overlay').classList.remove('active');
  document.querySelector('#hud-overlay').classList.add('active');
  const controls = new TouchControls();
  settingsManager.subscribe(s => controls.applySettings(s.controls, true));
  const sample = () => {
    // Allow the existing digital steering ramp/decay to settle before checking the axis.
    let input;
    for (let i = 0; i < 12; i++) input = controls.getInput(false);
    const pressed = Array.from(document.querySelectorAll('.touch-btn.pressed'), el => el.id.slice(6)).sort();
    const dragging = document.querySelector('#touch-joystick-base').classList.contains('dragging');
    return { ...input, pressed, dragging };
  };
  const qa = window.qa = { controls, settingsManager, sample };
  window.addEventListener('touchmove', e => { if (e.changedTouches.length > 1) qa.mixed = true; });
  window.addEventListener('touchend', e => {
    if (e.touches.length === 1) qa.firstRelease = sample();
  });
</script>`;
const server = await createServer({
  server: { host: '127.0.0.1', hmr: false, watch: null },
  plugins: [{ name: 'touch-input-qa', transformIndexHtml: { order: 'pre', handler: html =>
    html.replace('<script type="module" src="/src/main.ts"></script>', fixture) } }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.qa?.controls.enabled);
  assert.equal(await page.evaluate(() => qa.controls.steerMode), 'joystick');
  const client = await page.context().newCDPSession(page);
  const send = async (kind, ...touchPoints) => {
    await client.send('Input.dispatchTouchEvent', { type: 'touch' + kind, touchPoints });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done())));
  };
  const configure = (steerMode, autoThrottle = false, garage = false) => page.evaluate(options => {
    document.body.classList.toggle('garage-driving', options.garage);
    qa.controls.resetAllInputs();
    qa.settingsManager.updateControls({ steerMode: options.steerMode, autoThrottle: options.autoThrottle });
    qa.controls.updateVisuals(null, false);
    qa.firstRelease = null;
    qa.mixed = false;
  }, { steerMode, autoThrottle, garage });
  const point = async (name, id) => {
    if (name === 'joystick') return { x: 366, y: 300, id }; // 40% from left; not the idle circle
    const rect = await page.locator('#touch-' + name).boundingBox();
    assert.ok(rect, name);
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), id };
  };
  const sample = () => page.evaluate(() => qa.sample());
  function neutral(state, context, allowNitro = false) {
    assert.equal(state.steerAxis, 0, context);
    assert.deepEqual(state.pressed, [], context);
    assert.ok(!state.dragging && !state.drift && !state.brake, context);
    if (!allowNitro) assert.equal(state.nitro, false, context);
  }
  let cases = 0;
  for (const garage of [false, true]) {
    for (const auto of [false, true]) {
      for (const steer of ['steer-left', 'steer-right', 'joystick', 'tilt']) {
        const mode = steer.startsWith('steer-') ? 'buttons' : steer;
        for (const action of auto ? ['drift', 'brake', 'nitro'] : ['drift', 'brake', 'nitro', 'gas']) {
          for (const actionFirst of [false, true]) {
            const label = JSON.stringify({ garage, auto, steer, action, actionFirst });
            await configure(mode, auto, garage);
            const a = await point(steer === 'tilt' ? 'joystick-base' : steer, actionFirst ? 2 : 1);
            const b = await point(action, actionFirst ? 1 : 2);
            const order = (a, b) => actionFirst ? [b, a] : [a, b];
            await send('Start', order(a, b)[0]);
            await send('Start', ...order(a, b));
            await send('Move', ...order({ ...a, x: a.x + (mode === 'joystick' ? 35 : 1) }, { ...b, x: b.x - 1 }));
            const during = await sample();
            await send('End');
            const { mixed, first, after } = await page.evaluate(() => ({
              mixed: qa.mixed, first: qa.firstRelease, after: qa.sample(),
            }));
            assert.ok(mixed && first, 'Missing mixed move or separate lifts: ' + label);
            const steeringKeys = mode === 'buttons' ? [steer] : [];
            assert.deepEqual(during.pressed, [...steeringKeys, action].sort(), label);
            assert.equal(during.drift, mode === 'tilt' || action === 'drift', label);
            assert.equal(during.brake, action === 'brake', label);
            assert.equal(during.nitro, action === 'nitro', label);
            if (!auto) assert.equal(during.throttle, action === 'gas' || action === 'nitro', label);
            if (mode === 'buttons') assert.equal(during.steerAxis, steer === 'steer-left' ? -1 : 1, label);
            if (mode === 'joystick') assert.ok(during.steerAxis > 0.5, label);
            assert.deepEqual(first.pressed, actionFirst ? steeringKeys : [action], label);
            assert.equal(first.steerAxis, actionFirst ? during.steerAxis : 0, label);
            assert.equal(first.drift, actionFirst ? mode === 'tilt' : action === 'drift', label);
            neutral(after, label, action === 'nitro');
            if (!auto && action !== 'nitro') assert.equal(after.throttle, false, label);
            cases++;
          }
        }
      }
    }
  }
  console.log(`[PASS] ${cases} two-thumb cases, including both lift orders and 1px coalesced moves`);

  await configure('buttons');
  const left = await point('steer-left', 1), right = await point('steer-right', 1);
  const drift = await point('drift', 2), nitro = await point('nitro', 2);
  await send('Start', left, drift);
  await send('Move', right, nitro);
  assert.deepEqual((await sample()).pressed, ['nitro', 'steer-right']);
  await send('End');
  neutral(await sample(), 'slide from drift to nitro is not a tap');
  await send('Start', left, drift);
  await send('Move', { ...nitro, id: 1 }, { ...drift, x: drift.x + 2 });
  assert.deepEqual((await sample()).pressed, ['drift', 'steer-right'], 'steering cannot acquire nitro');
  await send('Cancel');
  neutral(await sample(), 'cross-pad cancel');
  await send('Start', right, nitro);
  await send('Cancel');
  neutral(await sample(), 'cancel is not a tap');
  for (const expected of [true, false]) {
    await send('Start', nitro);
    await send('End');
    assert.equal((await sample()).nitro, expected, 'real taps still toggle nitro');
  }
  for (const mode of ['buttons', 'joystick', 'tilt']) {
    await configure(mode);
    const a = mode === 'buttons' ? right : await point(mode === 'tilt' ? 'joystick-base' : mode, 1);
    await send('Start', a, drift);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    for (const dx of [5, 30]) await send('Move', { ...a, x: a.x + dx }, { ...drift, x: drift.x - dx });
    neutral(await sample(), 'orphan moves after blur: ' + mode);
    await send('End');
  }
  await configure('buttons');
  await send('Start', right, drift);
  await page.evaluate(() => {
    for (const steerMode of ['joystick', 'buttons']) qa.settingsManager.updateControls({ steerMode });
  });
  await send('Move', { ...right, x: right.x + 1 }, { ...drift, x: drift.x - 1 });
  neutral(await sample(), 'switch modes with fingers down');
  await send('End');
  // The same contact ID may be reused after an OS interruption. Simulate an
  // omitted end and an end on an overlay; neither should leave a hold or a tap.
  const recovered = await page.evaluate(({ right, nitro }) => {
    const dispatch = (target, type, point) => {
      const touches = point ? [new Touch({ target, identifier: 0, clientX: point.x, clientY: point.y })] : [];
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: touches }));
      return qa.sample();
    };
    return [
      dispatch(document.querySelector('#touch-steer-right'), 'touchstart', right),
      dispatch(document.querySelector('#touch-nitro'), 'touchstart', nitro),
      dispatch(document.body, 'touchend'),
    ];
  }, { right, nitro });
  assert.equal(recovered[0].steerAxis, 1);
  assert.equal(recovered[1].steerAxis, 0);
  assert.equal(recovered[1].nitro, true);
  neutral(recovered[2], 'missing end with reused ID');

  // Two contacts on one button plus a third on the action arc.
  await send('Start', right, { ...right, id: 2, x: right.x + 8 }, { ...drift, id: 3 });
  assert.deepEqual((await sample()).pressed, ['drift', 'steer-right']);
  await send('End');
  neutral(await sample(), 'three fingers');
  await page.evaluate(async () => {
    const { getPresetLayout, mirrorLayoutProfile } = await import('/src/settings/TouchHudLayout.ts');
    qa.controls.setLayoutPreviewOverride(mirrorLayoutProfile(getPresetLayout('classic')));
  });
  const mirroredLeft = await point('steer-left', 1), mirroredGas = await point('gas', 2);
  assert.ok(mirroredLeft.x > mirroredGas.x);
  await send('Start', mirroredLeft, mirroredGas);
  await send('Move', { ...mirroredLeft, x: mirroredLeft.x + 2 }, { ...mirroredGas, x: mirroredGas.x - 2 });
  assert.equal((await sample()).steerAxis, -1);
  await send('End');
  neutral(await sample(), 'mirrored preview');

  // Verify live Nitro & Gas touch button labels update cleanly (never stuck at static HTML "40%").
  const labels = await page.evaluate(() => {
    const sub = () => document.querySelector('#touch-nitro .tbtn-sub')?.textContent?.trim();
    const nitroMain = () => document.querySelector('#touch-nitro .tbtn-main')?.textContent?.trim();
    const gasMain = () => document.querySelector('#touch-gas .tbtn-main')?.textContent?.trim();
    qa.controls.updateVisuals(null, true);
    const cd = { nitroMain: nitroMain(), sub: sub(), gasMain: gasMain() };
    qa.controls.updateVisuals({ nitro: 67.4, nitroLockedByDrift: false, inHyperZone: false, isSuperNitro: false, isDrifting: false, driftTier: 0 }, false);
    const mid = { nitroMain: nitroMain(), sub: sub(), gasMain: gasMain() };
    qa.controls.updateVisuals({ nitro: 100, nitroLockedByDrift: false, inHyperZone: false, isSuperNitro: true, isDrifting: false, driftTier: 0 }, false);
    const sup = sub();
    qa.controls.updateVisuals({ nitro: 50, nitroLockedByDrift: true, inHyperZone: false, isSuperNitro: false, isDrifting: true, driftTier: 2 }, false);
    const locked = sub();
    return { cd, mid, sup, locked };
  });
  assert.notEqual(labels.cd.sub, '40%', 'countdown should update nitro sub label');
  assert.notEqual(labels.cd.nitroMain, labels.mid.nitroMain, 'countdown should switch nitro main label to rev');
  assert.notEqual(labels.cd.gasMain, labels.mid.gasMain, 'countdown should switch gas main label to rev');
  assert.equal(labels.mid.sub, '67%', 'mid nitro should display live rounded percentage');
  assert.notEqual(labels.sup, '67%', 'super nitro should switch label');
  assert.notEqual(labels.locked, '67%', 'drift-locked nitro should switch label');

  assert.deepEqual(errors, []);
  console.log('[PASS] slides, cancel, nitro tap, blur, mode switch, ID reuse, three fingers, mirrored layout and live nitro/gas labels');
} finally {
  await browser?.close();
  await server.close();
}
