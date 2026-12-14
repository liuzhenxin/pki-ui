import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc';
import ts from 'typescript';
import * as vue from 'vue';
import { mergeBusinessNoticeTimeline, publicCertAuditTimeline } from '../src/utils/businessNoticeTimeline';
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

test('public certificate approvals and deliveries remain causally ordered across same-second revisions', () => {
  const time = '2026-12-04T15:38:06';
  const audit = (id: number, certificateId: number, action: string, comment?: string) => ({
    id, certificateId, action, comment, operatorName: 'Operator', createTime: time, revision: certificateId !== 10
  });
  const logs = [
    audit(1, 10, 'CREATE', '新增证书录入'), audit(2, 10, 'SUBMIT'), audit(3, 10, 'APPROVE'),
    audit(4, 11, 'CREATE', '新增证书录入'), audit(5, 11, 'SUBMIT'), audit(6, 11, 'REJECT'),
    audit(7, 11, 'UPDATE', '修改录入证书信息'), audit(8, 11, 'SUBMIT', '修改录入证书信息'), audit(9, 11, 'APPROVE')
  ];
  const delivery = (id: number, certificateId: number, approvalStatus: string, approvalAuditId?: string) => ({
    id, certificateId, eventTime: time, approvalStatus, approvalAuditId, channel: 'email', trigger: '自动', title: '通知', status: 1,
    category: approvalStatus === 'PENDING' ? 'APPROVAL_PENDING' : 'APPROVAL_RESULT'
  });
  const audits = publicCertAuditTimeline(logs.reverse());
  expect(audits.find(entry => entry.id === 2)?.text).toContain('创建并提交审核：新增证书录入');
  expect(audits.find(entry => entry.id === 5)?.text).toContain('修改并提交审核：修改录入证书信息');
  expect(audits.find(entry => entry.id === 8)?.text).toContain('修改并提交审核：修改录入证书信息');
  expect(mergeBusinessNoticeTimeline(audits, [
    delivery(41, 11, 'APPROVED', '9'), delivery(40, 11, 'PENDING', '8'),
    delivery(32, 11, 'REJECTED'), delivery(26, 11, 'PENDING'),
    delivery(24, 10, 'APPROVED'), delivery(21, 10, 'PENDING')
  ]).map(entry => entry.key)).toEqual([
    'notice:41', 'audit:9', 'notice:40', 'audit:8', 'notice:32', 'audit:6',
    'notice:26', 'audit:5', 'notice:24', 'audit:3', 'notice:21', 'audit:2'
  ]);
  expect(publicCertAuditTimeline([
    { ...audit(10, 12, 'CREATE', '新增证书录入'), createTime: '2026-12-04T15:38:05' },
    audit(11, 12, 'SUBMIT', '新增证书录入')
  ])).toHaveLength(1);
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
  const visibleOnly = mergeBusinessNoticeTimeline([], [
    { ...samePerson, duplicateOwner: true }, { ...samePerson, id: 2, channel: '钉钉', duplicateOwner: true }
  ]);
  expect(visibleOnly[0]).toMatchObject({ roles: [{ role: 'owner', duplicateOwner: true, channels: [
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
  mod.exports.default.setup({ module: 'public' }, {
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

test('ledger polling backs off on consecutive failures and resumes targeted polling after recovery', async () => {
  const filename = 'src/views/ra/components/useBusinessReminderResults.ts';
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const timer = new Map<number, { run: () => void; delay: number }>();
  let sequence = 0;
  let deactivate = () => {};
  const requests: string[][] = [];
  const replies: ((response: { data: Record<string, string> }) => void)[] = [];
  const reject: ((error: Error) => void)[] = [];
  const mod = { exports: {} as any };
  new Function('require', 'module', 'exports', 'setTimeout', 'clearTimeout', output)((name: string) => {
    if (name === 'vue') return { ...vue, onActivated: () => {}, onBeforeUnmount: () => {}, onDeactivated: (fn: () => void) => { deactivate = fn; } };
    return { getBusinessReminderResults: (_module: string, ids: string[]) => {
      requests.push(ids);
      return new Promise((resolve, fail) => { replies.push(resolve); reject.push(fail); });
    } };
  }, mod, mod.exports, (run: () => void, delay: number) => {
    timer.set(++sequence, { run, delay });
    return sequence;
  }, (id: number) => timer.delete(id));

  const ids = vue.ref(['1', '3']);
  const scope = vue.effectScope();
  const results = scope.run(() => mod.exports.useBusinessReminderResults('intranet', () => ids.value));
  try {
    expect(requests).toEqual([['1', '3']]);
    replies[0]({ data: { '1': 'PENDING' } });
    await expect.poll(() => results.reminderResults.value).toEqual({ '1': 'PENDING' });
    expect(timer.values().next().value?.delay).toBe(5000);
    timer.values().next().value!.run();
    expect(requests.at(-1)).toEqual(['1']);
    void results.refreshReminderResults();
    expect(requests).toHaveLength(2);
    reject[1](new Error('offline'));
    await expect.poll(() => timer.values().next().value?.delay).toBe(30000);
    expect(requests).toHaveLength(2);
    expect(results.reminderResults.value).toEqual({ '1': 'PENDING' });
    expect(results.reminderResultsFailed.value).toBe(false);

    timer.values().next().value!.run();
    reject[2](new Error('still offline'));
    await expect.poll(() => timer.values().next().value?.delay).toBe(30000);
    expect(results.reminderResults.value).toEqual({ '1': 'PENDING' });

    timer.values().next().value!.run();
    expect(requests.at(-1)).toEqual(['1', '3']);
    replies[3]({ data: { '3': 'PENDING' } });
    await expect.poll(() => results.reminderResults.value).toEqual({ '3': 'PENDING' });
    expect(timer.values().next().value?.delay).toBe(5000);
    timer.values().next().value!.run();
    expect(requests.at(-1)).toEqual(['3']);
    replies[4]({ data: { '3': 'SENT' } });
    await expect.poll(() => results.reminderResults.value).toEqual({ '3': 'SENT' });
    expect(timer.values().next().value?.delay).toBe(30000);

    ids.value = ['2'];
    await vue.nextTick();
    expect(requests.at(-1)).toEqual(['2']);
    void results.refreshReminderResults();
    expect(requests).toHaveLength(6);
    deactivate();
    replies[5]({ data: { '2': 'FAILED' } });
    await Promise.resolve();
    expect(results.reminderResults.value).toEqual({});
    expect(timer.size).toBe(0);
    expect(requests).toHaveLength(6);
  } finally {
    scope.stop();
  }
});
