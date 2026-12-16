import { expect, test, type Page, type Route } from '@playwright/test';

const businessLogPath = '/ca-log/ca-log-operator';
const retiredPath = '/ca-log/ca-log-audit-verify';
const sampleLogs = [
  { id: '99165217413398530', name: '签发证书', moduleName: '证书管理', status: 0, operator: 'issuer', ipAddress: '192.0.2.10', costTime: 12 },
  { id: '99165217413398529', name: '导入证书', moduleName: '证书管理', status: 1, operator: 'issuer', ipAddress: '192.0.2.11', costTime: 10 }
];

async function mockAuditSession(page: Page, respondToLog: (route: Route, statistics: boolean) => Promise<void>) {
  await page.addInitScript(() => localStorage.setItem('Admin-Token', 'fixture-ca-auditor'));
  await page.route('**/dev-api/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/dev-api', '');
    if (path === '/admin/v1/operate-logs/page' || path === '/admin/v1/operate-logs/statistics') {
      await respondToLog(route, path.endsWith('/statistics'));
      return;
    }
    const responses: Record<string, unknown> = {
      '/admin/v1/users/profile': {
        id: '404',
        username: 'auditor',
        permissions: ['sys:operate-log:page', 'sys:login-log:page', 'sys:audit:verify'],
        extValues: { tenantId: '4' }
      },
      '/admin/v1/tenants/4': { name: 'CA', status: -1 },
      '/admin/v1/login-logs/page': { records: [], total: 0 },
      '/admin/v1/menus/list-tree-user': [
        {
          path: '/ca-log',
          name: 'CaLog',
          component: 'Layout',
          meta: { title: '审计管理' },
          children: [
            { path: 'ca-log-login', name: 'CaLogLogin', component: 'ca/log/login/index', meta: { title: '登录日志' } },
            { path: 'ca-log-operator', name: 'CaLogOperator', component: 'ca/log/operator/index', meta: { title: '业务日志' } },
            { path: 'ca-log-audit-verify', name: 'CaAuditVerify', component: 'system/audit/index', meta: { title: '审计完整性校验' } }
          ]
        }
      ]
    };
    await route.fulfill({ json: { code: 'OK', data: responses[path] ?? [] } });
  });
}

test('CA 审计员的旧菜单及直达地址都无法打开完整性校验', async ({ page }) => {
  await mockAuditSession(page, (route) => route.fulfill({ json: { code: 'OK', data: { records: [], total: 0 } } }));
  await page.goto(businessLogPath);
  await expect(page.getByText('业务日志记录')).toBeVisible();
  await expect(page.getByText('审计完整性校验', { exact: true })).toHaveCount(0);
  await page.getByText('登录日志', { exact: true }).click();
  await expect(page.getByText('登录日志记录', { exact: true })).toBeVisible();

  await page.goto(retiredPath);
  await expect(page.getByText('找不到网页！', { exact: true })).toBeVisible();
});

test('业务日志使用接口状态和 IP，筛选、重置及统计使用同一查询条件', async ({ page }) => {
  const requests: { statistics: boolean; query: Record<string, unknown> }[] = [];
  await mockAuditSession(page, async (route, statistics) => {
    const query = route.request().postDataJSON();
    requests.push({ statistics, query });
    const records = sampleLogs.filter((row) => query.status === undefined || row.status === query.status);
    const data = statistics
      ? { total: records.length, success: records.filter((row) => row.status === 0).length, fail: records.filter((row) => row.status === 1).length }
      : { records, total: records.length };
    await route.fulfill({ json: { code: 'OK', data } });
  });
  await page.goto(businessLogPath);
  const firstLog = page.getByRole('row').filter({ hasText: '签发证书' });
  await expect(firstLog.getByText('成功', { exact: true })).toBeVisible();
  await expect(firstLog.getByText('192.0.2.10', { exact: true })).toBeVisible();
  await expect(firstLog.getByText('99165217413398530', { exact: true })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: '导入证书' }).getByText('失败', { exact: true })).toBeVisible();

  await page
    .locator('.el-select')
    .filter({ has: page.getByRole('combobox', { name: '状态', exact: true }) })
    .click();
  await page.getByRole('option', { name: '成功' }).click();
  await page.getByRole('button', { name: '搜索' }).click();
  await expect(page.getByRole('row').filter({ hasText: '导入证书' })).toHaveCount(0);
  const successQuery = { pageNum: 1, pageSize: 10, status: 0, serviceId: 'pki-ca' };
  expect(requests).toEqual(
    expect.arrayContaining([
      { statistics: false, query: successQuery },
      { statistics: true, query: successQuery }
    ])
  );

  await page.getByRole('button', { name: '重置' }).click();
  await expect(page.getByRole('row').filter({ hasText: '导入证书' })).toBeVisible();
});

test('较慢的旧查询不会覆盖新列表，统计失败时不沿用旧计数', async ({ page }) => {
  let releaseOldSearch!: () => void;
  const holdOldSearch = new Promise<void>((resolve) => {
    releaseOldSearch = resolve;
  });
  const oldResponses: Promise<void>[] = [];
  await mockAuditSession(page, async (route, statistics) => {
    const { operator } = route.request().postDataJSON();
    if (operator === 'old') {
      const response = holdOldSearch.then(() =>
        route.fulfill({ json: { code: 'OK', data: statistics ? { total: 100 } : { records: [sampleLogs[1]], total: 100 } } })
      );
      oldResponses.push(response);
      await response;
    } else if (operator === 'new' && statistics) {
      await route.fulfill({ json: { code: 'AUDIT_QUERY_ERROR', msg: '统计加载失败' } });
    } else {
      await route.fulfill({ json: { code: 'OK', data: statistics ? { total: 10 } : { records: [sampleLogs[0]], total: 1 } } });
    }
  });

  await page.goto(businessLogPath);
  const totalValue = page.locator('.stat-card').filter({ hasText: '操作总数' }).locator('.stat-value');
  await expect(totalValue).toHaveText('10');
  const operatorInput = page.getByPlaceholder('请输入操作人员');
  const search = page.getByRole('button', { name: '搜索' });
  await operatorInput.fill('old');
  await search.click();
  await expect.poll(() => oldResponses.length).toBe(2);
  await operatorInput.fill('new');
  await search.click();
  await expect(page.getByRole('row').filter({ hasText: '签发证书' })).toBeVisible();
  await expect(totalValue).toHaveText('—');

  const oldRequestsFinished = Promise.all(
    ['page', 'statistics'].map((endpoint) =>
      page.waitForResponse(
        (response) => response.url().endsWith('/operate-logs/' + endpoint) && response.request().postDataJSON()?.operator === 'old'
      )
    )
  );
  releaseOldSearch();
  await Promise.all([...oldResponses, oldRequestsFinished]);
  await expect(totalValue).toHaveText('—');
  await expect(page.getByRole('row').filter({ hasText: '签发证书' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: '导入证书' })).toHaveCount(0);
});

test('统计请求未返回时仍可查看业务日志', async ({ page }) => {
  let releaseStatistics!: () => void;
  const holdStatistics = new Promise<void>((resolve) => {
    releaseStatistics = resolve;
  });
  await mockAuditSession(page, async (route, statistics) => {
    if (statistics) await holdStatistics;
    const data = statistics ? { total: 1, success: 1, fail: 0 } : { records: [sampleLogs[0]], total: 1 };
    await route.fulfill({ json: { code: 'OK', data } });
  });
  await page.goto(businessLogPath);
  const totalValue = page.locator('.stat-card').filter({ hasText: '操作总数' }).locator('.stat-value');
  try {
    await expect(page.getByRole('row').filter({ hasText: '签发证书' })).toBeVisible();
    await expect(totalValue).toHaveText('—');
  } finally {
    releaseStatistics();
  }
  await expect(totalValue).toHaveText('1');
});

test('业务日志按 CA 来源分页，列表与详情展示审计记录的类别', async ({ page }) => {
  const records = [
    ...Array.from({ length: 4 }, (_, i) => ({
      ...sampleLogs[0],
      id: String(124 - i),
      name: '校验审计完整性',
      moduleName: '审计完整性校验',
      serviceId: 'pki-admin'
    })),
    { ...sampleLogs[1], id: '120', name: '重置用户密码', moduleName: '用户管理', serviceId: 'pki-admin' },
    { ...sampleLogs[0], id: '119', serviceId: 'pki-ca', moduleName: '根CA管理', name: '签发子CA', title: '旧类别', businessType: 1 },
    ...Array.from({ length: 10 }, (_, i) => ({ ...sampleLogs[0], id: String(118 - i), serviceId: 'pki-ca', name: '签发证书 ' + i }))
  ];
  await mockAuditSession(page, async (route, statistics) => {
    const query = route.request().postDataJSON();
    const matching = records.filter(
      (row) => (!query.serviceId || row.serviceId === query.serviceId) && (!query.moduleName || row.moduleName.includes(query.moduleName))
    );
    const start = (query.pageNum - 1) * query.pageSize;
    const data = statistics ? { total: matching.length } : { total: matching.length, records: matching.slice(start, start + query.pageSize) };
    await route.fulfill({ json: { code: 'OK', data } });
  });

  await page.goto(businessLogPath);
  const logTable = page.locator('.el-table');
  const firstRow = logTable.getByRole('row').filter({ hasText: '签发子CA' });
  await expect(firstRow.getByText('根CA管理')).toBeVisible();
  await expect(logTable.getByText('重置用户密码')).toHaveCount(0);
  await expect(logTable.getByText('审计完整性校验', { exact: true })).toHaveCount(0);
  const totalValue = page.locator('.stat-card').filter({ hasText: '操作总数' }).locator('.stat-value');
  await expect(totalValue).toHaveText('11');

  await firstRow.getByRole('button', { name: '查看审计日志详情' }).click();
  const detail = page.getByRole('dialog', { name: '操作日志详细' });
  await expect(detail.getByText('根CA管理', { exact: true })).toBeVisible();
  await expect(detail.getByText('签发子CA', { exact: true })).toBeVisible();
  await expect(detail.getByText('旧类别')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.locator('.btn-next').click();
  await expect(logTable.getByText('签发证书 9')).toBeVisible();
  await expect(logTable.getByText('签发子CA')).toHaveCount(0);
  await page.getByPlaceholder('请输入日志类别').fill('根CA');
  await page.getByRole('button', { name: '搜索' }).click();
  await expect(totalValue).toHaveText('1');
  await expect(firstRow).toBeVisible();
});

test('CA 审计首页的业务日志和失败数使用 CA 服务条件', async ({ page }) => {
  const queries: Record<string, unknown>[] = [];
  await mockAuditSession(page, async (route) => {
    const query = route.request().postDataJSON();
    queries.push(query);
    const records = query.serviceId === 'pki-ca' && query.status === undefined ? [sampleLogs[0]] : [];
    await route.fulfill({ json: { code: 'OK', data: { records, total: records.length } } });
  });
  await page.goto('/index');
  await expect(page.getByText('证书管理 / 签发证书', { exact: true })).toBeVisible();
  expect(queries).toEqual(
    expect.arrayContaining([
      { pageNum: 1, pageSize: 5, serviceId: 'pki-ca' },
      { pageNum: 1, pageSize: 5, serviceId: 'pki-ca', status: 1 }
    ])
  );
});
