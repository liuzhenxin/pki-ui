import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc';
import ts from 'typescript';
import * as vue from 'vue';
import { mergeBusinessNoticeTimeline } from '../src/utils/businessNoticeTimeline';
import { publicNoticeStatus } from '../src/utils/publicCertForm';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

test('business notification settings keep module values and templates isolated', async () => {
  const filename = 'src/views/ra/components/BusinessNoticeSettingsDialog.vue';
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const compiled = compileScript(descriptor, { id: 'notice-settings' });
  expect(compileTemplate({ source: descriptor.template!.content, filename, id: 'notice-settings',
    compilerOptions: { bindingMetadata: compiled.bindings } }).errors).toEqual([]);
  const code = ts.transpileModule(compiled.content, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const defaults = { automatic: false, departure: false, approval: false, email: false, dingtalk: false,
    administrators: true, owner: false, days: '30,7,0', time: '09:00', departureIntervalDays: 30, templates: [] };
  const stored: Record<string, any> = { root: structuredClone(defaults), intranet: structuredClone(defaults) };
  const mod = { exports: {} as any };
  new Function('require', 'module', 'exports', code)((name: string) => {
    if (name === 'vue') return vue;
    if (name === 'element-plus') return { ElMessage: { success: () => {} } };
    if (name === '@/api/ra/businessNoticeSettings') return {
      getBusinessNoticeSettings: async (key: string) => ({ data: structuredClone(stored[key]) }),
      saveBusinessNoticeSettings: async (key: string, data: any) => {
        stored[key] = structuredClone(vue.toRaw(data));
        return { data: stored[key] };
      }
    };
    throw new Error(name);
  }, mod, mod.exports);
  let exposed: any;
  const component = mod.exports.default.setup({ module: 'root' }, { expose: (value: any) => { exposed = value; } });
  await exposed.open();
  component.form.days = '3650,30,7,0';
  component.addTemplate('EXPIRY', 'EMAIL');
  component.addTemplate('EXPIRY', 'EMAIL');
  component.addTemplate('EXPIRY', 'DINGTALK');
  component.form.templates[1].content = '钉钉通知';
  component.form.templates[0].content = '证书状态';
  await component.save();
  expect(stored.root.days).toBe('3650,30,7,0');
  expect(stored.root.templates.map((entry: { channel: string }) => entry.channel)).toEqual(['EMAIL', 'DINGTALK']);
  expect(descriptor.template!.content).toContain('hasTemplate(category.value, channel.value)');
  expect(component.variable('serialNumber')).toBe('${root.serialNumber}');
  const rootVariables = Object.fromEntries(component.noticeVariables.value);
  const intranetVariables = Object.fromEntries(mod.exports.default.setup({ module: 'intranet' }, { expose: () => {} }).noticeVariables.value);
  const publicVariables = Object.fromEntries(mod.exports.default.setup({ module: 'public' }, { expose: () => {} }).noticeVariables.value);
  expect(rootVariables).toHaveProperty('serialNumber');
  expect(rootVariables.certificateName).toBe('根证书管理列表中的证书名称');
  expect(rootVariables.certTypeName).toContain('中间证书');
  expect(rootVariables).not.toHaveProperty('departureCount');
  expect(intranetVariables.systemName).toBe('台账内填写的使用系统名称');
  expect(intranetVariables.departureCertificateTypes).toContain('证书模板');
  expect(publicVariables.departureCertificates).toContain('证书详情中的域名');
  expect(publicVariables.approvalTime).toContain('管理员审批时间');
  expect(publicVariables.approvalColor).toContain('#67c23a');
  expect(publicVariables).not.toHaveProperty('updateUrl');
  expect(stored.intranet.days).toBe('30,7,0');
  expect(stored.intranet.templates).toEqual([]);
});

test('certificate details merge audit actions and colored delivery results in chronological order', async ({ page }) => {
  const filename = 'src/views/ra/components/BusinessDeliveryLogs.vue';
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename });
  const timeline = descriptor.template!.content.split('  <el-table v-else')[0];
  const auditEntries = [
    { id: 1, time: '2026-11-27 07:50:00', color: 'primary' as const, text: '申请人 提交审核' },
    { id: 2, time: '2026-11-27T08:20:00', color: 'success' as const, text: '审核人 审核通过' }
  ];
  const rows = [
    { id: 1, certificateId: 10, time: '2026-11-27T00:21:00Z', timelineTime: '2026-11-27T08:21:00', trigger: '自动',
      channel: '邮件', category: 'APPROVAL_RESULT', approvalStatus: 'APPROVED', status: 1, message: '接口已受理', title: '审批结果' },
    { id: 2, certificateId: 10, time: '2026-11-27 08:00:00', trigger: '自动', channel: '钉钉',
      category: 'APPROVAL_PENDING', approvalStatus: 'PENDING', status: 2, message: '返回失败', title: '待审批' }
  ];
  const entries = mergeBusinessNoticeTimeline(auditEntries, rows);
  expect(entries.map(entry => entry.key)).toEqual(['notice:1', 'audit:2', 'notice:2', 'audit:1']);
  expect(mergeBusinessNoticeTimeline([], [{ ...rows[0], approvalStatus: 'REJECTED' }])[0]).toMatchObject({ stage: '审核驳回' });
  const samePerson = { ...rows[0], category: 'EXPIRY_MANUAL', trigger: '手动', eventId: 'manual-1', role: 'owner' };
  const grouped = mergeBusinessNoticeTimeline([], [
    samePerson, { ...samePerson, id: 2, channel: '钉钉' },
    { ...samePerson, id: 3, status: 5, role: 'admin', skipReason: 'SAME_PERSON' },
    { ...samePerson, id: 4, status: 5, role: 'admin', channel: '钉钉', skipReason: 'SAME_PERSON' }
  ]);
  expect(grouped).toHaveLength(1);
  expect(grouped[0]).toMatchObject({ roles: [{ role: 'owner', duplicateOwner: true, channels: [
    { channel: '邮件' }, { channel: '钉钉' }
  ] }] });
  await page.setContent('<div id="app"></div><div id="intranet"></div><div id="intranet-empty"></div>');
  await page.addScriptTag({ path: 'node_modules/vue/dist/vue.global.prod.js' });
  await page.addScriptTag({ path: 'node_modules/element-plus/dist/index.full.min.js' });
  await page.addStyleTag({ path: 'node_modules/element-plus/dist/index.css' });
  await page.addScriptTag({ content: `
    const timelineComponent = {
      template: ${JSON.stringify(timeline)},
      props: ['intakeTime'],
      data: () => ({
        timeline: true, loading: false, auditEntries: ${JSON.stringify(auditEntries)},
        labels: { APPROVAL_RESULT: '审批结果提醒', APPROVAL_PENDING: '待审批通知' },
        timelineEntries: ${JSON.stringify(entries)}
      }),
      methods: { displayTime: value => value, resultColor: status => status === 1 ? 'success' : 'danger',
        roleName: role => role,
        channelName: value => value, publicNoticeStatus: status => (${JSON.stringify([0, 1, 2, 3, 4, 5].map(publicNoticeStatus))})[status],
        deliveryMessage: row => row.status === 1 ? undefined : row.message }
    };
    Vue.createApp(timelineComponent).use(ElementPlus).mount('#app');
    const intakeTime = '2026-11-26 14:00:00';
    for (const [target, timelineEntries] of [['#intranet', ${JSON.stringify(grouped)}], ['#intranet-empty', []]]) {
      Vue.createApp({
        ...timelineComponent,
        data: () => ({ ...timelineComponent.data(), auditEntries: undefined, timelineEntries })
      }, { intakeTime }).use(ElementPlus).mount(target);
    }
  ` });
  const items = page.locator('#app .el-timeline-item');
  await expect(items).toHaveCount(4);
  await expect(items.nth(0)).toContainText('审核通过 → 自动 · 审批结果提醒');
  await expect(items.nth(0).locator('.el-tag--success')).toHaveText('成功');
  await expect(items.nth(0)).not.toContainText('接口已受理');
  await expect(items.nth(1)).toContainText('审核人 审核通过');
  await expect(items.nth(2)).toContainText('提交审核 → 自动 · 待审批通知');
  await expect(items.nth(2).locator('.el-tag--danger')).toHaveText('失败');
  await expect(items.nth(2)).toContainText('返回失败');
  await expect(items.nth(3)).toContainText('申请人 提交审核');
  await expect(page.getByRole('radio')).toHaveCount(0);
  const intranetItems = page.locator('#intranet .el-timeline-item');
  await expect(intranetItems).toHaveCount(2);
  await expect(intranetItems.first().locator('.el-timeline-item__tail')).toBeVisible();
  await expect(intranetItems.last()).toContainText('录入台账');
  await expect(intranetItems.last()).toContainText('2026-11-26 14:00:00');
  await expect(page.locator('#intranet-empty .el-timeline-item')).toHaveText(/录入台账/);
});

test('root certificate group count aligns with the pagination controls', async ({ page }) => {
  const rootPage = readFileSync('src/views/ra/fawvw-ca-cert/index.vue', 'utf8');
  const pagination = parse(readFileSync('src/components/Pagination/index.vue', 'utf8')).descriptor.template!.content;
  const rootPagination = rootPage.match(/<pagination\s+class="ca-pagination"[\s\S]*?<\/pagination>/)![0];

  await page.setContent('<div id="app"></div>');
  await page.addScriptTag({ path: 'node_modules/vue/dist/vue.global.prod.js' });
  await page.addScriptTag({ path: 'node_modules/element-plus/dist/index.full.min.js' });
  await page.addStyleTag({ path: 'node_modules/element-plus/dist/index.css' });
  await page.addScriptTag({ content: `
    Vue.createApp({
      template: ${JSON.stringify(rootPagination)},
      data: () => ({ queryParams: { pageNum: 1, pageSize: 20 }, total: 42 }),
      methods: { loadList() {} }
    }).component('Pagination', {
      template: ${JSON.stringify(pagination)},
      props: ['layout', 'page', 'limit', 'total'],
      data: () => ({ hidden: false, paginationKey: 0, background: true, pageSizes: [10, 20, 50], pagerCount: 5 }),
      computed: {
        normalizedPage() { return this.page; },
        normalizedLimit() { return this.limit; },
        normalizedTotal() { return this.total; }
      },
      methods: { handlePaginationChange() {} }
    }).use(ElementPlus).mount('#app');
  ` });
  const controls = page.locator('.el-pagination');
  const count = controls.getByText('共 42 组');
  await expect(count).toBeVisible();
  const countBounds = (await count.boundingBox())!;
  const pagerBounds = (await controls.locator('.el-pager').boundingBox())!;
  expect(countBounds.x).toBeLessThan(pagerBounds.x);
  expect(countBounds.y + countBounds.height / 2).toBeCloseTo(pagerBounds.y + pagerBounds.height / 2, 0);
});

test('open notification logs refresh pending results and stop refreshing after completion', async () => {
  const filename = 'src/views/ra/components/BusinessDeliveryLogs.vue';
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename });
  const compiled = compileScript(descriptor, { id: 'notice-delivery' });
  expect(compileTemplate({ source: descriptor.template!.content, filename, id: 'notice-delivery',
    compilerOptions: { bindingMetadata: compiled.bindings } }).errors).toEqual([]);
  const output = ts.transpileModule(compiled.content, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const timer = new Map<number, () => void>();
  let intervalId = 0;
  let dispose: (() => void) | undefined;
  let status = 0;
  const mod = { exports: {} as any };
  new Function('require', 'module', 'exports', 'setTimeout', 'clearTimeout', output)((name: string) => {
    if (name === 'vue') return { ...vue, onBeforeUnmount: (fn: () => void) => { dispose = fn; } };
    if (name === 'element-plus') return {};
    if (name === '@/api/ra/businessNoticeSettings') return {
      listBusinessDeliveryLogs: async () => ({ data: [{ id: 1, status }] })
    };
    if (name === '@/utils/publicCertForm') return { publicNoticeStatus };
    if (name === '@/utils/businessNoticeTimeline') return { mergeBusinessNoticeTimeline };
    if (name === './CertRowAction.vue') return {};
    throw new Error(name);
  }, mod, mod.exports, (fn: () => void) => {
    timer.set(++intervalId, fn);
    return intervalId;
  }, (id: number) => timer.delete(id));
  const seen: number[] = [];
  mod.exports.default.setup({ module: 'root' }, {
    expose: () => {},
    emit: (_: string, rows: { status: number }[]) => seen.push(rows[0].status)
  });
  await expect.poll(() => seen).toEqual([0]);
  expect(timer.size).toBe(1);
  status = 1;
  timer.values().next().value!();
  await expect.poll(() => seen).toEqual([0, 1]);
  expect(timer.size).toBe(0);
  dispose?.();
});
