import { expect, test } from '@playwright/test';
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

test('RA notification management displays channel results and submits business filters', async ({ page }) => {
  const filename = 'src/views/ra/notification/index.vue';
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const id = 'notification-test';
  const script = compileScript(descriptor, { id, inlineTemplate: true });
  const compiled = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const preview = ts.transpileModule(readFileSync('src/views/ra/notification/notificationPreview.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText;
  const clipboard = ts.transpileModule(readFileSync('src/directive/common/copyText.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const style = compileStyle({ id, filename, source: descriptor.styles[0].content, scoped: true, preprocessLang: 'scss' });
  expect(style.errors).toEqual([]);
  const email = {
    id: '1',
    title: '录入证书到期通知',
    notificationType: 'email_text',
    businessTypeLabel: '录入证书到期提醒',
    recipientDisplay: 'recipient@example.test',
    recipientId: '999',
    sendStatus: '1',
    isRead: '0',
    sendTime: '2026-12-10 10:05:00'
  };
  const inapp = {
    id: '2',
    title: '审核积压提醒',
    notificationType: 'inapp',
    businessTypeLabel: 'RA待审核告警',
    recipientDisplay: '管理员',
    sendStatus: '1',
    isRead: '0'
  };
  const markdown = { ...email, id: '3', title: '钉钉证书通知', notificationType: 'dingtalk' };
  const plain = { ...email, id: '4', title: '纯文本邮件' };
  const htmlBody =
    '<style>.original td{color:#c00000;border:2px solid #aaa} .original{background-image:url(https://preview-fixture.invalid/pixel)}</style>' +
    '<table class="original"><tr><td>证书状态正文</td></tr></table>' +
    '<script>parent.fixtureExecuted=true</script><img src="https://preview-fixture.invalid/image" onerror="parent.fixtureExecuted=true">' +
    '<a href="javascript:alert(1)" onclick="alert(1)">危险链接</a><a href="https://preview-fixture.invalid/link">普通链接</a>' +
    '<p>第二段</p>'.repeat(45);
  const details = [
    { ...email, content: htmlBody },
    inapp,
    { ...markdown, content: '### 审核待办\n\n请查看 **积压详情**<br>\n\n- 待处理' },
    { ...plain, messageType: 'TEXT', content: '第一行\n  <b>原样展示</b>\n第三行' }
  ];
  const networkRequests: string[] = [];
  await page.route('https://preview-fixture.invalid/**', (route) => {
    networkRequests.push(route.request().url());
    return route.abort();
  });
  await page.setContent('<div id="app"></div>');
  await page.addStyleTag({ path: 'node_modules/element-plus/dist/index.css' });
  await page.addStyleTag({ content: style.code });
  await page.addScriptTag({ path: 'node_modules/vue/dist/vue.global.prod.js' });
  await page.addScriptTag({ path: 'node_modules/element-plus/dist/index.full.min.js' });
  await page.addScriptTag({ path: 'node_modules/@element-plus/icons-vue/dist/index.iife.min.js' });
  for (const path of [
    'node_modules/@vueuse/shared/index.iife.min.js',
    'node_modules/@vueuse/core/index.iife.min.js',
    'node_modules/dompurify/dist/purify.min.js',
    'node_modules/marked/lib/marked.umd.js'
  ])
    await page.addScriptTag({ path });
  await page.evaluate(
    ({ compiled, preview, clipboard, email, details }) => {
      const browser = window as any;
      const queries = (browser.notificationQueries = []);
      const api = {
        pageRaNotification: async (query: object) => {
          queries.push({ ...query });
          return { data: { records: details, total: details.length } };
        },
        getRaNotification: async (id: string) => ({ data: details.find((row) => row.id === id) }),
        getRaNotificationBusinessTypes: async () => ({
          data: [{ value: 'fawvw_public_cert_B_E_', label: email.businessTypeLabel }]
        })
      };
      const previewModule: Record<string, unknown> = {};
      new Function('require', 'exports', preview)((name: string) => (name === 'dompurify' ? browser.DOMPurify : browser.marked), previewModule);
      const clipboardModule: Record<string, unknown> = {};
      new Function('exports', clipboard)(clipboardModule);
      document.execCommand = (command) => {
        if (command !== 'copy' || !(document.activeElement instanceof HTMLTextAreaElement)) return false;
        browser.copiedNotice = document.activeElement.value;
        return true;
      };
      const modules: Record<string, unknown> = {
        vue: browser.Vue,
        'element-plus': browser.ElementPlus,
        '@vueuse/core': browser.VueUse,
        './notificationPreview': previewModule,
        'await-to-js': {
          to: (promise: Promise<unknown>) =>
            promise.then(
              (value) => [null, value],
              (error) => [error]
            )
        },
        '@/api/ra/notification': api,
        './ReviewReportingSettings.vue': { default: { render: () => null } }
      };
      const exports: Record<string, any> = {};
      new Function('require', 'exports', compiled)((name: string) => modules[name], exports);
      const app = browser.Vue.createApp({ ...exports.default, __scopeId: 'data-v-notification-test' }).use(browser.ElementPlus);
      for (const [name, icon] of Object.entries(browser.ElementPlusIconsVue)) app.component(name, icon);
      app.directive('hasPermi', {});
      app.directive('copyText', clipboardModule.default);
      app.component('pagination', { render: () => null });
      app.mount('#app');
    },
    { compiled, preview, clipboard, email, details }
  );
  const emailRow = page.getByRole('row').filter({ hasText: email.title });
  await expect(emailRow.getByText('已受理', { exact: true })).toBeVisible();
  await expect(emailRow.getByText('不适用', { exact: true })).toBeVisible();
  await expect(emailRow.getByText(email.recipientDisplay)).toBeVisible();
  await expect(emailRow.getByRole('button', { name: '标记已读' })).toHaveCount(0);
  const inappRow = page.getByRole('row').filter({ hasText: inapp.title });
  await expect(inappRow.getByRole('button', { name: '标记已读' })).toBeEnabled();
  await expect(inappRow.getByText('未记录', { exact: true })).toBeVisible();

  await emailRow.getByRole('button', { name: '详情' }).click();
  const dialog = page.getByRole('dialog');
  for (const value of ['邮件', '已受理', email.recipientDisplay, email.businessTypeLabel, email.sendTime]) {
    await expect(dialog.getByText(value, { exact: true })).toBeVisible();
  }
  await expect(dialog.getByRole('heading', { name: '基本信息' })).toBeVisible();
  const frame = dialog.frameLocator('iframe');
  await expect(frame.getByText('证书状态正文')).toHaveCSS('color', 'rgb(192, 0, 0)');
  await expect(frame.getByText('证书状态正文')).toHaveCSS('border-top-width', '2px');
  await expect(frame.locator('script,[href],[onclick],[onerror],img[src]')).toHaveCount(0);
  await expect(dialog.locator('iframe')).toHaveAttribute('sandbox', 'allow-same-origin');
  await expect
    .poll(() =>
      dialog.locator('iframe').evaluate((el: HTMLIFrameElement) => (el.contentDocument?.documentElement.scrollHeight ?? 0) <= el.clientHeight)
    )
    .toBe(true);
  expect(networkRequests).toEqual([]);
  expect(await page.evaluate(() => Reflect.get(window, 'fixtureExecuted'))).toBeUndefined();

  await page.setViewportSize({ width: 430, height: 660 });
  const body = dialog.locator('.el-dialog__body');
  await expect.poll(() => body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeInViewport();
  const headerTop = (await dialog.locator('.el-dialog__header').boundingBox())!.y;
  const footerTop = (await dialog.locator('.el-dialog__footer').boundingBox())!.y;
  await body.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect((await dialog.locator('.el-dialog__header').boundingBox())!.y).toBeCloseTo(headerTop);
  expect((await dialog.locator('.el-dialog__footer').boundingBox())!.y).toBeCloseTo(footerTop);
  await expect(dialog.getByText('通知标题', { exact: true })).toHaveCSS('white-space', 'nowrap');
  await body.evaluate((el) => {
    el.scrollTop = 0;
  });
  await dialog.getByText('原始内容', { exact: true }).click();
  expect(await dialog.locator('.notice-source').textContent()).toBe(htmlBody);
  await dialog.getByRole('button', { name: '复制' }).click();
  expect(await page.evaluate(() => Reflect.get(window, 'copiedNotice'))).toBe(htmlBody);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('row').filter({ hasText: plain.title }).getByRole('button', { name: '详情' }).click();
  await expect(dialog.locator('iframe')).toHaveCount(0);
  expect(await dialog.locator('.notice-text').textContent()).toBe(details[3].content);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('row').filter({ hasText: markdown.title }).getByRole('button', { name: '详情' }).click();
  await expect(frame.getByRole('heading', { name: '审核待办' })).toBeVisible();
  await expect(frame.locator('strong')).toHaveText('积压详情');
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();

  await page.getByRole('combobox', { name: '业务类型' }).click();
  await page.getByRole('option', { name: email.businessTypeLabel }).click();
  await page.getByRole('combobox', { name: '通知类型' }).press('ArrowDown');
  await page.getByRole('option', { name: '邮件', exact: true }).click();
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).notificationQueries.at(-1)))
    .toMatchObject({ businessType: 'fawvw_public_cert_B_E_', notificationType: 'email' });
  await page.setViewportSize({ width: 430, height: 850 });
  const queryForm = page.locator('.query-form');
  await expect.poll(() => queryForm.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
