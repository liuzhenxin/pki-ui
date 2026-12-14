import { expect, test } from '@playwright/test';
import { compileScript, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

test('CA sync settings persist through the API and removing an instance requires confirmation', async ({ page }) => {
  const filename = 'src/views/ra/ca/index.vue';
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  compileScript(descriptor, { id: 'ca-sync-proof', inlineTemplate: true });
  const source = descriptor.scriptSetup!.content;
  const section = (from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to));
  const script = ts.transpileModule(
    section('const syncSettingsOpen', 'const queryParams') +
      section('async function handleCommand', 'function statusLabel'),
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  const template = descriptor.template!.content;
  const settingsButton = template.match(/<el-button[^>]*@click="openSyncSettings"[^>]*>同步设置<\/el-button>/)![0];
  const settingsDialog = template.match(/<el-dialog v-model="syncSettingsOpen"[\s\S]*?<\/el-dialog>/)![0];
  const actionColumn = template.match(/<el-table-column label="操作"[\s\S]*?<\/el-table-column>/)![0];
  await page.setContent('<div id="app"></div>');
  for (const path of ['vue/dist/vue.global.prod.js', 'element-plus/dist/index.full.min.js', 'element-plus/dist/locale/zh-cn.min.js',
    '@element-plus/icons-vue/dist/index.iife.min.js']) {
    await page.addScriptTag({ path: 'node_modules/' + path });
  }
  await page.addStyleTag({ path: 'node_modules/element-plus/dist/index.css' });
  await page.evaluate(({ script, html }) => {
    const browser = window as any;
    const state = (browser.caFixture = { settings: { enabled: false, interval: 1, unit: 'HOURS' }, removed: [] });
    const setup = new Function('Vue', 'ElementPlus', 'state', `
      const { ref, reactive } = Vue;
      const { ElMessage, ElMessageBox } = ElementPlus;
      const unwrap = result => result.data;
      const getRaCaSyncSettings = async () => ({ data: state.settings });
      const saveRaCaSyncSettings = async data => { state.settings = data; };
      const removeRaCaInstance = async id => { state.removed.push(id); };
      const getList = async () => {};
      const auth = { hasPermi: () => true };
      ${script}
      return { syncSettingsOpen, syncSettingsLoading, syncSettingsSaving, syncSettings, openSyncSettings, saveSyncSettings,
        hasInstanceSettings, handleCommand, rows: [{ id: 7, name: 'Test CA', status: 'ACTIVE', defaultForApply: 1 }] };
    `);
    const app = browser.Vue.createApp({ template: html, setup: () => setup(browser.Vue, browser.ElementPlus, state) });
    for (const [name, icon] of Object.entries(browser.ElementPlusIconsVue)) app.component(name, icon);
    app.directive('hasPermi', {});
    app.use(browser.ElementPlus, { locale: browser.ElementPlusLocaleZhCn }).mount('#app');
  }, { script, html: `<div>${settingsButton}<el-table :data="rows">${actionColumn}</el-table>${settingsDialog}</div>` });

  await page.getByRole('button', { name: '同步设置' }).click();
  const dialog = page.getByRole('dialog', { name: 'CA模板自动同步设置' });
  await expect(dialog.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await dialog.locator('.el-switch').click();
  await dialog.getByRole('spinbutton').fill('15');
  await dialog.locator('.el-select__wrapper').click();
  await page.getByRole('option', { name: '分钟' }).click();
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => (window as any).caFixture.settings)).toEqual({ enabled: true, interval: 15, unit: 'MINUTES' });
  await page.getByRole('button', { name: '同步设置' }).click();
  await expect(dialog.getByRole('spinbutton')).toHaveValue('15');
  await dialog.getByRole('button', { name: '取消' }).click();

  await expect(page.locator('.el-table__header th').filter({ hasText: '操作' })).toHaveCSS('text-align', 'center');
  const remove = page.getByRole('button', { name: '删除' });
  await remove.click();
  const confirmation = page.getByRole('dialog', { name: '删除CA实例' });
  await confirmation.getByRole('button', { name: '取消' }).click();
  expect(await page.evaluate(() => (window as any).caFixture.removed)).toEqual([]);
  await remove.click();
  await confirmation.getByRole('button', { name: '确定' }).click();
  expect(await page.evaluate(() => (window as any).caFixture.removed)).toEqual([7]);
});
