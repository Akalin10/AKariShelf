import { webkit, chromium } from '@playwright/test';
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

const badFile = fileURLToPath(new URL('invalid-book.pdf', import.meta.url));

try {
  // Seed legacy v1 settings to verify backward data compatibility
  await page.goto('http://127.0.0.1:5173/');
  await page.evaluate(() => {
    localStorage.setItem('akarishelf-settings-v1', JSON.stringify({ fontSize: 21, appearance: 'light' }));
  });
  await page.reload();

  // Verify empty onboarding guidance
  await page.getByRole('heading', { name: '欢迎使用 AKariShelf' }).waitFor();
  assert(await page.getByRole('button', { name: '导入第一本书' }).isVisible());
  ok('Empty shelf shows first-run onboarding guidance and primary import CTA');

  // Verify unsupported file error and dismissible banner
  await fs.writeFile(badFile, 'not a book', 'utf8');
  await page.locator('input[type=file]').setInputFiles(badFile);
  const alertBanner = page.getByRole('alert');
  await alertBanner.waitFor();
  assert((await alertBanner.textContent())?.includes('不支持的文件格式'));
  await page.getByRole('button', { name: '关闭提示' }).click();
  assert.equal(await page.getByRole('alert').count(), 0);
  ok('Unsupported file shows clear error banner and can be dismissed');

  // Verify legacy settings migration and About & Privacy panel
  await page.getByRole('tab', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: /关于与隐私/ }).click();
  assert((await page.textContent('.global-settings'))?.includes('v1.0.0'));
  assert((await page.textContent('.global-settings'))?.includes('MIT License'));
  ok('About & Privacy page renders live version and license summary');

  await page.getByRole('button', { name: '返回设置' }).click();
  await page.getByRole('button', { name: /高级设置/ }).click();
  assert((await page.textContent('.global-settings'))?.includes('21px'));
  ok('Legacy akarishelf-settings-v1 user preferences migrate cleanly');

  // Verify HTTPS enforcement for remote translation endpoints
  await page.getByRole('button', { name: '返回设置' }).click();
  await page.getByRole('button', { name: /翻译设置/ }).click();
  await page.getByLabel('API 地址').fill('http://example.com');
  await page.getByLabel('API 密钥').fill('dummy-key-value');
  await page.getByRole('button', { name: '测试连接' }).click();
  await page.locator('.test-fail').waitFor();
  assert((await page.locator('.test-fail').textContent())?.includes('HTTPS'));
  ok('Remote HTTP translation endpoints are blocked to protect API keys');

  assert.deepEqual(errors, []);
} finally {
  await fs.rm(badFile, { force: true });
  await fs.writeFile(new URL(`formalization-${engine}-results.json`, import.meta.url), JSON.stringify({ engine, checks, errors }, null, 2));
  await browser.close();
}
