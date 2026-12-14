import request from '@/utils/request';
import type { Result } from '@/api/types';

export interface ReviewReportingConfig {
  enabled: boolean;
  endpoint: string;
  intervalMinutes: number;
  standard: boolean;
  publicLedger: boolean;
}

export interface ReviewReportingPreferences extends ReviewReportingConfig {
  sourceId: string;
  authenticationConfigured: boolean;
}

const url = '/ra/v1/review-reporting';

export const getReviewReporting = (): Promise<Result<ReviewReportingPreferences>> => request({ url, method: 'get' });

export const saveReviewReporting = (config: ReviewReportingConfig): Promise<Result<ReviewReportingPreferences>> =>
  request({ url, method: 'put', data: config });
