import request from '@/utils/request';
import { AxiosPromise } from 'axios';
import { LoginData, LoginResult, Result, SecretsResult, TenantInfo } from './types';
import { UserInfo } from '@/api/system/user/types';
import { encryptExt } from '@/utils/jsencrypt';
import { getToken } from '@/utils/auth';
import setting from '@/settings';
import { certificateSignatureGrantType } from './auth/grantTypes';

export { certificateSignatureGrantType };

// pc端固定客户端授权id
const clientId = import.meta.env.VITE_APP_CLIENT_ID;
const oauthBasicAuthorization = import.meta.env.VITE_APP_OAUTH_BASIC_AUTH || 'Basic OTVUeFNzVFBGQTN0RjEyVEJTTW1VVkswZGE6RnBId0lmdzR3WTkyZE8=';
export const certificateLoginClientId = import.meta.env.VITE_APP_CERTIFICATE_CLIENT_ID || '95TxSsTPFA3tF12TBSMmUVK0da';
/**
 * @param data {LoginData}
 * @returns
 */
export function login(data: LoginData): Promise<LoginResult> {
  const { radiusPassword, publicKey, ...loginData } = data;
  if (!publicKey) {
    return Promise.reject(new Error('未获取到登录加密公钥'));
  }
  const params = {
    ...loginData,
    username: encodeURIComponent(encryptExt(data.username, publicKey)),
    password: encodeURIComponent(encryptExt(data.password, publicKey)),
    radius_password: radiusPassword ? encodeURIComponent(encryptExt(radiusPassword, publicKey)) : '',
    clientId: data.clientId || clientId,
    tenant_code: data.tenantCode,
    authorization_code: data.tenantCode,
    uuid: data.uuid,
    captcha: data.code,
    grant_type: data.grantType || 'username_password'
  };
  return request({
    url: '/auth/v1/oauth2/token',
    headers: {
      isToken: false,
      isEncrypt: false,
      repeatSubmit: false,
      Authorization: oauthBasicAuthorization,
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
    },
    // 设置序列化请求函数
    transformRequest: (params = {}) =>
      Object.entries(params)
        .map((ent) => ent.join('='))
        .join('&'),
    method: 'post',
    data: params
  }) as any;
}

// 注册方法
export function register(data: any) {
  const params = {
    ...data,
    clientId: clientId,
    grantType: 'password'
  };
  return request({
    url: '/auth/register',
    headers: {
      isToken: false,
      isEncrypt: true,
      repeatSubmit: false
    },
    method: 'post',
    data: params
  });
}

/**
 * 刷新令牌
 */
export function doRefreshToken(token: string): Promise<LoginResult> {
  return request({
    url: '/auth/v1/oauth2/token',
    headers: {
      isToken: false,
      Authorization: oauthBasicAuthorization,
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
    },
    transformRequest: (params = {}) =>
      Object.entries(params)
        .map((ent) => ent.join('='))
        .join('&'),
    method: 'post',
    data: { grant_type: 'refresh_token', refresh_token: encodeURIComponent(token) }
  }) as any;
}

export interface CertificateLoginChallenge {
  challengeId: string;
  signData: string;
  signatureAlgorithm: string;
  signatureFormat: string;
  sm2UserId: string;
  expiresIn: number;
}

export function createCertificateLoginChallenge(data: { tenantCode: string; certificate: string }) {
  return request<Result<CertificateLoginChallenge>>({
    url: '/auth/v1/certificate-auth/challenges',
    headers: { isToken: false, repeatSubmit: false },
    method: 'post',
    data: { ...data, clientId: certificateLoginClientId }
  });
}

export function verifyCertificateLoginSignature(data: { challengeId: string; certificate: string; signature: string }) {
  return request<Result<{ certificateCode: string; expiresIn: number }>>({
    url: '/auth/v1/certificate-auth/verifications',
    headers: { isToken: false, repeatSubmit: false },
    method: 'post',
    data
  });
}

export function exchangeCertificateCode(certificateCode: string): Promise<LoginResult> {
  const params = {
    grant_type: certificateSignatureGrantType,
    certificate_code: certificateCode
  };
  return request({
    url: '/auth/v1/oauth2/token',
    headers: {
      isToken: false,
      isEncrypt: false,
      repeatSubmit: false,
      Authorization: oauthBasicAuthorization,
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
    },
    transformRequest: (data) => new URLSearchParams(data).toString(),
    method: 'post',
    data: params
  }) as any;
}

/**
 * 注销
 */
export function logout() {
  if (import.meta.env.VITE_APP_SSE === 'true') {
    request({
      url: '/resource/sse/close',
      method: 'get'
    });
  }

  const data = {
    token: getToken()
  };

  return request({
    url: '/auth/v1/tokens',
    data: data,
    method: 'delete'
  });
}

/**
 * 根据UUID获取验证码
 */
export function getCodeImg(uuid: string | number, tenantCode?: string, hideErrorNotify = false): Promise<Result<string>> {
  return request({
    url: '/auth/v1/username-password/captchas' + '/' + uuid,
    headers: {
      isToken: false,
      ...(hideErrorNotify ? { sensitive: true, hideErrorNotify: true } : {})
    },
    method: 'get',
    params: tenantCode ? { tenantCode } : undefined,
    timeout: 20000
  }) as any;
}

export function getLoginHints(tenantCode?: string): Promise<Result<{ captchaEnabled: boolean; idleTimeoutMinutes: number }>> {
  return request({
    url: '/auth/v1/iam-policy/login-hints',
    headers: {
      isToken: false
    },
    method: 'get',
    params: { tenantCode: tenantCode || '' },
    timeout: 20000
  }) as any;
}

/**
 * 获取密钥
 */
export function getSecrets(): Promise<Result<SecretsResult>> {
  return request({
    url: '/auth/v1/secrets',
    headers: {
      isToken: false,
      sensitive: true,
      hideErrorNotify: true
    },
    method: 'get',
    timeout: 20000
  }) as any;
}

/**
 * 第三方登录
 */
export function callback(data: LoginData): Promise<any> {
  const LoginData = {
    ...data,
    clientId: clientId,
    grantType: 'social'
  };
  return request({
    url: '/auth/social/callback',
    method: 'post',
    data: LoginData
  }) as any;
}

// 获取用户详细信息
export function getInfo(): Promise<Result<UserInfo>> {
  return request({
    url: '/admin/v1/users/profile',
    method: 'get'
  }) as any;
}

// 获取租户列表
export function getTenantList(isToken: boolean): Promise<Result<TenantInfo>> {
  return request({
    url: '/admin/v1/tenants/list',
    method: 'post',
    data: {}
  }) as any;
}

/**
 * 校验当前用户密码 (用于敏感操作二次确认)
 */
export function verifyPassword(password: string): Promise<boolean> {
  return request({
    url: '/admin/v1/users/verify-password',
    method: 'post',
    data: { password }
  }).then((res: any) => res?.data === true || res === true);
}
