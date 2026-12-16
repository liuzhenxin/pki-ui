import request from '@/utils/request';
import { unwrapOcspData } from '@/api/ocsp/common';
import type { OcspCertStatus } from '@/api/ocsp/types';

export const queryOcspCertStatus = (params: { caId: number | string; serialNumber: string; bypassCache?: boolean }) => {
  return request({
    url: '/ocsp/v1/cert-status',
    method: 'get',
    params
  }).then((res) => unwrapOcspData<OcspCertStatus>(res));
};

export interface PublicationHealth {
  state: string;
  ready: boolean;
  ageSeconds?: number;
  enqueued?: number;
  pending?: number;
  failed?: number;
}
export const publicationHealth = (caId: string) =>
  request({ url: '/ocsp/v1/cert-status/publication', method: 'get', params: { caId } }).then((res) => unwrapOcspData<PublicationHealth>(res));
export const clearCaCache = (caId: string) =>
  request({ url: '/ocsp/v1/cert-status/cache/clear-ca', method: 'post', params: { caId } }).then((res) => unwrapOcspData<boolean>(res));
