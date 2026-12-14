import { expect, test } from '@playwright/test';
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

test('auditor department tree scrolls and resizes, and reset prompts validate and retry', async ({ page }) => {
  const filename = 'src/views/ra/audit/index.vue';
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  compileScript(descriptor, { id: 'audit-proof', inlineTemplate: true });
  const source = descriptor.scriptSetup!.content;
  const section = (from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to));
  const script = ts.transpileModule(
    section('const deptName', 'const userRef') +
      section('function loadDeptOptions', '/** 查询审计员列表 */') +
      section('async function handleResetPwd', '/** 重置操作表单 */'),
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  const tree = descriptor.template!.content.split('<div class="audit-content">')[0];
  const actions = descriptor.template!.content.match(/<el-table-column label="操作"[\s\S]*?<\/el-table-column>/)![0];
  const style = compileStyle({
    source: descriptor.styles[0].content, filename, id: 'audit-proof', scoped: true, preprocessLang: 'scss'
  });
  expect(style.errors).toEqual([]);
  await page.setViewportSize({ width: 1260, height: 720 });
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ path: 'node_modules/vue/dist/vue.global.prod.js' });
  await page.addScriptTag({ path: 'node_modules/element-plus/dist/index.full.min.js' });
  await page.addScriptTag({ path: 'node_modules/@element-plus/icons-vue/dist/index.iife.min.js' });
  await page.addStyleTag({ path: 'node_modules/element-plus/dist/index.css' });
  await page.addStyleTag({ content: style.code });
  await page.evaluate(({ script, tree, actions }) => {
    const globals = window as any;
    const fixture = globals.auditFixture = { requests: 0, resets: [], fail: true, queries: [] };
    const listDeptSelectTree = async () => {
      fixture.requests++;
      return { data: Array.from({ length: 100 }, (_, index) => ({
        id: String(index), name: index === 0 ? '很长的组织科室完整名称'.repeat(9) : `部门 ${index}`
      })) };
    };
    const resetAuditorPassword = async (id: number, password: string) => {
      fixture.resets.push({ id, password });
      if (fixture.fail) {
        fixture.fail = false;
        globals.ElementPlus.ElMessage.error('测试接口拒绝重置');
        throw new Error('mock rejected');
      }
    };
    const setup = new Function('Vue', 'ElementPlus', 'fixture', 'listDeptSelectTree', 'resetAuditorPassword', `
      const { ref, shallowRef, computed, watch, nextTick, onMounted } = Vue;
      const { ElMessage, ElMessageBox } = ElementPlus;
      const ALL_DEPT_ID = '__ALL__';
      const queryParams = ref({});
      const handleQuery = () => fixture.queries.push(queryParams.value.deptId);
      const useWindowSize = () => ({height: ref(window.innerHeight)});
      const useResizeObserver = (target, callback) => onMounted(() => new ResizeObserver(callback).observe(target.value));
      ${script}
      onMounted(() => { void loadDeptOptions(); void loadDeptOptions(); });
      return { auditLayout, deptWidth, deptName, deptLoading, deptLoadFailed, deptTreeRef, deptTreeProps, deptTreeOptions,
        defaultExpandedDeptKeys, deptTreeHeight, queryParams, ALL_DEPT_ID, loadDeptOptions, filterDeptNode, handleDeptNodeClick,
        handleDeptTreeWheel, startDeptResize, moveDeptResize, setDeptWidth, deptResizeStart, handleResetPwd };
    `);
    const app = globals.Vue.createApp({
      __scopeId: 'data-v-audit-proof',
      template: tree + '<div><el-table :data="auditors">' + actions + '</el-table></div></div></div>',
      setup: () => ({
        ...setup(globals.Vue, globals.ElementPlus, fixture, listDeptSelectTree, resetAuditorPassword),
        auditors: [{ id: 23, username: '审计员甲' }, { id: 24, username: '审计员乙', certSn: 'issued' }]
      })
    });
    for (const [name, icon] of Object.entries(globals.ElementPlusIconsVue)) app.component(name, icon);
    app.directive('hasPermi', {});
    app.use(globals.ElementPlus).mount('#app');
  }, { script, tree, actions });

  const pane = page.locator('.dept-column');
  const treeViewport = pane.locator('.el-tree-virtual-list');
  await expect(pane.getByText(/很长的组织科室完整名称/)).toBeVisible();
  expect(await treeViewport.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await treeViewport.evaluate(el => { el.scrollLeft = 200; });
  expect(await treeViewport.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await treeViewport.hover();
  await page.mouse.wheel(0, 700);
  await expect.poll(() => treeViewport.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  const handle = page.getByRole('separator', { name: '调整部门列表宽度' });
  const initialWidth = (await pane.boundingBox())!.width;
  const handleBox = (await handle.boundingBox())!;
  await page.mouse.move(handleBox.x + 4, handleBox.y + 46);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + 104, handleBox.y + 46);
  await page.mouse.up();
  expect((await pane.boundingBox())!.width).toBeGreaterThan(initialWidth + 50);
  await pane.getByPlaceholder('请输入部门名称').fill('部门 99');
  await pane.getByText('部门 99', { exact: true }).click();
  expect(await page.evaluate(() => (window as any).auditFixture.queries)).toEqual(['99']);
  expect(await page.evaluate(() => (window as any).auditFixture.requests)).toBe(1);

  const operations = page.locator('.auditor-row-actions').first();
  await expect(operations.getByRole('button')).toHaveCount(4);
  await expect(operations.locator('svg')).toHaveCount(4);
  await expect(operations).toHaveText('');
  await expect(operations).toHaveCSS('justify-content', 'center');
  await expect(operations).toHaveCSS('align-items', 'center');
  await expect(operations).toHaveCSS('flex-wrap', 'nowrap');
  await expect(page.locator('.el-table__header th').filter({ hasText: '操作' })).toHaveCSS('text-align', 'center');
  await expect(page.locator('.auditor-row-actions').nth(1).getByRole('button', { name: '签发证书' })).toHaveCount(0);
  for (const label of ['修改信息', '签发证书', '删除', '重置密码']) {
    await operations.getByRole('button', { name: label, exact: true }).hover();
    await expect(page.getByRole('tooltip').filter({ hasText: label }).first()).toBeVisible();
  }
  await operations.getByRole('button', { name: '重置密码' }).click();
  const dialog = page.getByRole('dialog', { name: '重置密码' });
  const input = dialog.locator('input[type="password"]');
  await input.fill('abc');
  await dialog.getByRole('button', { name: '确定' }).click();
  await expect(dialog.getByText('用户密码长度必须介于 6 和 30 之间')).toBeVisible();
  await input.fill('TestPass567');
  await dialog.getByRole('button', { name: '确定' }).click();
  await expect(page.getByText('测试接口拒绝重置')).toBeVisible();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '确定' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('密码重置成功')).toBeVisible();
  expect(await page.evaluate(() => (window as any).auditFixture.resets)).toEqual([
    { id: 23, password: 'TestPass567' }, { id: 23, password: 'TestPass567' }
  ]);
});
