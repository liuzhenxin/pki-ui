import { expect, test, type Page } from '@playwright/test';

test('creates an independent DER file publisher for CRLs', async ({ page }) => {
  const path = '/srv/crl/SM2Root01-v2/FAW-VW-SM2-Root-01.crl';
  await openPublishers(page);
  await page.getByRole('button', { name: '新增', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增发布者' });
  await dialog.getByPlaceholder('请输入发布者名称').fill('新顶级根全量 CRL');
  await dialog.getByText('请选择发布者类型', { exact: true }).click();
  await page.getByRole('option', { name: '文件系统（CRL）' }).click();
  await dialog.getByRole('combobox', { name: '关联根CA' }).click();
  await page.getByRole('option', { name: 'FAW-VW 新顶级根' }).click();
  await dialog.getByPlaceholder('/data/certs/published').click();
  await dialog.getByPlaceholder('/data/certs/published').fill(path);
  await expect(dialog.getByText('DER', { exact: true })).toBeVisible();
  const save = page.waitForRequest((request) => request.url().endsWith('/ca/v1/publishers') && request.method() === 'POST');
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  const { co } = (await save).postDataJSON();
  expect(co).toMatchObject({ name: '新顶级根全量 CRL', type: 'FILE', rootIds: ['701'] });
  expect(JSON.parse(co.conf)).toMatchObject({ path, publishPurpose: 'CRL', crlFormat: 'DER' });
  expect(JSON.parse(co.conf).clusterSyncEnabled).toBeUndefined();
  await expect(dialog).not.toBeVisible();
});

async function openPublishers(
  page: Page,
  rows: { id: string; name: string; type: string; enabled?: boolean; conf?: string }[] = [],
  canPublishCrl = false
) {
  await page.addInitScript(() => localStorage.setItem('Admin-Token', 'fixture-crl-publisher-session'));
  await page.route('**/dev-api/**', async (route) => {
    const url = new URL(route.request().url());
    const routePath = url.pathname.replace('/dev-api', '');
    const action = routePath.split('/').pop();
    const request = route.request();
    if (routePath.startsWith('/ca/v1/publishers/') && ['disable', 'enable'].includes(action || '')) {
      for (const row of rows) if (request.postDataJSON().includes(row.id)) row.enabled = action === 'enable';
    }
    if (routePath === '/ca/v1/publishers' && request.method() === 'DELETE') {
      rows = rows.filter((row) => !request.postDataJSON().includes(row.id));
    }
    const responses: Record<string, unknown> = {
      '/admin/v1/users/profile': {
        id: '1',
        username: 'fixture',
        permissions: [
          'ca:publisher:page',
          'ca:publisher:save',
          'ca:publisher:modify',
          'ca:publisher:publish',
          'ca:publisher:detail',
          ...(canPublishCrl ? ['ca:crl:publish'] : []),
          'ca:publisher:remove'
        ],
        extValues: { tenantId: '4' }
      },
      '/admin/v1/tenants/4': { name: 'CA', status: -1 },
      '/admin/v1/menus/list-tree-user': [
        {
          path: '/ca',
          name: 'Ca',
          component: 'Layout',
          meta: { title: 'CA' },
          children: [{ path: 'publisher', name: 'CaPublisher', component: 'ca/publisher/index', meta: { title: '发布者管理' } }]
        }
      ],
      '/ca/v1/publishers/page': { records: rows, total: rows.length },
      '/ca/v1/publishers/impact':
        action === 'impact'
          ? rows
              .filter((row) => request.postDataJSON().includes(row.id))
              .map((row) => ({
                id: row.id,
                name: row.name,
                enabled: row.enabled !== false,
                type: row.type,
                tableName: 'published_a',
                roots: 1,
                pending: row.enabled === false ? 0 : 24,
                history: 0,
                processing: 0,
                expiry: 0
              }))
          : [],
      '/ca/v1/publishers/81': rows[0],
      '/ca/v1/publishers/81/crl-sync':
        request.method() === 'POST'
          ? 2
          : [
              { node: 'ca-181', databaseNumber: '17', localNumber: '17', status: 'SYNCED', checkedAt: Date.now(), message: '文件一致' },
              { node: 'ca-219', databaseNumber: '17', localNumber: '16', status: 'STALE', checkedAt: Date.now() - 300000, message: '等待节点上报' }
            ],
      '/ca/v1/publishers/81/sync-history': [{ rootId: '700', status: 'COMPLETED', enqueuedCount: 7 }],
      '/ca/v1/roots/page': {
        records: [
          { id: '700', name: 'FAW-VW 旧顶级根' },
          { id: '701', name: 'FAW-VW 新顶级根' }
        ],
        total: 2
      }
    };
    await route.fulfill({ json: { code: 'OK', data: responses[routePath] ?? null } });
  });

  await page.goto('/ca/publisher');
}

test('publisher policies preserve an existing database mapping and target one publisher for sync', async ({ page }) => {
  const connection = { tableName: 'cert_a', url: 'jdbc:mysql://db/test', password: '******', payloadMode: 'CERT', statusColumn: 'state' };
  const row = { id: '81', name: '业务 A', type: 'DATABASE', conf: JSON.stringify(connection), rootIds: ['700'] };
  await openPublishers(page, [row]);
  await page.getByRole('button', { name: '历史同步' }).click();
  const sync = page.getByRole('dialog', { name: /历史同步/ });
  await expect(sync.getByText('扫描完成')).toBeVisible();
  const request = page.waitForRequest((r) => r.url().endsWith('/publishers/sync-history') && r.method() === 'POST');
  await sync.getByRole('button', { name: '开始同步' }).click();
  expect((await request).postDataJSON()).toMatchObject({ publisherId: '81', onlyMissing: true });
  await page.keyboard.press('Escape');
  await expect(sync).not.toBeVisible();
  await page.locator('.el-table__body .el-button:has(.el-icon)').nth(1).click();
  const edit = page.getByRole('dialog', { name: '修改发布者' });
  await expect(edit.getByText('保留发布记录', { exact: true })).toBeVisible();
  await edit.getByText('仅加密证书', { exact: true }).click();
  await edit.getByText('保留发布记录', { exact: true }).click();
  await page.getByRole('option', { name: /标记为已过期/ }).click();
  const saved = page.waitForRequest((r) => r.url().endsWith('/publishers') && r.method() === 'PUT');
  await edit.getByRole('button', { name: /确\s*定/ }).click();
  const { co } = (await saved).postDataJSON();
  expect(JSON.parse(co.conf)).toEqual({
    ...connection,
    publicationPolicy: {
      usage: 'ENCRYPTION',
      profileIds: [],
      syncOnBind: false,
      historyScope: 'VALID',
      expiryAction: 'MARK_EXPIRED',
      expiryIntervalMinutes: 60
    }
  });
  await expect(edit).not.toBeVisible();
  await page.getByRole('button', { name: '新增', exact: true }).click();
  const add = page.getByRole('dialog', { name: '新增发布者' });
  await add.getByText('请选择发布者类型', { exact: true }).click();
  await page.getByRole('option', { name: '数据库', exact: true }).click();
  await expect(add.getByText('删除发布目标中匹配的证书', { exact: true })).toBeVisible();
  await expect(add.getByText('全部证书', { exact: true }).locator('..')).toHaveClass(/is-checked/);
  await add.getByText('OCSP 专用状态表', { exact: true }).click();
  await expect(add.getByPlaceholder('cert_records')).toHaveValue('ocsp_pub_cert_status');
  await expect(add.getByText('仅加密证书', { exact: true })).toHaveCount(0);
  await expect(add.getByText('删除发布目标中匹配的证书', { exact: true })).toHaveCount(0);
  await add.getByText('通用发布表', { exact: true }).click();
  await expect(add.getByPlaceholder('cert_records')).toHaveValue('');
  await expect(add.getByText('仅加密证书', { exact: true })).toBeVisible();
});

test('requires disabling before deleting, previews impact and never requests external cleanup', async ({ page }) => {
  const rows = [
    { id: '81', name: '业务 A', type: 'DATABASE', enabled: true, rootIds: ['700'] },
    { id: '82', name: '业务 B', type: 'DATABASE', enabled: true }
  ];
  await openPublishers(page, rows);
  const row = page.getByRole('row').filter({ hasText: '业务 A' });
  await expect(row.getByRole('button', { name: '删除发布者' })).toBeDisabled();
  await row.getByRole('button', { name: '停用', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('published_a')).toBeVisible();
  await expect(dialog.getByText('24', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '确认停用' }).click();
  await expect(row.getByText('已停用')).toBeVisible();
  await expect(row.getByText('历史同步')).toHaveCount(0);
  await row.getByRole('button', { name: '启用', exact: true }).click();
  await dialog.getByRole('button', { name: '确认启用' }).click();
  await expect(row.getByText('已启用')).toBeVisible();
  await page.locator('.el-table__header .el-checkbox').first().click();
  await expect(page.getByRole('button', { name: '批量删除' })).toBeDisabled();
  await page.getByRole('button', { name: '批量停用' }).click();
  const disabling = page.waitForRequest((r) => r.url().endsWith('/publishers/disable'));
  await dialog.getByRole('button', { name: '确认停用' }).click();
  expect((await disabling).postDataJSON()).toEqual(['81', '82']);
  await expect(row.getByText('已停用')).toBeVisible();
  await row.getByRole('button', { name: '删除发布者' }).click();
  await expect(dialog.getByText(/外部发布表.*保留/)).toBeVisible();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '删除发布者' }).click();
  const removing = page.waitForRequest((r) => r.url().endsWith('/publishers') && r.method() === 'DELETE');
  await dialog.getByRole('button', { name: '确认删除' }).click();
  expect((await removing).postDataJSON()).toEqual(['81']);
  await expect(row).toHaveCount(0);
  await expect(page.getByText('业务 B')).toBeVisible();
});

test('cluster replication requires one CA and saves the DER file policy', async ({ page }) => {
  await openPublishers(page);
  await page.getByRole('button', { name: '新增', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增发布者' });
  await dialog.getByPlaceholder('请输入发布者名称').fill('双节点 CRL');
  await dialog.getByText('请选择发布者类型', { exact: true }).click();
  await page.getByRole('option', { name: '文件系统（CRL）' }).click();
  await dialog.getByPlaceholder('/data/certs/published').fill('/data/pki-public/crl/RSAAPPS01/full.crl');
  const toggle = dialog.getByRole('switch', { name: '集群自动同步' });
  await toggle.locator('..').click();
  await expect(toggle).toBeChecked();
  const submit = dialog.getByRole('button', { name: /确\s*定/ });
  await submit.click();
  await expect(page.getByText('集群同步仅支持一个 CA 的全量 DER CRL')).toBeVisible();
  await dialog.getByRole('combobox', { name: '关联根CA' }).click();
  await page.getByRole('option', { name: 'FAW-VW 新顶级根' }).click();
  await dialog.getByPlaceholder('/data/certs/published').click();
  const saved = page.waitForRequest((r) => r.url().endsWith('/ca/v1/publishers') && r.method() === 'POST');
  await submit.click();
  expect(JSON.parse((await saved).postDataJSON().co.conf)).toMatchObject({ clusterSyncEnabled: true, crlFormat: 'DER', publishPurpose: 'CRL' });
});

for (const canPublish of [false, true]) {
  test('cluster node status, retry permission ' + canPublish, async ({ page }) => {
    const conf = JSON.stringify({ clusterSyncEnabled: true, crlFormat: 'DER', publishPurpose: 'CRL' });
    await openPublishers(page, [{ id: '81', name: '集群 CRL', type: 'FILE', conf }], canPublish);
    await page.getByRole('button', { name: '节点状态' }).click();
    const dialog = page.getByRole('dialog', { name: /CRL 节点状态/ });
    await expect(dialog.getByText('ca-181')).toBeVisible();
    await expect(dialog.getByText('ca-219')).toBeVisible();
    await expect(dialog.getByText('上报超时')).toBeVisible();
    const sync = dialog.getByRole('button', { name: '立即同步' });
    if (!canPublish) {
      await expect(sync).toHaveCount(0);
      return;
    }
    const notified = page.waitForRequest((r) => r.url().endsWith('/publishers/81/crl-sync') && r.method() === 'POST');
    await sync.click();
    await notified;
    await expect(page.getByText(/已发送同步通知/)).toBeVisible();
  });
}
