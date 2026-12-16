import { list, statistics } from '@/api/system/operlog';
import type { OperLogQuery } from '@/api/system/operlog/types';

const caServiceId = import.meta.env.VITE_CA_AUDIT_SERVICE_ID?.trim() || 'pki-ca';

type CaOperateLogQuery = OperLogQuery & { params?: { startTime: string; endTime: string } };

export function pageCaOperateLogs(query: CaOperateLogQuery) {
  return list({ ...query, serviceId: caServiceId });
}

export function getCaOperateLogStatistics(query: CaOperateLogQuery) {
  return statistics({ ...query, serviceId: caServiceId });
}
