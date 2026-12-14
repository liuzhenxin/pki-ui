import { expect, test } from '@playwright/test';
import { compileScript, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

test('review reporting allows disabled drafts and reopens with the saved configuration', async ({ page }) => {
  const filename = 'src/views/ra/notification/ReviewReportingSettings.vue';
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'review-reporting-test', inlineTemplate: true });
  const compiled = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;

  await page.setContent('<div id="app"></div>');
  await page.addStyleTag({ path: 'node_modules/element-plus/dist/index.css' });
  await page.addScriptTag({ path: 'node_modules/vue/dist/vue.global.prod.js' });
  await page.addScriptTag({ path: 'node_modules/element-plus/dist/index.full.min.js' });
  await page.evaluate((source) => {
    const browser = window as any;
    const state = {
      enabled: false,
      endpoint: '',
      intervalMinutes: '5',
      standard: true,
      publicLedger: false,
      sourceId: '',
      authenticationConfigured: false
    };
    const modules: Record<string, unknown> = {
      vue: browser.Vue,
      'element-plus': browser.ElementPlus,
      '@/api/ra/reviewReporting': {
        getReviewReporting: async () => ({ data: { ...state } }),
        saveReviewReporting: async (change: object) => {
          browser.reportingChange = change;
          Object.assign(state, change);
          return { data: { ...state } };
        }
      }
    };
    const exports: Record<string, any> = {};
    new Function('require', 'exports', source)((name: string) => modules[name], exports);
    browser.Vue.createApp(exports.default).use(browser.ElementPlus).mount('#app');
  }, compiled);

  const open = page.getByRole('button', { name: '审核积压上报设置' });
  await open.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('OPS 上报配置', { exact: true })).toBeVisible();
  await expect(dialog.getByText('未配置', { exact: true })).toHaveCount(2);
  const interval = dialog.getByRole('textbox', { name: '上报间隔' });
  await expect(interval).toHaveValue('5');
  const endpoint = dialog.getByPlaceholder('输入服务端信任的 OPS 上报地址');
  await endpoint.fill('http://ops.example.test:5050/api/v1/alert/ra-review-backlog');
  for (const invalid of ['0', '-1', '0.01', '1.5']) {
    await interval.fill(invalid);
    await dialog.getByRole('button', { name: '保存' }).click();
    await expect(page.getByText('上报间隔必须为至少 1 分钟的整数').last()).toBeVisible();
    expect(await page.evaluate(() => Reflect.get(window, 'reportingChange'))).toBeUndefined();
  }
  await interval.fill('1');
  await dialog
    .locator('.el-switch')
    .filter({ has: page.getByRole('switch', { name: '上报录入证书待审' }) })
    .click();
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'reportingChange')))
    .toEqual({
      enabled: false,
      endpoint: 'http://ops.example.test:5050/api/v1/alert/ra-review-backlog',
      intervalMinutes: 1,
      standard: true,
      publicLedger: true
    });

  await open.click();
  await expect(interval).toHaveValue('1');
  await expect(dialog.getByRole('switch', { name: '上报录入证书待审' })).toHaveAttribute('aria-checked', 'true');
  await dialog
    .locator('.el-switch')
    .filter({ has: page.getByRole('switch', { name: '启用上报' }) })
    .click();
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(page.getByText('请在 RA 服务端配置 OPS 来源标识及 OAuth2 机器身份')).toBeVisible();
  await expect(dialog).toBeVisible();
});
