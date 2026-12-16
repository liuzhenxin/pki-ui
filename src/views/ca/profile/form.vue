<script setup name="ProfileForm" lang="ts">
import { ref, shallowRef, reactive, toRefs, getCurrentInstance, ComponentInternalInstance, onMounted, computed, watch } from 'vue';
import { ElMessage, FormInstance, FormRules } from 'element-plus';
import { useRouter, useRoute } from 'vue-router';
import { Plus, Delete, Top, Bottom, Postcard, CollectionTag, Timer, Calendar, EditPen, Key } from '@element-plus/icons-vue';
import { getProfile, listProfile, saveProfile, modifyProfile } from '@/api/ca/profile';
import { ProfileForm } from '@/api/ca/profile/types';
import type { ProfileCO } from '@/api/ca/types';
import { parseJson, parseKeyAlgorithms } from '@/utils/json';
import { normalizeSubjectAltNameMode, normalizeSubjectAltNameModes } from '@/utils/ca/profile-san';
import ExtensionSettings from './ExtensionSettings.vue';
import {
  extensionTypeOIDMap,
  getProfileExtensionType,
  nameOptions as subjectAltNameModeOptions,
  readSettings,
  writeSettings,
  validateSettings,
  validOid,
  requestTypes,
  settingsTypes
} from '@/utils/ca/profile-extensions';
import { fixedExtensionTypes, validateFixedExtension } from '@/utils/ca/fixed-profile-extension';
import {
  formatSubjectTypeLabel,
  getSubjectTypeDisplay,
  getSubjectTypeOid,
  getSubjectTypeValue,
  isGenericSubCaProfile,
  orderGenericSubCaRdns,
  subjectFieldOptions as commonOIDs,
  type SubjectFieldType
} from '@/utils/ca/profile-subject';
import {
  MAX_PROFILE_VALIDITY,
  formatProfileValidity,
  parseProfileValidity,
  profileValidityUnits,
  type ProfileValidityUnit
} from '@/utils/ca/profile-validity';

const { proxy } = getCurrentInstance() as ComponentInternalInstance;
const router = useRouter();
const route = useRoute();

const loading = ref(false);
const activeTab = ref('basic');
const profileFormRef = ref<FormInstance>();
const isEdit = ref(false);
const MAX_BASIC_CONSTRAINTS_PATH_LENGTH = 2_147_483_647;

type TemplateIssueLevel = 'error' | 'warning';

interface TemplateIssue {
  level: TemplateIssueLevel;
  tab: string;
  message: string;
}

interface TemplateConstraint {
  label: string;
  subjectFields: string[];
  requiredSubjectFields: string[];
  keyUsages: string[];
  requiredKeyUsages: string[];
  extendedKeyUsages: string[];
  requiredExtendedKeyUsages: string[];
  subjectAltNameModes: string[];
}

const initFormData: ProfileForm = {
  id: undefined,
  name: '',
  type: '',
  certLevel: '',
  description: '',
  metadata: {
    category: '',
    details: ''
  },
  maxSize: 8400,
  validity: '2y',
  notBeforeTime: 'current',
  keyAlgorithms: ['RSA-2048'],
  signatureAlgorithms: [],
  keypairGeneration: {
    inheritCA: false,
    forbidden: true
  },
  conf: '',
  subjectItems: [] as any[],
  subjectToSubjectAltNames: [] as any[],
  extensions: [] as any[]
};

// 签名算法选项
const signatureAlgorithmOptions = [
  { label: 'SHA512withRSA', value: 'SHA512withRSA' },
  { label: 'SHA384withRSA', value: 'SHA384withRSA' },
  { label: 'SHA256withRSA', value: 'SHA256withRSA' },
  { label: 'SM3withSM2', value: 'SM3withSM2' }
];

// 预设模板列表
const presetTemplates = [
  {
    name: 'RootCA证书模板',
    purpose: 'RootCA',
    type: 'RootCA',
    certLevel: 'RootCA',
    category: 'RootCA',
    validity: '30y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: '子CA证书模板',
    purpose: 'SubCA',
    type: 'SubCA',
    certLevel: 'SubCA',
    category: 'SubCA',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: 'TLS服务器证书模板',
    purpose: 'TLS_SERVER',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: 'TLS客户端证书模板',
    purpose: 'TLS_CLIENT',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: 'TLS服务器加密证书模板',
    purpose: 'TLS_ENC',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '2y',
    keypairGeneration: 'KMC',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: 'TLS客户端加密证书模板',
    purpose: 'TLS_ENC',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '2y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: 'S/MIME证书模板',
    purpose: 'EMAIL',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: 'Email证书模板',
    purpose: 'EMAIL',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '2y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: 'OCSP证书模板',
    purpose: 'OCSP',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-3072', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: '多用途证书模板',
    purpose: 'DEFAULT',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: '管理员证书模板',
    purpose: 'DEFAULT',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  },
  {
    name: '扩展证书模板',
    purpose: 'DEFAULT',
    type: 'EndEntity',
    certLevel: 'EndEntity',
    category: 'EndEntity',
    validity: '5y',
    keyAlgorithms: ['RSA-2048', 'RSA-4096', 'SM2P256V1']
  }
];

// 证书级别选项
const certLevelOptions = [
  { label: '根证书 (RootCA)', value: 'RootCA' },
  { label: '子CA (SubCA)', value: 'SubCA' },
  { label: '终端实体 (EndEntity)', value: 'EndEntity' },
  { label: '双终端实体 (DualEntity)', value: 'DualEntity' }
];

// 密钥算法选项
const keyAlgorithmOptions = [
  { value: 'RSA-2048', label: 'RSA-2048' },
  { value: 'RSA-3072', label: 'RSA-3072' },
  { value: 'RSA-4096', label: 'RSA-4096' },
  { value: 'SM2P256V1', label: 'SM2P256V1' }
];

const selectedPreset = ref<string>();
const endEntityPurpose = ref('DEFAULT');
const form = reactive<ProfileForm>({ ...initFormData });
const loadedProfile = shallowRef<{ data: ProfileCO; conf: Record<string, any> }>();
const fixedSubjectDn = computed(() => {
  const conf = loadedProfile.value?.conf;
  return conf && (conf.certLevel || conf.type || 'EndEntity') === form.certLevel ? conf.subjectExactDn : undefined;
});
const bindableProfiles = ref<any[]>([]);
const dualSignProfileId = ref<string | number | undefined>();
const dualEncProfileId = ref<string | number | undefined>();

const keypairGenerationOptions = [
  { label: '客户端', value: 'CLIENT', description: '由客户端产生密钥对并提交 CSR/公钥' },
  { label: 'KMC', value: 'KMC', description: '由 KMC 产生密钥对' }
];

const caKeypairGenerationOption = { label: 'CA', value: 'KMC', description: '由 CA 产生密钥对' };

function buildKeypairGeneration(location: string) {
  return location === 'KMC' ? { inheritCA: true, forbidden: false } : { inheritCA: false, forbidden: true };
}

function normalizeKeypairGeneration(value: any) {
  if (typeof value === 'string') {
    return buildKeypairGeneration(value === 'InheritCA' || value === 'KMC' ? 'KMC' : 'CLIENT');
  }
  if (value?.inheritCA === true) {
    return buildKeypairGeneration('KMC');
  }
  return buildKeypairGeneration('CLIENT');
}

const keypairGenerationLocation = computed({
  get() {
    return form.keypairGeneration?.inheritCA ? 'KMC' : 'CLIENT';
  },
  set(value: string) {
    form.keypairGeneration = buildKeypairGeneration(isEndEntityTemplate.value ? value : 'KMC');
  }
});

const isEndEntityTemplate = computed(() => {
  const certLevel = form.certLevel || form.type || form.metadata?.category;
  return certLevel === 'EndEntity' || certLevel === 'DualEntity';
});
const isDualEntityTemplate = computed(() => form.certLevel === 'DualEntity');
const dualSignProfileOptions = computed(() => bindableProfiles.value.filter((profile: any) => getDualProfileRole(profile) === 'SIGNING'));
const dualEncProfileOptions = computed(() => bindableProfiles.value.filter((profile: any) => getDualProfileRole(profile) === 'ENCRYPTION'));

const availableKeypairGenerationOptions = computed(() => (isEndEntityTemplate.value ? keypairGenerationOptions : [caKeypairGenerationOption]));

const currentKeypairGenerationDescription = computed(() => {
  return availableKeypairGenerationOptions.value.find((item) => item.value === keypairGenerationLocation.value)?.description || '';
});

function syncKeypairGenerationWithTemplateCategory() {
  if (!isEndEntityTemplate.value) {
    form.keypairGeneration = buildKeypairGeneration('KMC');
  }
}

watch(isEndEntityTemplate, syncKeypairGenerationWithTemplateCategory);
watch(isDualEntityTemplate, (value) => {
  if (value) {
    syncDualEntityDefaults();
    if (activeTab.value === 'subject' || activeTab.value === 'extensions' || activeTab.value === 'constraints') {
      activeTab.value = 'basic';
    }
  }
});

function getDualProfileRole(profile: any) {
  const category = String(profile?.profileCategory || '').toUpperCase();
  if (category === 'DUAL_SIGN') return 'SIGNING';
  if (category === 'DUAL_ENC') return 'ENCRYPTION';
  const conf = parseJson(profile?.conf);
  const role = String(conf?.dualCert?.role || '').toUpperCase();
  if (role === 'SIGNING') return 'SIGNING';
  if (role === 'ENCRYPTION') return 'ENCRYPTION';
  return '';
}

async function loadBindableProfiles() {
  try {
    const res = await listProfile();
    bindableProfiles.value = (res.data || []).filter((profile: any) => profile.type === 'EndEntity');
  } catch {
    bindableProfiles.value = [];
  }
}

function syncDualEntityDefaults() {
  form.keyAlgorithms = ['SM2P256V1'];
  form.signatureAlgorithms = ['SM3withSM2'];
  form.keypairGeneration = buildKeypairGeneration('CLIENT');
  form.subjectItems = [];
  form.subjectToSubjectAltNames = [];
  form.extensions = [];
  selectedKeyUsages.value = [];
  selectedExtendedKeyUsages.value = [];
  selectedSubjectAltNameModes.value = [];
}

// 模板 validity 同时用于编辑、约束展示和后端签发上限校验。
const validityValue = computed(() => parseProfileValidity(form.validity)?.value);
const selectedValidityUnit = ref<ProfileValidityUnit>('y');

const validityUnit = computed({
  get: () => parseProfileValidity(form.validity)?.unit || selectedValidityUnit.value,
  set(value: ProfileValidityUnit) {
    const amount = validityValue.value;
    selectedValidityUnit.value = value;
    form.validity = amount === undefined ? '' : `${amount}${value}`;
  }
});

function updateValidity(numValue?: number) {
  const unit = validityUnit.value;
  selectedValidityUnit.value = unit;
  form.validity = numValue === undefined ? '' : `${numValue}${unit}`;
}

// 跟踪每个扩展选中的密钥用法
const selectedKeyUsages = ref<string[][]>([]);

// 跟踪每个扩展选中的增强密钥用法
const selectedExtendedKeyUsages = ref<string[][]>([]);

// 跟踪每个扩展选中的主体备用名称模式
const selectedSubjectAltNameModes = ref<string[][]>([]);

const extensionTypes = [
  { label: '基本约束', value: 'BasicConstraints' },
  { label: '密钥用法', value: 'KeyUsage' },
  { label: '增强密钥用法', value: 'ExtendedKeyUsage' },
  { label: '主体密钥标识符', value: 'SubjectKeyIdentifier' },
  { label: '颁发机构密钥标识符', value: 'AuthorityKeyIdentifier' },
  { label: 'CRL分发点', value: 'CRLDistributionPoints' },
  { label: '授权信息访问', value: 'AuthorityInfoAccess' },
  { label: '主体备用名称', value: 'SubjectAlternativeName' },
  { label: '颁发者备用名称', value: 'IssuerAlternativeName' },
  { label: '证书策略', value: 'CertificatePolicies' },
  { label: '最新CRL', value: 'FreshestCRL' },
  { label: 'OCSP无检查', value: 'OCSPNoCheck' },
  { label: '名称约束', value: 'NameConstraints' },
  { label: 'TLS功能', value: 'TLSFeature' },
  { label: 'S/MIME能力', value: 'SMIMECapabilities' },
  { label: '自定义扩展', value: 'Custom' }
];

// 主题字段值到描述的映射（用于 JSON 文件格式转换）
const subjectValueToDescriptionMap: Record<string, string> = {
  c: 'country',
  o: 'organization',
  ou: 'organizationalUnit',
  cn: 'commonName',
  st: 'stateOrProvince',
  l: 'locality',
  street: 'streetAddress',
  streetaddress: 'streetAddress',
  postalcode: 'postalCode',
  serialnumber: 'serialNumber',
  emailaddress: 'emailAddress',
  gn: 'givenName',
  givenname: 'givenName',
  sn: 'surname',
  surname: 'surname',
  initials: 'initials',
  generationqualifier: 'generationQualifier',
  t: 'title',
  title: 'title',
  uid: 'userId',
  userid: 'userId',
  uniqueidentifier: 'uniqueIdentifier',
  dnqualifier: 'dnQualifier',
  pseudonym: 'pseudonym',
  dc: 'domainComponent',
  domaincomponent: 'domainComponent',
  businesscategory: 'businessCategory',
  unstructuredname: 'unstructuredName',
  unstructuredaddress: 'unstructuredAddress',
  jurisdictionlocalityname: 'jurisdictionLocalityName',
  jurisdictionstateorprovincename: 'jurisdictionStateOrProvinceName',
  jurisdictioncountryname: 'jurisdictionCountryName',
  organizationidentifier: 'organizationIdentifier'
};

// 主题字段描述到值的映射
const subjectDescriptionToValueMap: Record<string, string> = {};
Object.entries(subjectValueToDescriptionMap).forEach(([value, description]) => {
  subjectDescriptionToValueMap[description] = value;
});

// 正则表达式选项
const regexOptions = [
  { label: '无限制', value: '' },
  { label: 'FQDN (完全限定域名)', value: ':FQDN' },
  { label: 'IP地址', value: ':IP' },
  { label: '电子邮件', value: ':EMAIL' },
  { label: 'URI', value: ':URI' }
];

// 密钥用法选项列表
const keyUsageOptions = [
  { value: 'digitalSignature', label: '数字签名', oid: '0' },
  { value: 'nonRepudiation', label: '不可否认性', oid: '1' },
  { value: 'keyEncipherment', label: '密钥加密', oid: '2' },
  { value: 'dataEncipherment', label: '数据加密', oid: '3' },
  { value: 'keyAgreement', label: '密钥协商', oid: '4' },
  { value: 'keyCertSign', label: '证书签名', oid: '5' },
  { value: 'cRLSign', label: 'CRL签名', oid: '6' },
  { value: 'encipherOnly', label: '仅加密', oid: '7' },
  { value: 'decipherOnly', label: '仅解密', oid: '8' }
];

// 增强密钥用法选项列表
const extendedKeyUsageOptions = [
  { value: 'serverAuth', label: '服务器身份验证', oid: '1.3.6.1.5.5.7.3.1' },
  { value: 'clientAuth', label: '客户端身份验证', oid: '1.3.6.1.5.5.7.3.2' },
  { value: 'codeSigning', label: '代码签名', oid: '1.3.6.1.5.5.7.3.3' },
  { value: 'emailProtection', label: '电子邮件保护', oid: '1.3.6.1.5.5.7.3.4' },
  { value: 'timeStamping', label: '时间戳', oid: '1.3.6.1.5.5.7.3.8' },
  { value: 'OCSPSigning', label: 'OCSP签名', oid: '1.3.6.1.5.5.7.3.9' },
  { value: 'ipsecEndSystem', label: 'IPSec终端系统', oid: '1.3.6.1.5.5.7.3.5' },
  { value: 'ipsecTunnel', label: 'IPSec隧道', oid: '1.3.6.1.5.5.7.3.6' },
  { value: 'ipsecUser', label: 'IPSec用户', oid: '1.3.6.1.5.5.7.3.7' },
  { value: 'anyExtendedKeyUsage', label: '任意增强密钥用法', oid: '2.5.29.37.0' }
];

// 密钥用法的 OID 映射
const keyUsageOIDMap: Record<string, { oid: string; description: string }> = {};
keyUsageOptions.forEach((opt) => {
  keyUsageOIDMap[opt.value] = { oid: opt.oid, description: opt.label };
});

// 增强密钥用法的 OID 映射
const extendedKeyUsageOIDMap: Record<string, { oid: string; description: string }> = {};
extendedKeyUsageOptions.forEach((opt) => {
  extendedKeyUsageOIDMap[opt.value] = { oid: opt.oid, description: opt.label };
});

const defaultConstraint: TemplateConstraint = {
  label: '通用终端证书',
  subjectFields: commonOIDs.map((item) => item.value),
  requiredSubjectFields: ['commonName'],
  keyUsages: keyUsageOptions.map((item) => item.value),
  requiredKeyUsages: ['digitalSignature'],
  extendedKeyUsages: extendedKeyUsageOptions.map((item) => item.value),
  requiredExtendedKeyUsages: [],
  subjectAltNameModes: subjectAltNameModeOptions.map((item) => item.value)
};

const templateConstraints: Record<string, TemplateConstraint> = {
  RootCA: {
    label: '根 CA',
    subjectFields: ['country', 'organization', 'organizationalUnit', 'domainComponent', 'commonName'],
    requiredSubjectFields: ['commonName'],
    keyUsages: ['keyCertSign', 'cRLSign'],
    requiredKeyUsages: ['keyCertSign', 'cRLSign'],
    extendedKeyUsages: [],
    requiredExtendedKeyUsages: [],
    subjectAltNameModes: []
  },
  SubCA: {
    label: '子 CA',
    subjectFields: ['country', 'organization', 'organizationalUnit', 'domainComponent', 'commonName'],
    requiredSubjectFields: ['commonName'],
    keyUsages: ['keyCertSign', 'cRLSign'],
    requiredKeyUsages: ['keyCertSign', 'cRLSign'],
    extendedKeyUsages: [],
    requiredExtendedKeyUsages: [],
    subjectAltNameModes: []
  },
  TLS_SERVER: {
    label: 'TLS 服务器',
    subjectFields: ['country', 'organization', 'organizationalUnit', 'serialNumber', 'commonName'],
    requiredSubjectFields: ['commonName'],
    keyUsages: ['digitalSignature', 'nonRepudiation', 'keyEncipherment', 'dataEncipherment', 'keyAgreement'],
    requiredKeyUsages: ['digitalSignature'],
    extendedKeyUsages: ['serverAuth', 'clientAuth'],
    requiredExtendedKeyUsages: ['serverAuth'],
    subjectAltNameModes: ['DNSName', 'IPAddress']
  },
  TLS_CLIENT: {
    label: 'TLS 客户端',
    subjectFields: ['country', 'organization', 'organizationalUnit', 'serialNumber', 'commonName', 'userId', 'emailAddress'],
    requiredSubjectFields: ['commonName'],
    keyUsages: ['digitalSignature', 'keyEncipherment', 'nonRepudiation'],
    requiredKeyUsages: ['digitalSignature'],
    extendedKeyUsages: ['clientAuth'],
    requiredExtendedKeyUsages: ['clientAuth'],
    subjectAltNameModes: ['rfc822Name']
  },
  TLS_ENC: {
    label: 'TLS 加密',
    subjectFields: ['country', 'organization', 'organizationalUnit', 'serialNumber', 'commonName'],
    requiredSubjectFields: ['commonName'],
    keyUsages: ['keyEncipherment', 'dataEncipherment', 'keyAgreement'],
    requiredKeyUsages: ['keyEncipherment'],
    extendedKeyUsages: ['serverAuth', 'clientAuth'],
    requiredExtendedKeyUsages: [],
    subjectAltNameModes: ['DNSName', 'IPAddress', 'rfc822Name']
  },
  EMAIL: {
    label: 'Email',
    subjectFields: ['country', 'organization', 'organizationalUnit', 'commonName', 'emailAddress'],
    requiredSubjectFields: ['commonName', 'emailAddress'],
    keyUsages: ['digitalSignature', 'nonRepudiation', 'keyEncipherment'],
    requiredKeyUsages: ['digitalSignature'],
    extendedKeyUsages: ['emailProtection'],
    requiredExtendedKeyUsages: ['emailProtection'],
    subjectAltNameModes: ['rfc822Name']
  },
  OCSP: {
    label: 'OCSP',
    subjectFields: ['country', 'organization', 'organizationalUnit', 'commonName'],
    requiredSubjectFields: ['commonName'],
    keyUsages: ['digitalSignature'],
    requiredKeyUsages: ['digitalSignature'],
    extendedKeyUsages: ['OCSPSigning'],
    requiredExtendedKeyUsages: ['OCSPSigning'],
    subjectAltNameModes: []
  }
};

const profileRules: FormRules = {
  name: [{ required: true, message: '模板名称不能为空', trigger: 'blur' }],
  certLevel: [{ required: true, message: '证书级别不能为空', trigger: 'change' }],
  validity: [
    {
      validator: (rule: any, value: any, callback: any) => {
        if (!parseProfileValidity(value)) {
          callback(new Error('最大有效期须为正整数，并选择有效的时间单位'));
          return;
        }

        callback();
      },
      trigger: 'blur'
    }
  ]
};

const endEntityPurposes = ['DEFAULT', 'TLS_SERVER', 'TLS_CLIENT', 'TLS_ENC', 'EMAIL', 'OCSP'];
const fixedPurpose = computed(() => (['RootCA', 'SubCA', 'DualEntity'].includes(form.certLevel) ? form.certLevel : undefined));
const templateConstraintKey = computed({
  get: () => fixedPurpose.value ?? endEntityPurpose.value,
  set: (value: string) => {
    if (endEntityPurposes.includes(value)) endEntityPurpose.value = value;
  }
});
const purposeOptions = computed(() =>
  (fixedPurpose.value ? [fixedPurpose.value] : endEntityPurposes).map((value) => ({
    value,
    label: value === 'DualEntity' ? '双证书组合' : (templateConstraints[value] ?? defaultConstraint).label
  }))
);

function legacyEndEntityPurpose(name: string) {
  const source = name.toLowerCase();
  if (source.includes('ocsp')) return 'OCSP';
  if (['email', '邮件', 'smime', 's/mime'].some((keyword) => source.includes(keyword))) return 'EMAIL';
  if (source.includes('加密') || source.includes('enc')) return 'TLS_ENC';
  if (source.includes('客户端') || source.includes('tls-c')) return 'TLS_CLIENT';
  if (source.includes('tls') || source.includes('服务器')) return 'TLS_SERVER';
  return undefined;
}

const activeConstraint = computed(() => templateConstraints[templateConstraintKey.value] || defaultConstraint);

type SubjectRdn = {
  type: string;
  original?: { type?: SubjectFieldType; [key: string]: unknown };
  originalType?: { oid: string; description?: string };
  originalSanMapping?: { subjectType: string; toSAN: string };
  minOccurs?: number;
  maxOccurs?: number;
  regex?: string;
};

const isRootCaTemplate = computed(() => form.certLevel === 'RootCA');
const canEditPathLength = computed(() => isRootCaTemplate.value || form.certLevel === 'SubCA');
const isGenericSubCaTemplate = computed(() =>
  isGenericSubCaProfile(
    { name: loadedProfile.value?.data.name ?? form.name, type: form.certLevel },
    { metadata: form.metadata, subjectExactDn: fixedSubjectDn.value }
  )
);
const windowsSubjectOrder = computed(() => isRootCaTemplate.value || isGenericSubCaTemplate.value);
const subjectRows = computed(() => {
  const rows = (form.subjectItems || []).map((rdn: SubjectRdn, index: number) => ({ rdn, index, type: rdn.type }));
  const ordered = isGenericSubCaTemplate.value ? orderGenericSubCaRdns(rows) : rows;
  return windowsSubjectOrder.value ? ordered.reverse() : ordered;
});

function getRdnTypeDisplay(rdn: SubjectRdn) {
  return getSubjectTypeDisplay(rdn.originalType?.oid === rdn.type ? rdn.originalType : rdn.type);
}

// Keep the loaded rules available after a row is removed from the editable list.
const savedSubjectFields = shallowRef(new Map<string, SubjectRdn>());
const subjectOptions = computed(() => {
  const recommended = new Set(activeConstraint.value.subjectFields);
  const options = new Map(commonOIDs.map((field) => [field.value, field]));
  for (const [value, rdn] of savedSubjectFields.value) {
    if (value && !options.has(value)) options.set(value, { value, ...getRdnTypeDisplay(rdn) });
  }
  return [...options.values()].map((field) => ({ ...field, recommended: recommended.has(field.value) }));
});
const recommendedSubjectOptions = computed(() => subjectOptions.value.filter((option) => option.recommended));

function selectSubjectType(index: number, value: string) {
  const saved = savedSubjectFields.value.get(value);
  if (saved) form.subjectItems[index] = { ...saved };
}

// 仅供模板约束页展示建议，编辑区始终使用完整选项和模板中已保存的扩展值。
const recommendedKeyUsageOptions = computed(() => {
  const allowed = new Set(activeConstraint.value.keyUsages);
  return keyUsageOptions.filter((item) => allowed.has(item.value));
});

const recommendedExtendedKeyUsageOptions = computed(() => {
  const allowed = new Set(activeConstraint.value.extendedKeyUsages);
  return extendedKeyUsageOptions.filter((item) => allowed.has(item.value));
});

function optionsWithSavedValues(catalog: Array<{ value: string; label: string }>, savedValues: string[]) {
  const extras = savedValues.filter((value) => !catalog.some((option) => option.value === value));
  return [...catalog, ...extras.map((value) => ({ value, label: value }))];
}

function normalizeCaSanModes(modes?: string[]) {
  const values = normalizeSubjectAltNameModes(modes).map((mode) => {
    const name = mode.toLowerCase();
    if (name === 'uri') return 'uniformResourceIdentifier';
    if (name === 'x400adress') return 'x400Address';
    return subjectAltNameModeOptions.find((option) => option.value.toLowerCase() === name)?.value ?? mode;
  });
  return [...new Set(values)];
}

function subjectAltNameModeOptionsForExtension(originalModes?: string[]) {
  return optionsWithSavedValues(subjectAltNameModeOptions, normalizeCaSanModes(originalModes));
}

function normalizeUsageValue(usage: any) {
  if (!usage) {
    return '';
  }
  if (usage.value) {
    return usage.value;
  }
  if (usage.oid) {
    const keyUsage = Object.entries(keyUsageOIDMap).find(([_, info]) => info.oid === usage.oid);
    const extendedKeyUsage = Object.entries(extendedKeyUsageOIDMap).find(([_, info]) => info.oid === usage.oid);
    return keyUsage?.[0] || extendedKeyUsage?.[0] || usage.oid;
  }
  return '';
}

/**
 * 将后端返回的 keyUsage / extendedKeyUsage 统一展开为 [{ value, required }] 数组，
 * 与编辑器内部表单结构一致。兼容后端 conf 的多种形态：
 *  - 旧格式：{ usages: [{ value, oid, required }] }
 *  - 新格式（KeyUsage）：{ usages: [{ required: ['digitalSignature'], optional: ['contentCommitment'] }] }
 *  - 新格式（ExtendedKeyUsage）：{ required: ['clientAuth'] }（无 usages 包裹）
 * @param group  扩展对象（keyUsage / extendedKeyUsage）
 * @param oidMap 对应 OID 映射表，用于把 OID / value 归一为标准 key
 */
function expandUsageGroup(group: any, oidMap: Record<string, { oid: string; description: string }>) {
  const result: Array<{ value: string; required: boolean }> = [];
  if (!group) {
    return result;
  }
  const rawItems = [group, ...(Array.isArray(group.usages) ? group.usages : [])];

  const pushUsage = (raw: any, required: boolean) => {
    const token = typeof raw === 'object' ? (raw?.value ?? raw?.oid) : raw;
    const name = String(token ?? '').trim();
    if (!name) return;
    const key = oidMap === keyUsageOIDMap && name.toLowerCase() === 'contentcommitment' ? 'nonrepudiation' : name.toLowerCase();
    const value = Object.entries(oidMap).find(([usage, info]) => info.oid === name || usage.toLowerCase() === key)?.[0] ?? name;
    const existing = result.find((usage) => usage.value === value);
    if (existing) {
      existing.required ||= required;
    } else {
      result.push({ value, required });
    }
  };

  rawItems.forEach((item) => {
    if (item == null) return;
    if (typeof item !== 'object') {
      pushUsage(item, false);
      return;
    }
    if (Array.isArray(item.required) || Array.isArray(item.optional)) {
      // 新格式：{ required: ['keyCertSign'], optional: [...] }
      if (Array.isArray(item.required)) item.required.forEach((v) => pushUsage(v, true));
      if (Array.isArray(item.optional)) item.optional.forEach((v) => pushUsage(v, false));
      return;
    }
    // 旧格式：{ value, oid, required }
    pushUsage(item, item.required === true);
  });

  return result;
}

function findExtension(type: string) {
  return (form.extensions || []).find((ext: any) => ext.type === type);
}

function getSelectedKeyUsageValues() {
  const keyUsage = findExtension('KeyUsage');
  return (keyUsage?.keyUsage?.usages || []).map(normalizeUsageValue).filter(Boolean);
}

function getSelectedExtendedKeyUsageValues(requiredOnly = false) {
  const extendedKeyUsage = findExtension('ExtendedKeyUsage');
  return (extendedKeyUsage?.extendedKeyUsage?.usages || [])
    .filter((usage: { required: boolean }) => !requiredOnly || usage.required)
    .map(normalizeUsageValue)
    .filter(Boolean);
}

function buildDualPairName() {
  const ascii = (form.name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || `dual-${dualSignProfileId.value || 'sign'}-${dualEncProfileId.value || 'enc'}`;
}

interface PolicyQualifier {
  type: string;
  value: string;
}

interface CertificatePolicyInformation {
  policyIdentifier: string;
  policyQualifiers?: PolicyQualifier[];
}

interface CertificatePolicies {
  certificatePolicyInformations: CertificatePolicyInformation[];
}

const qualifierLabels = [
  { type: 'cpsUri', label: 'CPS URI' },
  { type: 'userNotice', label: '用户声明' }
];

function qualifiers(policy: CertificatePolicyInformation, type: string) {
  return (policy.policyQualifiers || []).filter((qualifier) => qualifier.type === type);
}

function updateQualifier(policy: CertificatePolicyInformation, type: string, index: number, value: string) {
  const item = qualifiers(policy, type)[index];
  if (item) item.value = value;
  else if (value) (policy.policyQualifiers ??= []).push({ type, value });
}

function policyError(config: CertificatePolicies) {
  const ids = new Set<string>();
  if (!config?.certificatePolicyInformations?.length) return '请添加证书策略';
  for (const policy of config.certificatePolicyInformations) {
    if (!validOid(policy.policyIdentifier)) return '请填写有效的策略 OID';
    if (ids.has(policy.policyIdentifier)) return '策略 OID 重复';
    ids.add(policy.policyIdentifier);
    for (const item of policy.policyQualifiers ?? []) {
      if (item.type === 'userNotice' && [...item.value.trim()].length > 200) return '用户声明不能超过 200 个字符';
      if (item.type === 'cpsUri' && item.value.trim() && !/^[a-z][a-z0-9+.-]*:[\x21-\x7e]+$/i.test(item.value.trim())) return '请填写完整的 CPS URI';
    }
  }
}

function serializeCertificatePolicies(policies: CertificatePolicies): CertificatePolicies {
  return {
    ...policies,
    certificatePolicyInformations: policies.certificatePolicyInformations.map(({ policyQualifiers, ...policy }) => {
      const qualifiers = policyQualifiers?.flatMap((qualifier) => {
        if (!qualifierLabels.some((item) => item.type === qualifier.type)) return [qualifier];
        const value = qualifier.value.trim();
        return value ? [{ ...qualifier, value }] : [];
      });
      return qualifiers?.length ? { ...policy, policyQualifiers: qualifiers } : policy;
    })
  };
}

function groupProfileUsages(usages: Array<{ value?: string; oid?: string; required?: boolean }>) {
  const required: string[] = [];
  const optional: string[] = [];
  for (const usage of usages) {
    const value = normalizeUsageValue(usage);
    if (value) {
      (usage.required ? required : optional).push(value);
    }
  }
  return {
    ...(required.length && { required }),
    ...(optional.length && { optional })
  };
}

function buildProfileConf() {
  const originalProfile = loadedProfile.value;
  const originalConf = originalProfile?.conf;
  const originalLevel = originalConf?.certLevel || originalConf?.type || 'EndEntity';
  const originalPair = originalLevel === form.certLevel ? originalConf?.dualCert : undefined;
  if (isDualEntityTemplate.value) {
    return {
      metadata: {
        ...form.metadata,
        purpose: templateConstraintKey.value,
        category: form.name || '双终端实体证书模板',
        details: form.description || ''
      },
      version: 'v3',
      certLevel: 'DualEntity',
      keyAlgorithms: ['SM2P256V1'],
      signatureAlgorithms: ['SM3withSM2'],
      dualCert: {
        ...originalPair,
        pairName: originalPair?.pairName || buildDualPairName(),
        pairDisplayName:
          form.name === originalProfile?.data.name && originalPair?.pairDisplayName != null
            ? originalPair.pairDisplayName
            : form.name || '双终端实体证书模板',
        pairDescription:
          (form.description ?? '') === (originalProfile?.data.description ?? '') && originalPair?.pairDescription != null
            ? originalPair.pairDescription
            : form.description || '',
        signProfileId: dualSignProfileId.value,
        encProfileId: dualEncProfileId.value
      }
    };
  }
  const originalCaConf = windowsSubjectOrder.value && originalLevel === form.certLevel ? originalConf : undefined;
  const originalGeneration = originalCaConf?.keypairGeneration;
  const subjectItems: SubjectRdn[] = form.subjectItems || [];
  const orderedSubject = isGenericSubCaTemplate.value ? orderGenericSubCaRdns(subjectItems) : subjectItems;
  return {
    ...originalCaConf,
    metadata: {
      ...form.metadata,
      purpose: templateConstraintKey.value,
      category: form.metadata?.category || originalProfile?.data.name || form.name || '',
      details: form.metadata?.details || form.description || ''
    },
    version: 'v3',
    certLevel: form.certLevel || 'EndEntity',
    ...(originalPair && { dualCert: originalPair }),
    ...(fixedSubjectDn.value && { subjectExactDn: fixedSubjectDn.value }),
    ...(originalLevel === form.certLevel && originalConf?.keepSubjectOrder !== undefined && { keepSubjectOrder: originalConf.keepSubjectOrder }),
    maxSize: form.maxSize || 8400,
    validity: form.validity || '1y',
    notBeforeTime: form.notBeforeTime || 'current',
    keypairGeneration: windowsSubjectOrder.value
      ? typeof originalGeneration === 'string'
        ? originalGeneration
        : originalGeneration?.inheritCA === true
          ? 'InheritCA'
          : 'Forbidden'
      : normalizeKeypairGeneration(form.keypairGeneration),
    keyAlgorithms: form.keyAlgorithms || ['RSA-2048'],
    signatureAlgorithms: form.signatureAlgorithms || [],
    subject: orderedSubject.map((item) => ({
      ...((windowsSubjectOrder.value || item.originalType) && getSubjectTypeValue(item.original?.type) === item.type ? item.original : undefined),
      type: windowsSubjectOrder.value
        ? item.originalType?.oid === item.type
          ? item.originalType
          : item.type
        : {
            oid: getSubjectTypeOid(item.type),
            description: item.originalType?.oid === item.type ? item.originalType.description : subjectDescriptionToValueMap[item.type] || item.type
          },
      minOccurs: item.minOccurs,
      maxOccurs: item.maxOccurs,
      regex: item.regex,
      toSAN: item.originalSanMapping?.subjectType === item.type ? item.originalSanMapping.toSAN : undefined
    })),
    subjectToSubjectAltNames: form.subjectToSubjectAltNames || [],
    extensions: (form.extensions || [])
      .filter((ext) => {
        if (!ext.type || !ext.type.trim()) {
          return false;
        }
        if (ext.type === 'KeyUsage') {
          return Array.isArray(ext.keyUsage?.usages) && ext.keyUsage.usages.length > 0;
        }
        if (ext.type === 'ExtendedKeyUsage') {
          return Array.isArray(ext.extendedKeyUsage?.usages) && ext.extendedKeyUsage.usages.length > 0;
        }
        if (ext.type === 'SubjectAlternativeName') {
          return Array.isArray(ext.subjectAltName?.modes) && ext.subjectAltName.modes.length > 0;
        }
        return true;
      })
      .map((ext) => {
        if (ext.type === 'Custom') {
          return {
            type: windowsSubjectOrder.value ? ext.fixedOid.trim() : { oid: ext.fixedOid.trim(), description: ext.fixedName.trim() },
            required: ext.required,
            critical: ext.critical,
            inRequest: 'forbidden',
            constant: { type: ext.fixedType, value: ext.fixedValue }
          };
        }
        const extConfig: any = {
          ...ext.original,
          type: windowsSubjectOrder.value
            ? extensionTypeOIDMap[ext.type]
              ? ext.type
              : ext.original?.type?.oid || ext.type
            : extensionTypeOIDMap[ext.type] || ext.original?.type || { oid: '', description: ext.type },
          required: ext.required
        };
        if (ext.critical !== undefined) {
          extConfig.critical = ext.critical;
        }
        if (ext.type === 'KeyUsage' && ext.keyUsage) {
          extConfig.inRequest = ext.inRequest;
          const originalKeyUsage = ext.original?.keyUsage;
          if (windowsSubjectOrder.value) {
            const originalGroups = originalKeyUsage?.usages;
            const hasGroupedUsages =
              Array.isArray(originalGroups) && originalGroups.every((group) => Array.isArray(group?.required) || Array.isArray(group?.optional));
            extConfig.keyUsage =
              hasGroupedUsages && JSON.stringify(expandUsageGroup(originalKeyUsage, keyUsageOIDMap)) === JSON.stringify(ext.keyUsage.usages)
                ? originalKeyUsage
                : { usages: [groupProfileUsages(ext.keyUsage.usages)] };
          } else {
            extConfig.keyUsage = {
              usages: ext.keyUsage.usages.map((u: any) => {
                const oidInfo = keyUsageOIDMap[normalizeUsageValue(u)] || { oid: normalizeUsageValue(u), description: normalizeUsageValue(u) };
                return {
                  required: u.required || false,
                  value: normalizeUsageValue(u),
                  oid: oidInfo.oid,
                  description: oidInfo.description
                };
              })
            };
          }
        }
        if (ext.type === 'ExtendedKeyUsage' && ext.extendedKeyUsage) {
          extConfig.inRequest = ext.inRequest;
          extConfig.extendedKeyUsage = windowsSubjectOrder.value
            ? groupProfileUsages(ext.extendedKeyUsage.usages)
            : {
                usages: ext.extendedKeyUsage.usages.map((u: any) => {
                  const oidInfo = extendedKeyUsageOIDMap[normalizeUsageValue(u)] || {
                    oid: normalizeUsageValue(u),
                    description: normalizeUsageValue(u)
                  };
                  return {
                    required: u.required || false,
                    value: normalizeUsageValue(u),
                    oid: oidInfo.oid,
                    description: oidInfo.description
                  };
                })
              };
        }
        if (ext.type === 'SubjectAlternativeName' && ext.subjectAltName) {
          extConfig.inRequest = ext.inRequest;
          extConfig.subjectAltName = ext.subjectAltName;
        }
        if (ext.type === 'BasicConstraints') {
          if (canEditPathLength.value) {
            const pathLength = ext.basicConstraintsPathLength;
            extConfig.basicConstraints = pathLength ? { pathLen: Number(pathLength) } : undefined;
          } else if (ext.config) {
            extConfig.basicConstraints = parseJson(ext.config);
          }
        }
        if (settingsTypes.includes(ext.type)) writeSettings(extConfig, ext.type, ext.settings);
        if (ext.type === 'CertificatePolicies' && ext.certificatePolicies) {
          extConfig.certificatePolicies = serializeCertificatePolicies(ext.certificatePolicies);
        }
        return extConfig;
      })
  };
}

const previewJson = computed(() => {
  try {
    return JSON.stringify(buildProfileConf(), null, 2);
  } catch (error: any) {
    return `模板配置生成失败：${error?.message || error}`;
  }
});

function validateTemplate() {
  const issues: TemplateIssue[] = [];
  if (isDualEntityTemplate.value) {
    if (!dualSignProfileId.value) {
      issues.push({ level: 'error', tab: 'basic', message: '请选择签名证书模板' });
    }
    if (!dualEncProfileId.value) {
      issues.push({ level: 'error', tab: 'basic', message: '请选择加密证书模板' });
    }
    if (dualSignProfileId.value && dualEncProfileId.value && String(dualSignProfileId.value) === String(dualEncProfileId.value)) {
      issues.push({ level: 'error', tab: 'basic', message: '签名证书模板和加密证书模板不能相同' });
    }
    return issues;
  }
  const constraint = activeConstraint.value;
  const subjectFields = (form.subjectItems || []).map((item: any) => item.type).filter(Boolean);
  const keyUsages = getSelectedKeyUsageValues();
  const extendedKeyUsages = getSelectedExtendedKeyUsageValues();
  const allowedSubjects = new Set(constraint.subjectFields);
  const allowedKeyUsages = new Set(constraint.keyUsages);
  const allowedExtendedKeyUsages = new Set(constraint.extendedKeyUsages);

  constraint.requiredSubjectFields.forEach((field) => {
    if (!subjectFields.includes(field)) {
      issues.push({ level: 'error', tab: 'subject', message: `主题字段缺少 ${getSubjectLabel(field)}` });
    }
  });
  const seenSubjectFields = new Set<string>();
  subjectFields.forEach((field) => {
    if (seenSubjectFields.has(field)) {
      issues.push({
        level: 'error',
        tab: 'subject',
        message: `主题字段重复：${getSubjectLabel(field)}。每种字段只配置一条规则，多值请设置该字段的最小/最大出现次数。`
      });
    }
    seenSubjectFields.add(field);
    if (!allowedSubjects.has(field)) {
      issues.push({ level: 'warning', tab: 'subject', message: `${getSubjectLabel(field)} 不属于 ${constraint.label} 模板建议字段` });
    }
  });
  constraint.requiredKeyUsages.forEach((usage) => {
    if (!keyUsages.includes(usage)) {
      issues.push({ level: 'error', tab: 'extensions', message: `密钥用法缺少 ${keyUsageOIDMap[usage]?.description || usage}` });
    }
  });
  keyUsages.forEach((usage) => {
    if (!allowedKeyUsages.has(usage)) {
      issues.push({
        level: 'warning',
        tab: 'extensions',
        message: `${keyUsageOIDMap[usage]?.description || usage} 不属于 ${constraint.label} 模板建议 KU`
      });
    }
  });
  constraint.requiredExtendedKeyUsages.forEach((usage) => {
    const label = extendedKeyUsageOIDMap[usage]?.description || usage;
    if (!extendedKeyUsages.includes(usage)) {
      issues.push({ level: 'error', tab: 'extensions', message: `增强密钥用法缺少 ${label}` });
    } else if (templateConstraintKey.value === 'TLS_SERVER' && !getSelectedExtendedKeyUsageValues(true).includes(usage)) {
      issues.push({ level: 'error', tab: 'extensions', message: `请将 ${label} 设为必选` });
    }
  });
  extendedKeyUsages.forEach((usage) => {
    if (!allowedExtendedKeyUsages.has(usage)) {
      issues.push({
        level: 'warning',
        tab: 'extensions',
        message: `${extendedKeyUsageOIDMap[usage]?.description || usage} 不属于 ${constraint.label} 模板建议 EKU`
      });
    }
  });
  if (!parseProfileValidity(form.validity)) {
    issues.push({ level: 'error', tab: 'basic', message: '请设置有效的最大有效期' });
  }
  const extensionOids = form.extensions.map((ext: any) =>
    ext.type === 'Custom' ? ext.fixedOid.trim() : extensionTypeOIDMap[ext.type]?.oid || ext.original?.type?.oid || ext.original?.type
  );
  (form.extensions || []).forEach((ext: any, index: number) => {
    const oid = extensionOids[index];
    let error: string | undefined;
    if (oid && extensionOids.indexOf(oid) !== index) error = '扩展 OID 重复';
    else if (ext.type === 'Custom') error = validateFixedExtension(oid, ext.fixedName.trim(), ext.fixedType, ext.fixedValue);
    else if (ext.type === 'CertificatePolicies') error = policyError(ext.certificatePolicies);
    else if (ext.type === 'NameConstraints' && !ext.critical && (ext.settings.permittedSubtrees.length || ext.settings.excludedSubtrees.length))
      error = '名称约束必须设为关键扩展';
    else if (ext.type === 'NameConstraints' && !canEditPathLength.value) error = '仅 CA 模板可添加名称约束';
    else if (settingsTypes.includes(ext.type)) error = validateSettings(ext.type, ext.settings, ext.original);
    else if (
      ext.inRequest === 'required' &&
      ((ext.type === 'KeyUsage' && !ext.keyUsage?.usages?.length) ||
        (ext.type === 'ExtendedKeyUsage' && !ext.extendedKeyUsage?.usages?.length) ||
        (ext.type === 'SubjectAlternativeName' && !ext.subjectAltName?.modes?.length))
    )
      error = '请求必选扩展须配置至少一个选项';
    if (error) issues.push({ level: 'error', tab: 'extensions', message: `第${index + 1}个扩展（${getExtensionLabel(ext.type)}）：${error}` });
    if (canEditPathLength.value && ext.type === 'BasicConstraints') {
      const pathLength = ext.basicConstraintsPathLength;
      if (pathLength && (!/^\d+$/.test(pathLength) || Number(pathLength) > MAX_BASIC_CONSTRAINTS_PATH_LENGTH)) {
        issues.push({ level: 'error', tab: 'extensions', message: `路径长度必须为 0 到 ${MAX_BASIC_CONSTRAINTS_PATH_LENGTH} 的整数` });
      }
    } else if (ext.type === 'BasicConstraints' && ext.config) {
      try {
        parseJson(ext.config);
      } catch (error: any) {
        issues.push({ level: 'error', tab: 'extensions', message: `第 ${index + 1} 个扩展 JSON 配置错误：${error?.message || '无法解析'}` });
      }
    }
  });
  try {
    buildProfileConf();
  } catch (error: any) {
    issues.push({ level: 'error', tab: 'preview', message: `最终配置生成失败：${error?.message || error}` });
  }
  return issues;
}

const templateIssues = computed(() => validateTemplate());
const templateErrorCount = computed(() => templateIssues.value.filter((item) => item.level === 'error').length);
const templateWarningCount = computed(() => templateIssues.value.filter((item) => item.level === 'warning').length);

function locateIssue(issue: TemplateIssue) {
  activeTab.value = issue.tab;
}

/** 选择预设模板 */
function handlePresetTemplateChange(templateName: string) {
  const template = presetTemplates.find((t) => t.name === templateName);
  if (template) {
    endEntityPurpose.value = endEntityPurposes.includes(template.purpose) ? template.purpose : 'DEFAULT';
    form.name = template.name;
    form.type = template.type;
    form.certLevel = template.certLevel;
    form.metadata.category = template.category;
    form.validity = template.validity;
    form.keyAlgorithms = [...template.keyAlgorithms];
    form.keypairGeneration = buildKeypairGeneration(template.keypairGeneration || 'CLIENT');
    syncKeypairGenerationWithTemplateCategory();
    ElMessage.success(`已加载预设模板：${template.name}`);
  }
}

function handleCertLevelChange(certLevel: string) {
  if (!certLevel) return;
  syncCertLevelFields(certLevel);
  syncKeypairGenerationWithTemplateCategory();
}

function syncCertLevelFields(certLevel = form.certLevel || form.type || form.metadata?.category || 'EndEntity') {
  form.certLevel = certLevel;
  // 后端当前仍依赖 Profile.type 查询和校验，保留兼容填充。
  form.type = certLevel;
  if (!form.metadata) {
    form.metadata = { category: '', details: '' };
  }
}

/** 获取扩展标签 */
function getExtensionLabel(type: string): string {
  const ext = extensionTypes.find((e) => e.value === type);
  return ext ? ext.label : type;
}

/** 获取主题字段标签 */
function getSubjectLabel(type: string): string {
  return getSubjectTypeDisplay(type).label;
}

/** 添加扩展 */
function addExtension() {
  if (!form.extensions) {
    form.extensions = [];
  }
  form.extensions.push({
    rowKey: Symbol('extension'),
    type: '',
    required: false,
    critical: false,
    config: '',
    keyUsage: null,
    extendedKeyUsage: null,
    subjectAltName: null
  });
  selectedKeyUsages.value.push([]);
  selectedExtendedKeyUsages.value.push([]);
  selectedSubjectAltNameModes.value.push([]);
}

function moveExtension(index: number, step: -1 | 1) {
  const target = index + step;
  if (target < 0 || target >= form.extensions.length) return;

  // 三组勾选状态按扩展下标保存，移动时必须一起换位。
  for (const rows of [form.extensions, selectedKeyUsages.value, selectedExtendedKeyUsages.value, selectedSubjectAltNameModes.value]) {
    [rows[index], rows[target]] = [rows[target], rows[index]];
  }
}

/** 删除扩展 */
function removeExtension(index: number) {
  form.extensions.splice(index, 1);
  selectedKeyUsages.value.splice(index, 1);
  selectedExtendedKeyUsages.value.splice(index, 1);
  selectedSubjectAltNameModes.value.splice(index, 1);
}

/** 添加RDN */
function addRdn() {
  appendSubjectField({ type: '' });
}

function appendSubjectField(rdn: SubjectRdn) {
  form.subjectItems ??= [];
  if (windowsSubjectOrder.value) {
    form.subjectItems.unshift(rdn);
  } else {
    form.subjectItems.push(rdn);
  }
}

/** 删除RDN */
function removeRdn(index: number) {
  form.subjectItems.splice(index, 1);
}

function moveSubjectField(index: number, step: -1 | 1) {
  const target = index + (windowsSubjectOrder.value ? -step : step);
  if (target >= 0 && target < form.subjectItems.length) {
    const item = form.subjectItems[index];
    form.subjectItems[index] = form.subjectItems[target];
    form.subjectItems[target] = item;
  }
}

/** 添加常用字段 */
function addCommonRdn(common: { value: string; label: string }) {
  if (form.subjectItems?.some((item: SubjectRdn) => item.type === common.value)) {
    ElMessage.warning(`${common.label}已配置，多值请调整该字段的最小/最大出现次数`);
    return;
  }
  appendSubjectField({ ...savedSubjectFields.value.get(common.value), type: common.value });
}

/** 添加主题到备用名称映射 */
function addSubjectToSubjectAltName() {
  if (!form.subjectToSubjectAltNames) {
    form.subjectToSubjectAltNames = [];
  }
  form.subjectToSubjectAltNames.push({
    source: null,
    target: ''
  });
}

/** 删除主题到备用名称映射 */
function removeSubjectToSubjectAltName(index: number) {
  form.subjectToSubjectAltNames.splice(index, 1);
}

/** 判断密钥用法是否被选中 */
function isKeyUsageSelected(extIndex: number, value: string): boolean {
  return selectedKeyUsages.value[extIndex]?.includes(value) || false;
}

/** 判断密钥用法是否设置为必须 */
function isKeyUsageRequired(extIndex: number, value: string): boolean {
  const ext = form.extensions[extIndex];
  if (!ext.keyUsage || !ext.keyUsage.usages) {
    return false;
  }
  const usage = ext.keyUsage.usages.find((u: any) => u.value === value);
  return usage ? usage.required : false;
}

function updateUsageSelection(group: { usages: Array<{ value: string; required: boolean }>; requiredValues?: Set<string> }, values: string[]) {
  const required = (group.requiredValues ??= new Set<string>());
  for (const usage of group.usages) {
    if (usage.required) required.add(usage.value);
    else required.delete(usage.value);
  }
  group.usages = values.map((value) => ({ value, required: required.has(value) }));
}

/** 处理密钥用法复选框组变化 */
function handleKeyUsageGroupChange(extIndex: number, values: string[]) {
  const ext = form.extensions[extIndex];
  selectedKeyUsages.value[extIndex] = [...values];

  if (!ext.keyUsage) {
    ext.keyUsage = { usages: [] };
  }

  updateUsageSelection(ext.keyUsage, values);
}

/** 处理密钥用法必须属性变化 */
function handleKeyUsageRequiredChange(extIndex: number, value: string, required: boolean) {
  const ext = form.extensions[extIndex];
  if (ext.keyUsage && ext.keyUsage.usages) {
    const usage = ext.keyUsage.usages.find((u: any) => u.value === value);
    if (usage) {
      usage.required = required;
    }
  }
}

/** 处理扩展类型变化 */
function handleExtensionTypeChange(index: number) {
  const ext = form.extensions[index];
  ext.original = undefined;
  ext.config = '';
  ext.keyUsageOptions = undefined;
  ext.extendedKeyUsageOptions = undefined;
  ext.settings = readSettings(ext.type);
  ext.inRequest = requestTypes.includes(ext.type) ? 'optional' : undefined;
  ext.critical = ext.type === 'NameConstraints' || ext.type === 'KeyUsage';
  ext.required = ext.critical;
  ext.basicConstraintsPathLength = '';
  if (ext.type === 'Custom') {
    ext.fixedOid = '';
    ext.fixedName = '';
    ext.fixedType = 'UTF8';
    ext.fixedValue = '';
    ext.required = true;
    ext.critical = false;
  }
  ext.certificatePolicies = ext.type === 'CertificatePolicies' ? { certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0' }] } : undefined;
  // 如果切换扩展类型，清理之前的数据
  if (ext.type !== 'KeyUsage') {
    ext.keyUsage = null;
    selectedKeyUsages.value[index] = [];
  }
  if (ext.type === 'KeyUsage') {
    ext.keyUsage = { usages: [] };
    selectedKeyUsages.value[index] = [];
  }

  if (ext.type !== 'ExtendedKeyUsage') {
    ext.extendedKeyUsage = null;
    selectedExtendedKeyUsages.value[index] = [];
  }
  if (ext.type === 'ExtendedKeyUsage') {
    ext.extendedKeyUsage = { usages: [] };
    selectedExtendedKeyUsages.value[index] = [];
  }

  if (ext.type !== 'SubjectAlternativeName') {
    ext.subjectAltName = null;
    selectedSubjectAltNameModes.value[index] = [];
  }
  if (ext.type === 'SubjectAlternativeName') {
    ext.subjectAltName = { modes: [] };
    selectedSubjectAltNameModes.value[index] = [];
  }
}

/** 判断增强密钥用法是否被选中 */
function isExtendedKeyUsageSelected(extIndex: number, value: string): boolean {
  return selectedExtendedKeyUsages.value[extIndex]?.includes(value) || false;
}

/** 判断增强密钥用法是否设置为必须 */
function isExtendedKeyUsageRequired(extIndex: number, value: string): boolean {
  const ext = form.extensions[extIndex];
  if (!ext.extendedKeyUsage || !ext.extendedKeyUsage.usages) {
    return false;
  }
  const usage = ext.extendedKeyUsage.usages.find((u: any) => u.value === value);
  return usage ? usage.required : false;
}

/** 处理增强密钥用法复选框组变化 */
function handleExtendedKeyUsageGroupChange(extIndex: number, values: string[]) {
  const ext = form.extensions[extIndex];
  selectedExtendedKeyUsages.value[extIndex] = [...values];

  if (!ext.extendedKeyUsage) {
    ext.extendedKeyUsage = { usages: [] };
  }

  updateUsageSelection(ext.extendedKeyUsage, values);
}

/** 处理增强密钥用法必须属性变化 */
function handleExtendedKeyUsageRequiredChange(extIndex: number, value: string, required: boolean) {
  const ext = form.extensions[extIndex];
  if (ext.extendedKeyUsage && ext.extendedKeyUsage.usages) {
    const usage = ext.extendedKeyUsage.usages.find((u: any) => u.value === value);
    if (usage) {
      usage.required = required;
    }
  }
}

/** 处理主体备用名称模式复选框组变化 */
function handleSubjectAltNameModeGroupChange(extIndex: number, values: string[]) {
  const ext = form.extensions[extIndex];

  if (!ext.subjectAltName) {
    ext.subjectAltName = { modes: [] };
  }

  ext.subjectAltName.modes = values;
}

/** 提交按钮 */
async function submitForm() {
  syncCertLevelFields();
  profileFormRef.value?.validate(async (valid: boolean) => {
    if (valid) {
      loading.value = true;
      try {
        const issues = validateTemplate();
        const firstError = issues.find((item) => item.level === 'error');
        if (firstError) {
          locateIssue(firstError);
          ElMessage.error(firstError.message);
          return;
        }
        const conf = buildProfileConf();

        const baseSubmitData = {
          id: form.id,
          name: form.name,
          type: form.type,
          description: form.description,
          profileCategory: loadedProfile.value?.data.profileCategory,
          pairedProfileId: loadedProfile.value?.data.pairedProfileId,
          conf: JSON.stringify(conf)
        };
        // 只提交必要的字段，避免包含原始的 subjectItems 和 extensions
        const submitData = isDualEntityTemplate.value
          ? baseSubmitData
          : {
              ...baseSubmitData,
              maxSize: form.maxSize,
              validity: form.validity,
              notBeforeTime: form.notBeforeTime,
              keyAlgorithms: form.keyAlgorithms
            };

        const commandData = {
          co: submitData
        };

        if (form.id) {
          await modifyProfile(commandData);
        } else {
          await saveProfile(commandData);
        }
        ElMessage.success('操作成功');
        router.back();
      } catch (error: any) {
        ElMessage.error(error?.message || '操作失败，请检查数据');
      } finally {
        loading.value = false;
      }
    } else {
      ElMessage.warning('请检查表单填写是否完整');
    }
  });
}

/** 返回列表 */
function goBack() {
  router.back();
}

/** 获取模板详情 */
async function getProfileDetail(id: string | number) {
  try {
    loading.value = true;
    const res = await getProfile(id);
    const data = res.data;
    if (!data) {
      throw new Error('未获取到模板数据');
    }
    Object.assign(form, data);
    const conf = parseJson(data.conf) || {};
    form.certLevel = conf.certLevel || conf.type || data.type || 'EndEntity';
    endEntityPurpose.value = endEntityPurposes.includes(conf.metadata?.purpose)
      ? conf.metadata.purpose
      : (legacyEndEntityPurpose(data.name || '') ?? legacyEndEntityPurpose(conf.metadata?.category || '') ?? 'DEFAULT');

    // 解析conf字段
    if (data.conf) {
      loadedProfile.value = { data, conf };

      // 解析新格式的字段
      form.metadata = conf.metadata || { category: '', details: '' };
      if (form.certLevel === 'DualEntity') {
        dualSignProfileId.value = conf.dualCert?.signProfileId;
        dualEncProfileId.value = conf.dualCert?.encProfileId;
        syncDualEntityDefaults();
      }
      form.maxSize = conf.maxSize || 8400;
      form.validity = conf.validity || '1y';
      form.notBeforeTime = conf.notBeforeTime || 'current';
      form.keypairGeneration = normalizeKeypairGeneration(conf.keypairGeneration);
      form.keyAlgorithms = conf.keyAlgorithms ? parseKeyAlgorithms(conf.keyAlgorithms) : ['RSA-2048'];
      form.signatureAlgorithms = conf.signatureAlgorithms || [];

      // 解析subject（处理可能存在的 rdns 嵌套）
      const subjectRaw = conf.subject?.rdns || (Array.isArray(conf.subject) ? conf.subject : []);
      const savedRdns: SubjectRdn[] = subjectRaw.map((item: any) => {
        const type = getSubjectTypeValue(item.type);
        return {
          type,
          original: item,
          originalType: item.type?.oid === type ? item.type : undefined,
          originalSanMapping: item.toSAN != null ? { subjectType: type, toSAN: item.toSAN } : undefined,
          minOccurs: item.minOccurs !== undefined ? item.minOccurs : 1,
          maxOccurs: item.maxOccurs,
          regex: item.regex
        };
      });

      savedSubjectFields.value = new Map(savedRdns.map((rdn) => [rdn.type, rdn]));
      form.subjectItems = savedRdns.map((rdn) => ({ ...rdn }));

      // 解析主题到备用名称映射
      form.subjectToSubjectAltNames = (conf.subjectToSubjectAltNames || []).map((mapping) => ({
        ...mapping,
        target: normalizeSubjectAltNameMode(mapping.target)
      }));

      // 解析扩展信息
      if (conf.extensions && Array.isArray(conf.extensions)) {
        form.extensions = conf.extensions
          .map((ext: any) => {
            if (!ext) return null;

            const extData: any = {
              rowKey: Symbol('extension'),
              original: ext,
              type: ext.constant ? 'Custom' : getProfileExtensionType(ext.type),
              required: !!ext.required,
              critical: !!ext.critical,
              keyUsage: ext.keyUsage,
              extendedKeyUsage: ext.extendedKeyUsage,
              subjectAltName: ext.subjectAltName && {
                ...ext.subjectAltName,
                modes: normalizeCaSanModes(ext.subjectAltName.modes)
              }
            };
            if (extData.type === 'Custom') {
              extData.fixedOid = typeof ext.type === 'string' ? ext.type : ext.type?.oid || '';
              extData.fixedName = ext.type?.description || extData.fixedOid;
              extData.fixedType = ext.constant.type;
              extData.fixedValue = ext.constant.value;
            }
            extData.settings = readSettings(extData.type, ext);
            if (requestTypes.includes(extData.type)) {
              extData.inRequest = ext.inRequest ?? (extData.type === 'KeyUsage' ? undefined : 'optional');
            }
            if (extData.type === 'CertificatePolicies') {
              extData.certificatePolicies = structuredClone(ext.certificatePolicies ?? { certificatePolicyInformations: [] });
            }

            if (extData.type === 'BasicConstraints' && ext.basicConstraints) {
              extData.config = typeof ext.basicConstraints === 'object' ? JSON.stringify(ext.basicConstraints) : ext.basicConstraints;
              if (canEditPathLength.value) {
                const basicConstraints = parseJson(extData.config);
                extData.basicConstraintsPathLength = String(basicConstraints?.pathLen ?? '');
              }
            }

            // 处理KeyUsage：标准化 usages 格式（兼容 {value} 旧格式与 {required/optional} 新格式）
            if (extData.type === 'KeyUsage' && ext.keyUsage) {
              extData.keyUsage = { usages: expandUsageGroup(ext.keyUsage, keyUsageOIDMap) };
              extData.keyUsageOptions = optionsWithSavedValues(
                keyUsageOptions,
                extData.keyUsage.usages.map((usage) => usage.value)
              );
            }

            // 处理ExtendedKeyUsage：标准化 usages 格式（兼容两种格式）
            if (extData.type === 'ExtendedKeyUsage' && ext.extendedKeyUsage) {
              extData.extendedKeyUsage = { usages: expandUsageGroup(ext.extendedKeyUsage, extendedKeyUsageOIDMap) };
              extData.extendedKeyUsageOptions = optionsWithSavedValues(
                extendedKeyUsageOptions,
                extData.extendedKeyUsage.usages.map((usage) => usage.value)
              );
            }

            return extData;
          })
          .filter(Boolean);

        // 同步辅助状态
        selectedKeyUsages.value = form.extensions.map((ext: any) =>
          ext.type === 'KeyUsage' && ext.keyUsage?.usages ? ext.keyUsage.usages.map((u: any) => u.value) : []
        );

        selectedExtendedKeyUsages.value = form.extensions.map((ext: any) =>
          ext.type === 'ExtendedKeyUsage' && ext.extendedKeyUsage?.usages ? ext.extendedKeyUsage.usages.map((u: any) => u.value) : []
        );

        selectedSubjectAltNameModes.value = form.extensions.map((ext: any) =>
          ext.type === 'SubjectAlternativeName' && ext.subjectAltName?.modes ? ext.subjectAltName.modes : []
        );
      }
    }
  } catch (error: any) {
    ElMessage.error('获取证书模板信息失败: ' + (error.message || '未知错误'));
    router.back();
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  loadBindableProfiles();
  const id = route.query.id;
  if (id) {
    isEdit.value = true;
    getProfileDetail(id as string);
  }
});
</script>

<template>
  <div class="profile-form-container">
    <el-card shadow="hover">
      <template #header>
        <div class="card-header">
          <el-button icon="Back" @click="goBack">返回</el-button>
          <span class="title">{{ isEdit ? '修改证书模板' : '新增证书模板' }}</span>
          <el-button type="primary" icon="Check" :loading="loading" @click="submitForm">保存</el-button>
        </div>
      </template>

      <el-form ref="profileFormRef" :model="form" :rules="profileRules" label-width="120px">
        <el-tabs v-model="activeTab" type="border-card">
          <!-- 基本信息 -->
          <el-tab-pane label="基本信息" name="basic">
            <div class="basic-info-section">
              <div class="section-title">
                <el-icon><Postcard /></el-icon>
                <span>识别信息</span>
              </div>
              <el-row :gutter="20">
                <el-col :span="24">
                  <el-form-item label="预设模板" v-if="!isEdit">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><Postcard /></el-icon>
                        <span>预设模板</span>
                      </div>
                    </template>
                    <el-select
                      v-model="selectedPreset"
                      placeholder="请选择预设模板或自定义"
                      style="width: 100%"
                      clearable
                      @change="handlePresetTemplateChange"
                    >
                      <el-option v-for="template in presetTemplates" :key="template.name" :label="template.name" :value="template.name">
                        <div style="display: flex; justify-content: space-between; align-items: center">
                          <span>{{ template.name }}</span>
                          <el-tag size="small" type="info">{{ template.certLevel }}</el-tag>
                        </div>
                      </el-option>
                    </el-select>
                  </el-form-item>
                </el-col>
              </el-row>
              <el-row :gutter="20">
                <el-col :span="12">
                  <el-form-item label="模板名称" prop="name">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><EditPen /></el-icon>
                        <span>模板名称</span>
                      </div>
                    </template>
                    <el-input v-model="form.name" placeholder="请输入模板名称" clearable />
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="证书级别" prop="certLevel">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><CollectionTag /></el-icon>
                        <span>证书级别</span>
                      </div>
                    </template>
                    <el-select
                      v-model="form.certLevel"
                      placeholder="请选择证书级别"
                      style="width: 100%"
                      :disabled="isEdit"
                      @change="handleCertLevelChange"
                    >
                      <el-option v-for="level in certLevelOptions" :key="level.value" :label="level.label" :value="level.value" />
                    </el-select>
                  </el-form-item>
                </el-col>
              </el-row>
              <el-form-item label="模板用途">
                <el-select v-model="templateConstraintKey" :disabled="!!fixedPurpose" style="width: 100%">
                  <el-option v-for="option in purposeOptions" :key="option.value" :label="option.label" :value="option.value" />
                </el-select>
              </el-form-item>
              <el-alert v-if="!isDualEntityTemplate" type="info" :closable="false" show-icon class="constraint-alert">
                <template #title>
                  当前按 {{ activeConstraint.label }} 模板约束校验，最大有效期为 {{ formatProfileValidity(form.validity) }}
                </template>
              </el-alert>
              <el-alert
                v-if="isDualEntityTemplate"
                type="success"
                :closable="false"
                show-icon
                class="constraint-alert"
                title="双终端实体模板仅用于绑定签名证书模板和加密证书模板，算法固定为 SM2。"
              />
              <el-row v-if="isDualEntityTemplate" :gutter="20">
                <el-col :span="12">
                  <el-form-item label="密钥算法">
                    <el-tag type="success" effect="plain">SM2P256V1</el-tag>
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="签名算法">
                    <el-tag type="success" effect="plain">SM3withSM2</el-tag>
                  </el-form-item>
                </el-col>
              </el-row>
              <el-row v-if="isDualEntityTemplate" :gutter="20">
                <el-col :span="12">
                  <el-form-item label="签名证书模板" required>
                    <el-select v-model="dualSignProfileId" filterable placeholder="请选择签名证书模板" style="width: 100%">
                      <el-option v-for="profile in dualSignProfileOptions" :key="profile.id" :label="profile.name" :value="profile.id" />
                    </el-select>
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="加密证书模板" required>
                    <el-select v-model="dualEncProfileId" filterable placeholder="请选择加密证书模板" style="width: 100%">
                      <el-option v-for="profile in dualEncProfileOptions" :key="profile.id" :label="profile.name" :value="profile.id" />
                    </el-select>
                  </el-form-item>
                </el-col>
              </el-row>
              <el-row>
                <el-col :span="24">
                  <el-form-item label="描述">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><EditPen /></el-icon>
                        <span>描述信息</span>
                      </div>
                    </template>
                    <el-input v-model="form.description" type="textarea" :rows="3" placeholder="请输入模板的详细用途描述..." />
                  </el-form-item>
                </el-col>
              </el-row>
            </div>

            <div v-if="!isDualEntityTemplate" class="basic-info-section">
              <div class="section-title">
                <el-icon><Key /></el-icon>
                <span>技术参数</span>
              </div>
              <el-row>
                <el-col :span="24">
                  <el-form-item label="密钥算法">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><Key /></el-icon>
                        <span>密钥算法</span>
                      </div>
                    </template>
                    <div class="algo-selection-wrapper">
                      <el-checkbox-group v-model="form.keyAlgorithms" class="custom-checkbox-group">
                        <el-checkbox-button v-for="algo in keyAlgorithmOptions" :key="algo.value" :value="algo.value">
                          {{ algo.label }}
                        </el-checkbox-button>
                      </el-checkbox-group>
                    </div>
                  </el-form-item>
                </el-col>
              </el-row>
              <el-row>
                <el-col :span="24">
                  <el-form-item label="密钥对生成">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><Key /></el-icon>
                        <span>密钥对生成</span>
                      </div>
                    </template>
                    <el-radio-group v-model="keypairGenerationLocation" class="keypair-generation-group">
                      <el-radio-button v-for="item in availableKeypairGenerationOptions" :key="item.value" :value="item.value">
                        {{ item.label }}
                      </el-radio-button>
                    </el-radio-group>
                    <div class="form-tip">
                      {{ currentKeypairGenerationDescription }}
                    </div>
                  </el-form-item>
                </el-col>
              </el-row>
              <el-row>
                <el-col :span="24">
                  <el-form-item label="签名算法">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><Key /></el-icon>
                        <span>签名算法</span>
                      </div>
                    </template>
                    <div class="algo-selection-wrapper">
                      <el-checkbox-group v-model="form.signatureAlgorithms" class="custom-checkbox-group">
                        <el-checkbox-button v-for="algo in signatureAlgorithmOptions" :key="algo.value" :value="algo.value">
                          {{ algo.label }}
                        </el-checkbox-button>
                      </el-checkbox-group>
                    </div>
                  </el-form-item>
                </el-col>
              </el-row>
              <el-row :gutter="20">
                <el-col :span="12">
                  <el-form-item label="最大有效期" prop="validity">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><Timer /></el-icon>
                        <span>最大有效期</span>
                      </div>
                    </template>
                    <div class="validity-input-group">
                      <el-input-number
                        :model-value="validityValue"
                        @update:model-value="updateValidity"
                        :min="1"
                        :max="MAX_PROFILE_VALIDITY"
                        :precision="0"
                        controls-position="right"
                        class="validity-num"
                      />
                      <el-select v-model="validityUnit" class="validity-unit">
                        <el-option v-for="unit in profileValidityUnits" :key="unit.value" :label="unit.label" :value="unit.value" />
                      </el-select>
                    </div>
                    <div class="form-tip">限制后续签发证书的有效期；实际到期时间仍受签发 CA 和证书链限制，已签发证书不受影响。</div>
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="生效时间">
                    <template #label>
                      <div class="custom-form-label">
                        <el-icon><Calendar /></el-icon>
                        <span>生效时间</span>
                      </div>
                    </template>
                    <el-select v-model="form.notBeforeTime" placeholder="请选择生效时间" style="width: 100%">
                      <el-option label="当前时间" value="current" />
                      <el-option label="指定时间" value="custom" />
                    </el-select>
                  </el-form-item>
                </el-col>
              </el-row>
            </div>
          </el-tab-pane>

          <!-- 主题信息 -->
          <el-tab-pane v-if="!isDualEntityTemplate" label="主题信息" name="subject">
            <div class="subject-container">
              <el-form-item v-if="fixedSubjectDn" label="固定主题（DER 顺序）">
                <el-input :model-value="fixedSubjectDn" readonly />
              </el-form-item>
              <div class="subject-header">
                <span>{{ windowsSubjectOrder ? '主题字段列表（Windows 显示顺序）' : '主题字段列表（RDNs）' }}</span>
                <el-button type="primary" size="small" icon="Plus" @click="addRdn">添加字段</el-button>
              </div>

              <div v-if="subjectRows.length > 0" class="rdn-list">
                <div v-for="({ rdn, index }, rowIndex) in subjectRows" :key="index" class="rdn-item">
                  <el-card shadow="hover">
                    <template #header>
                      <div class="rdn-header">
                        <span class="rdn-title">{{ getRdnTypeDisplay(rdn).label }}</span>
                        <div class="rdn-actions">
                          <template v-if="!isGenericSubCaTemplate">
                            <el-button type="primary" size="small" icon="Top" @click="moveSubjectField(index, -1)" :disabled="rowIndex === 0"
                              >上移</el-button
                            >
                            <el-button
                              type="primary"
                              size="small"
                              icon="Bottom"
                              @click="moveSubjectField(index, 1)"
                              :disabled="rowIndex === subjectRows.length - 1"
                              >下移</el-button
                            >
                          </template>
                          <el-button type="danger" size="small" icon="Delete" @click="removeRdn(index)">删除</el-button>
                        </div>
                      </div>
                    </template>

                    <el-row :gutter="20">
                      <el-col :span="24">
                        <el-form-item label="字段类型" :prop="`subjectItems.${index}.type`">
                          <el-select
                            v-model="rdn.type"
                            @change="selectSubjectType(index, $event)"
                            placeholder="请选择字段类型"
                            style="width: 100%"
                            filterable
                          >
                            <el-option
                              v-for="option in subjectOptions"
                              :key="option.value"
                              :label="formatSubjectTypeLabel(option)"
                              :value="option.value"
                            >
                              {{ formatSubjectTypeLabel(option) }}
                              <el-tag v-if="option.recommended" size="small" effect="plain">推荐</el-tag>
                            </el-option>
                          </el-select>
                        </el-form-item>
                      </el-col>
                    </el-row>

                    <el-row :gutter="20">
                      <el-col :span="8">
                        <el-form-item label="最小出现次数">
                          <el-input-number v-model="rdn.minOccurs" :min="0" :max="10" controls-position="right" style="width: 100%" />
                          <div class="field-tip">0表示可选，默认为1</div>
                        </el-form-item>
                      </el-col>
                      <el-col :span="8">
                        <el-form-item label="最大出现次数">
                          <el-input-number v-model="rdn.maxOccurs" :min="1" :max="10" controls-position="right" style="width: 100%" />
                          <div class="field-tip">默认为1</div>
                        </el-form-item>
                      </el-col>
                      <el-col :span="8">
                        <el-form-item label="正则表达式">
                          <el-select v-model="rdn.regex" placeholder="请选择格式限制" style="width: 100%" clearable>
                            <el-option v-for="regex in regexOptions" :key="regex.value" :label="regex.label" :value="regex.value" />
                          </el-select>
                          <div class="field-tip">验证值格式</div>
                        </el-form-item>
                      </el-col>
                    </el-row>
                  </el-card>
                </div>
              </div>

              <el-empty v-else description="暂无主题字段，请点击上方按钮添加" />

              <!-- 常用OID快捷添加 -->
              <div class="quick-add-section">
                <div class="quick-add-title">主体字段快捷添加</div>
                <el-space wrap>
                  <el-tag
                    v-for="common in subjectOptions"
                    :key="common.value"
                    type="info"
                    effect="plain"
                    style="cursor: pointer"
                    @click="addCommonRdn(common)"
                  >
                    {{ common.value === common.oid ? formatSubjectTypeLabel(common) : common.label }}
                    <span v-if="common.recommended"> · 推荐</span>
                  </el-tag>
                </el-space>
              </div>

              <!-- 主题到备用名称映射 -->
              <div class="mapping-section">
                <div class="section-title">
                  <span>主题到备用名称映射</span>
                  <el-button type="primary" size="small" icon="Plus" @click="addSubjectToSubjectAltName">添加映射</el-button>
                </div>
                <div v-if="form.subjectToSubjectAltNames && form.subjectToSubjectAltNames.length > 0" class="mapping-list">
                  <div v-for="(mapping, index) in form.subjectToSubjectAltNames" :key="index" class="mapping-item">
                    <el-card shadow="hover">
                      <el-row :gutter="20" align="middle">
                        <el-col :span="10">
                          <el-form-item label="源字段" label-width="60px">
                            <el-select v-model="mapping.source" placeholder="请选择源字段" style="width: 100%">
                              <el-option
                                v-for="oid in commonOIDs"
                                :key="oid.value"
                                :label="`${oid.label} (${oid.oid})`"
                                :value="{ oid: oid.oid, description: oid.value }"
                              />
                            </el-select>
                          </el-form-item>
                        </el-col>
                        <el-col :span="10">
                          <el-form-item label="目标类型" label-width="80px">
                            <el-select v-model="mapping.target" placeholder="请选择目标类型" style="width: 100%">
                              <el-option label="DNS 名称" value="DNSName" />
                              <el-option label="IP地址" value="IPAddress" />
                              <el-option label="电子邮件地址" value="rfc822Name" />
                              <el-option label="URI" value="URI" />
                              <el-option label="目录名称" value="DirectoryName" />
                            </el-select>
                          </el-form-item>
                        </el-col>
                        <el-col :span="4">
                          <el-button type="danger" size="small" icon="Delete" @click="removeSubjectToSubjectAltName(index)">删除</el-button>
                        </el-col>
                      </el-row>
                    </el-card>
                  </div>
                </div>
                <el-empty v-else description="暂无映射，请点击上方按钮添加" />
              </div>
            </div>
          </el-tab-pane>

          <!-- 扩展信息 -->
          <el-tab-pane v-if="!isDualEntityTemplate" label="扩展信息" name="extensions">
            <div class="extensions-container">
              <div v-if="form.extensions && form.extensions.length > 0">
                <div v-for="(ext, index) in form.extensions" :key="ext.rowKey" class="extension-item">
                  <el-card shadow="hover">
                    <template #header>
                      <div class="extension-header">
                        <span>{{ ext.type === 'Custom' && ext.fixedName ? ext.fixedName : getExtensionLabel(ext.type) }}</span>
                        <el-space wrap>
                          <el-button type="primary" size="small" icon="Top" :disabled="index === 0" @click="moveExtension(index, -1)">上移</el-button>
                          <el-button
                            type="primary"
                            size="small"
                            icon="Bottom"
                            :disabled="index === form.extensions.length - 1"
                            @click="moveExtension(index, 1)"
                          >
                            下移
                          </el-button>
                          <el-button type="danger" size="small" icon="Delete" @click="removeExtension(index)">删除</el-button>
                        </el-space>
                      </div>
                    </template>
                    <el-form-item label="扩展类型">
                      <el-select v-model="ext.type" placeholder="请选择扩展类型" style="width: 100%" @change="handleExtensionTypeChange(index)">
                        <el-option
                          v-for="item in extensionTypes"
                          :key="item.value"
                          :label="item.label"
                          :value="item.value"
                          :disabled="
                            (item.value === 'NameConstraints' && !canEditPathLength) ||
                            (item.value !== 'Custom' && form.extensions.some((other: any, i: number) => i !== index && other.type === item.value))
                          "
                        />
                      </el-select>
                    </el-form-item>
                    <template v-if="ext.type === 'Custom'">
                      <el-form-item label="扩展名称">
                        <el-input v-model="ext.fixedName" aria-label="扩展名称" maxlength="100" />
                      </el-form-item>
                      <el-form-item label="扩展 OID">
                        <el-input v-model="ext.fixedOid" aria-label="扩展 OID" maxlength="128" placeholder="输入组织分配的私有企业 OID" />
                      </el-form-item>
                      <el-form-item label="值类型">
                        <el-select v-model="ext.fixedType" aria-label="值类型" placeholder="请选择">
                          <el-option v-for="item in fixedExtensionTypes" :key="item.value" :label="item.label" :value="item.value" />
                        </el-select>
                      </el-form-item>
                      <el-form-item label="模板固定值">
                        <el-input
                          v-model="ext.fixedValue"
                          aria-label="模板固定值"
                          :placeholder="fixedExtensionTypes.find((item) => item.value === ext.fixedType)?.placeholder"
                          maxlength="1368"
                        />
                      </el-form-item>
                    </template>
                    <el-form-item v-else label="是否必须">
                      <el-switch v-model="ext.required" />
                    </el-form-item>
                    <el-form-item label="是否关键">
                      <el-switch v-model="ext.critical" :disabled="ext.type === 'NameConstraints' && !ext.original" />
                      <div v-if="ext.type === 'Custom' && ext.critical" class="text-sm text-gray-500">无法处理此扩展的证书验证端会拒绝证书。</div>
                    </el-form-item>

                    <el-form-item v-if="canEditPathLength && ext.type === 'BasicConstraints'" label="路径长度">
                      <el-input v-model.trim="ext.basicConstraintsPathLength" inputmode="numeric" aria-label="路径长度" clearable />
                      <div class="text-sm text-gray-500">留空表示不设置路径长度限制。填 0 表示下方不能有中间 CA。</div>
                    </el-form-item>

                    <el-form-item v-if="requestTypes.includes(ext.type)" label="请求方式">
                      <el-select v-model="ext.inRequest" aria-label="请求方式" placeholder="沿用原模板默认设置">
                        <el-option label="禁止" value="forbidden" />
                        <el-option label="可选" value="optional" />
                        <el-option label="必选" value="required" />
                      </el-select>
                      <div class="text-sm text-gray-500">控制签发申请是否可提交此扩展。强制包含的用途仍由模板决定。</div>
                    </el-form-item>
                    <ExtensionSettings v-if="settingsTypes.includes(ext.type)" v-model="ext.settings" :type="ext.type" />
                    <!-- 密钥用法专门配置 -->
                    <template v-if="ext.type === 'KeyUsage'">
                      <el-divider content-position="left" style="margin: 15px 0">密钥用法配置</el-divider>
                      <div class="keyusages-checkbox-list">
                        <div class="keyusage-grid">
                          <div v-for="opt in ext.keyUsageOptions || keyUsageOptions" :key="opt.value" class="keyusage-checkbox-item">
                            <el-row :gutter="8" align="middle">
                              <el-col :span="16">
                                <el-checkbox
                                  :model-value="selectedKeyUsages[index]?.includes(opt.value)"
                                  @change="
                                    (checked: boolean) => {
                                      const newValues = [...(selectedKeyUsages[index] || [])];
                                      if (checked) {
                                        newValues.push(opt.value);
                                      } else {
                                        const idx = newValues.indexOf(opt.value);
                                        if (idx > -1) newValues.splice(idx, 1);
                                      }
                                      handleKeyUsageGroupChange(index, newValues);
                                    }
                                  "
                                >
                                  {{ opt.label }}
                                </el-checkbox>
                                <el-tag v-if="activeConstraint.keyUsages.includes(opt.value)" size="small" effect="plain">推荐</el-tag>
                              </el-col>
                              <el-col :span="8">
                                <el-checkbox
                                  :model-value="isKeyUsageRequired(index, opt.value)"
                                  :disabled="!selectedKeyUsages[index]?.includes(opt.value)"
                                  @change="handleKeyUsageRequiredChange(index, opt.value, Boolean($event))"
                                  size="small"
                                >
                                  强制包含
                                </el-checkbox>
                              </el-col>
                            </el-row>
                          </div>
                        </div>
                      </div>
                    </template>

                    <!-- 增强密钥用法专门配置 -->
                    <template v-if="ext.type === 'ExtendedKeyUsage'">
                      <el-divider content-position="left" style="margin: 15px 0">增强密钥用法配置</el-divider>
                      <div class="keyusages-checkbox-list">
                        <div class="keyusage-grid">
                          <div v-for="opt in ext.extendedKeyUsageOptions || extendedKeyUsageOptions" :key="opt.value" class="keyusage-checkbox-item">
                            <el-row :gutter="8" align="middle">
                              <el-col :span="16">
                                <el-checkbox
                                  :model-value="selectedExtendedKeyUsages[index]?.includes(opt.value)"
                                  @change="
                                    (checked: boolean) => {
                                      const newValues = [...(selectedExtendedKeyUsages[index] || [])];
                                      if (checked) {
                                        newValues.push(opt.value);
                                      } else {
                                        const idx = newValues.indexOf(opt.value);
                                        if (idx > -1) newValues.splice(idx, 1);
                                      }
                                      handleExtendedKeyUsageGroupChange(index, newValues);
                                    }
                                  "
                                >
                                  {{ opt.label }}
                                </el-checkbox>
                                <el-tag v-if="activeConstraint.extendedKeyUsages.includes(opt.value)" size="small" effect="plain">推荐</el-tag>
                              </el-col>
                              <el-col :span="8">
                                <el-checkbox
                                  :model-value="isExtendedKeyUsageRequired(index, opt.value)"
                                  :disabled="!selectedExtendedKeyUsages[index]?.includes(opt.value)"
                                  @change="handleExtendedKeyUsageRequiredChange(index, opt.value, Boolean($event))"
                                  size="small"
                                >
                                  强制包含
                                </el-checkbox>
                              </el-col>
                            </el-row>
                          </div>
                        </div>
                      </div>
                    </template>

                    <template v-if="ext.type === 'CertificatePolicies' && ext.certificatePolicies">
                      <el-divider content-position="left">证书策略</el-divider>
                      <p v-if="isRootCaTemplate" class="text-sm text-gray-500">自签根证书的 CPS URI 以生成根证书时填写的地址为准。</p>
                      <div v-for="(policy, i) in ext.certificatePolicies.certificatePolicyInformations" :key="i">
                        <el-form-item label="策略 OID">
                          <el-input v-model.trim="policy.policyIdentifier" aria-label="策略 OID" placeholder="填写策略 OID">
                            <template #append>
                              <el-button @click="ext.certificatePolicies.certificatePolicyInformations.splice(i, 1)">删除策略</el-button>
                            </template>
                          </el-input>
                        </el-form-item>
                        <template v-for="item in qualifierLabels" :key="item.type">
                          <el-form-item v-for="n in Math.max(1, qualifiers(policy, item.type).length)" :key="n" :label="item.label">
                            <el-input
                              :model-value="qualifiers(policy, item.type)[n - 1]?.value || ''"
                              :aria-label="item.label"
                              placeholder="选填，清空后移除此限定符"
                              clearable
                              @update:model-value="updateQualifier(policy, item.type, n - 1, $event)"
                            />
                          </el-form-item>
                        </template>
                      </div>
                      <el-button
                        link
                        type="primary"
                        icon="Plus"
                        @click="ext.certificatePolicies.certificatePolicyInformations.push({ policyIdentifier: '' })"
                        >添加策略</el-button
                      >
                    </template>

                    <!-- 主体备用名称专门配置 -->
                    <template v-if="ext.type === 'SubjectAlternativeName'">
                      <el-divider content-position="left" style="margin: 15px 0">主体备用名称配置</el-divider>
                      <p v-if="loadedProfile?.conf.dualCert?.pairName === 'tls-server-dual'" class="text-sm text-gray-500">
                        SM2 TLS 服务器双证书签发仅支持 DNS 名称和 IP 地址。
                      </p>
                      <div class="keyusages-checkbox-list">
                        <el-checkbox-group
                          v-model="selectedSubjectAltNameModes[index]"
                          @change="handleSubjectAltNameModeGroupChange(index, $event.map(String))"
                        >
                          <div class="keyusage-grid">
                            <div
                              v-for="opt in subjectAltNameModeOptionsForExtension(ext.original?.subjectAltName?.modes)"
                              :key="opt.value"
                              class="keyusage-checkbox-item"
                            >
                              <el-checkbox :value="opt.value">{{ opt.label }}</el-checkbox>
                              <el-tag v-if="activeConstraint.subjectAltNameModes.includes(opt.value)" size="small" effect="plain">推荐</el-tag>
                            </div>
                          </div>
                        </el-checkbox-group>
                      </div>
                    </template>
                  </el-card>
                </div>
              </div>
              <el-empty v-else description="无扩展信息" />
              <el-button type="primary" icon="Plus" @click="addExtension" style="margin-top: 10px">添加扩展</el-button>
            </div>
          </el-tab-pane>

          <el-tab-pane v-if="!isDualEntityTemplate" label="约束视图" name="constraints">
            <div class="constraints-container">
              <el-descriptions :column="2" border>
                <el-descriptions-item label="约束类型">{{ activeConstraint.label }}</el-descriptions-item>
                <el-descriptions-item label="最大有效期">{{ formatProfileValidity(form.validity) }}</el-descriptions-item>
                <el-descriptions-item label="密钥对生成">
                  {{ keypairGenerationLocation === 'KMC' ? 'KMC 产生密钥对' : '客户端产生密钥对' }}
                </el-descriptions-item>
                <el-descriptions-item label="有效期配置">{{ form.validity }}</el-descriptions-item>
              </el-descriptions>

              <div class="constraint-block">
                <div class="constraint-title">推荐的主题字段</div>
                <el-space wrap>
                  <el-tag
                    v-for="item in recommendedSubjectOptions"
                    :key="item.value"
                    :type="activeConstraint.requiredSubjectFields.includes(item.value) ? 'danger' : 'info'"
                    effect="plain"
                  >
                    {{ item.label }}
                  </el-tag>
                </el-space>
              </div>

              <div class="constraint-block">
                <div class="constraint-title">推荐的 KU</div>
                <el-space wrap>
                  <el-tag
                    v-for="item in recommendedKeyUsageOptions"
                    :key="item.value"
                    :type="activeConstraint.requiredKeyUsages.includes(item.value) ? 'danger' : 'info'"
                    effect="plain"
                  >
                    {{ item.label }}
                  </el-tag>
                </el-space>
              </div>

              <div class="constraint-block">
                <div class="constraint-title">推荐的 EKU</div>
                <el-space v-if="recommendedExtendedKeyUsageOptions.length" wrap>
                  <el-tag
                    v-for="item in recommendedExtendedKeyUsageOptions"
                    :key="item.value"
                    :type="activeConstraint.requiredExtendedKeyUsages.includes(item.value) ? 'danger' : 'info'"
                    effect="plain"
                  >
                    {{ item.label }}
                  </el-tag>
                </el-space>
                <el-text v-else type="info">当前模板不建议配置 EKU</el-text>
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane name="preview">
            <template #label>
              <span>
                预览与校验
                <el-badge v-if="templateErrorCount + templateWarningCount > 0" :value="templateErrorCount + templateWarningCount" class="tab-badge" />
              </span>
            </template>
            <div class="preview-container">
              <el-alert
                v-if="templateErrorCount === 0 && templateWarningCount === 0"
                title="模板校验通过"
                type="success"
                :closable="false"
                show-icon
              />
              <div v-else class="issue-list">
                <div v-for="(issue, index) in templateIssues" :key="index" class="issue-item" @click="locateIssue(issue)">
                  <el-tag :type="issue.level === 'error' ? 'danger' : 'warning'" size="small">
                    {{ issue.level === 'error' ? '错误' : '提示' }}
                  </el-tag>
                  <span>{{ issue.message }}</span>
                </div>
              </div>
              <el-input :model-value="previewJson" type="textarea" :rows="24" readonly class="preview-json" />
            </div>
          </el-tab-pane>
        </el-tabs>
      </el-form>
    </el-card>
  </div>
</template>

<style scoped lang="scss">
.profile-form-container {
  padding: 20px;

  .card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;

    .title {
      font-size: 20px;
      font-weight: 600;
      color: var(--el-text-color-primary);
      position: relative;
      padding-left: 12px;

      &::before {
        content: '';
        position: absolute;
        left: 0;
        top: 50%;
        transform: translateY(-50%);
        width: 4px;
        height: 18px;
        background: linear-gradient(to bottom, var(--el-color-primary), var(--el-color-primary-light-3));
        border-radius: 2px;
      }
    }
  }

  /* 基本信息优化样式 */
  .basic-info-section {
    padding: 24px;
    margin-bottom: 24px;
    background: var(--el-fill-color-blank);
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 12px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.03);
    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);

    &:hover {
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.06);
      border-color: var(--el-color-primary-light-8);
      transform: translateY(-2px);
    }

    .section-title {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 20px;
      padding-bottom: 12px;
      border-bottom: 1px dashed var(--el-border-color-lighter);

      .el-icon {
        font-size: 20px;
        color: var(--el-color-primary);
      }

      span {
        font-size: 16px;
        font-weight: 600;
        color: var(--el-text-color-primary);
      }
    }

    .custom-form-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--el-text-color-regular);

      .el-icon {
        font-size: 14px;
        color: var(--el-color-primary-light-3);
      }
    }

    .algo-selection-wrapper {
      .custom-checkbox-group {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;

        :deep(.el-checkbox-button__inner) {
          border: 1px solid var(--el-border-color);
          border-radius: 6px !important;
          box-shadow: none !important;
          transition: all 0.2s;
          padding: 8px 20px;
          min-width: 120px;
          text-align: center;
        }

        :deep(.el-checkbox-button.is-checked .el-checkbox-button__inner) {
          background-color: var(--el-color-primary-light-9);
          color: var(--el-color-primary);
          border-color: var(--el-color-primary);
          font-weight: 600;
        }
      }
    }

    .validity-input-group {
      display: flex;
      align-items: center;
      width: 100%;
      border: 1px solid var(--el-border-color);
      border-radius: var(--el-border-radius-base);
      overflow: hidden;
      transition: border-color 0.2s;

      &:focus-within {
        border-color: var(--el-color-primary);
      }

      .validity-num {
        flex: 1;
        :deep(.el-input__wrapper) {
          box-shadow: none !important;
          background: transparent;
        }
      }

      .validity-unit {
        width: 80px;
        :deep(.el-input__wrapper) {
          box-shadow: none !important;
          background: var(--el-fill-color-light);
          border-radius: 0;
          border-left: 1px solid var(--el-border-color);
        }
      }
    }

    .field-tip {
      font-size: 12px;
      color: #909399;
      margin-top: 4px;
      line-height: 1.4;
    }

    .keypair-generation-group {
      margin-right: 12px;
    }

    .form-tip {
      display: inline-flex;
      align-items: center;
      min-height: 32px;
      color: #909399;
      font-size: 12px;
      line-height: 1.4;
    }
  }
}

.extensions-container {
  padding: 10px;

  .extension-item {
    margin-bottom: 15px;

    &:last-child {
      margin-bottom: 0;
    }

    .extension-header {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: space-between;
      align-items: center;
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    .keyusages-checkbox-list {
      padding: 5px 0;

      .keyusage-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
        gap: 8px;

        .keyusage-checkbox-item {
          min-width: 0;
          padding: 6px 10px;
          margin: 0;
          background-color: #f5f7fa;
          border-radius: 4px;
          transition: all 0.3s;

          :deep(.el-checkbox) {
            max-width: 100%;
            height: auto;
            min-height: 32px;
            margin-right: 6px;
            white-space: normal;
            overflow-wrap: anywhere;
          }

          &:hover {
            background-color: #ecf5ff;
          }
        }
      }
    }
  }
}

.subject-container {
  padding: 10px;

  .subject-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 15px;
    padding-bottom: 10px;
    border-bottom: 1px solid #ebeef5;
    font-size: 16px;
    font-weight: 600;
  }

  .rdn-list {
    margin-bottom: 20px;

    .rdn-item {
      margin-bottom: 15px;

      &:last-child {
        margin-bottom: 0;
      }

      .rdn-header {
        display: flex;
        justify-content: space-between;
        align-items: center;

        .rdn-title {
          font-weight: 600;
          color: #303133;
        }

        .rdn-actions {
          display: flex;
          gap: 5px;
        }
      }

      .field-tip {
        font-size: 12px;
        color: #909399;
        margin-top: 5px;
      }
    }
  }

  .quick-add-section {
    margin-top: 20px;
    padding: 15px;
    background-color: #f5f7fa;
    border-radius: 4px;

    .quick-add-title {
      font-size: 14px;
      font-weight: 600;
      color: #606266;
      margin-bottom: 10px;
    }
  }

  .mapping-section {
    margin-top: 20px;

    .section-title {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 16px;
      font-weight: 600;
      color: #303133;
      padding-bottom: 10px;
      border-bottom: 1px solid #ebeef5;
    }

    .mapping-list {
      margin-top: 15px;

      .mapping-item {
        margin-bottom: 10px;

        &:last-child {
          margin-bottom: 0;
        }
      }
    }
  }
}
</style>
