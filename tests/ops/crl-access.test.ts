// @vitest-environment jsdom
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import CrlAccessPanel from '@/views/ops/app-service/CrlAccessPanel.vue';
import { applicationOf, issuerOf } from '@/api/ops/crlAccess';
import request from '@/utils/request';

vi.mock('@/utils/request', () => ({ default: vi.fn() }));
vi.mock('@/api/ops', () => ({ opsApiBaseURL: '/api-gateway/ops' }));
const call = vi.mocked(request);
const source = { ip: '192.0.2.1', path: '/test/full.crl', requests: 1, downloads: 1, failures: 0, firstSeen: 1, lastSeen: 1 };
const report = {
  summary: { requests: 1, editable: false },
  applications: [],
  issuers: ['test'],
  trend: [],
  sources: [source],
  details: [],
  page: 1,
  pageSize: 30
};
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  call.mockReset();
});

it('distinguishes shared exits from unknown sources and inferred CAs from confirmed CAs', () => {
  expect(applicationOf({ shared: 1, application: 'Office' })).toBe('共享出口 · Office');
  expect(applicationOf({})).toBe('待识别');
  expect(issuerOf(source)).toBe('test');
  expect(issuerOf({ ...source, issuer: 'Issuer 1' })).toBe('Issuer 1');
});

it('loads OPS sources without exposing edit buttons to a reader and shows global alerts', async () => {
  call.mockResolvedValueOnce(report).mockResolvedValueOnce([{ ...source, reason: '文件不存在' }]);
  const wrapper = mount(CrlAccessPanel);
  await flushPromises();
  expect(wrapper.text()).toContain('192.0.2.1');
  expect(wrapper.text()).not.toContain('关联应用');
  await wrapper.findAll('nav button')[2].trigger('click');
  expect(wrapper.text()).toContain('文件不存在');
  wrapper.unmount();
});

it('associates an application and reloads after saving', async () => {
  call
    .mockResolvedValueOnce({ ...report, summary: { editable: true } })
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce(report)
    .mockResolvedValueOnce([]);
  const wrapper = mount(CrlAccessPanel);
  await flushPromises();
  await wrapper
    .findAll('button')
    .find((b) => b.text() === '关联应用')!
    .trigger('click');
  await wrapper.get('input[list]').setValue('Payroll');
  await wrapper.get('.editor form').trigger('submit');
  await flushPromises();
  expect(call).toHaveBeenCalledWith(
    expect.objectContaining({
      method: 'put',
      url: '/v1/monitors/crl/source',
      data: { ip: source.ip, application: 'Payroll', shared: false, expectedHours: 0 }
    })
  );
  wrapper.unmount();
});

it('shows load failures separately from empty results', async () => {
  call.mockRejectedValueOnce(new Error('403')).mockResolvedValueOnce([]);
  const wrapper = mount(CrlAccessPanel);
  await flushPromises();
  expect(wrapper.text()).toContain('查看权限');
  call.mockResolvedValueOnce({ ...report, sources: [] }).mockResolvedValueOnce([]);
  await wrapper.get('.warning button').trigger('click');
  await flushPromises();
  expect(wrapper.text()).toContain('没有 CRL 访问记录');
  wrapper.unmount();
});
