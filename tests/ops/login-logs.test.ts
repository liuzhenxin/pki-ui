// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import ElementPlus from 'element-plus';
import { expect, it, vi } from 'vitest';
import LoginLogs from '@/views/ops/audit/LoginLogs.vue';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/utils/request', () => ({ default: request }));

it('登录日志列表和详情使用相同的中文登录方式', async () => {
  const methods = [
    ['username_password', '账号密码登录'],
    ['authorization_code', '授权码登录'],
    ['mobile', '手机号登录'],
    ['mail', '邮箱登录'],
    ['urn:liuzx:params:oauth:grant-type:certificate-signature', '证书签名登录'],
    ['CERTIFICATE_SIGNATURE', '证书签名登录'],
    ['test', '测试登录'],
    [' USERNAME_PASSWORD ', '账号密码登录'],
    ['unrecognized', '未知登录方式'],
    ['', '—'],
    [null, '—']
  ];
  const records = methods.map(([type], index) => ({ id: String(index + 1), username: 'admin', type, status: 0 }));
  request.mockResolvedValueOnce({ data: { records, total: records.length } }).mockResolvedValueOnce({ data: records[0] });

  const wrapper = mount(LoginLogs, { global: { plugins: [ElementPlus], stubs: { Pagination: true } } });
  try {
    await flushPromises();
    const rows = wrapper.findAll('.el-table__body tr');
    expect(rows.map((row) => row.findAll('td')[1].text())).toEqual(methods.map(([, label]) => label));
    await rows[0].get('button').trigger('click');
    await flushPromises();
    expect(wrapper.get('.el-descriptions').text()).toContain('账号密码登录');
    expect(wrapper.text()).not.toContain('username_password');
  } finally {
    wrapper.unmount();
  }
});
