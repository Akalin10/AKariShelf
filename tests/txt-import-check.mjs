import { webkit, chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const engine = process.argv.includes('--chromium') ? 'chromium' : 'webkit';
const browser = await (engine === 'webkit' ? webkit : chromium).launch({
  headless: true,
  ...(engine === 'chromium' ? { channel: 'msedge' } : {}),
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
const checks = [];
page.on('pageerror', (e) => errors.push(e.message));
const ok = (msg) => {
  checks.push(msg);
  console.log('PASS', msg);
};

const utf8Novel = [
  '作者：测试作者',
  '',
  '序章 启程',
  '清晨的微风拂过书桌，窗外的光落在纸页上。'.repeat(6),
  '',
  '第一章 初遇',
  '星光沿着海岸线铺开，远处的灯塔缓缓亮起。'.repeat(18),
  '',
  '第二章 归途',
  '夜色渐深，书页翻动时发出轻柔的声响。'.repeat(16),
].join('\n');

const plainTxt = Array.from({ length: 40 }, (_, i) => `第 ${i + 1} 段：没有章节标题的纯文本小说内容也会被正确分章并保持阅读位置。`).join('\n');

const utf8File = fileURLToPath(new URL('txt-utf8.txt', import.meta.url));
const plainFile = fileURLToPath(new URL('txt-plain.txt', import.meta.url));

try {
  await fs.writeFile(utf8File, utf8Novel, 'utf8');
  await fs.writeFile(plainFile, plainTxt, 'utf8');

  await page.goto('http://127.0.0.1:5173/');
  await page.locator('input[type=file]').setInputFiles(utf8File);
  await page.locator('.book-card-main').filter({ hasText: 'txt-utf8' }).waitFor();

  const meta = await page.evaluate(async () => {
    const db = await import('/src/lib/db.ts');
    const books = await db.listBooks();
    return books.find((b) => b.title === 'txt-utf8');
  });
  assert(meta, 'UTF-8 TXT book saved to IndexedDB');
  assert.equal(meta.author, '测试作者');
  assert.equal(meta.chapters.length, 3);
  assert.equal(meta.chapters[1].title, '第一章 初遇');
  ok('UTF-8 TXT parses author and chapter headings accurately');

  await page.locator('.book-card-main').filter({ hasText: 'txt-utf8' }).click();
  const frame = page.frameLocator('iframe[title="EPUB 正文"]');
  await frame.locator('h1').filter({ hasText: '序章 启程' }).waitFor();
  await page.getByRole('button', { name: '目录', exact: true }).click();
  await page.locator('.toc-panel button').filter({ hasText: '第一章 初遇' }).click();
  await frame.locator('h1').filter({ hasText: '第一章 初遇' }).waitFor();
  await page.waitForTimeout(300);

  // Switch to scroll mode and back to ensure TXT works across both layouts
  await page.getByRole('button', { name: '阅读设置', exact: true }).click();
  await page.getByRole('button', { name: '滚动', exact: true }).click();
  await page.locator('.sheet-backdrop').click({ position: { x: 2, y: 2 } });
  await page.frameLocator('iframe[title="EPUB 正文 2"]').locator('h1').filter({ hasText: '第一章 初遇' }).waitFor();
  ok('TXT book opens, switches chapters via TOC, and renders in both paged and scroll layouts');

  await page.getByRole('button', { name: '返回书架' }).click();
  await page.locator('input[type=file]').setInputFiles(plainFile);
  await expect.poll(() => page.locator('.book-card-main').count()).toBe(2);
  await page.locator('.book-card-main').filter({ hasText: 'txt-plain' }).click();
  await page.frameLocator('iframe[title="EPUB 正文 1"]').locator('p').first().waitFor();
  ok('TXT without chapter headings imports and renders cleanly');

  assert.deepEqual(errors, []);
} finally {
  await fs.rm(utf8File, { force: true });
  await fs.rm(plainFile, { force: true });
  await fs.writeFile(new URL(`txt-import-${engine}-results.json`, import.meta.url), JSON.stringify({ engine, checks, errors }, null, 2));
  await browser.close();
}
