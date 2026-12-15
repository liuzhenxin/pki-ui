import { expect, test, type Page, type Route } from '@playwright/test';

const profile = { id: '20', name: '测试证书模板', type: 'EndEntity', conf: '{}' };

async function mockProfiles(page: Page, getRecords: () => (typeof profile)[], handleRequest: (route: Route, url: URL) => Promise<boolean>) {
  await page.addInitScript(() => localStorage.setItem('Admin-Token', 'fixture-ca-template-transfer-session'));
  await page.route('**/dev-api/**', async (route) => {
    const url = new URL(route.request().url());
    url.pathname = url.pathname.replace('/dev-api', '');
    if (await handleRequest(route, url)) return;
    const records = getRecords();
    const responses: Record<string, unknown> = {
      '/admin/v1/users/profile': {
        id: '1',
        username: 'fixture',
        permissions: ['ca:profile:page', 'ca:profile:import', 'ca:profile:export', 'ca:profile:detail', 'ca:profile:modify'],
        extValues: { tenantId: '4' }
      },
      '/admin/v1/tenants/4': { name: 'CA', status: -1 },
      '/admin/v1/menus/list-tree-user': [
        {
          path: '/ca',
          name: 'Ca',
          component: 'Layout',
          meta: { title: 'CA' },
          children: [
            { path: 'profile', name: 'CaProfile', component: 'ca/profile/index', meta: { title: '模板管理' } },
            { path: 'profile/form', name: 'CaProfileForm', component: 'ca/profile/form', hidden: true, meta: { title: '修改证书模板' } }
          ]
        }
      ],
      '/ca/v1/profiles/page': { records, total: records.length },
      '/ca/v1/profiles/20': profile
    };
    await route.fulfill({ json: { code: 'OK', data: responses[url.pathname] ?? [] } });
  });
}

test('shows all subject fields, marks recommendations by purpose and restores a deleted custom OID', async ({ page }) => {
  const type = { oid: '1.3.6.1.4.1.99999.42', description: '企业内部编号' };
  const custom = { type, minOccurs: 0, maxOccurs: 3, regex: '[A-Z]+' };
  const record = {
    ...profile,
    name: '内部设备',
    type: 'EndEntity',
    conf: JSON.stringify({
      certLevel: 'EndEntity',
      metadata: { purpose: 'TLS_SERVER' },
      validity: '1y',
      subject: [{ type: 'commonName' }, custom],
      extensions: [
        { type: 'KeyUsage', keyUsage: { usages: [{ required: ['digitalSignature'] }] } },
        { type: 'ExtendedKeyUsage', extendedKeyUsage: { required: ['serverAuth'] } }
      ]
    })
  };
  await mockProfiles(
    page,
    () => [record],
    async (route, url) => {
      if (url.pathname === '/ca/v1/profiles/20') {
        await route.fulfill({ json: { code: 'OK', data: record } });
        return true;
      }
      if (url.pathname === '/ca/v1/profiles' && route.request().method() === 'PUT') {
        record.conf = route.request().postDataJSON().co.conf;
        await route.fulfill({ json: { code: 'OK' } });
        return true;
      }
      return false;
    }
  );
  await page.goto('/ca/profile');
  const edit = async () => {
    await page.goto('/ca/profile/form?id=20');
    await page.getByRole('tab', { name: '主题信息' }).click();
  };
  await edit();
  const row = page.locator('.rdn-item').filter({ has: page.getByText(type.description, { exact: true }) });
  await row.getByRole('button', { name: '删除' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: '添加字段' }).click();
  const blank = page.locator('.rdn-item').last();
  await blank.getByRole('combobox', { name: '字段类型' }).click();
  await expect(page.getByRole('option', { name: /邮政地址/ })).not.toContainText('推荐');
  await expect(page.getByRole('option', { name: /通用名称/ })).toContainText('推荐');
  await page.getByRole('option', { name: new RegExp(type.description) }).click();
  const shortcuts = page.locator('.quick-add-section');
  await expect(shortcuts.getByText(/通用名称/)).toContainText('推荐');
  await expect(shortcuts.getByText(/邮政地址/)).not.toContainText('推荐');
  await page.getByRole('tab', { name: '基本信息' }).click();
  const purpose = page.locator('.el-form-item').filter({ has: page.getByText('模板用途', { exact: true }) });
  await purpose.getByText('TLS 服务器', { exact: true }).click();
  await page.getByRole('option', { name: '通用终端证书', exact: true }).click();
  await page.getByRole('tab', { name: '主题信息' }).click();
  await expect(shortcuts.getByText(/邮政地址/)).toContainText('推荐');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(/\/ca\/profile$/);
  expect(JSON.parse(record.conf).subject).toContainEqual(custom);
  await edit();
  await expect(row.locator('.rdn-title')).toHaveText(type.description);
});

test('shows and saves key usage by OID and SAN by extension name', async ({ page }) => {
  const keyUsage = { usages: [{ required: ['digitalSignature'], optional: ['contentCommitment'] }] };
  const subjectAltName = { modes: ['DNSName', 'IPAddress', 'rfc822Name', 'directoryName'] };
  const authorityKeyIdentifier = { useIssuerAndSerial: true };
  const tlsProfile = {
    ...profile,
    name: 'TLS服务器证书模板',
    type: 'EndEntity',
    conf: JSON.stringify({
      certLevel: 'EndEntity',
      validity: '2y',
      keyAlgorithms: ['RSA-2048'],
      signatureAlgorithms: ['SHA256withRSA'],
      subject: [{ type: 'commonName' }],
      extensions: [
        { type: { oid: '2.5.29.15' }, required: true, keyUsage },
        {
          type: 'subjectAlternativeName',
          inRequest: 'required',
          subjectAltName: { modes: ['dNSName', 'DNSName', 'IPAddress', 'iPAddress', 'RFC822Name'] }
        },
        { type: { oid: '2.5.29.37' }, extendedKeyUsage: { required: ['serverAuth'] } },
        { type: 'AuthorityKeyIdentifier', authorityKeyIdentifier }
      ]
    })
  };
  await mockProfiles(
    page,
    () => [tlsProfile],
    async (route, url) => {
      const method = route.request().method();
      if (url.pathname === '/ca/v1/profiles/20' && method === 'GET') {
        await route.fulfill({ json: { code: 'OK', data: tlsProfile } });
        return true;
      }
      if (url.pathname === '/ca/v1/profiles' && method === 'PUT') {
        const { name, conf } = route.request().postDataJSON().co;
        Object.assign(tlsProfile, { name, conf });
        await route.fulfill({ json: { code: 'OK', data: null } });
        return true;
      }
      return false;
    }
  );

  await page.goto('/ca/profile');
  await page.goto('/ca/profile/form?id=20');
  const purpose = page.locator('.el-form-item').filter({ has: page.getByText('模板用途', { exact: true }) });
  await expect(purpose).toContainText('TLS 服务器');
  await page.getByPlaceholder('请输入模板名称').fill('邮件服务设备');
  await expect(purpose).toContainText('TLS 服务器');
  await page.getByRole('tab', { name: '扩展信息' }).click();
  await expect(page.getByRole('checkbox', { name: '数字签名', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '不可否认性', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'DNS 名称', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'IP地址', exact: true })).toBeChecked();

  const codeSigning = page.getByRole('checkbox', { name: '代码签名', exact: true });
  const codeSigningLabel = page.locator('label').filter({ has: codeSigning });
  await codeSigningLabel.click();
  await codeSigningLabel.click();
  await expect(codeSigningLabel).toBeVisible();
  await codeSigningLabel.click();

  const group = page.getByRole('group').filter({ has: page.getByRole('checkbox', { name: 'DNS 名称', exact: true }) });
  await expect(group.getByRole('checkbox')).toHaveCount(8);
  await expect(group.locator('.keyusage-checkbox-item').filter({ hasText: '推荐' }).locator('label')).toHaveText(['DNS 名称', 'IP地址']);
  const email = group.getByRole('checkbox', { name: '电子邮件地址', exact: true });
  const directory = group.getByRole('checkbox', { name: '目录名称', exact: true });
  await expect(email).toBeChecked();
  const emailLabel = group.getByText('电子邮件地址', { exact: true });
  await emailLabel.click();
  await expect(email).not.toBeChecked();
  await expect(emailLabel).toBeVisible();
  await emailLabel.click();
  await group.getByText('目录名称', { exact: true }).click();

  const headers = page.locator('.extension-header');
  const titles = headers.locator('> span');
  const order = ['增强密钥用法', '主体备用名称', '密钥用法', '颁发机构密钥标识符'];
  await expect(headers.first().getByRole('button', { name: '上移' })).toBeDisabled();
  await expect(headers.last().getByRole('button', { name: '下移' })).toBeDisabled();
  const moveEkuUp = headers.filter({ hasText: '增强密钥用法' }).getByRole('button', { name: '上移' });
  await moveEkuUp.click();
  await moveEkuUp.click();
  await expect(moveEkuUp).toBeDisabled();
  await headers.nth(1).getByRole('button', { name: '下移' }).click();
  await expect(titles).toHaveText(order);
  await expect(codeSigning).toBeChecked();
  await expect(directory).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '数字签名', exact: true })).toBeChecked();

  await page.getByRole('tab', { name: '基本信息' }).click();
  await purpose.getByText('TLS 服务器', { exact: true }).click();
  await page.getByRole('option', { name: '通用终端证书', exact: true }).click();

  const request = page.waitForRequest((item) => item.url().endsWith('/ca/v1/profiles') && item.method() === 'PUT');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  expect(JSON.parse((await request).postDataJSON().co.conf).extensions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        keyUsage: {
          usages: [
            expect.objectContaining({ value: 'digitalSignature', required: true }),
            expect.objectContaining({ value: 'nonRepudiation', required: false })
          ]
        }
      }),
      expect.objectContaining({ inRequest: 'required', subjectAltName }),
      expect.objectContaining({ authorityKeyIdentifier })
    ])
  );
  await expect(page).toHaveURL(/\/ca\/profile$/);
  await page.goto('/ca/profile/form?id=20');
  await expect(purpose).toContainText('通用终端证书');
  await expect(page.getByPlaceholder('请输入模板名称')).toHaveValue('邮件服务设备');
  await page.getByRole('tab', { name: '扩展信息' }).click();
  await expect(titles).toHaveText(order);
  await expect(email).toBeChecked();
  await expect(directory).toBeChecked();
  await expect(codeSigning).toBeChecked();
});
