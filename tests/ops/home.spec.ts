import { expect, test } from '@playwright/test';

const cases = [
  { title: '宽屏并排显示日志入口且支持键盘访问', mobile: false, both: true },
  { title: '窄屏纵向排列两个日志入口', mobile: true, both: true },
  { title: '窄屏按权限显示单个日志入口', mobile: true, both: false },
  { title: '未注册操作日志菜单时只加载登录记录', mobile: false, both: false, missingMenu: true }
];

for (const { title, mobile, both, missingMenu } of cases) {
  test(title, async ({ page }, testInfo) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1600, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('Admin-Token', 'fixture-ops');
      localStorage.setItem('tenantId', '1');
    });
    const permissions = ['ops:logs:login:view'];
    if (both || missingMenu) permissions.push('ops:logs:operate:view');
    const requests: string[] = [];
    let failOperate = false;
    let emptyLogin = false;
    await page.route(/\/(?:dev-api|api-gateway)\//, async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/(dev-api|api-gateway)/, '');
      if (path.startsWith('/admin/v1/ops-audit-logs/')) {
        const kind = path.split('/').pop()!;
        requests.push(kind + ':' + new URL(route.request().url()).searchParams.get('pageSize'));
        if (kind === 'operate' && failOperate) {
          await route.fulfill({ status: 503, json: { message: 'unavailable' } });
          return;
        }
        const createTime = '2026-12-12T01:36:26Z';
        const records =
          kind === 'login'
            ? emptyLogin
              ? []
              : [
                  { id: '201', username: 'auditor', ipAddress: '192.0.2.12', status: 0, createTime },
                  { id: '199', username: 'admin', ipAddress: '192.0.2.21', status: 1, createTime: '2026-12-12T01:20:18Z' }
                ]
            : [{ id: '203', operator: 'admin', moduleName: '告警管理', name: '更新告警规则', status: 0, createTime }];
        await route.fulfill({ json: { code: 'OK', data: { total: records.length, records } } });
        return;
      }
      const responses: Record<string, unknown> = {
        '/admin/v1/users/profile': { id: '2', username: 'auditor', permissions, extValues: { tenantId: '1' } },
        '/admin/v1/tenants/1': { name: '平台运维中心', status: -1 },
        '/admin/v1/menus/list-tree-user': [
          {
            path: '/ops',
            name: 'Ops',
            component: 'Layout',
            meta: { title: '平台运维' },
            children: [
              { path: 'login-logs', name: 'OpsLoginLogs', component: 'ops/audit/LoginLogs', meta: { title: '登录日志' } },
              { path: 'operate-logs', name: 'OpsOperateLogs', component: 'ops/audit/OperateLogs', meta: { title: '操作日志' } }
            ].filter((item) => !missingMenu || item.path === 'login-logs')
          }
        ]
      };
      await route.fulfill({ json: { code: 'OK', data: responses[path] ?? [] } });
    });
    await page.goto('/index');
    const nav = page.getByRole('navigation', { name: '常用运维入口' });
    const login = nav.getByRole('link', { name: /登录日志/ });
    await expect(login).toBeVisible();
    await expect(nav.getByRole('link')).toHaveCount(both ? 2 : 1);
    await expect(page.getByRole('heading', { name: '运维审计工作台' })).toBeVisible();
    await expect(page.getByText('当前账号 auditor', { exact: false })).toBeVisible();
    const loginPanel = nav.getByRole('article', { name: '登录日志' });
    await expect(loginPanel.getByText('共 2 条')).toBeVisible();
    await expect(loginPanel.getByText('失败', { exact: true })).toBeVisible();
    expect(requests).toContain('login:4');
    if (!both) expect(requests).toEqual(['login:4']);
    const rect = await loginPanel.boundingBox();
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await page.locator('.ops-home').evaluate((el) => el.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(page.viewportSize()!.height);
    await page.screenshot({ path: testInfo.outputPath('home.png'), animations: 'disabled' });
    if (both) {
      const operate = nav.getByRole('link', { name: /操作日志/ });
      const operatePanel = nav.getByRole('article', { name: '操作日志' });
      await expect(operatePanel.getByText('更新告警规则')).toBeVisible();
      const operateRect = await operatePanel.boundingBox();
      if (mobile) expect(operateRect!.y).toBeGreaterThan(rect!.y + rect!.height);
      else expect(operateRect!.y).toBeCloseTo(rect!.y);
      if (!mobile) {
        failOperate = true;
        await page.getByRole('button', { name: '刷新记录' }).click();
        await expect(operatePanel.getByRole('status')).toContainText('加载失败');
        await expect(loginPanel.getByText('共 2 条')).toBeVisible();
        failOperate = false;
        emptyLogin = true;
        await page.getByRole('button', { name: '刷新记录' }).click();
        await expect(loginPanel.getByText('暂无登录日志')).toBeVisible();
        await expect(operatePanel.getByText('更新告警规则')).toBeVisible();
      }
      await login.focus();
      await page.keyboard.press('Tab');
      await expect(operate).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/ops\/operate-logs$/);
    }
  });
}
