import { beforeEach, expect, it, vi } from 'vitest';
import { changeStatus, changeUserStatus } from '@/api/system/user';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/utils/request', () => ({ default: mocks.request }));
vi.mock('@/utils/ruoyi', () => ({ parseStrEmpty: (value: unknown) => String(value ?? '') }));

beforeEach(() => mocks.request.mockReset());

it.each([changeStatus, changeUserStatus])('sends legacy status changes to the dedicated Admin endpoint', async (change) => {
  await change('9231000123456789', '1');
  expect(mocks.request).toHaveBeenCalledExactlyOnceWith({
    url: '/admin/v1/users/status',
    method: 'put',
    data: { co: { id: '9231000123456789', status: 1 } }
  });
});
