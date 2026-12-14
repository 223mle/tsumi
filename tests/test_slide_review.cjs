// node tests/test_slide_review.cjs （Playwright の Chromium と uv を使用。生成モデルは呼ばない）
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');

test('ローカルの比較画面で版とページを切り替え、指摘した画像を書き出す', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH});
  t.after(async () => {
    await browser.close();
    fs.rmSync(tmp, {recursive: true, force: true});
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e));
  page.on('requestfailed', req => errors.push(req.url()));
  const config = path.join(tmp, 'config.json');
  fs.writeFileSync(config, JSON.stringify({
    name: 'fixture', cases: {weekly: {name: '週次報告'}}, deck: ['*.pdf'],
    variants: '.', place: {}, fixtures: '.'
  }));
  const runs = path.join(tmp, 'runs');
  for (const variant of ['v0', 'v1', 'v2']) {
    const dir = path.join(runs, variant, 'weekly_r1');
    fs.mkdirSync(dir, {recursive: true});
    const record = {variant, case: 'weekly', tag: 'r1', skill_used: true,
      cost_usd: variant === 'v0' ? 0 : 1, turns: variant === 'v0' ? null : 2};
    fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify(record));
    await page.setContent('<p style="font-size:20pt">Title</p>' +
      (variant === 'v1' ? '' : '<p style="break-before:page">Content</p>'));
    await page.pdf({path: path.join(dir, 'deck.pdf'), width: '960px', height: '540px'});
    if (variant === 'v2') {
      const other = path.join(runs, variant, 'weekly_r2');
      const repeat = {...record, tag: 'r2', finished_at: '2026-01-01T10:00:00', wall_sec: 150, cost_usd: 2.5, output_tokens: 12345};
      fs.mkdirSync(other);
      fs.writeFileSync(path.join(other, 'metrics.json'), JSON.stringify(repeat));
      fs.copyFileSync(path.join(dir, 'deck.pdf'), path.join(other, 'deck.pdf'));
    }
  }
  const build = () => execFileSync('uv', ['run', path.resolve(__dirname, '../skills/slide-skill-compare/scripts/report.py'), config],
    {env: {...process.env, SLIDE_COMPARE_RUNS: runs}});
  build();
  await page.goto(pathToFileURL(path.join(tmp, 'report', 'index.html')).href);
  const left = page.locator('.panel').first(), right = page.locator('.panel').last();
  assert.equal(await page.locator('#scope').textContent(), '1 案件　/　3 版');
  assert.match(await right.locator('img').getAttribute('src'), /v2_weekly_r2\/p01/);
  assert.deepEqual(await right.locator('.run-info span').allTextContents(), ['2ページ', '150 秒', '$2.50', '2 ターン', '出力 12,345 トークン']);
  assert.deepEqual(await left.locator('.run-info span').allTextContents(), ['2ページ', '$0.00']);
  assert.match(await right.locator('.summary').innerText(), /5字/);
  await right.locator('.info select').selectOption({index: 1});
  assert.match(await right.locator('img').getAttribute('src'), /p02/);
  assert.match(await right.locator('.summary').innerText(), /7字/);
  await right.locator('textarea').fill('2枚目の本文');
  await page.locator('#align').click();
  assert.equal(await right.locator('textarea').inputValue(), '');
  assert.match(await right.locator('.summary').innerText(), /5字/);
  await left.locator('[data-overall]').click();
  await left.locator('textarea').fill('全体への指摘');
  await page.locator('#type').click();
  await left.locator('.fonts button').first().click();
  assert.ok(await left.locator('rect').count() > 0);
  await right.locator('.preview').click();
  await page.locator('#viewer textarea').press('Alt+ArrowRight');
  assert.equal(await page.locator('#viewer textarea').inputValue(), '2枚目の本文');
  await page.keyboard.press('Escape');
  await page.reload();
  assert.equal(await page.locator('#count').innerText(), '2');
  await page.locator('[data-view=overview]').click();
  assert.equal(await page.locator('#overview .missing').count(), 1);
  assert.deepEqual(await page.locator('.column-title').last().locator('.run-info span').allTextContents(),
    ['2ページ', '150 秒', '$2.50']);
  await page.locator('[data-view=metrics]').click();
  assert.doesNotMatch(await page.locator('#charts').innerText(), /NaN|Infinity/);
  assert.equal(await page.locator('.chart').nth(1).locator('.bar-row').count(), 2);
  const download = page.waitForEvent('download');
  await page.locator('#save').click();
  const {entries} = JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'));
  assert.equal(entries[0].overall, '全体への指摘');
  assert.equal(entries[1].pages[0].page, 2);
  assert.equal(entries[1].tag, 'r2');
  assert.equal(entries[1].run, '2026-01-01T10:00:00');
  assert.equal(entries[1].cost_usd, undefined);
  assert.ok(fs.existsSync(entries[1].pages[0].image));
  // ユーザーのクリップボードを変更せず、手動コピー欄で Markdown を確認する。
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {value: undefined}));
  await page.locator('#copy').click();
  const md = await page.locator('#fallback textarea').inputValue();
  assert.ok(md.includes(entries[1].run));
  assert.ok(md.includes(entries[1].pages[0].image));
  assert.ok(md.includes(entries[0].overall));
  await page.locator('#fallback button').click();
  await page.setViewportSize({width: 760, height: 800});
  await page.locator('[data-view=compare]').click();
  const slides = await page.locator('#compare .preview').evaluateAll(els => els.map(el => el.getBoundingClientRect().top));
  assert.equal(slides[0], slides[1]);
  await page.setViewportSize({width: 360, height: 780});
  await page.locator('#sides button').last().click();
  assert.ok(await right.isVisible() && !await left.isVisible());
  const title = await page.locator('h1').boundingBox();
  const toolbar = await page.locator('.toolbar').boundingBox();
  assert.ok(title.y + title.height <= toolbar.y);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // 同じ版・案件・回を再実行した場合、その回の古い指摘だけを外す。
  const file = path.join(runs, 'v2/weekly_r2/metrics.json');
  const row = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({...row, finished_at: '2026-01-01T11:00:00'}));
  build();
  await page.reload();
  await page.locator('[data-view=notes]').click();
  assert.deepEqual(await page.locator('.comment span').allTextContents(), ['全体への指摘']);
  assert.deepEqual(errors, []);
});
