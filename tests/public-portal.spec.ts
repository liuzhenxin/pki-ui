import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse, compileScript, compileTemplate, compileStyle } from '@vue/compiler-sfc';
import ts from 'typescript';
import * as sass from 'sass';
import { certificateExpiryText, effectivePortalIdleMinutes, publicCertFormData, publicNoticeStatus } from '../src/utils/publicCertForm';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const transpile = (source: string) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;

test('expiry displays real day counts and notice status distinguishes success from unknown', () => {
  const now = Date.parse('2030-01-01T00:00:00Z');
  expect(certificateExpiryText('2030-01-03T00:00:00Z', now)).toBe('剩余 2 天');
  expect(certificateExpiryText('2029-12-29T00:00:00Z', now)).toBe('已过期 3 天');
  expect(certificateExpiryText(undefined, now)).toContain('未填写');
  expect(certificateExpiryText('2030-01-01 09:30:00', Date.parse('2030-01-01T09:00:00'))).toBe('今天到期');
  expect(certificateExpiryText('2030-01-01 08:30:00', Date.parse('2030-01-01T09:00:00'))).toBe('今天已过期');
  expect(publicNoticeStatus(0)).toBe('待发送');
  expect(publicNoticeStatus(1)).toBe('成功');
  expect(publicNoticeStatus(4)).toBe('结果未知');
});

test('reopening an intranet record preserves applicant origin when its serial changes', async () => {
  const script = parse(read('src/views/ra/intranet-cert/index.vue')).descriptor.scriptSetup!.content;
  const lookup = script.slice(script.indexOf('async function openEdit'), script.indexOf('async function openCertificateSerial'));
  const picker = script.slice(script.indexOf('function selectEmployee'), script.indexOf('async function handleExport'));
  const defaults = script.slice(script.indexOf('const blankApplicant'), script.indexOf('const form = reactive'));
  const create = new Function('matchIntranetCertSerial', 'getIntranetCert', transpile(defaults + lookup + picker + `
    const form = { serialNumber: '' };
    const manualCertificate = { value: true }, formOpen = { value: true }, employeeOpen = { value: false };
    const matchedCertificate = { value: undefined }, certificateLookupLoading = { value: false };
    const auth = { hasPermi: () => true }, unwrap = value => value, employeeIsActive = () => true;
    let serialLookupRequest = 0, checkedSerial, originalSerial, applicantPicked = false, applicantPrefilled = false;
    const resetForm = () => {
      Object.keys(form).forEach(key => delete form[key]);
      serialLookupRequest++; checkedSerial = originalSerial = undefined;
      applicantPicked = applicantPrefilled = false;
    };
    return { form, lookupManualSerial, selectEmployee, openEdit };
  `));
  const saved: Record<string, unknown> = {};
  const { form, lookupManualSerial, selectEmployee, openEdit } = create(async (serial: string) => {
    if (serial === 'MATCHED') return {
      cert: { subject: 'First subject', issuer: 'First issuer', profileName: 'First profile', notBefore: '2026-12-03T09:00:00' },
      applicant: { applicantEmployeeId: '1', applicantName: 'Auto' }
    };
    if (serial === 'SECOND') return { cert: { subject: 'Second subject', issuer: 'Second issuer', profileName: 'Second profile' } };
    return {};
  }, async () => ({ ...saved }));
  form.serialNumber = 'SECOND';
  await lookupManualSerial();
  expect(form).toMatchObject({ subject: 'Second subject', issuer: 'Second issuer', profileName: 'Second profile' });
  form.serialNumber = 'UNKNOWN';
  await lookupManualSerial();
  expect(form).toMatchObject({ subject: '', issuer: '', profileName: '' });
  form.serialNumber = 'MATCHED';
  await lookupManualSerial();
  expect(form).toMatchObject({ subject: 'First subject', issuer: 'First issuer', profileName: 'First profile' });
  expect(form.applicantEmployeeId).toBe('1');
  expect(form.applicantAutoPrefilled).toBe(true);
  Object.assign(saved, form);
  await openEdit({ id: '1' });
  expect(form.applicantEmployeeId).toBe('1');
  form.serialNumber = 'UNKNOWN';
  await lookupManualSerial();
  expect(form.applicantEmployeeId).toBeUndefined();
  expect(form.applicantName).toBe('');
  selectEmployee({ id: '2', cnName: 'Manual' });
  expect(form.applicantAutoPrefilled).toBe(false);
  Object.assign(saved, form);
  await openEdit({ id: '1' });
  form.serialNumber = 'MATCHED';
  await lookupManualSerial();
  expect(form.applicantEmployeeId).toBe('2');
  expect(form.applicantName).toBe('Manual');
});

test('employee sessions use the administrator idle timeout', () => {
  expect(effectivePortalIdleMinutes(45)).toBe(45);
  expect(effectivePortalIdleMinutes(5)).toBe(5);
  expect(effectivePortalIdleMinutes(2)).toBe(30);
  expect(effectivePortalIdleMinutes()).toBe(30);
});

test('canceling the final employee distribution confirmation sends nothing', async () => {
  const source = read('src/views/ra/employee-cert/DistributionDialog.vue');
  const method = source.slice(source.indexOf('async function submit()'), source.indexOf('defineExpose('));
  const submit = new Function('ElMessageBox', 'submitEmployeeDistribution', `
    const options={value:{maxAttachmentBytes:10000,recipients:[{name:'Person',domainAccount:'person'}]}},
      messageType={value:'TEXT'},chosenScheme={value:{name:'Test',confirmation:true}},submitting={value:false},
      selected={ids:[1]},noticeMode={value:false},certificateChannel={},retryOnly={},boundSummary={value:[]},boundDeliveryNote={},
      h=()=>({}),visible={value:true},resetAttachments=()=>{},ElMessage={warning(){},info(){}},emit=()=>{},targetTaskNo=undefined;
    ${transpile(method)}; return submit;
  `);
  let calls = 0;
  await submit({ confirm: async () => { throw new Error('cancel'); } }, async () => calls++)();
  expect(calls).toBe(0);
  await submit({ confirm: async () => {} }, async () => calls++)();
  expect(calls).toBe(1);
});

test('expired responses identify their original session and cannot log out a newly logged-in employee', async () => {
  const api = read('src/api/ra/publicCertPortal.ts');
  const code = transpile(api.slice(api.indexOf('function unwrap<T>'), api.indexOf('const cleanQuery')));
  const events: any[] = [];
  const request = new Function('window', 'CustomEvent', `${code}; return portalRequest;`)(
    { dispatchEvent: (event: any) => events.push(event) }, class { constructor(public type: string, public options: any) { Object.assign(this, options); } }
  );
  await expect(request(Promise.resolve({ config: { headers: { 'X-FAW-VW-Portal-Token': 'old-token' } },
    data: { code: 'PUBLIC_CERT_PORTAL_INVALID', msg: '登录已失效，请重新输入域账号认证' } }))).rejects.toThrow('登录已失效');
  expect(events[0].detail.token).toBe('old-token');
  const source = read('src/views/ra/public-cert/self.vue');
  const method = transpile(source.slice(source.indexOf('function onSessionExpired('), source.indexOf('const activityEvents')));
  let resets = 0;
  const expire = new Function('portalToken', 'portalReady', 'resetPortal', 'ElMessage', `${method}; return onSessionExpired;`)(
    { value: 'new-token' }, { value: true }, () => resets++, { warning() {} }
  );
  expire(events[0]);
  expect(resets).toBe(0);
  expire({ detail: { token: 'new-token' } });
  expect(resets).toBe(1);
});

test('portal upload sends true multipart even when the shared Axios default is JSON', async ({ page }) => {
  await page.route('http://portal.test/**', async (route) => {
    if (!route.request().url().includes('ra-public-cert-api')) {
      await route.fulfill({ contentType: 'text/html', body: '<div id="app"></div>' });
      return;
    }
    expect(route.request().headers()['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(route.request().headers()['x-faw-vw-portal-token']).toBe('portal-session');
    expect(route.request().postData()).toContain('filename="evidence.zip"');
    if (route.request().url().endsWith('/portal')) {
      expect(route.request().postData()).toContain('Content-Type: application/json');
      expect(route.request().postData()).toContain('example.test');
    }
    await route.fulfill({ json: { code: 'OK', data: { id: 1 } } });
  });
  await page.goto('http://portal.test');
  await page.addScriptTag({ path: fileURLToPath(new URL('node_modules/axios/dist/axios.min.js', root)) });
  const api = transpile(read('src/api/ra/publicCertPortal.ts').replace('import.meta.env.VITE_APP_CLIENT_ID', '"fixture"'));
  const form = transpile(read('src/utils/publicCertForm.ts'));
  await page.addScriptTag({ content: `
    window.axios.defaults.headers['Content-Type'] = 'application/json;charset=utf-8';
    window.portalForm = (function(){const exports={};${form};return exports;})();
    window.portalApi = (function(){const exports={};
      const require=name=>name==='axios'?{default:window.axios}:window.portalForm;
      ${api};return exports;})();
  ` });
  await page.evaluate(async () => {
    const file = new File(['zip'], 'evidence.zip', { type: 'application/zip' });
    await (window as any).portalApi.saveAndSubmitPublicCertPortal('portal-session', { domainName: 'example.test' }, [file]);
    await (window as any).portalApi.uploadPublicCertPortalAttachment('portal-session', 1, file);
  });
});

test('attachment deletion is confirmed, staged in the edit form and sent even when every attachment is removed', async () => {
  for (const name of ['self.vue', 'index.vue']) {
    const source = read(`src/views/ra/public-cert/${name}`);
    const start = source.indexOf('async function removeEditedAttachment(');
    const code = transpile(source.slice(start, source.indexOf('async function submitForm(', start)));
    const item = { id: '9007199254740993', originalName: 'original.zip' };
    const attachments = { value: [item] };
    const form = { id: 1, removedAttachmentIds: undefined as string[] | undefined };
    const open = { value: true };
    const saving = { value: false };
    let confirm = false;
    const remove = new Function('formAttachments', 'form', 'formOpen', 'saving', 'ElMessageBox',
      `${code}; return removeEditedAttachment;`)(attachments, form, open, saving, {
      confirm: async () => { if (!confirm) throw new Error('cancelled'); }
    });
    await remove(item);
    expect(attachments.value).toEqual([item]);
    expect(form.removedAttachmentIds).toBeUndefined();
    confirm = true;
    await remove(item);
    expect(attachments.value).toEqual([]);
    const payload = publicCertFormData(form as any, []);
    expect(JSON.parse(await (payload.get('certificate') as Blob).text()).removedAttachmentIds).toEqual([item.id]);
    expect(payload.getAll('files')).toEqual([]);
  }
});

test('employee save failures remain visible and keep the form open for retry', async () => {
  const source = read('src/views/ra/public-cert/self.vue');
  const code = transpile(source.slice(source.indexOf('async function submitForm('), source.indexOf('function changePortalSection(')));
  const messages: string[] = [];
  const form = { domainName: 'keep.invalid' }, formOpen = { value: true }, saving = { value: false };
  const submit = new Function('form', 'formOpen', 'saving', 'ElMessage', `${code};
    const formRef={value:{validate:async()=>true}}, pendingAttachments={value:[]}, portalToken={value:'same-token'},portalReady={value:true};
    const beforeUpload=()=>true, saveAndSubmitPublicCertPortal=async()=>{throw new Error('该记录已更新，请重新打开后再修改');}; return submitForm;`
  )(form, formOpen, saving, { error: (message: string) => messages.push(message) });
  await submit();
  expect(messages).toContain('该记录已更新，请重新打开后再修改');
  expect(formOpen.value).toBe(true);
  expect(form.domainName).toBe('keep.invalid');
  expect(saving.value).toBe(false);
  for (const name of ['self.vue', 'index.vue']) {
    const page = read(`src/views/ra/public-cert/${name}`);
    expect(page).toContain(':close-on-press-escape="!saving"');
    expect(page).toContain(':disabled="saving" @click="formOpen = false"');
  }
});

test('administrator creation confirms the direct ledger write and shows the expired reminder warning', async () => {
  const source = read('src/views/ra/public-cert/index.vue');
  const code = transpile(source.slice(source.indexOf('async function submitForm('), source.indexOf('async function handleRemove(')));
  const form = { domainName: 'expired.example.test' };
  const formOpen = { value: true };
  const saving = { value: false };
  const writes: unknown[] = [];
  const messages: string[] = [];
  let confirmed = false;
  const submit = new Function('form', 'formOpen', 'saving', 'writes', 'messages', 'confirm', `${code};
    const formRef={value:{validate:async()=>true}}, pendingAttachments={value:[]};
    const unwrap=x=>x, businessCertificateExpired=()=>true, loadList=()=>{};
    const ElMessageBox={confirm,alert:async message=>messages.push(message)};
    const createPublicCertLedger=async (data,files)=>{
      writes.push({data:{...data},files});
      return {cert:{id:1,version:0,notAfter:'2025-01-01 00:00:00'}};
    }; return submitForm;`
  )(form, formOpen, saving, writes, messages, async () => {
    if (!confirmed) throw new Error('cancel');
  });
  await submit();
  expect(writes).toHaveLength(0);
  expect(formOpen.value).toBe(true);
  confirmed = true;
  await submit();
  expect(writes).toEqual([{ data: { domainName: 'expired.example.test' }, files: [] }]);
  expect(messages[0]).toContain('自动通知已关闭');
  expect(formOpen.value).toBe(false);
});

test('switching the ledger and audit tabs ignores older query responses', async () => {
  const source = read('src/views/ra/public-cert/index.vue');
  const code = transpile(source.slice(source.indexOf('async function loadList('), source.indexOf('async function loadTypes(')));
  let resolveOld: (value: any) => void;
  let calls = 0;
  const rows = { value: [] }, total = { value: 0 };
  const pagePublicCerts = () => ++calls === 1 ? new Promise((resolve) => (resolveOld = resolve))
    : Promise.resolve({ records: [{ id: 2 }], total: 1 });
  const load = new Function('pagePublicCerts', 'rows', 'total', `${code};
    let listVersion=0; const loading={},queryParams={},notAfterRange={value:[]},managementTab={value:'records'},selectedRows={},reminderResults={},reminderResultsFailed={};
    const unwrap=x=>x,getBusinessReminderResults=async()=>({}),queryPayload=()=>({});return loadList;`
  )(pagePublicCerts, rows, total);
  const old = load();
  await load();
  resolveOld!({ records: [{ id: 1 }], total: 99 });
  await old;
  expect(rows.value).toEqual([{ id: 2 }]);
  expect(total.value).toBe(1);
});

test('employee portal returns to a valid page after submitting the last record on a page', async () => {
  const source = read('src/views/ra/public-cert/self.vue');
  const code = transpile(source.slice(source.indexOf('async function loadList('), source.indexOf('function handleQuery(')));
  const query = { pageNum: 3, pageSize: 10, domainName: 'example.invalid', approvalStatus: 'DRAFT' };
  const rows = { value: [{ id: 21 }] }, total = { value: 21 }, loading = { value: false };
  const requests: (typeof query)[] = [];
  const pagePublicCertPortal = async (_token: string, params: typeof query) => {
    requests.push(params);
    return { records: params.pageNum === 2 ? [{ id: 11 }] : [], total: 20 };
  };
  const load = new Function('pagePublicCertPortal', 'queryParams', 'rows', 'total', 'loading', `${code};
    let listVersion=0; const portalToken={value:'test-token'},portalReady={value:true},portalSection={value:'records'},access={value:{granted:true}};
    return loadList;`
  )(pagePublicCertPortal, query, rows, total, loading);
  await load();
  expect(requests).toEqual([{ ...query, pageNum: 3 }, { ...query, pageNum: 2 }]);
  expect(query.pageNum).toBe(2);
  expect(rows.value).toEqual([{ id: 11 }]);
  expect(total.value).toBe(20);
  expect(loading.value).toBe(false);
});

test('public certificate exports share the current tab filters and date range', () => {
  const source = read('src/views/ra/public-cert/index.vue');
  const method = transpile(source.slice(source.indexOf('function queryPayload('), source.indexOf('async function loadList(')));
  const tab = { value: 'audit' };
  const params = { approvalStatus: 'REJECTED', domainName: 'filtered.invalid' };
  const query = new Function('managementTab', 'queryParams', 'notAfterRange', `${method}; return queryPayload;`)(
    tab, params, { value: ['2030-01-01', '2030-01-31'] }
  );
  expect(query()).toMatchObject({ approvalStatus: 'PENDING', domainName: 'filtered.invalid', notAfterStart: '2030-01-01', notAfterEnd: '2030-01-31' });
  tab.value = 'records';
  expect(query().approvalStatus).toBe('APPROVED');
  tab.value = 'handled';
  expect(query().approvalStatus).toBe('REJECTED');
  params.approvalStatus = '';
  expect(query().approvalStatus).toBe('HANDLED');
  expect(source.slice(source.indexOf('async function handleExport('), source.indexOf('function onTypeChange('))).toContain('exportPublicCerts(queryPayload())');
});

function component(path: string, scoped = false) {
  const { descriptor } = parse(read(path), { filename: path });
  const script = compileScript(descriptor, { id: 'portal-proof' });
  const template = compileTemplate({ source: descriptor.template!.content, filename: path, id: 'portal-proof', scoped, compilerOptions: { bindingMetadata: script.bindings } });
  expect(template.errors).toEqual([]);
  return `(function(){const module={exports:{}};const exports=module.exports;
    const {ref,reactive,computed,onMounted,onUnmounted,watch,nextTick,getCurrentInstance}=Vue;
    const useRoute=()=>({query:{}}),useRouter=()=>({replace:async()=>{}});
    const require=name=>name==='vue'?Vue:name==='element-plus'?ElementPlus:name==='@element-plus/icons-vue'?ElementPlusIconsVue:
      name==='@vueuse/core'?{useMediaQuery:query=>Vue.ref(matchMedia(query).matches)}:
      name==='vue-router'?{useRoute,useRouter}:
      name==='@/hooks/useRaListRefreshOnReturn'?{useRaListRefreshOnReturn(){}}:
      name==='@/store/modules/user'?{useUserStore:()=>({userId:'reviewer'})}:
      name==='@/store/modules/settings'?{useSettingsStore:()=>({sideTheme:'theme-light'})}:
      name==='@/store/modules/app'?{useAppStore:()=>{throw new Error('portal must use its own size')}}:
      name==='@/store/modules/permission'?{usePermissionStore:()=>{throw new Error('portal must not load management routes')}}:
      name==='@/config/ucsp'?{isUcspProduct:false}:
      name==='@/api/system/tenant'?{getTenant:()=>{throw new Error('portal must not query management tenant')}}:
      name==='@/utils/validate'?{isHttp:()=>false}:
      name==='@/utils/ruoyi'?{getNormalPath:(path)=>path}:
      name.endsWith('variables.module.scss')?{__esModule:true,default:{menuLightBackground:'#fff',logoLightTitleColor:'#303133'}}:
      name==='@/assets/images/profile.jpg'?{__esModule:true,default:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}:
      name==='@/utils/publicCertForm'?window.portalUtils:name==='@/api/ra/publicCertPortal'?window.portalApi:
      name==='@/utils/businessCertificateNotice'?{businessCertificateNoticeBlocked:()=>false,businessCertificateExpired:()=>false,
        businessCertificateValidity:()=>({text:'有效',type:'success'})}:
      name==='@/api/ra/businessNoticeSettings'?window.adminApi:
      name.endsWith('/useBusinessReminderResults')?(function(){const module={exports:{}};const exports=module.exports;
        ${transpile(read('src/views/ra/components/useBusinessReminderResults.ts'))}return module.exports;})():
      (name.endsWith('/BusinessDeliveryLogs.vue')||name.endsWith('/BusinessReminderResultTag.vue'))?{__esModule:true,default:{template:'<div />'}}:
      name.endsWith('/BusinessNoticeSettingsDialog.vue')?{__esModule:true,default:window.BusinessNoticeSettingsDialog}:
      name==='@/api/ra/publicCert'||name==='@/api/ra/employee'?window.adminApi:
      name==='@/plugins/auth'?{__esModule:true,default:{hasPermi:()=>true}}:
      name==='file-saver'?{__esModule:true,default:{saveAs(){}}}:
      name.endsWith('/CertRowAction.vue')?{__esModule:true,default:window.CertRowAction}:
      name==='@/utils/propTypes'?{propTypes:Object.fromEntries([['bool',Boolean],['number',Number],['string',String]].map(([key,type])=>[key,{type,def: value=>({type,default:value})}]))}:
      name==='@/utils/scroll-to'?{scrollTo(){}}:
      name.endsWith('/Hamburger/index.vue')?{__esModule:true,default:window.Hamburger}:
      name.endsWith('/ManagementFrame.vue')?{__esModule:true,default:window.ManagementFrame}:
      name.endsWith('/Sidebar/Logo.vue')?{__esModule:true,default:window.SidebarLogo}:
      name.endsWith('/TopBar/search.vue')?{__esModule:true,default:window.SearchMenu}:
      name.endsWith('/SizeSelect/index.vue')?{__esModule:true,default:window.SizeSelect}:
      {__esModule:true,default:name.includes('EmployeeSelect')?window.EmployeeChoice:window.UsageChoice};
    ${transpile(script.content.replace(/import\.meta\.env\.VITE_APP_[A-Z_]+/g, '""') + '\n' + template.code)}
    module.exports.default.render=module.exports.render;
    ${scoped ? "module.exports.default.__scopeId='data-v-portal-proof';" : ''}
    return module.exports.default;})()`;
}

const rowActionPath = 'src/views/ra/components/CertRowAction.vue';

test('certificate row actions show tooltips without triggering disabled actions or opening format menus on hover', async ({ page }) => {
  await page.setContent('<div id="app" style="padding: 80px"></div>');
  const modules = new URL('node_modules/', root);
  await page.addStyleTag({ path: fileURLToPath(new URL('element-plus/dist/index.css', modules)) });
  for (const file of ['vue/dist/vue.global.prod.js', 'element-plus/dist/index.full.min.js', '@element-plus/icons-vue/dist/index.iife.min.js'])
    await page.addScriptTag({ path: fileURLToPath(new URL(file, modules)) });
  const { descriptor } = parse(read(rowActionPath));
  const style = compileStyle({ source: descriptor.styles[0].content, filename: rowActionPath, id: 'portal-proof', scoped: true });
  expect(style.errors).toEqual([]);
  await page.addStyleTag({ content: style.code });
  await page.addScriptTag({ content: `const Action=${component(rowActionPath, true)};
    window.actions=[];
    const app=Vue.createApp({template:\`
      <Action label="查看任务详情" icon="View" @click="log('detail')" />
      <Action label="执行签发" icon="Stamp" disabled @click="log('issue')" />
      <Action label="下载证书" icon="Download" @command="log">
        <template #dropdown><el-dropdown-menu><el-dropdown-item command="pem">PEM 证书</el-dropdown-item></el-dropdown-menu></template>
      </Action>\`,methods:{log(value){window.actions.push(value);}}});
    app.component('Action',Action);
    for(const [name,icon] of Object.entries(ElementPlusIconsVue))app.component(name,icon);
    app.use(ElementPlus);app.mount('#app');` });
  const detail = page.getByRole('button', { name: '查看任务详情' });
  await expect(detail).toHaveText('');
  await detail.hover();
  await expect(page.getByRole('tooltip').filter({ hasText: '查看任务详情' })).toBeVisible();
  await detail.click();
  const issue = page.getByRole('button', { name: '执行签发' });
  await expect(issue).toBeDisabled();
  await issue.hover();
  await expect(page.getByRole('tooltip').filter({ hasText: '执行签发' })).toBeVisible();
  await issue.evaluate((button) => (button as HTMLButtonElement).click());
  const download = page.getByRole('button', { name: '下载证书' });
  await download.hover();
  await expect(page.getByRole('tooltip').filter({ hasText: '下载证书' })).toBeVisible();
  const format = page.getByRole('menuitem', { name: 'PEM 证书' });
  await expect(format).toBeHidden();
  await download.click();
  await format.click();
  expect(await page.evaluate(() => (window as any).actions)).toEqual(['detail', 'pem']);
});

for (const width of [1440, 390]) {
  test(`public ledger audit and notice configuration at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 950 });
    await page.route('http://ledger.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<div id="app"></div>' }));
    await page.goto('http://ledger.test');
    const modules = new URL('node_modules/', root);
    await page.addStyleTag({ path: fileURLToPath(new URL('element-plus/dist/index.css', modules)) });
    for (const file of ['vue/dist/vue.global.prod.js', 'element-plus/dist/index.full.min.js', '@element-plus/icons-vue/dist/index.iife.min.js'])
      await page.addScriptTag({ path: fileURLToPath(new URL(file, modules)) });
    const path = 'src/views/ra/public-cert/index.vue';
    const { descriptor } = parse(read(path));
    const styles = descriptor.styles.map((style) => compileStyle({
      source: style.content, filename: path, id: 'portal-proof', scoped: style.scoped, preprocessLang: style.lang as 'scss' | undefined
    }));
    expect(styles.flatMap((style) => style.errors)).toEqual([]);
    const inlineLabelStyle = read('src/assets/styles/element-ui.scss').match(/\.el-form--inline \.el-form-item__label\s*\{[^}]+\}/)?.[0] || '';
    await page.addStyleTag({ content: 'body{margin:0;font-family:Arial,"Microsoft YaHei",sans-serif}*{box-sizing:border-box}.app-container{padding:20px}.mb8{margin-bottom:8px}' + inlineLabelStyle + styles.map((style) => style.code).join('\n') });
    const utils = transpile(read('src/utils/publicCertForm.ts'));
    await page.addScriptTag({ content: `window.portalUtils=(function(){const module={exports:{}};const exports=module.exports;${utils};return module.exports;})();
      const statuses=['APPROVED','PENDING','DRAFT','REJECTED'];
      const certs=statuses.map((status,index)=>({id:index+1,version:0,domainName:status.toLowerCase()+'.invalid',certTypeName:'Domain',businessOwnerName:'Current',notAfter:'2030-01-01 00:00:00',approvalStatus:status,certStatus:'NORMAL',reminderEnabled:true}));
      certs.push({...certs.find(row=>row.approvalStatus==='PENDING'),id:9,domainName:'other-review.invalid'});
      const grants=[{id:91,employeeId:5,employeeName:'Granted Employee',domainAccount:'grant-one',enabled:true}];
      window.revokedIds=[];
      window.selectedGrantIds=[];
      window.adminApi=new Proxy({
        auditPublicCerts:async(ids,approve,comment)=>{window.lastAudit={ids,approve,comment};return {data:ids.length};},
        getPublicCert:async id=>({data:{cert:certs.find(cert=>cert.id===id),usages:[],attachments:[],auditLogs:[]}}),
        pagePublicCerts:async query=>{
          window.adminQuery=query;
          const records=certs.filter(cert=>query.approvalStatus==='HANDLED' ? ['APPROVED','REJECTED'].includes(cert.approvalStatus) : cert.approvalStatus===query.approvalStatus);
          return {data:{records,total:records.length}};
        },
        getBusinessReminderResults:async()=>({data:{1:'SENT'}}),
        listPublicCertTypes:async()=>({data:[]}),
        pagePublicCertPermissions:async query=>{
          window.grantQuery=query;
          const records=grants.filter(row=>row.domainAccount.includes(query.keyword || ''));
          return {data:{records,total:records.length}};
        },
        grantPublicCertPermissions:async commands=>{
          window.selectedGrantIds=commands.map(item=>item.employeeId);
        },
        revokePublicCertPermissions:async ids=>{
          window.revokedIds.push(...ids);
          for(const id of ids){const index=grants.findIndex(row=>row.id===id);if(index>=0)grants.splice(index,1);}
        },
        pageFawvwEmployees:async query=>{
          window.employeePickerQuery=query;
          const records=query.keyword ? [
            {id:5,cnName:'Search Employee',domainAccount:query.keyword,sourceStatus:'A',departmentName:'Testing'},
            {id:6,cnName:'Second Employee',domainAccount:query.keyword+'-second',sourceStatus:'A',departmentName:'Testing'}
          ] : [];
          return {data:{records,total:records.length}};
        },
        getPublicPortalSessionPolicy:async()=>({data:{idleMinutes:30}}),
        getPublicCertPortalConfig:async()=>({data:{requireIam:true,iamEnabled:false}}),
        getBusinessNoticeSettings:async()=>({data:{departure:false,approval:false,administrators:true,owner:true,departureIntervalDays:30,templates:[],automatic:false,email:true,dingtalk:true,days:'30,7,1,0',time:'09:00',portalUrl:'https://example.invalid/ra-public-cert',subject:'Certificate notice',emailContent:'Reminder',dingContent:'Reminder'}})
      },{get:(target,key)=>target[key]||(()=>Promise.resolve({data:[]}))});
      window.EmployeeChoice=${component('src/views/ra/public-cert/EmployeeSelect.vue')};window.UsageChoice=${component('src/views/ra/public-cert/UsageTable.vue')};
      window.CertRowAction=${component(rowActionPath)};
      window.BusinessNoticeSettingsDialog=${component('src/views/ra/components/BusinessNoticeSettingsDialog.vue')};
      const app=Vue.createApp(${component(path, true)}); app.component('Pagination',{template:'<div />'});app.component('RightToolbar',{template:'<div><slot name="prepend"/><button aria-label="隐藏搜索"></button></div>'});
      for(const [name,icon] of Object.entries(ElementPlusIconsVue))app.component(name,icon);
      app.directive('hasPermi',{});app.use(ElementPlus);app.mount('#app');` });
    const expectOwnerLabelAligned = async () => {
      const owner = page.locator('.public-cert-query .el-form-item').filter({ hasText: '证书维护人' });
      await expect(owner).toBeVisible();
      expect(await owner.evaluate((item, narrow) => {
        const label = item.querySelector('.el-form-item__label')!;
        const range = document.createRange();
        range.selectNodeContents(label);
        const [text] = Array.from(range.getClientRects());
        const field = item.querySelector('input')!.getBoundingClientRect();
        return range.getClientRects().length === 1 && (narrow
          ? text.bottom <= field.top + 1
          : text.right <= field.left && text.top >= field.top && text.bottom <= field.bottom);
      }, width <= 560)).toBe(true);
    };
    await expectOwnerLabelAligned();
    const operations = page.getByRole('button', { name: '操作', exact: true });
    const exportButton = page.getByRole('button', { name: '导出', exact: true });
    await expect(operations.locator('svg')).toHaveCount(1);
    await expect(exportButton).toBeVisible();
    const operationsBounds = (await operations.boundingBox())!;
    const exportBounds = (await exportButton.boundingBox())!;
    expect(operationsBounds.x + operationsBounds.width).toBeLessThan(exportBounds.x);
    const notices = page.getByRole('button', { name: '通知记录' });
    await expect(notices).toBeVisible();
    await expect(notices).toHaveText('');
    await expect(page.locator('button[aria-label="通知记录"] + button[aria-label="隐藏搜索"]')).toHaveCount(1);
    await notices.click();
    const noticeDialog = page.getByRole('dialog', { name: '通知记录' });
    await expect(noticeDialog).toBeVisible();
    await noticeDialog.locator('.el-dialog__headerbtn').click();
    await expect(noticeDialog).toBeHidden();
    await expect(page.getByRole('button', { name: '通过选中' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '新增草稿' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeVisible();
    await expect(page.getByText('approved.invalid', { exact: true })).toBeVisible();
    await expect(page.getByText(/pending\.invalid|draft\.invalid|rejected\.invalid/)).toHaveCount(0);
    await page.getByRole('tab', { name: '审核中心' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).adminQuery?.approvalStatus)).toBe('PENDING');
    await expectOwnerLabelAligned();
    await expect(page.getByRole('button', { name: '通过选中' })).toBeVisible();
    await expect(page.getByRole('button', { name: '新增草稿' })).toHaveCount(0);
    await expect(page.getByText('pending.invalid', { exact: true })).toBeVisible();
    await expect(page.getByText(/approved\.invalid|draft\.invalid|rejected\.invalid/)).toHaveCount(0);
    for (const name of ['证书类型', '录入授权', '通知设置', '通知记录']) {
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    if (width === 1440) {
      const pendingRow = page.getByRole('row', { name: /pending\.invalid/ });
      await pendingRow.getByRole('button', { name: '审核通过' }).click();
      const quickReview = page.getByRole('dialog', { name: '批量审核' });
      await expect(quickReview).toContainText('确认通过所选 1 条记录');
      await quickReview.getByPlaceholder('审核意见（选填）').fill('资料齐全');
      await quickReview.getByRole('button', { name: '保存为常用意见' }).click();
      await quickReview.getByRole('button', { name: '确认', exact: true }).click();
      await expect.poll(() => page.evaluate(() => (window as any).lastAudit)).toEqual({ ids: [2], approve: true, comment: '资料齐全' });

      const otherPendingRow = page.getByRole('row', { name: /other-review\.invalid/ });
      await pendingRow.locator('.el-checkbox').click();
      await otherPendingRow.locator('.el-checkbox').click();
      await pendingRow.getByRole('button', { name: '查看详情' }).click();
      const detail = page.getByRole('dialog', { name: '录入证书详情' });
      const header = detail.locator('.el-drawer__header');
      await expect(header.getByRole('button', { name: '审核通过' })).toBeVisible();
      await expect(detail.locator('.el-drawer__footer')).toHaveCount(0);
      await header.getByRole('button', { name: '审核驳回' }).click();
      await quickReview.getByRole('button', { name: '资料齐全' }).click();
      await quickReview.getByRole('button', { name: '确认', exact: true }).click();
      await expect.poll(() => page.evaluate(() => (window as any).lastAudit)).toEqual({ ids: [2], approve: false, comment: '资料齐全' });
      await expect(detail).toBeHidden();

      for (const row of [pendingRow, otherPendingRow]) {
        const checkbox = row.getByRole('checkbox');
        if (await checkbox.isChecked()) await row.locator('.el-checkbox').click();
      }
      await pendingRow.locator('.el-checkbox').click();
      await page.getByRole('button', { name: '驳回选中' }).click();
      const review = page.getByRole('dialog', { name: '批量审核' });
      const opinion = review.getByPlaceholder('审核意见（选填）');
      await opinion.fill('附件请使用 ZIP');
      await review.getByRole('button', { name: '保存为常用意见' }).click();
      await review.getByRole('button', { name: '取消', exact: true }).click();
      await page.getByRole('button', { name: '驳回选中' }).click();
      await review.getByRole('button', { name: '附件请使用 ZIP' }).click();
      await expect(opinion).toHaveValue('附件请使用 ZIP');
      await review.locator('.el-tag').filter({ hasText: '附件请使用 ZIP' }).locator('.el-tag__close').click();
      await expect(review.getByRole('button', { name: '附件请使用 ZIP' })).toHaveCount(0);
      await opinion.clear();
      await review.getByRole('button', { name: '确认', exact: true }).click();
      await expect.poll(() => page.evaluate(() => (window as any).lastAudit)).toEqual({ ids: [2], approve: false, comment: '' });
    }
    await page.getByRole('tab', { name: '已办记录' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).adminQuery?.approvalStatus)).toBe('HANDLED');
    for (const status of ['approved', 'rejected']) {
      await expect(page.getByText(`${status}.invalid`, { exact: true })).toBeVisible();
    }
    await expect(page.locator('.table-card').getByText('pending.invalid', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '新增', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '通过选中' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '审核通过' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '审核驳回' })).toHaveCount(0);
    await page.getByRole('tab', { name: '证书台账' }).click();
    await page.getByRole('button', { name: '通知设置', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '证书通知设置' })).toBeVisible();
    await expect(page.getByText('提前提醒天数', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('admin-notices.png'), fullPage: true, animations: 'disabled' });
    await page.getByRole('dialog', { name: '证书通知设置' }).getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '录入授权', exact: true }).click();
    const grants = page.getByRole('dialog', { name: '证书录入授权' });
    const policy = grants.getByRole('region', { name: '自助登录策略' });
    await expect(policy.getByRole('spinbutton', { name: '登录空闲超时（分钟）' })).toHaveValue('30');
    expect(await policy.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await grants.screenshot({ path: info.outputPath('admin-authorization.png'), animations: 'disabled' });
    if (width === 1440) {
      const keyword = grants.getByPlaceholder('姓名、域账号、工号或科室', { exact: true });
      await keyword.fill('grant-one');
      await keyword.press('Enter');
      await expect.poll(() => page.evaluate(() => (window as any).grantQuery?.keyword)).toBe('grant-one');
      await grants.getByRole('button', { name: '新增授权' }).click();
      const picker = page.getByRole('dialog', { name: '选择员工' });
      const employeeKeyword = picker.getByPlaceholder('姓名、域账号、工号或科室', { exact: true });
      await employeeKeyword.fill('search-one');
      await employeeKeyword.press('Enter');
      await expect(picker.getByText('search-one', { exact: true })).toBeVisible();
      await employeeKeyword.fill('search-two');
      await picker.getByRole('button', { name: '搜索', exact: true }).click();
      await expect(picker.getByText('search-two', { exact: true })).toBeVisible();
      await picker.locator('tbody .el-checkbox').first().click();
      await picker.locator('tbody .el-checkbox').nth(1).click();
      await picker.locator('form').getByRole('button', { name: '选择', exact: true }).click();
      await expect(picker).toBeHidden();
      expect(await page.evaluate(() => (window as any).selectedGrantIds)).toEqual([5, 6]);
      await grants.getByRole('row', { name: /Granted Employee/ }).locator('.el-checkbox').click();
      const remove = grants.locator('form').getByRole('button', { name: '移除授权', exact: true });
      await remove.click();
      const confirm = page.getByRole('dialog', { name: '移除录入授权' });
      await expect(confirm).toContainText('确认移除所选 1 条录入授权');
      await page.keyboard.press('Escape');
      await expect(confirm).toBeHidden();
      expect(await page.evaluate(() => (window as any).revokedIds)).toEqual([]);
      await remove.click();
      await confirm.locator('.el-button--primary').click();
      await expect(grants.getByText('Granted Employee', { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => (window as any).revokedIds)).toEqual([91]);
    }
  });
}

for (const width of [1280, 834, 390]) {
  for (const authenticated of [false, true]) {
    test(`portal ${authenticated ? 'workspace' : 'login'} at ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 850 });
      if (authenticated) await page.clock.install();
      await page.route('http://portal.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<div id="app"></div>' }));
      await page.goto('http://portal.test');
      const modules = new URL('node_modules/', root);
      await page.addStyleTag({ path: fileURLToPath(new URL('element-plus/dist/index.css', modules)) });
      for (const file of ['vue/dist/vue.global.prod.js', 'element-plus/dist/index.full.min.js', '@element-plus/icons-vue/dist/index.iife.min.js'])
        await page.addScriptTag({ path: fileURLToPath(new URL(file, modules)) });
      const { descriptor } = parse(read('src/views/ra/public-cert/self.vue'));
      const style = compileStyle({ source: descriptor.styles[0].content, filename: fileURLToPath(new URL('src/views/ra/public-cert/self.vue', root)), id: 'portal-proof', scoped: true, preprocessLang: 'scss' });
      expect(style.errors).toEqual([]);
      const layoutStylesheet = 'src/assets/styles/index.scss';
      const layoutStyle = sass.compileString(
        read(layoutStylesheet).replace(/^@use '(animate\.css|element-plus\/dist\/index\.css)';$/gm, ''),
        { url: new URL(layoutStylesheet, root) }
      ).css;
      const logoFile = 'src/layout/components/Sidebar/Logo.vue';
      const logoStyle = compileStyle({ source: parse(read(logoFile)).descriptor.styles[0].content,
        filename: logoFile, id: 'portal-proof', scoped: true, preprocessLang: 'scss' });
      expect(logoStyle.errors).toEqual([]);
      const searchFile = 'src/layout/components/TopBar/search.vue';
      const searchStyle = compileStyle({ source: parse(read(searchFile)).descriptor.styles[0].content,
        filename: searchFile, id: 'portal-proof', scoped: true, preprocessLang: 'scss' });
      expect(searchStyle.errors).toEqual([]);
      const rowActionStyle = compileStyle({ source: parse(read(rowActionPath)).descriptor.styles[0].content,
        filename: rowActionPath, id: 'portal-proof', scoped: true });
      expect(rowActionStyle.errors).toEqual([]);
      const hamburgerPath = 'src/components/Hamburger/index.vue';
      const hamburgerStyle = compileStyle({
        source: parse(read(hamburgerPath)).descriptor.styles[0].content,
        filename: hamburgerPath,
        id: 'portal-proof',
        scoped: true
      });
      expect(hamburgerStyle.errors).toEqual([]);
      await page.addStyleTag({ content: 'body{margin:0;font-family:Arial,"Microsoft YaHei",sans-serif;box-sizing:border-box}*{box-sizing:border-box}' + layoutStyle + style.code + logoStyle.code + searchStyle.code + rowActionStyle.code + hamburgerStyle.code });
      const utils = transpile(read('src/utils/publicCertForm.ts'));
      await page.addScriptTag({ content: `window.portalUtils=(function(){const module={exports:{}};const exports=module.exports;${utils};return module.exports;})();
        const baseCert={certTypeName:'Domain',notBefore:'2026-11-28T00:00',notAfter:'2030-01-01 00:00:00',certStatus:'NORMAL'};
        const portalRows=[
          {...baseCert,id:1,domainName:'rejected.invalid\\nalt.rejected.invalid',serialNumber:'FAW-123',issuer:'Test CA',vendor:'Test Vendor',
            businessOwnerName:'Test Maintainer',businessOwnerEmail:'maintainer@example.invalid',departmentName:'Test Department',businessOwnerAccount:'employee1',
            remark:'First line\\nSecond line',approvalStatus:'REJECTED',approvalComment:'请补充证书压缩包。\\n域名需要和附件中的证书一致。'},
          {...baseCert,id:2,domainName:'pending.invalid',approvalStatus:'PENDING',approvalComment:'不应展示的旧驳回原因'},
          {...baseCert,id:3,domainName:'approved.invalid',approvalStatus:'APPROVED',approvalComment:'已核对证书附件。'},
          {...baseCert,id:4,domainName:'draft.invalid',approvalStatus:'DRAFT'}
        ];
        window.portalApi={
          startPublicCertPortalIam:async(account,callback)=>({iamEnabled:true,authorizeUrl:'/iam-authorize?'+new URLSearchParams({account,callback})}),
          getPublicCertPortalAccess:async()=>({granted:true,employeeName:'张宇',domainAccount:'employee1',idleMinutes:30}),
          listPublicCertPortalTypes:async()=>[],
          searchPublicCertPortalEmployees:async()=>[],
          getPublicCertPortal:async(_token,id)=>({cert:portalRows.find(row=>row.id===id),recorderDisplay:'Original-user2',
            usages:[{systemName:'Usage System',businessOwnerName:'System Owner',usageDomain:'usage.invalid',usageScene:'Test Scene'}],
            attachments:[{id:1,originalName:'certificates.zip',fileSize:1024}],auditLogs:[
              {id:3,action:'REJECT',operatorName:'reviewer',createTime:'2026-11-16T14:00:00'},
              {id:2,action:'UPDATE',operatorName:'maintainer1',createTime:'2026-11-16T13:00:00'},
              {id:1,action:'UPDATE',operatorName:'earlier-editor',createTime:'2026-11-16T12:00:00'}
            ]}),
          pagePublicCertPortal:async(_token,query)=>{
            window.lastPortalQuery=query;
            const groups={RECORDS:['DRAFT','APPROVED'],TODO:['PENDING','REJECTED']};
            const statuses=groups[query.approvalStatus] || [query.approvalStatus];
            const records=portalRows.filter(row=>statuses.includes(row.approvalStatus));
            return {records,total:records.length};
          }
        };
        ${authenticated ? "sessionStorage.setItem('fawvw-public-cert-portal-token','test-token');sessionStorage.setItem('fawvw-public-cert-idle:employee1','5');" : ''}
        window.EmployeeChoice=${component('src/views/ra/public-cert/EmployeeSelect.vue')};
        window.UsageChoice=${component('src/views/ra/public-cert/UsageTable.vue')};
        window.ManagementFrame=${component('src/layout/components/ManagementFrame.vue')};
        window.Hamburger=${component('src/components/Hamburger/index.vue', true)};
        window.CertRowAction=${component(rowActionPath, true)};
        window.SidebarLogo=${component('src/layout/components/Sidebar/Logo.vue', true)};
        window.SearchMenu=${component('src/layout/components/TopBar/search.vue', true)};
        window.SizeSelect=${component('src/components/SizeSelect/index.vue')};
        const app=Vue.createApp(${component('src/views/ra/public-cert/self.vue', true)});
        for(const [name,icon] of Object.entries(ElementPlusIconsVue))app.component(name,icon);
        app.component('SvgIcon',{template:'<svg aria-hidden="true" width="18" height="18" />'});
        app.component('Pagination',${component('src/components/Pagination/index.vue')});app.use(ElementPlus);app.mount('#app');` });
      await expect(page.getByRole('heading', { name: '证书统一管理', exact: true })).toBeVisible();
      if (authenticated) {
        await expect(page.locator('.portal-tab').first()).toHaveCSS('border-radius', '4px');
        if (width === 1280) {
          await expect(page.locator('.portal-sidebar .sidebar-logo')).toHaveText('RA');
          const title = page.locator('.portal-sidebar .sidebar-title');
          await expect(title).toHaveCSS('font-size', '20px');
          await expect(page.locator('.portal-menu .is-active')).toHaveCSS('background-color', 'rgb(64, 158, 255)');
          await expect(page.locator('.portal-menu .is-active')).toHaveCSS('color', 'rgb(255, 255, 255)');
          await expect(title).toHaveCSS('white-space', 'nowrap');
          await expect.poll(() => title.evaluate((element) => {
            const titleBounds = element.getBoundingClientRect();
            const logoBounds = element.closest('.sidebar-logo-link')!.getBoundingClientRect();
            return titleBounds.left >= logoBounds.left && titleBounds.right <= logoBounds.right;
          })).toBe(true);
          await page.getByRole('button', { name: '布局大小' }).click();
          await page.getByRole('menuitem', { name: '稍小' }).click();
          await page.getByRole('button', { name: '搜索自助菜单' }).click();
          const searchMenu = page.getByRole('dialog', { name: '搜索' });
          await searchMenu.getByRole('button', { name: '关闭', exact: true }).click();
          await expect(searchMenu).toBeHidden();
          await expect(page.getByRole('region', { name: '录入信息' })).toBeVisible();
          await page.getByRole('button', { name: '搜索自助菜单' }).click();
          await searchMenu.getByPlaceholder('搜索', { exact: true }).fill('录入');
          await expect(page.getByRole('option', { name: '录入信息' })).toBeVisible();
          await expect(page.getByRole('option', { name: '证书台账' })).toHaveCount(0);
          await page.getByRole('option', { name: '录入信息' }).click();
        }
        const selectSection = async (name: string) => {
          if (width <= 960) await page.getByRole('button', { name: '切换菜单' }).click();
          await page.getByRole('menuitem', { name }).click();
        };
        const reviewTags = page.getByRole('row').locator('.el-tag');
        await expect(reviewTags.filter({ hasText: '草稿' })).toBeVisible();
        await expect(reviewTags.filter({ hasText: '已通过' })).toHaveClass(/el-tag--success/);
        await expect(reviewTags.filter({ hasText: /已驳回|待审核/ })).toHaveCount(0);
        await expect(page.locator('.portal-count')).toHaveText('2');
        const ledger = page.getByRole('region', { name: '录入信息' });
        await expect(ledger.getByRole('heading', { name: '录入记录' })).toBeVisible();
        await expect(ledger.locator('.query-panel')).toHaveCSS('border-radius', '6px');
        await expect(ledger.locator('.list-toolbar').getByRole('button', { name: '新增录入' })).toBeVisible();
        await expect(ledger.locator('.el-table')).toHaveClass(/el-table--border/);
        await expect(ledger.locator('.el-pagination')).toBeVisible();
        await expect(ledger.locator('.pagination-container')).toHaveCount(1);
        await expect(page.locator('.portal-content')).toHaveCSS('padding-left', '20px');
        await expect(page.locator('.portal-menu-toggle svg')).toHaveCSS('width', '20px');
        if (width === 1280) {
          await expect(ledger.locator('.pagination-container')).toHaveCSS('justify-content', /^(?:flex-|flow-)?end$/);
          await ledger.locator('.el-pagination__sizes').getByText('10/page', { exact: true }).click();
          await page.getByRole('option', { name: '20/page' }).click();
          await expect.poll(() => page.evaluate(() => (window as any).lastPortalQuery?.pageSize)).toBe(20);
        }
        const search = ledger.getByRole('button', { name: '查询' });
        await expect(search).toHaveClass(/el-button--primary/);
        await expect(search).not.toHaveClass(/is-plain/);
        await expect(search).toBeInViewport();
        await ledger.getByPlaceholder('请输入域名').fill('approved.invalid');
        await search.click();
        await expect.poll(() => page.evaluate(() => (window as any).lastPortalQuery?.domainName)).toBe('approved.invalid');
        await ledger.getByRole('button', { name: '重置' }).click();
        await expect(ledger.getByPlaceholder('请输入域名')).toHaveValue('');
        await expect(ledger.getByRole('columnheader', { name: '域名', exact: true })).toBeVisible();
        await expect(ledger.getByRole('columnheader', { name: '审核结果', exact: true })).toBeVisible();
        await expect(ledger.getByRole('columnheader', { name: '证书类型' })).toBeVisible();
        await expect(ledger.getByRole('row').filter({ hasText: 'approved.invalid' }).locator('.cert-row-action button')).toHaveCount(2);
        await expect(ledger.getByRole('columnheader', { name: '证书维护人' })).toBeVisible();
        await expect(ledger.getByRole('columnheader').filter({ hasText: /证书维护人|科室|证书状态|到期时间/ }))
          .toHaveText(['证书维护人', '科室', '证书状态', '到期时间']);
        const account = page.getByRole('button', { name: '账户菜单' });
        const accountName = account.locator('.portal-account-name');
        await expect(accountName).toHaveText('张宇');
        expect(await accountName.evaluate(element => {
          const styles = getComputedStyle(element);
          const canvas = document.createElement('canvas').getContext('2d')!;
          canvas.font = `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
          const glyphs = canvas.measureText(element.textContent || '');
          return element.getBoundingClientRect().height >= glyphs.actualBoundingBoxAscent + glyphs.actualBoundingBoxDescent
            && element.scrollWidth <= element.clientWidth;
        })).toBe(true);
        const avatarBox = (await account.locator('.portal-user-avatar').boundingBox())!;
        const nameBox = (await accountName.boundingBox())!;
        expect(nameBox.x).toBeGreaterThan(avatarBox.x + avatarBox.width);
        expect(Math.abs(avatarBox.y + avatarBox.height / 2 - nameBox.y - nameBox.height / 2)).toBeLessThan(2);
        await account.click();
        const accountMenu = page.getByRole('menu').filter({ has: page.getByRole('menuitem', { name: '退出登录' }) });
        await expect(accountMenu).toBeVisible();
        await expect(accountMenu.getByRole('menuitem')).toHaveText(['布局设置', '退出登录']);
        await expect(accountMenu.getByText('张宇', { exact: true })).toHaveCount(0);
        await expect(page.getByText('个人中心', { exact: true })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await page.screenshot({ path: info.outputPath('records-workspace.png'), fullPage: true, animations: 'disabled' });
        const detailDrawer = page.getByRole('dialog', { name: '证书详情' });
        const openCertificateDetail = async (domain: string) => {
          await page.getByRole('row').filter({ hasText: domain }).getByRole('button', { name: '详情' }).click();
          await page.mouse.move(0, 0);
          await expect(detailDrawer.getByText(domain, { exact: false })).toBeVisible();
          await expect(detailDrawer.getByText(/修改人：|修改时间：/)).toHaveCount(0);
          await expect(detailDrawer.locator('.el-drawer__footer')).toHaveCount(0);
        };
        await openCertificateDetail('approved.invalid');
        await expect(detailDrawer.getByRole('alert')).toContainText('已核对证书附件。');
        await page.keyboard.press('Escape');
        await expect(detailDrawer).toBeHidden();
        await selectSection('待办详情');
        await expect(reviewTags.filter({ hasText: '已驳回' })).toHaveClass(/el-tag--danger/);
        await expect(reviewTags.filter({ hasText: '审核中' })).toHaveClass(/el-tag--warning/);
        await expect(reviewTags.filter({ hasText: /草稿|已通过/ })).toHaveCount(0);
        await expect(page.locator('.portal-count')).toHaveText('2');
        await expect(page.getByText('不应展示的旧驳回原因')).toHaveCount(0);
        await expect(page.getByRole('button', { name: '查看驳回原因' })).toHaveCount(0);
        await openCertificateDetail('pending.invalid');
        await page.keyboard.press('Escape');
        await expect(detailDrawer).toBeHidden();
        await openCertificateDetail('rejected.invalid');
        await expect(detailDrawer.getByRole('alert')).toHaveClass(/el-alert--error/);
        await expect(detailDrawer.getByRole('alert')).toContainText('域名需要和附件中的证书一致');
        for (const [label, value] of [
          ['证书类型', 'Domain'], ['证书序列号', 'FAW-123'], ['颁发机构', 'Test CA'], ['供应商', 'Test Vendor'],
          ['有效期', '2026-11-28 00:00:00 至 2030-01-01 00:00:00'], ['证书维护人', 'Test Maintainer'], ['维护人邮箱', 'maintainer@example.invalid'],
          ['科室', 'Test Department'], ['维护人账号', 'employee1']
        ]) {
          await expect(detailDrawer.getByRole('row').filter({ hasText: label })).toContainText(value);
        }
        const domains = detailDrawer.getByText('rejected.invalid alt.rejected.invalid', { exact: true });
        await expect(domains).toHaveCSS('white-space', 'pre-line');
        await expect(detailDrawer.getByRole('row').filter({ hasText: 'Usage System' })).toContainText('usage.invalid');
        await expect(detailDrawer.getByRole('row').filter({ hasText: 'certificates.zip' })).toBeVisible();
        await page.screenshot({ path: info.outputPath('rejected-review.png'), animations: 'disabled' });
        await page.keyboard.press('Escape');
        await expect(detailDrawer).toBeHidden();
        await page.getByRole('row').filter({ hasText: 'rejected.invalid' }).getByRole('button', { name: '修改' }).click();
        const editDrawer = page.getByRole('dialog', { name: '修改证书录入' });
        await expect(editDrawer.getByPlaceholder('请选择生效时间')).toHaveValue('2026-11-28 00:00:00');
        await expect(editDrawer.getByPlaceholder('请选择到期时间')).toHaveValue('2030-01-01 00:00:00');
        await expect(editDrawer.locator('.portal-recorder')).toHaveCount(0);
        await expect(editDrawer.getByRole('alert')).toContainText('请补充证书压缩包');
        await expect(editDrawer.getByRole('button', { name: '提交', exact: true })).toHaveClass(/el-button--primary/);
        await editDrawer.getByRole('button', { name: '取消' }).click();
        await expect(editDrawer).toBeHidden();
        await selectSection('录入信息');
        await page.getByRole('button', { name: '新增录入' }).click();
        const drawer = page.getByRole('dialog', { name: '新增证书录入' });
        await expect(drawer).toBeVisible();
        await expect(drawer.locator('.portal-recorder')).toHaveCount(0);
        await expect(drawer.getByText(/请将证书打包为 ZIP 或 RAR 压缩包上传/)).toBeVisible();
        await drawer.getByLabel('颁发机构', { exact: true }).fill('   ');
        await expect(drawer.getByRole('button', { name: '保存草稿' })).toHaveCount(0);
        await drawer.getByRole('button', { name: '提交', exact: true }).click();
        await expect(drawer.getByText('请输入颁发机构', { exact: true })).toBeVisible();
        await expect(drawer.getByText('请输入供应商', { exact: true })).toBeVisible();
        await expect(drawer.getByText('请补充证书压缩包。', { exact: false })).toHaveCount(0);
        await drawer.getByRole('button', { name: '取消' }).click();
        await expect(drawer).toBeHidden();
        await page.getByRole('button', { name: '账户菜单' }).click();
        await expect(page.getByRole('menuitem', { name: '退出登录' })).toBeVisible();
        await expect(page.getByRole('menuitem', { name: '个人中心' })).toHaveCount(0);
        await expect(page.getByRole('menuitem', { name: '登录设置' })).toHaveCount(0);
        await page.getByRole('menuitem', { name: '布局设置' }).click();
        const layout = page.getByRole('dialog', { name: '布局设置' });
        await expect(layout.getByText('主题色', { exact: true })).toHaveCount(0);
        await expect(layout.getByRole('switch', { name: '显示侧栏', exact: true })).toBeAttached();
        if (width <= 960) await expect(layout.getByRole('switch', { name: '显示侧栏', exact: true })).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(layout).toBeHidden();
        await selectSection('待办详情');
        if (width > 960) await expect(page.getByRole('menuitem', { name: '待办详情' })).toHaveClass(/is-active/);
        await expect.poll(() => page.evaluate(() => (window as any).lastPortalQuery?.approvalStatus)).toBe('TODO');
        await expect(page.getByLabel('当前位置')).toContainText('待办详情');
        await expect(page.getByRole('button', { name: '新增录入' })).toHaveCount(0);
        await expect(page.getByRole('columnheader', { name: '使用系统', exact: true })).toHaveCount(0);
        await expect(page.getByText('有效', { exact: true }).first()).toBeVisible();
        await page.getByRole('button', { name: '关闭待办详情' }).click();
        await expect(page.getByRole('region', { name: '录入信息' })).toBeVisible();
      } else {
        await expect(page.locator('.portal-login-brand-logo')).toHaveText('RA');
        await expect(page.locator('.portal-login-copy')).toContainText('证书统一管理');
        await expect(page.locator('.portal-login-copy')).toContainText('统一管理录入证书有效期');
        await expect(page.locator('.portal-login-title')).toContainText('输入您的账户信息以进入统一证书管理');
        await expect(page.locator('.portal-login-mode')).toHaveText('账号登录');
        await expect(page.getByRole('textbox', { name: '当前系统' })).toHaveValue('证书统一管理');
        await expect(page.getByRole('textbox', { name: '域账号' })).toHaveAttribute('placeholder', '请输入域账号');
        await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
        await expect(page.locator('.portal-login-visual')).toBeVisible();
        for (const label of ['证书登录', '验证码', '记住我', '加密传输', '版本信息']) {
          await expect(page.getByText(label, { exact: false })).toHaveCount(0);
        }
        await expect(page.getByRole('textbox', { name: '密码' })).toHaveCount(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath('portal.png'), fullPage: true, animations: 'disabled' });
      if (authenticated) {
        await page.clock.fastForward(10 * 60_000);
        await expect(page.getByRole('region', { name: '录入信息' })).toBeVisible();
        await page.clock.fastForward(20 * 60_000 + 1000);
        await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
        expect(await page.evaluate(() => sessionStorage.getItem('fawvw-public-cert-portal-token'))).toBeNull();
      } else {
        const account = page.getByRole('textbox', { name: '域账号' });
        await account.fill('employee1');
        await account.press('Enter');
        await expect(page).toHaveURL(/\/iam-authorize\?/);
        expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ account: 'employee1', callback: 'http://portal.test/ra-public-cert' });
      }
    });
  }
}
