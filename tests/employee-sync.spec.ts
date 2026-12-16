import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse, compileScript, compileStyle, compileTemplate } from '@vue/compiler-sfc';
import { compileString } from 'sass';
import ts from 'typescript';
import * as vue from 'vue';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

test('employee cards align while the tree scrolls, the table changes page and the splitter moves', async ({ page }) => {
  const source = readFileSync(new URL('../src/views/ra/employee/index.vue', import.meta.url), 'utf8');
  const { descriptor } = parse(source);
  const { css } = compileString(descriptor.styles[0].content);
  const scope = 'data-v-employee-panels';
  const styles = compileStyle({ source: css, filename: 'employee/index.vue', id: scope, scoped: true });
  expect(styles.errors).toEqual([]);
  const dragStart = source.indexOf('function setOrgWidth(');
  const dragEnd = source.indexOf('const loading =', dragStart);
  const drag = ts.transpileModule(source.slice(dragStart, dragEnd), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const node = '可横向滚动的测试组织路径'.repeat(12);
  const row = '<p>' + node + '</p>';
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`
    <style>
      * { box-sizing: border-box } body { margin: 0 } .app-container { padding: 20px }
      aside { background: #eef1f6; padding: 8px 24px; margin-bottom: 20px }
      .el-card { border: 1px solid #dcdfe6; background: white }
      .el-card__header { padding: 12px 20px; border-bottom: 1px solid #dcdfe6 }
      .el-card__body { padding: 20px }
      #records { overflow: auto }
    </style>
    <header style="height: 58px"></header>
    <div ${scope} class="app-container fawvw-employee-page">
      <div ${scope} class="summary-strip">员工统计</div>
      <div ${scope} class="employee-layout" style="--org-width: 300px">
          <div ${scope} class="el-card org-panel">
            <header class="el-card__header">组织科室</header>
            <div class="el-card__body">
              <input placeholder="搜索科室">
              <div ${scope} class="org-body">
                <div ${scope} class="org-viewport">
                  <div ${scope} class="org-tree"><details open><summary>展开组织</summary>${row.repeat(42)}</details></div>
                </div>
              </div>
            </div>
          </div>
          <div ${scope} class="org-resize-handle" role="separator" tabindex="0"></div>
          <div ${scope} class="el-card employee-panel">
            <div class="el-card__body">
              <div ${scope} id="records" class="employee-table"></div>
              <div ${scope} class="employee-pagination"><button id="page">下一页</button></div>
            </div>
          </div>
      </div>
    </div>
  `);
  await page.addStyleTag({ content: styles.code });
  await page.addScriptTag({ content: `
    const root = document.querySelector('.fawvw-employee-page');
    const layout = root.querySelector('.employee-layout');
    const handle = root.querySelector('.org-resize-handle');
    const records = root.querySelector('#records');
    const maxOrgWidth = { value: 640 };
    let orgResizeStart;
    const orgWidth = {
      get value() { return parseFloat(layout.style.getPropertyValue('--org-width')); },
      set value(value) { layout.style.setProperty('--org-width', value + 'px'); }
    };
    ${drag}
    handle.addEventListener('pointerdown', startOrgResize);
    handle.addEventListener('pointermove', moveOrgResize);
    const sizePage = () => root.style.setProperty('--employee-available-height', (innerHeight - root.getBoundingClientRect().top) + 'px');
    window.addEventListener('resize', sizePage);
    sizePage();
    root.querySelector('#page').onclick = () => { records.innerHTML = '<p>员工</p>'.repeat(45); };
  ` });
  const left = page.locator('.org-panel');
  const right = page.locator('.employee-panel');
  const viewport = page.locator('.org-viewport');
  const aligned = async () => {
    const [a, b] = await Promise.all([left.boundingBox(), right.boundingBox()]);
    expect(a!.y).toBeCloseTo(b!.y, 0);
    expect(a!.y + a!.height).toBeCloseTo(b!.y + b!.height, 0);
  };
  await aligned();
  expect(await left.evaluate((el) => el.parentElement === document.querySelector('.employee-layout'))).toBe(true);
  expect(await left.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
  const overflow = await viewport.evaluate((element) => ({
    x: element.scrollWidth > element.clientWidth, y: element.scrollHeight > element.clientHeight
  }));
  expect(overflow).toEqual({ x: true, y: true });
  const viewportBottom = await viewport.evaluate((el) => el.getBoundingClientRect().bottom);
  const cardBodyBottom = await left.locator('.el-card__body').evaluate((el) => el.getBoundingClientRect().bottom);
  expect(viewportBottom).toBeCloseTo(cardBodyBottom, 0);
  const search = left.getByPlaceholder('搜索科室');
  const searchTop = (await search.boundingBox())!.y;
  await viewport.evaluate((element) => { element.scrollTo(80, 160); });
  expect(await viewport.evaluate((element) => element.scrollLeft > 0 && element.scrollTop > 0)).toBe(true);
  expect((await search.boundingBox())!.y).toBeCloseTo(searchTop, 0);
  await viewport.evaluate((element) => { element.scrollTo(0, 0); });

  await page.getByText('展开组织').click();
  await aligned();
  expect(await viewport.evaluate((el) => el.getBoundingClientRect().bottom)).toBeCloseTo(viewportBottom, 0);
  await page.setViewportSize({ width: 1150, height: 690 });
  await aligned();
  const handle = (await page.getByRole('separator').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 55, handle.y + handle.height / 2);
  await page.mouse.up();
  expect((await left.boundingBox())!.width).toBeCloseTo(355, 0);
  await page.getByRole('button', { name: '下一页' }).click();
  await aligned();
  const pager = (await page.locator('.employee-pagination').boundingBox())!;
  const rightBox = (await right.boundingBox())!;
  expect(rightBox.y + rightBox.height - pager.y - pager.height).toBeLessThanOrEqual(22);

  await page.locator('.fawvw-employee-page').evaluate((el) => { el.style.zoom = '1.1'; });
  await aligned();
  await page.locator('.fawvw-employee-page').evaluate((el) => { el.style.zoom = ''; });
  await page.setViewportSize({ width: 1150, height: 520 });
  await aligned();

  await page.setViewportSize({ width: 700, height: 620 });
  await expect(page.getByRole('separator')).toBeHidden();
  expect((await right.boundingBox())!.y).toBeGreaterThan((await left.boundingBox())!.y);
});


test('employee display departments reparent online nodes and keep Other outside system assignments', () => {
  const source = readFileSync(new URL('../src/views/ra/employee/index.vue', import.meta.url), 'utf8');
  const start = source.indexOf('function employeeDisplayDepartments(');
  const end = source.indexOf('const orgTreeData =', start);
  const script = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const project = new Function('EMPLOYEE_OTHER_ID', script + '\nreturn employeeDisplayDepartments;')('-1');
  const node = (id: string, label: string, children = []) => ({ id, label, children, depth: 1, childCount: children.length });
  const leaf = node('30', '科室');
  const realOther = node('40', '其他');
  const original = [
    { ...node('10', '原父节点'), children: [leaf, realOther] },
    node('20', '一汽大众有限公司'),
  ];
  const online = [
    { ...node('old', '原父节点'), systemDepartmentId: '10', activeStatus: 'A' },
    {
      ...node('new', '一汽大众有限公司'), systemDepartmentId: '20', activeStatus: 'A', children: [
        { ...node('leaf', '科室'), systemDepartmentId: '30', activeStatus: 'A' },
        { ...node('__FAW_OTHER__', '其他'), systemDepartmentId: '40', activeStatus: 'I' },
      ],
    },
  ];
  const display = project(original, online, true);
  expect(display[0].children).toEqual([]);
  expect(display[1].children.map(item => item.id)).toEqual(['30', '-1']);
  expect(original[0].children.map(item => item.id)).toEqual(['30', '40']);
  expect(project(original, online, false)[1].children.map(item => item.id)).toEqual(['30']);
});

test('synchronization records expose the old and new employee numbers', () => {
  const filename = 'employee/index.vue';
  const source = readFileSync(new URL('../src/views/ra/employee/index.vue', import.meta.url), 'utf8');
  const { descriptor, errors } = parse(source, { filename });
  expect(errors).toEqual([]);
  const template = descriptor.template!.content;
  expect(compileTemplate({ source: template, id: 'employee-sync-number-changes', filename }).errors).toEqual([]);
  expect(template).toContain('@click="openNumberChanges(row.taskNo)"');
  expect(template).toContain('label="原工号" prop="previousEmployeeNo"');
  expect(template).toContain('label="新工号" prop="employeeNo"');
});

test('employee details order profile fields and keep AD history below certificates', () => {
  const source = readFileSync(new URL('../src/views/ra/employee/index.vue', import.meta.url), 'utf8');
  const { descriptor } = parse(source);
  const template = descriptor.template!.content;
  const profile = template.match(/name="profile">([\s\S]*?)<\/el-tab-pane>/)?.[1];
  const qualification = template.match(/name="qualification">([\s\S]*?)<\/el-tab-pane>/)?.[1];
  expect(profile).toMatch(/label="姓名"[^\n]*\n\s*<el-descriptions-item label="性别">\{\{ detail.genderName/);
  expect(profile).toMatch(/label="入职时间">\{\{ detail.enterTime[^\n]*\n\s*<el-descriptions-item label="生日"/);
  expect(profile).toContain('优先按工号匹配');
  expect(profile).toContain('label-width="9rem"');
  expect(qualification).toContain('label-width="9rem"');
  expect(qualification).toMatch(/employee-ad-summary"[^>]+:column="1" border/);
  expect(source).toMatch(/employee-ad-summary\s*\{[\s\S]*?:deep\(\.el-descriptions__table\)\s*\{\s*table-layout: auto;/);
  expect(source).toMatch(/employee-ad-summary\s*\{[\s\S]*?:deep\(\.el-descriptions__label\)\s*\{\s*width: 1%;/);
  expect(source).toMatch(/\.employee-detail-descriptions\s*\{[\s\S]*?:deep\(\.el-descriptions__label\)\s*\{\s*white-space: nowrap;/);
  expect(qualification).toMatch(/名下证书[\s\S]*?<EmployeeCertificateInventory[\s\S]*?AD 上传记录[\s\S]*?<el-table/);
});

test('AD certificate lookup opens only for certificates and ignores a closed employee request', async () => {
  const source = readFileSync(new URL('../src/views/ra/components/EmployeeAdCertificatesDialog.vue', import.meta.url), 'utf8');
  const script = parse(source).descriptor.scriptSetup!.content;
  const logic = script.slice(script.indexOf('const fields'), script.indexOf('function download'));
  const compile = ts.transpileModule(logic + '\nreturn { open, cancel, visible, activeField };', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const infos: string[] = [];
  const errors: string[] = [];
  const dialog = new Function('ref', 'ElMessage', compile)(vue.ref, {
    info: (message: string) => infos.push(message),
    error: (message: string) => errors.push(message)
  });
  const empty = { userCertificate: [], userSMIMECertificate: [] };
  let reply!: (data: typeof empty) => void;
  const pending = dialog.open(() => new Promise(resolve => { reply = resolve; }));
  expect(dialog.visible.value).toBe(false);
  reply(empty);
  await pending;
  expect(dialog.visible.value).toBe(false);
  expect(infos).toEqual(['当前用户无证书']);
  await dialog.open(async () => { throw new Error('AD 中未找到匹配邮箱的用户'); });
  expect(dialog.visible.value).toBe(false);
  expect(errors).toEqual(['AD 中未找到匹配邮箱的用户']);
  const success = { ...empty, userSMIMECertificate: ['CERTIFICATE'] };
  await dialog.open(async () => success);
  expect(dialog.visible.value).toBe(true);
  expect(dialog.activeField.value).toBe('userSMIMECertificate');
  dialog.cancel();
  const obsolete = dialog.open(() => new Promise(resolve => { reply = resolve; }));
  dialog.cancel();
  reply(empty);
  await obsolete;
  expect(dialog.visible.value).toBe(false);
  expect(infos).toHaveLength(1);
});

test('organization count includes active mapped and local departments only, within the visible tree', () => {
  const { bindings } = pageHarness();
  bindings.localDepartments.value = [
    { id: '1', name: '总部', children: [
      { id: '2', name: '本地部门' }, { id: '3', name: '有效同步科室' },
      { id: '4', name: '停用科室' }, { id: '5', name: '其他' }
    ] }
  ];
  bindings.onlineDepartments.value = [
    { id: 'active', systemDepartmentId: '3', activeStatus: 'A', label: '有效同步科室' },
    { id: 'duplicate', systemDepartmentId: '3', activeStatus: 'I', label: '历史映射' },
    { id: 'inactive', systemDepartmentId: '4', activeStatus: 'I', label: '停用科室' },
    { id: '__FAW_OTHER__', systemDepartmentId: '5', activeStatus: 'A', label: '其他' },
    { id: 'out-of-scope', systemDepartmentId: '6', activeStatus: 'A', label: '未授权科室' },
    { id: 'deleted-dept', systemDepartmentId: '7', activeStatus: 'A', label: '已删除的系统部门' }
  ];
  bindings.showEmployeeOther.value = true;
  expect(bindings.orgIndex.value.has('4')).toBe(true);
  expect(bindings.orgIndex.value.has('-1')).toBe(true);
  expect(bindings.organizationCount.value).toBe(3); // 1 active synchronized, 2 local.
  bindings.orgKeyword.value = '停用科室';
  expect(bindings.orgMatches.value).toHaveLength(1);
  expect(bindings.organizationCount.value).toBe(3);
});

function pageHarness(initial: any = { status: 'RUNNING', taskNo: 'EMP-test' }) {
  const source = readFileSync(new URL('../src/views/ra/employee/index.vue', import.meta.url), 'utf8');
  const { descriptor, errors } = parse(source);
  expect(errors).toEqual([]);
  const compiled = compileScript(descriptor, { id: 'employee-sync-test' });
  const code = ts.transpileModule(compiled.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const messages: Array<{ type: string; text: string }> = [];
  let result = initial;
  let submissions = 0;
  let timer: (() => Promise<void>) | undefined;
  const unmountCallbacks: Array<() => void> = [];
  const exportQueries: unknown[] = [];
  const downloadedFiles: string[] = [];
  const api = new Proxy(
    {
      syncFawvwEmployees: async () => {
        submissions++;
        return { data: { status: 'RUNNING', taskNo: 'EMP-test' } };
      },
      getFawvwSyncTask: async () => {
        if (result instanceof Error) throw result;
        return { data: result };
      },
      exportEmployeeDirectory: async (query: unknown) => {
        exportQueries.push(query);
        return new Blob(['员工信息'], { type: 'text/csv' });
      }
    },
    { get: (target, key) => target[key as keyof typeof target] || (async () => ({ data: {} })) }
  );
  const message = Object.fromEntries(['success', 'warning', 'error', 'info'].map((type) => [type, (text: string) => messages.push({ type, text })]));
  const module = { exports: {} as any };
  const requireMock = (name: string) => {
    if (name === 'vue') return { ...vue, onMounted: () => {}, onActivated: () => {}, onDeactivated: () => {}, onUnmounted: (callback: () => void) => unmountCallbacks.push(callback) };
    if (name === 'vue-router') return { useRouter: () => ({}), useRoute: () => ({ path: '', query: {} }) };
    if (name === '@vueuse/core') return { useElementBounding: () => ({ top: vue.ref(0) }), useWindowSize: () => ({ height: vue.ref(800) }) };
    if (name === '@/hooks/useRaListRefreshOnReturn') return { useRaListRefreshOnReturn: () => {} };
    if (name === 'element-plus') return { ElMessage: message };
    if (name === '@/api/ra/employee') return api;
    if (name === '@/api/ra/employeeCert') return { getEmployeeAdUploadEnabled: async () => ({ data: true }) };
    if (name === 'file-saver') return { default: { saveAs: (_blob: Blob, filename: string) => downloadedFiles.push(filename) } };
    if (name === '@/utils/raCertificateDownload') return { certificateDownloadBlob: async (blob: Blob) => blob };
    if (name === '@/plugins/auth') return { default: { hasPermi: () => false } };
    if (name === '@/utils/fawvwEmployeeNavigation') return { directoryQueryId: () => undefined };
    if (
      name === '@/api/ra/dept' ||
      name === '@/api/ra/user' ||
      name === '@/api/ra/cert' ||
      name === '@/utils/raCertificateSubject' ||
      name === './LocalDirectoryDialogs.vue' ||
      name === './EmployeeCertificateInventory.vue' ||
      name === '../components/RaCertDetailDialog.vue' ||
      name === '@/utils/fawvwEmployeeStatus'
    ) {
      return {};
    }
    if (name === '../components/EmployeeAdCertificatesDialog.vue') return {};
    throw new Error(`Unexpected import: ${name}`);
  };
  new Function('require', 'module', 'exports', 'setTimeout', 'clearTimeout', code)(
    requireMock,
    module,
    module.exports,
    (callback: () => Promise<void>) => {
      timer = callback;
      return 1;
    },
    () => (timer = undefined)
  );
  const bindings = module.exports.default.setup({}, { expose: () => {} });
  return {
    bindings,
    messages,
    exportQueries,
    downloadedFiles,
    submissions: () => submissions,
    setResult: (value: any) => (result = value),
    poll: async () => {
      expect(timer).toBeDefined();
      await timer!();
    },
    unmount: () => unmountCallbacks.forEach(callback => callback()),
    pendingPoll: () => timer
  };
}

test('employee pagination keeps the first two and last pages at narrow and wide widths', () => {
  const h = pageHarness();
  h.bindings.total.value = 1000;
  h.bindings.queryParams.pageSize = 10;
  for (const size of [5, 7]) {
    h.bindings.employeePagerCount.value = size;
    for (const page of [1, 2, 20, 99, 100]) {
      h.bindings.queryParams.pageNum = page;
      const items = h.bindings.employeePageItems.value;
      const pages = items.map((item: { page: number | null }) => item.page);
      expect(pages).toContain(1);
      expect(pages).toContain(2);
      expect(pages).toContain(100);
      expect(pages).toContain(page);
      expect(pages.filter((item: number | null) => item === null).length).toBeLessThanOrEqual(2);
    }
  }
  h.bindings.queryParams.pageNum = 1;
  h.bindings.changeEmployeePagination(2, 10);
  expect(h.bindings.queryParams.pageNum).toBe(2);
  h.bindings.changeEmployeePagination(100, 50);
  expect(h.bindings.queryParams.pageNum).toBe(1);
  expect(h.bindings.queryParams.pageSize).toBe(50);
  h.unmount();
});

test('employee information export uses the last applied directory filters', async () => {
  const page = pageHarness();
  Object.assign(page.bindings.queryParams, { keyword: '张三', source: 'API', status: 'A', foreignFlag: false, pageNum: 3 });
  page.bindings.selectedDirectoryNode.value = '321';
  await page.bindings.loadEmployees();
  await page.bindings.downloadEmployeeInfo();
  expect(page.exportQueries).toHaveLength(0);

  page.bindings.summary.exportAllowed = true;
  page.bindings.queryParams.keyword = '尚未执行的搜索';
  await page.bindings.downloadEmployeeInfo();
  expect(page.exportQueries).toEqual([expect.objectContaining({
    keyword: '张三', source: 'API', status: 'A', foreignFlag: false, departmentId: '321'
  })]);
  expect(page.downloadedFiles).toEqual(['员工信息.csv']);
});

test('the employee detail keeps an unmapped department blank while the directory exposes its grouping', () => {
  const { bindings, unmount } = pageHarness();
  const unmapped = { id: 1, recordSource: 'API', cnName: '张三', domainAccount: 'zhangsan' };
  expect(bindings.toEmployeeListRow({ employee: unmapped, applicant: { deptName: '其他' } }).departmentName).toBeUndefined();
  expect(bindings.toEmployeeListRow({
    employee: { ...unmapped, departmentId: 'ABC' },
    applicant: { deptName: '系统科室' }
  }).departmentName).toBe('系统科室');
  unmount();
});

test('the directory flags a misclassified local account for recovery in the existing account form', () => {
  const { bindings, unmount } = pageHarness();
  bindings.detail.value = bindings.toEmployeeListRow({
    employee: { id: 1, raUserId: 12, recordSource: 'API', sourceStatus: 'A', identityStatus: 'VALID' },
    applicant: { id: 12, status: 0 },
    localRecoveryRequired: true
  });
  expect(bindings.detail.value.localRecoveryRequired).toBe(true);
  expect(bindings.canStartBusiness.value).toBe(false);
  const directory = readFileSync(new URL('../src/views/ra/employee/index.vue', import.meta.url), 'utf8');
  expect(directory).not.toContain('value="LOCAL_RECOVERY"');
  expect(bindings.canViewLocalRecovery.value).toBe(false);
  bindings.summary.canViewLocalRecovery = true;
  bindings.summary.canRestoreLocalAccounts = false;
  expect(bindings.canViewLocalRecovery.value).toBe(true);
  expect(bindings.canRecoverLocalAccounts.value).toBe(false);
  bindings.summary.canRestoreLocalAccounts = true;
  expect(bindings.canRecoverLocalAccounts.value).toBe(true);
  expect(directory).toContain('openAccount(undefined, detail.raUserId, detail, true)');
  const filename = 'LocalDirectoryDialogs.vue';
  const account = readFileSync(new URL('../src/views/ra/employee/LocalDirectoryDialogs.vue', import.meta.url), 'utf8');
  const { descriptor, errors } = parse(account, { filename });
  expect(errors).toEqual([]);
  expect(compileTemplate({ source: descriptor.template!.content, id: 'local-account-recovery', filename }).errors).toEqual([]);
  expect(compileScript(descriptor, { id: 'local-account-recovery' }).content).toContain('restoreLocalOrigin: true');
  unmount();
});

test('employee synchronization follows the background task and blocks duplicate clicks', async () => {
  const page = pageHarness();
  await page.bindings.handleSync();
  expect(page.bindings.syncing.value).toBe(true);
  await page.bindings.handleSync();
  expect(page.submissions()).toBe(1);
  expect(page.messages.some((m) => m.type === 'success')).toBe(false);
  page.setResult({ status: 'SUCCESS', taskNo: 'EMP-test', totalEmployees: 35060, invalidCount: 1 });
  await page.poll();
  expect(page.bindings.syncing.value).toBe(false);
  expect(page.messages.some((m) => m.type === 'success' && m.text.includes('35060'))).toBe(true);
  expect(page.messages.some((m) => m.type === 'warning')).toBe(false);
});

test('failed tasks and polling failures are not reported as successful synchronization', async () => {
  const failed = pageHarness({ status: 'FAILED', errorMessage: 'Incomplete snapshot' });
  await failed.bindings.handleSync();
  expect(failed.messages.some((m) => m.type === 'error' && m.text === 'Incomplete snapshot')).toBe(true);
  const disconnected = pageHarness(new Error('network failure'));
  await disconnected.bindings.handleSync();
  expect(disconnected.messages.some((m) => m.type === 'warning')).toBe(true);
  expect(disconnected.messages.some((m) => m.type === 'success')).toBe(false);
});

test('warnings remain visible and polling stops when the page is unmounted', async () => {
  const page = pageHarness();
  await page.bindings.handleSync();
  const warning = '同步完成，1 条员工记录未写入或更新，请查看无效记录';
  page.setResult({ status: 'SUCCESS', invalidCount: 2, errorMessage: warning });
  await page.poll();
  expect(page.messages.some((m) => m.type === 'warning' && m.text === warning)).toBe(true);
  page.unmount();
  const pending = pageHarness();
  await pending.bindings.handleSync();
  const latePoll = pending.pendingPoll()!;
  pending.unmount();
  expect(pending.pendingPoll()).toBeUndefined();
  const count = pending.messages.length;
  pending.setResult({ status: 'SUCCESS' });
  await latePoll();
  expect(pending.messages.length).toBe(count);
});
