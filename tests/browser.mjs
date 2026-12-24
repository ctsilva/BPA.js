/**
 * @module BrowserTest
 * Uses the built demo in Chrome, sample by sample, and saves screenshots to `.cache/`.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const b = await chromium.launch({
  channel: existsSync('/Applications/Google Chrome.app') ? 'chrome' : undefined,
  args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader'],
});
const p = await b.newPage({ viewport: { width: 1280, height: 850 } });
const errors = [];
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.log(e.message);
});
p.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 250));
});
mkdirSync('.cache', { recursive: true });
try {
  await p.goto(pathToFileURL(resolve('dist/bpa.html')).href);
  async function done(name) {
    await p.waitForFunction(() => ['Complete', 'Error'].includes(document.getElementById('status').textContent), null, {
      timeout: 18000,
    });
    await p.waitForTimeout(250);
    console.log(
      name,
      await p.locator('.metrics').innerText(),
      (await p.locator('#message').textContent()).slice(0, 260),
    );
    await p.screenshot({ path: '.cache/' + name + '.png' });
    assert.equal(await p.locator('#message').isVisible(), false);
    assert.ok(await p.locator('#save').isEnabled());
  }
  await done('start');
  if ((await p.locator('#title').textContent()) === 'Stanford bunny')
    assert.equal(await p.locator('#faces').textContent(), '71,487');
  const viewport = p.locator('#view');
  const before = await viewport.screenshot();
  for (const id of ['floor', 'box', 'smooth']) {
    await p.click('#' + id);
    await p.waitForTimeout(100);
    const changed = await viewport.screenshot();
    assert.ok(!before.equals(changed), id + ' should change the render');
    await p.click('#' + id);
    await p.waitForTimeout(100);
    assert.ok(before.equals(await viewport.screenshot()), id + ' should restore the render');
  }
  const download = p.waitForEvent('download');
  await p.click('#save');
  assert.match((await download).suggestedFilename(), /\.obj$/);
  for (const mode of ['points', 'wire', 'surface']) {
    await p.click('[data-mode=' + mode + ']');
    await p.waitForTimeout(100);
    assert.equal(await p.getAttribute('[data-mode=' + mode + ']', 'aria-pressed'), 'true');
  }
  await p.click('#play');
  await p.waitForTimeout(320);
  await p.click('#play');
  assert.ok(+(await p.inputValue('#progress')) < 1000);
  await p.locator('#progress').press('End');
  await p.mouse.move(600, 300);
  await p.mouse.down();
  await p.mouse.move(720, 360);
  await p.mouse.up();
  await p.click('#plus');
  await p.click('#fit');
  await p.selectOption('#color', '1');
  await p.click('#overlay');
  await p.click('#multi');
  await p.locator('#radius').press('ArrowLeft');
  await p.locator('#radius').press('ArrowLeft');
  await done('adjusted');
  await p.click('#reset');
  await p.click('#overlay');
  await done('reset');
  for (let i = 1; i < (await p.locator('#source option').count()); i++) {
    await p.selectOption('#source', { index: i });
    await done('scene' + i);
    if ((await p.locator('#title').textContent()) === 'Stanford bunny · raw scans') {
      assert.equal(await p.locator('#count').textContent(), '362,272');
      assert.equal(await p.locator('#radiusText').textContent(), '1.25 mm');
      assert.equal(await p.locator('#faces').textContent(), '323,934');
      assert.equal(await p.locator('#edges').textContent(), '806');
      const obj = p.waitForEvent('download');
      await p.click('#save');
      await (await obj).saveAs('.cache/bunny-raw.obj');
    }
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(250);
  await p.screenshot({ path: '.cache/mobile.png', fullPage: true });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
