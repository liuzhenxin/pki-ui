import { expect, it, vi } from 'vitest';
import { deleteRaApply } from '@/api/ra/apply';
import { cancelRaIssueOperation, deleteRaIssueApplication } from '@/api/ra/certIssue';
import request from '@/utils/request';

vi.mock('@/utils/request', () => ({ default: vi.fn().mockResolvedValue({}) }));

it('deletes a single certificate application without losing precision on its ID', async () => {
  const id = '9007199254740993';

  await deleteRaApply(id);
  await deleteRaIssueApplication(id);

  expect(request).toHaveBeenNthCalledWith(1, { url: '/ra/v1/applies/9007199254740993', method: 'delete' });
  expect(request).toHaveBeenNthCalledWith(2, { url: '/ra/v1/cert-issues/applications/9007199254740993', method: 'delete' });
});

it.each(['cert_renewal', 'cert_update', 'cert_reissue'])('uses the business type to cancel %s', async (type) => {
  await cancelRaIssueOperation(type, '9007199254740993');

  expect(request).toHaveBeenLastCalledWith({ url: `/ra/v1/cert-issues/operations/${type}/9007199254740993`, method: 'delete' });
});
