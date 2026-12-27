// Run against an isolated local game with TEST_SERVER_URL. Captures are outside the checkout.
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');
const url = process.env.TEST_SERVER_URL || 'http://localhost:3000';

async function run() {
  const out = mkdtempSync(join(tmpdir(), 'parasite-interface-'));
  console.log(out);
  const browser = await chromium.launch();
  try {
    const errors = [];
    for (const mobile of [false, true]) {
      const width = mobile ? 390 : 1440;
      const page = await browser.newPage({
        viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile,
        reducedMotion: mobile ? 'reduce' : 'no-preference',
      });
      page.on('pageerror', error => errors.push(error.message));
      const host = page.locator('#console-settings');
      const opener = page.locator('#btn-audio-settings');
      const theme = page.locator('#theme-select');
      const action = name => host.getByRole('button', { name, exact: true });
      const click = target => mobile ? target.tap() : target.click();
      const open = async () => {
        await click(opener);
        await host.waitFor();
        assert(await host.evaluate(h => h.contains(document.activeElement)));
        assert.equal(await host.locator('nav button').count(), 5);
        assert.equal(await theme.count(), 1);
      };
      const boot = async () => {
        await page.goto(url);
        await page.waitForFunction(() => typeof socket !== 'undefined' && socket.connected &&
          typeof loading !== 'undefined' && !loading.visible);
        await page.evaluate(() => document.fonts.ready.then(() => true));
      };
      const shot = name => page.screenshot({ path: join(out, width + '-' + name + '.png') });
      const current = () => page.evaluate(() => document.documentElement.dataset.theme);
      await boot();
      await shot('landing');
      await open();
      const initial = await theme.inputValue();
      const count = await host.locator('button,input,select').count();
      for (const name of ['Audio', 'Display', 'Controls', 'Accessibility', 'Privacy']) {
        await click(action(name));
        assert.equal(await action(name).getAttribute('aria-pressed'), 'true');
        assert.equal(await host.locator('nav [aria-pressed=true]').count(), 1);
        assert(await host.locator('section[aria-label="' + name + '"]').isVisible());
        assert(await theme.isVisible());
        assert(await host.evaluate(h => h.scrollWidth <= h.clientWidth + 1 &&
          h.querySelector('footer').getBoundingClientRect().bottom <= innerHeight));
        await shot(name);
      }
      await click(action('Audio'));
      const music = host.locator('[data-option=music]');
      const original = await music.inputValue();
      await music.focus();
      await page.keyboard.press('End');
      assert.equal(await music.getAttribute('aria-valuetext'), '100%');
      assert.equal(await music.locator('..').locator('output').textContent(), '100%');
      await click(action('Test hatch'));
      assert(await action('Test hatch').isDisabled());
      await page.waitForFunction(() => [...document.querySelectorAll('#console-settings button')]
        .some(b => b.textContent === 'Test hatch' && !b.disabled));
      await theme.selectOption('spore');
      await click(action('Controls'));
      const source = page.locator('#access-mapKey');
      const key = await source.inputValue();
      const copy = host.getByLabel('Map key', { exact: true });
      await copy.selectOption('KeyN');
      assert.equal(await source.inputValue(), 'KeyN');
      await click(action('Accessibility'));
      await host.locator('[data-option=large]').check();
      await shot('large');
      await click(action('Defaults'));
      await click(action('Cancel'));
      assert.equal(await current(), initial);
      assert.equal(await music.inputValue(), original);
      assert.equal(await source.inputValue(), key);
      await open();
      await theme.selectOption('cinder');
      await click(action('Done'));
      await boot();
      assert.equal(await current(), 'cinder');
      await open();
      await theme.selectOption('spore');
      await page.keyboard.press('Escape');
      await host.waitFor({ state: 'hidden' });
      assert.equal(await current(), 'spore');
      assert(await opener.evaluate(b => b === document.activeElement));
      await open();
      await theme.selectOption('abyss');
      await page.mouse.click(1, 1);
      await host.waitFor({ state: 'hidden' });
      assert.equal(await current(), 'abyss');
      for (let i = 0; i < 10; i++) {
        await open();
        assert.equal(await host.locator('button,input,select').count(), count);
        assert.equal(await host.locator('section:visible').count(), 1);
        assert.match(await action('Audio').evaluate(b => getComputedStyle(b).fontFamily), /Relay/);
        assert.match(await music.evaluate(b => getComputedStyle(b.parentElement).fontFamily), /Inter/);
        await click(action('Done'));
      }
      await page.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
