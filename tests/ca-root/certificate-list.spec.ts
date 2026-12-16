import { expect, test, type Locator, type Page } from '@playwright/test';
import { KEYUTIL, KJUR } from 'jsrsasign';

const key = KEYUTIL.generateKeypair('EC', 'secp256r1');
const issuer = '/DC=example/DC=company/CN=Example Root CA';
const rootName = 'Example Root CA';
const childName = 'Example Subordinate CA';

function certificate(subject: string, serial: number) {
  return new KJUR.asn1.x509.Certificate({
    version: 3,
    serial: { int: serial },
    sigalg: 'SHA256withECDSA',
    issuer: { str: issuer },
    subject: { str: subject },
    notbefore: '000101000000Z',
    notafter: '20990101000000Z',
    sbjpubkey: key.pubKeyObj,
    cakey: key.prvKeyObj
  }).getPEM();
}

const roots = [
  { id: '1', name: rootName, cert: certificate(issuer, 1), selfSigned: true, imported: true, caStatus: 'inactive', signerId: '10' },
  {
    id: '2',
    name: childName,
    cert: certificate(`/DC=example/O=Development+OU=Internal/CN=${childName}`, 2),
    selfSigned: false,
    imported: true,
    parentRootId: '1',
    caStatus: 'inactive'
  },
  {
    id: '3',
    name: 'Independent CA',
    cert: certificate('/O=Independent Organization/OU=Infrastructure', 3),
    selfSigned: true,
    caStatus: 'active'
  }
];

async function openList(page: Page, permissions: string[], listRoots = () => roots) {
  await page.addInitScript(() => localStorage.setItem('Admin-Token', 'fixture-ca-session'));
  await page.route('**/dev-api/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/dev-api', '');
    const responses: Record<string, unknown> = {
      '/admin/v1/users/profile': { id: '1', username: 'fixture', permissions, extValues: { tenantId: '4' } },
      '/admin/v1/tenants/4': { name: 'CA', status: -1 },
      '/admin/v1/menus/list-tree-user': [
        {
          path: '/ca',
          name: 'Ca',
          component: 'Layout',
          meta: { title: 'CA' },
          children: [{ path: 'root', name: 'RootCert', component: 'ca/root/index', meta: { title: 'CA 证书管理' } }]
        }
      ],
      '/ca/v1/roots/tree': listRoots(),
      '/ca/v1/roots/1': roots[0],
      '/ca/v1/roots/1/download': roots[0]
    };
    if (path === '/ca/v1/roots/page') {
      const name = route.request().postDataJSON()?.name?.trim().toLowerCase() ?? '';
      const records = listRoots().filter((root) => root.name.toLowerCase().includes(name));
      responses[path] = { records, total: records.length };
    }
    await route.fulfill({ json: { code: 'OK', data: responses[path] ?? [] } });
  });
  await page.goto('/ca/root');
  await expect(page.getByRole('columnheader', { name: '证书名称' })).toBeVisible({ timeout: 20000 });
}

const certificateRow = (page: Page, name: string) =>
  page.locator('.ca-root-table tbody tr').filter({ has: page.locator('.ca-root-name-text').and(page.getByText(name, { exact: true })) });

const rootSubjectName = 'FAW-VW-CA-SM2-Root-01';
const rootSubject = `C=CN,DC=IN,DC=FAW-VW,O=FAW-VW,OU=PKI,CN=${rootSubjectName}`;
const rootSubjectProfile = {
  id: '31',
  name: 'RootCA证书模板',
  type: 'RootCA',
  conf: JSON.stringify({
    certLevel: 'RootCA',
    validity: '50y',
    subject: [
      { type: 'country', minOccurs: 0 },
      { type: 'domainComponent', minOccurs: 0, maxOccurs: 2 },
      { type: 'organization', minOccurs: 0 },
      { type: 'organizationalUnit', minOccurs: 0 },
      { type: 'commonName' }
    ]
  })
};
const rootTestSigner = { id: '12', name: 'Root CA test signer', algo: 'SM2', signerType: 'PKCS12' };

async function fillWindowsSubject(form: Page | Locator, commonName = rootSubjectName) {
  const subject = form.locator('.cert-subject-container');
  await expect(subject.locator('label')).toHaveText(['通用名称(CN)', '组织单位(OU)', '组织(O)', '域名组件(DC)', '域名组件(DC)', '国家(C)']);
  await subject.getByPlaceholder('请输入通用名称(CN)', { exact: true }).fill(commonName);
  await subject.getByPlaceholder('请输入组织单位(OU)', { exact: true }).fill('PKI');
  await subject.getByPlaceholder('请输入组织(O)', { exact: true }).fill('FAW-VW');
  const dc = subject.getByRole('textbox', { name: '域名组件(DC)', exact: true });
  await dc.nth(0).fill('FAW-VW');
  await dc.nth(1).fill('IN');
  await subject.getByText('请选择国家', { exact: true }).click();
  await subject.page().getByRole('option', { name: '中国 (CN)', exact: true }).click();
}

async function expectEmptyRootUris(form: Page | Locator) {
  for (const name of ['CA证书URI', 'CRL URI', 'OCSP URI']) {
    await expect(form.getByRole('textbox', { name, exact: true })).toHaveValue('');
  }
}

test('创建根 CA 时按 Windows 顺序输入 DN 并按 DER 顺序提交', async ({ page }) => {
  await openList(page, ['ca:root:gen']);
  await page.route('**/ca/v1/profiles/list', (route) => route.fulfill({ json: { code: 'OK', data: [rootSubjectProfile] } }));
  await page.route('**/ca/v1/profiles/31', (route) => route.fulfill({ json: { code: 'OK', data: rootSubjectProfile } }));
  await page.route('**/ca/v1/signers/list', (route) => route.fulfill({ json: { code: 'OK', data: [rootTestSigner] } }));
  await page.route('**/ca/v1/roots/gen', (route) => route.fulfill({ json: { code: 'OK', data: { rootId: '4' } } }));
  await page.getByRole('button', { name: '创建证书' }).click();
  await page.getByRole('menuitem', { name: '创建根CA证书' }).click();
  const dialog = page.getByRole('dialog', { name: '创建根CA证书' });
  await dialog.getByPlaceholder('请输入证书名称').fill(rootSubjectName);
  await fillWindowsSubject(dialog);
  await dialog.getByRole('tab', { name: 'URI配置', exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: 'CPS URI' })).toHaveCount(0);
  await expectEmptyRootUris(dialog);
  await dialog.getByRole('textbox', { name: 'CRL URI', exact: true }).fill('https://ca.example.com/root.crl');
  const issue = page.waitForRequest('**/ca/v1/roots/gen');
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  const { co } = (await issue).postDataJSON();
  expect(co).toMatchObject({ subject: rootSubject, keepSubjectOrder: true });
  expect(co).toMatchObject({ caCertUris: [], crlUris: ['https://ca.example.com/root.crl'], ocspUris: [] });
  expect(co).not.toHaveProperty('cpsUri');
});

test('创建根 CA 时仅为带证书策略的模板提供 CPS URI，切换模板会清空输入', async ({ page }) => {
  await openList(page, ['ca:root:gen']);
  const policyProfile = {
    ...rootSubjectProfile,
    id: '32',
    name: '带策略的自定义根模板',
    conf: JSON.stringify({
      ...JSON.parse(rootSubjectProfile.conf),
      extensions: [{ type: 'CertificatePolicies', certificatePolicies: { certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0' }] } }]
    })
  };
  await page.route('**/ca/v1/profiles/list', (route) => route.fulfill({ json: { code: 'OK', data: [policyProfile, rootSubjectProfile] } }));
  await page.route('**/ca/v1/profiles/31', (route) => route.fulfill({ json: { code: 'OK', data: rootSubjectProfile } }));
  await page.route('**/ca/v1/profiles/32', (route) => route.fulfill({ json: { code: 'OK', data: policyProfile } }));
  const openForm = async () => {
    await page.getByRole('button', { name: '创建证书' }).click();
    await page.getByRole('menuitem', { name: '创建根CA证书' }).click();
    const dialog = page.getByRole('dialog', { name: '创建根CA证书' });
    await dialog.getByRole('tab', { name: 'URI配置', exact: true }).click();
    return dialog;
  };

  const dialog = await openForm();
  const cps = dialog.getByRole('textbox', { name: 'CPS URI' });
  await expect(cps).toHaveValue('');
  await expect(cps).not.toHaveAttribute('placeholder', /faw-vw/);
  await cps.fill('https://ca.example.com/cps.html');
  const selectProfile = async (name: string) => {
    await dialog.getByRole('tab', { name: '基本信息', exact: true }).click();
    await dialog.getByRole('combobox', { name: '证书模板' }).press('Enter');
    await page.getByRole('option', { name, exact: true }).click();
    await dialog.getByRole('tab', { name: 'URI配置', exact: true }).click();
  };
  await selectProfile(rootSubjectProfile.name);
  await expect(cps).toHaveCount(0);
  await selectProfile(policyProfile.name);
  await expect(cps).toHaveValue('');
  await cps.fill('https://ca.example.com/cps.html');
  await dialog.getByRole('textbox', { name: 'OCSP URI' }).fill('https://ca.example.com/ocsp');
  await dialog.getByRole('button', { name: /取\s*消/ }).click();
  await expect(dialog).toBeHidden();

  const reopened = await openForm();
  await expectEmptyRootUris(reopened);
  await expect(reopened.getByRole('textbox', { name: 'CPS URI' })).toHaveValue('');
});

test('初始化根 CA 时无证书策略的模板不提交 CPS URI，DN 按 DER 顺序提交', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('Admin-Token', 'fixture-ca-session'));
  await page.route('**/dev-api/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/dev-api', '');
    const responses: Record<string, unknown> = {
      '/admin/v1/users/profile': { id: '1', username: 'fixture', permissions: ['*:*:*'], extValues: { tenantId: '4' } },
      '/admin/v1/tenants/4': { code: 'ca', name: 'CA', status: 1 },
      '/admin/v1/menus/list-tree-init': [
        { path: '/ca', name: 'Ca', component: 'Layout', children: [{ path: 'setup', name: 'CaSetup', component: 'ca/init/index' }] }
      ],
      '/admin/v1/application-authorization/ui-context': {
        mode: 'LEGACY',
        policyVersion: '1',
        authzEpoch: '1',
        multiRoleEnabled: false,
        customRoleEnabled: false,
        roleChangeEnabled: false,
        actions: [],
        createCandidates: [],
        assignableRoleIds: []
      },
      '/ca/v1/init/status': { tenantStatus: 1, profileCount: 1, signerCount: 1, rootCount: 0 },
      '/ca/v1/profiles/init-list': [rootSubjectProfile],
      '/ca/v1/profiles/31': rootSubjectProfile,
      '/ca/v1/signers/list': [rootTestSigner],
      '/ca/v1/roots/gen': { rootId: '4', cert: roots[0].cert }
    };
    await route.fulfill({ json: { code: 'OK', data: responses[path] ?? [] } });
  });

  await page.goto('/ca/setup');
  await page.getByRole('tab', { name: 'URI配置', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'CPS URI' })).toHaveCount(0);
  await expectEmptyRootUris(page);
  await page.getByRole('tab', { name: '基本信息', exact: true }).click();
  await page.getByPlaceholder('请输入CA名称').fill(rootSubjectName);
  await page.getByText('请选择签名者', { exact: true }).click();
  await page.getByRole('option', { name: rootTestSigner.name }).click();
  await fillWindowsSubject(page);
  const issue = page.waitForRequest('**/ca/v1/roots/gen');
  await page.getByRole('button', { name: '下一步' }).click();
  const { co } = (await issue).postDataJSON();
  expect(co).toMatchObject({ caCertUris: [], crlUris: [], ocspUris: [] });
  expect(co).toMatchObject({ subject: rootSubject, keepSubjectOrder: true });
  expect(co).not.toHaveProperty('cpsUri');
});

test('长 DN 保持单行摘要，键盘可查看完整属性，搜索和重置可更新列表', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openList(page, ['*:*:*']);

  const child = certificateRow(page, childName);
  const subject = child.getByRole('cell').nth(2).getByText(childName, { exact: true });
  await expect(subject).toHaveCSS('white-space', 'nowrap');
  await expect.poll(() => child.evaluate((row) => row.getBoundingClientRect().height)).toBeLessThan(90);
  const scroll = page.locator('.ca-root-table .el-scrollbar__wrap');
  await expect.poll(() => scroll.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await subject.focus();
  await expect(page.getByRole('tooltip').filter({ hasText: `DC=example, OU=Internal + O=Development, CN=${childName}` })).toBeVisible();
  await expect(certificateRow(page, 'Independent CA')).toContainText('O=Independent Organization, OU=Infrastructure');
  await expect(child).toContainText('2000-01-01');
  await expect(child).toContainText('2099-01-01');

  const filter = page.getByRole('textbox', { name: '证书名称' });
  await filter.fill(' subordinate ');
  await filter.press('Enter');
  await expect(child).toBeVisible();
  await expect(certificateRow(page, 'Independent CA')).toHaveCount(0);

  await filter.fill('不存在的证书');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.getByText('未找到匹配的证书')).toBeVisible();
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(certificateRow(page, 'Independent CA')).toBeVisible();
});

test('子 CA 模板指定主题顺序时，表单保留两个 DC 在 CN 之前', async ({ page }) => {
  await openList(page, ['ca:root:gen']);
  const name = 'FAW-VW SM2 APPS-01 下级 CA';
  await page.route('**/ca/v1/profiles/list', (route) => route.fulfill({ json: { code: 'OK', data: [{ id: '20', name }] } }));
  await page.route('**/ca/v1/profiles/20', (route) =>
    route.fulfill({
      json: {
        code: 'OK',
        data: {
          id: '20',
          name,
          conf: JSON.stringify({
            keepSubjectOrder: true,
            subject: [
              { type: 'domainComponent', minOccurs: 2, maxOccurs: 2 },
              { type: 'commonName', maxOccurs: 1 }
            ]
          })
        }
      }
    })
  );

  await page.getByRole('button', { name: '创建证书' }).click();
  await page.getByRole('menuitem', { name: '创建子CA证书' }).click();
  const dialog = page.getByRole('dialog', { name: '创建子CA证书' });
  await expect(dialog.locator('.cert-subject-container label')).toHaveText(['域名组件(DC)', '域名组件(DC)', '通用名称(CN)']);
});

test('更多菜单按权限和签发状态显示，窄屏在表格内横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openList(page, ['ca:root:detail', 'ca:root:enable']);
  const parent = certificateRow(page, rootName);
  const table = page.locator('.ca-root-table');
  const scroll = table.locator('.el-scrollbar__wrap');
  await expect.poll(() => scroll.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await expect(table.getByRole('button', { name: '下载', exact: true })).toHaveCount(0);
  await expect(certificateRow(page, 'Independent CA').getByRole('button', { name: '更多' })).toHaveCount(0);
  await parent.getByRole('button', { name: '更多' }).click();
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText([/^启用(?:签发)?$/]);
});

test('签发序列号长度可独立保存并拒绝超界值', async ({ page }) => {
  await openList(page, ['ca:root:modify']);
  const writes: unknown[] = [];
  await page.route('**/ca/v1/roots/1/issued-serial-number-length', async (route) => {
    if (route.request().method() === 'PUT') writes.push(route.request().postDataJSON());
    await route.fulfill({ json: { code: 'OK', data: writes.length ? 20 : 8 } });
  });
  await certificateRow(page, rootName).getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '签发序列号长度' }).click();
  const dialog = page.getByRole('dialog', { name: /签发序列号长度/ });
  const input = dialog.getByRole('textbox');
  await expect(input).toHaveValue('8');
  await input.fill('21');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog.getByText('请输入 8 到 20 的整数')).toBeVisible();
  expect(writes).toEqual([]);

  await input.fill('20');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(page.getByText('签发序列号长度已保存')).toBeVisible();
  expect(writes).toEqual([{ bytes: 20 }]);
});

for (const [id, caType, name] of [
  ['1', '根 CA', rootName],
  ['2', '中间 CA', childName]
]) {
  test(`删除${caType}时只提交已停用的目标记录`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    let removed = false;
    const requests: unknown[] = [];
    const eligibleList = id === '1' ? roots.filter((root) => root.id !== '2') : roots;
    await openList(page, ['ca:root:remove'], () => (removed ? eligibleList.filter((root) => root.id !== id) : eligibleList));
    await page.route('**/dev-api/ca/v1/roots', async (route) => {
      expect(route.request().method()).toBe('DELETE');
      requests.push(route.request().postDataJSON());
      removed = true;
      await route.fulfill({ json: { code: 'OK' } });
    });
    await expect(certificateRow(page, 'Independent CA').getByRole('button', { name: '更多' })).toHaveCount(0);

    const certificate = certificateRow(page, name);
    await certificate.getByRole('button', { name: '更多' }).click();
    await page.getByRole('menuitem', { name: `删除${caType}` }).click();
    const dialog = page.getByRole('dialog', { name: `删除${caType}` });
    await expect(dialog).toContainText(name);
    await expect(dialog).toContainText('模板授权将一并解除');
    await expect(dialog).toContainText(/SHA-256 指纹 [a-f0-9]{64}/);
    await expect.poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await dialog.getByRole('button', { name: '取消' }).click();
    expect(requests).toEqual([]);

    await certificate.getByRole('button', { name: '更多' }).click();
    await page.getByRole('menuitem', { name: `删除${caType}` }).click();
    await dialog.getByRole('button', { name: '确认删除' }).click();
    await expect(page.getByText(`${caType}已删除`)).toBeVisible();
    await expect(certificate).toHaveCount(0);
    expect(requests).toEqual([[id]]);
  });
}

test('删除中间 CA 被签发历史阻断时保留记录并显示服务端原因', async ({ page }) => {
  await openList(page, ['ca:root:remove']);
  await page.route('**/dev-api/ca/v1/roots', (route) => route.fulfill({ json: { code: '400', msg: '该 CA 存在证书签发历史' } }));
  const child = certificateRow(page, childName);
  await child.getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '删除中间 CA' }).click();
  await page.getByRole('dialog', { name: '删除中间 CA' }).getByRole('button', { name: '确认删除' }).click();
  await expect(page.getByText('该 CA 存在证书签发历史')).toBeVisible();
  await expect(child).toBeVisible();
});

test('下载证书仍提供四种选项并按原名称保存', async ({ page }) => {
  await openList(page, ['ca:root:download']);
  await certificateRow(page, rootName).getByRole('button', { name: '下载' }).click();
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['根证书（DER）', '根证书（PEM）', '证书链（DER）', '证书链（PEM）']);
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '根证书（PEM）' }).click();
  expect((await download).suggestedFilename()).toBe(`${rootName}.pem`);
});

const currentFingerprint = 'a'.repeat(64);
const renewedFingerprint = 'b'.repeat(64);

function renewalVersion(version: number, status: 'CURRENT' | 'PENDING' | 'HISTORICAL', pem: string) {
  return {
    version,
    status,
    certificateSha256: version === 1 ? currentFingerprint : renewedFingerprint,
    serialNumber: String(version),
    notBefore: '2026-01-01T00:00:00Z',
    notAfter: version === 1 ? '2030-01-01T00:00:00Z' : '2035-01-01T00:00:00Z',
    certificatePem: pem,
    chainPem: pem
  };
}

async function openCertificateVersions(page: Page, name: string) {
  await certificateRow(page, name).getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '证书续签与版本' }).click();
  return page.getByRole('dialog', { name: /证书续签与版本/ });
}

test('同密钥续签：根 CA 取消确认不切换，确认时提交原指纹并保留历史版本', async ({ page }) => {
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:modify']);
  const activations: unknown[] = [];
  await page.route('**/ca/v1/roots/1/certificate-versions**', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT' && new URL(request.url()).pathname.endsWith('/2/activate')) {
      activations.push(request.postDataJSON());
      await route.fulfill({ json: { code: 'OK', data: renewalVersion(2, 'CURRENT', roots[0].cert) } });
      return;
    }
    await route.fulfill({
      json: {
        code: 'OK',
        data: {
          selfSigned: true,
          signerBound: true,
          currentCertificateSha256: activations.length ? renewedFingerprint : currentFingerprint,
          versions: [
            renewalVersion(2, activations.length ? 'CURRENT' : 'PENDING', roots[0].cert),
            renewalVersion(1, activations.length ? 'HISTORICAL' : 'CURRENT', roots[0].cert)
          ]
        }
      }
    });
  });
  const dialog = await openCertificateVersions(page, rootName);
  const activate = dialog.getByRole('button', { name: '启用', exact: true });
  await activate.click();
  await page.getByRole('dialog', { name: '启用 CA 证书' }).getByRole('button', { name: '取消' }).click();
  expect(activations).toEqual([]);
  await expect(dialog.getByText('待启用', { exact: true })).toBeVisible();

  await activate.click();
  await page.getByRole('dialog', { name: '启用 CA 证书' }).getByRole('button', { name: '确定' }).click();
  const historical = dialog.getByRole('row').filter({ hasText: '历史' });
  await expect(historical).toBeVisible();
  expect(activations).toEqual([{ expectedCertificateSha256: currentFingerprint }]);
  await expect(activate).toHaveCount(0);
  const download = page.waitForEvent('download');
  await historical.getByRole('button', { name: '证书', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('ca-v1.pem');
});

test('根 CA 未启用续签版本可删除且当前版本保留', async ({ page }) => {
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:modify']);
  const deletes: unknown[] = [];
  await page.route('**/ca/v1/roots/1/certificate-versions**', async (route) => {
    const request = route.request();
    if (request.method() === 'DELETE') {
      deletes.push({ path: new URL(request.url()).pathname, data: request.postDataJSON() });
      await route.fulfill({ json: { code: 'OK', data: null } });
      return;
    }
    const current = renewalVersion(1, 'CURRENT', roots[0].cert);
    const pending = renewalVersion(2, 'PENDING', roots[0].cert);
    await route.fulfill({
      json: {
        code: 'OK',
        data: {
          selfSigned: true,
          signerBound: true,
          currentCertificateSha256: currentFingerprint,
          versions: deletes.length ? [current] : [pending, current]
        }
      }
    });
  });
  const dialog = await openCertificateVersions(page, rootName);
  const remove = dialog.getByRole('button', { name: '删除', exact: true });
  const confirm = page.getByRole('dialog', { name: '删除续签版本' });
  await expect(dialog.getByRole('row').filter({ hasText: '当前' }).getByRole('button', { name: '删除' })).toHaveCount(0);
  await remove.click();
  await confirm.getByRole('button', { name: '取消' }).click();
  expect(deletes).toEqual([]);

  await remove.click();
  await confirm.getByRole('button', { name: '删除' }).click();
  await expect(dialog.getByText('待启用', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('当前', { exact: true })).toBeVisible();
  expect(deletes).toEqual([{ path: '/dev-api/ca/v1/roots/1/certificate-versions/2', data: { expectedCertificateSha256: renewedFingerprint } }]);
});

test('SM2 根 CA 扩展重签：确认后仅生成待启用版本', async ({ page }) => {
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:gen']);
  const writes: { path: string; body: unknown }[] = [];
  await page.route('**/ca/v1/roots/1/certificate-versions**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const pending = renewalVersion(2, 'PENDING', roots[0].cert);
    if (request.method() !== 'GET') {
      writes.push({ path, body: request.postDataJSON() });
      await route.fulfill({ json: { code: 'OK', data: pending } });
      return;
    }
    await route.fulfill({
      json: {
        code: 'OK',
        data: {
          selfSigned: true,
          signerBound: true,
          sm2RootExtensionCorrectionAvailable: true,
          sm2RootWindowsDcOrderReissueAvailable: true,
          currentCertificateSha256: currentFingerprint,
          versions: [...(writes.length ? [pending] : []), renewalVersion(1, 'CURRENT', roots[0].cert)]
        }
      }
    });
  });
  const dialog = await openCertificateVersions(page, rootName);
  await expect(dialog.getByRole('button', { name: '同密钥重签 DC 顺序' })).toBeDisabled();
  await expect(dialog.getByText('此操作需要根 CA 导入权限（ca:root:import）。')).toBeVisible();
  const reissue = dialog.getByRole('button', { name: '重签 SM2 根证书扩展' });
  const confirm = page.getByRole('dialog', { name: '重签 SM2 根证书扩展' });
  await reissue.click();
  await confirm.getByRole('button', { name: '取消' }).click();
  expect(writes).toEqual([]);

  await reissue.click();
  await confirm.getByRole('button', { name: '生成待启用证书' }).click();
  await expect(dialog.getByText('待启用', { exact: true })).toBeVisible();
  await expect(dialog.getByText('当前', { exact: true })).toBeVisible();
  expect(writes).toEqual([
    {
      path: '/dev-api/ca/v1/roots/1/certificate-versions/sm2-root-extension-reissue',
      body: { expectedCertificateSha256: currentFingerprint }
    }
  ]);
});

test('SM2 DC 重签条件不满足时显示停用原因', async ({ page }) => {
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:gen', 'ca:root:import']);
  const reason = '当前根证书的 DER 已采用 DC=IN,DC=FAW-VW。';
  await page.route('**/ca/v1/roots/1/certificate-versions', (route) =>
    route.fulfill({
      json: {
        code: 'OK',
        data: {
          selfSigned: true,
          signerBound: true,
          sm2RootWindowsDcOrderReissueAvailable: false,
          sm2RootWindowsDcOrderReissueUnavailableReason: reason,
          currentCertificateSha256: currentFingerprint,
          versions: [renewalVersion(1, 'CURRENT', roots[0].cert)]
        }
      }
    })
  );
  const dialog = await openCertificateVersions(page, rootName);
  await expect(dialog.getByRole('button', { name: '同密钥重签 DC 顺序' })).toBeDisabled();
  await expect(dialog.getByText(reason, { exact: true })).toBeVisible();
});

test('SM2 DC 重签检测不到后端状态时提示核对镜像版本', async ({ page }) => {
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:gen', 'ca:root:import']);
  await page.route('**/ca/v1/roots/1/certificate-versions', (route) =>
    route.fulfill({
      json: {
        code: 'OK',
        data: {
          selfSigned: true,
          signerBound: true,
          sm2RootDcOrderReissueAvailable: true,
          currentCertificateSha256: currentFingerprint,
          versions: [renewalVersion(1, 'CURRENT', roots[0].cert)]
        }
      }
    })
  );
  const dialog = await openCertificateVersions(page, rootName);
  await expect(dialog.getByRole('button', { name: '同密钥重签 DC 顺序' })).toBeDisabled();
  await expect(dialog.getByText('当前 CA 后端未返回按 Windows 显示顺序重签的状态，请核对后端镜像版本。')).toBeVisible();
});

test('SM2 DC 重签独立登记为签发停用，原根保留且无需切换请求', async ({ page }) => {
  const name = 'FAW-VW SM2 New Root';
  const original = { ...roots[0], caStatus: 'active' };
  const replacement = { ...original, id: '4', name, caStatus: 'inactive', cert: certificate(issuer, 4) };
  let registered = false;
  const writes: { path: string; body: unknown }[] = [];
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:gen', 'ca:root:import', 'ca:root:enable', 'ca:root:disable'], () => [
    original,
    ...roots.slice(1),
    ...(registered ? [replacement] : [])
  ]);
  await page.route('**/ca/v1/roots/1/certificate-versions**', async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      writes.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
      registered = true;
      await route.fulfill({ json: { code: 'OK', data: '4' } });
      return;
    }
    await route.fulfill({
      json: {
        code: 'OK',
        data: {
          selfSigned: true,
          signerBound: true,
          sm2RootDcOrderReissueAvailable: false,
          sm2RootWindowsDcOrderReissueAvailable: true,
          windowsIssuerPreview: {
            current: 'CN=FAW-VW-CA-SM2-Root-01,DC=IN,DC=FAW-VW',
            reissued: 'CN=FAW-VW-CA-SM2-Root-01,DC=FAW-VW,DC=IN'
          },
          currentCertificateSha256: currentFingerprint,
          versions: [renewalVersion(1, 'CURRENT', original.cert)]
        }
      }
    });
  });
  const dialog = await openCertificateVersions(page, rootName);
  await expect(dialog.getByText('CN=FAW-VW-CA-SM2-Root-01,DC=IN,DC=FAW-VW', { exact: true })).toBeVisible();
  await expect(dialog.getByText('CN=FAW-VW-CA-SM2-Root-01,DC=FAW-VW,DC=IN', { exact: true })).toBeVisible();
  const action = dialog.getByRole('button', { name: '同密钥重签 DC 顺序' });
  const confirm = page.getByRole('dialog', { name: '同密钥重签 DC 顺序' });
  await action.click();
  await expect(confirm.getByText(/Windows「颁发者」中 DC=FAW-VW 显示在 DC=IN 上方/)).toBeVisible();
  await confirm.getByRole('button', { name: '取消' }).click();
  expect(writes).toEqual([]);

  await action.click();
  await confirm.getByRole('textbox').fill(name);
  await confirm.getByRole('button', { name: '重签并登记' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(certificateRow(page, name)).toContainText('签发停用');
  await expect(certificateRow(page, rootName)).not.toContainText('签发停用');
  expect(writes).toEqual([
    {
      path: '/dev-api/ca/v1/roots/1/certificate-versions/sm2-root-windows-dc-reissue',
      body: { expectedCertificateSha256: currentFingerprint, name }
    }
  ]);
});

test('APPS-01 可仅下载指定 DC 顺序的 CSR', async ({ page }) => {
  const name = 'FAW-VW-CA-SM2-APPS-01';
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:gen'], () => [roots[0], { ...roots[1], name }]);
  const writes: { path: string | undefined; body: unknown }[] = [];
  await page.route('**/ca/v1/roots/2/certificate-versions**', async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      writes.push({ path: new URL(request.url()).pathname.split('/').at(-1), body: request.postDataJSON() });
      await route.fulfill({ json: { code: 'OK', data: { csrPem: 'fixture ordered CSR' } } });
      return;
    }
    await route.fulfill({
      json: {
        code: 'OK',
        data: {
          selfSigned: false,
          signerBound: true,
          apps01WindowsDcCsrAvailable: true,
          currentCertificateSha256: currentFingerprint,
          versions: [renewalVersion(1, 'CURRENT', roots[1].cert)]
        }
      }
    });
  });
  const dialog = await openCertificateVersions(page, name);
  await expect(dialog.getByRole('button', { name: '下载续签 CSR' })).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '按指定 DC 顺序下载 CSR' }).click();
  expect((await download).suggestedFilename()).toBe('apps-01-dc.csr.pem');
  await expect(dialog.getByRole('button', { name: '登记待启用证书' })).toHaveCount(0);
  await expect(dialog.getByRole('row').filter({ hasText: '当前' })).toBeVisible();
  expect(writes).toEqual([{ path: 'csr', body: { expectedCertificateSha256: currentFingerprint, apps01WindowsDcOrder: true } }]);
});

test('在线签发 APPS-01 使用模板的固定 DC 顺序和四十年有效期', async ({ page }) => {
  const profile = { id: '20', name: 'FAW-VW SM2 APPS-01 下级 CA' };
  const subjectExactDn = 'DC=IN,DC=FAW-VW,CN=FAW-VW-CA-SM2-APPS-01';
  await openList(page, ['ca:root:gen', 'ca:root:detail']);
  await page.route('**/ca/v1/profiles/list', (route) => route.fulfill({ json: { code: 'OK', data: [profile] } }));
  await page.route('**/ca/v1/profiles/20', (route) =>
    route.fulfill({
      json: { code: 'OK', data: { ...profile, conf: JSON.stringify({ validity: '40y', keepSubjectOrder: true, subjectExactDn }) } }
    })
  );
  await page.route('**/ca/v1/signers/list', (route) =>
    route.fulfill({ json: { code: 'OK', data: [{ id: '12', name: 'SM2 test signer', algo: 'SM2' }] } })
  );
  await page.route('**/ca/v1/roots/sub-ca/gen', (route) => route.fulfill({ json: { code: 'OK', data: { rootId: '4' } } }));

  await page.getByRole('button', { name: '创建证书' }).click();
  await page.getByText('创建子CA证书', { exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '创建子CA证书' });
  const fixedSubject = dialog.getByRole('textbox', { name: '固定主题（DER 顺序）' });
  await expect(fixedSubject).toHaveValue(subjectExactDn);
  await expect(fixedSubject).toHaveAttribute('readonly', '');
  await dialog.getByPlaceholder('请输入证书名称').fill('FAW-VW-CA-SM2-APPS-01');
  await dialog.getByText('请选择父级CA', { exact: true }).click();
  await page.getByRole('option', { name: 'Independent CA' }).click();
  const issue = page.waitForRequest('**/ca/v1/roots/sub-ca/gen');
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  expect((await issue).postDataJSON()).toMatchObject({ profileId: '20', signerId: '12', subject: subjectExactDn, maxValidity: '40y' });
  await expect(dialog).not.toBeVisible();
});

test('在线签发通用子 CA 按 Windows 顺序录入并按 DER 顺序提交两个 DC', async ({ page }) => {
  const commonName = 'Generic Sub CA';
  const profile = {
    id: '20',
    name: 'SubCA证书模板',
    type: 'SubCA',
    conf: JSON.stringify({
      certLevel: 'SubCA',
      validity: '40y',
      subject: {
        rdns: [
          { type: 'country', minOccurs: 0 },
          { type: 'organization', minOccurs: 0 },
          { type: 'organizationalUnit', minOccurs: 0 },
          { type: { oid: '0.9.2342.19200300.100.1.25', description: 'DC' }, minOccurs: 0, maxOccurs: 2 },
          { type: 'commonName' }
        ]
      }
    })
  };
  await openList(page, ['ca:root:gen', 'ca:root:detail']);
  await page.route('**/ca/v1/profiles/list', (route) => route.fulfill({ json: { code: 'OK', data: [profile] } }));
  await page.route('**/ca/v1/profiles/20', (route) => route.fulfill({ json: { code: 'OK', data: profile } }));
  await page.route('**/ca/v1/signers/list', (route) => route.fulfill({ json: { code: 'OK', data: [rootTestSigner] } }));
  await page.route('**/ca/v1/roots/sub-ca/gen', (route) => route.fulfill({ json: { code: 'OK', data: { rootId: '4' } } }));

  await page.getByRole('button', { name: '创建证书' }).click();
  await page.getByText('创建子CA证书', { exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '创建子CA证书' });
  await dialog.getByPlaceholder('请输入证书名称').fill(commonName);
  await dialog.getByText('请选择父级CA', { exact: true }).click();
  await page.getByRole('option', { name: 'Independent CA' }).click();
  await fillWindowsSubject(dialog, commonName);
  const issue = page.waitForRequest('**/ca/v1/roots/sub-ca/gen');
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  expect((await issue).postDataJSON()).toMatchObject({
    subject: `C=CN,DC=IN,DC=FAW-VW,O=FAW-VW,OU=PKI,CN=${commonName}`,
    profileId: '20',
    maxValidity: '40y'
  });
});

test('在线签发子 CA 时按模板顺序提交普通主题字段', async ({ page }) => {
  const profile = {
    id: '20',
    name: '子 CA 测试模板',
    conf: JSON.stringify({
      certLevel: 'SubCA',
      validity: '5y',
      subject: { rdns: [{ type: 'organization' }, { type: 'domainComponent', minOccurs: 2, maxOccurs: 2 }, { type: 'commonName' }] }
    })
  };
  await openList(page, ['ca:root:gen', 'ca:root:detail']);
  await page.route('**/ca/v1/profiles/list', (route) => route.fulfill({ json: { code: 'OK', data: [profile] } }));
  await page.route('**/ca/v1/profiles/20', (route) => route.fulfill({ json: { code: 'OK', data: profile } }));
  await page.route('**/ca/v1/signers/list', (route) => route.fulfill({ json: { code: 'OK', data: [rootTestSigner] } }));
  await page.route('**/ca/v1/roots/sub-ca/gen', (route) => route.fulfill({ json: { code: 'OK', data: { rootId: '4' } } }));

  await page.getByRole('button', { name: '创建证书' }).click();
  await page.getByText('创建子CA证书', { exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '创建子CA证书' });
  await dialog.getByPlaceholder('请输入证书名称').fill('Ordered Sub CA');
  await dialog.getByText('请选择父级CA', { exact: true }).click();
  await page.getByRole('option', { name: 'Independent CA' }).click();
  const subject = dialog.locator('.cert-subject-container');
  await expect(subject.locator('label')).toHaveText(['组织(O)', '域名组件(DC)', '域名组件(DC)', '通用名称(CN)']);
  await subject.getByPlaceholder('请输入组织(O)', { exact: true }).fill('Example, Inc.');
  const dc = subject.getByPlaceholder('请输入域名组件(DC)', { exact: true });
  await dc.nth(0).fill('IN');
  await dc.nth(1).fill('FAW-VW');
  await subject.getByPlaceholder('请输入通用名称(CN)', { exact: true }).fill('Ordered Sub CA');
  const issue = page.waitForRequest('**/ca/v1/roots/sub-ca/gen');
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  expect((await issue).postDataJSON()).toMatchObject({ subject: 'O=Example\\, Inc.,DC=IN,DC=FAW-VW,CN=Ordered Sub CA' });
});

test('同密钥续签：子 CA 可下载 CSR 和回导证书，回导权限不能启用', async ({ page }) => {
  await openList(page, ['ca:root:detail', 'ca:root:download', 'ca:root:gen', 'ca:root:import']);
  const actions: { path: string; body: unknown }[] = [];
  const newPem = certificate(`/CN=${childName}`, 4).replace(/\r\n/g, '\n').trim();
  await page.route('**/ca/v1/roots/2/certificate-versions**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split('/').at(-1)!;
    if (request.method() === 'POST') actions.push({ path, body: request.postDataJSON() });
    const imported = actions.some((action) => action.path === 'import');
    let data: unknown = {
      selfSigned: false,
      signerBound: true,
      currentCertificateSha256: currentFingerprint,
      versions: [...(imported ? [renewalVersion(2, 'PENDING', newPem)] : []), renewalVersion(1, 'CURRENT', roots[1].cert)]
    };
    if (path === 'csr') data = { expectedCertificateSha256: currentFingerprint, csrPem: 'fixture CSR' };
    if (path === 'import') data = renewalVersion(2, 'PENDING', newPem);
    await route.fulfill({ json: { code: 'OK', data } });
  });

  const dialog = await openCertificateVersions(page, childName);
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载续签 CSR' }).click();
  expect((await download).suggestedFilename()).toBe('ca-renewal.csr.pem');
  await dialog.getByLabel('新子 CA 证书（PEM）').fill(newPem);
  await dialog.getByRole('button', { name: '登记待启用证书' }).click();
  await expect(dialog.getByText('待启用', { exact: true })).toBeVisible();
  await expect(dialog.getByText('当前', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '启用', exact: true })).toHaveCount(0);
  expect(actions).toEqual([
    { path: 'csr', body: { expectedCertificateSha256: currentFingerprint } },
    { path: 'import', body: { expectedCertificateSha256: currentFingerprint, certificatePem: newPem, parentChainPem: '' } }
  ]);
});
