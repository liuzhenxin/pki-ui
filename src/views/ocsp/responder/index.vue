<template>
  <div class="app-container ocsp-page">
    <ResponderDetail v-if="selectedId" :id="selectedId" :revision="detailRevision" @back="closeDetail" @edit="openEdit" @certificate="openCert" />
    <template v-else>
      <OcspPageHeader title="响应者管理" description="准备签名证书后，在「按 CA 配置」中关联响应者并启用。">
        <el-button v-hasPermi="['ocsp:responder:save']" type="primary" icon="Plus" @click="openEdit()">新建响应者</el-button>
      </OcspPageHeader>
      <el-card shadow="never" class="mb16">
        <el-form :inline="true" :model="query">
          <el-form-item label="名称">
            <el-input v-model="query.name" clearable placeholder="响应者名称" @keyup.enter="handleQuery" />
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="query.status" clearable placeholder="全部" style="width: 140px">
              <el-option label="待导入证书" value="PENDING" />
              <el-option label="已启用" value="ACTIVE" />
              <el-option label="已停用" value="INACTIVE" />
              <el-option label="待关联 CA" value="UNBOUND" />
              <el-option label="待服务 CA 启用" value="STAGED" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" icon="Search" @click="handleQuery">搜索</el-button>
            <el-button icon="Refresh" @click="resetQuery">重置</el-button>
          </el-form-item>
        </el-form>
      </el-card>

      <el-card shadow="never">
        <el-alert v-if="materialsError" title="签名材料读取失败，列表仅显示已创建的响应者。" type="warning" :closable="false"
          ><el-button link @click="refreshList">重试</el-button></el-alert
        >
        <el-alert v-if="loadError && rows.length" type="warning" :closable="false" title="响应者读取失败，当前仅显示签名材料。"
          ><el-button link @click="getList">重试</el-button></el-alert
        >
        <el-table v-loading="loading || materialsLoading" :data="rows" border>
          <template #empty>
            <OcspEmptyState
              v-if="!loading"
              :error="loadError"
              :title="loadError ? '响应者读取失败' : '暂无响应者'"
              :description="loadError ? '请重试，或检查当前账号的访问权限。' : '可调整筛选条件，或创建用于签名响应的响应者。'"
              ><el-button @click="loadError ? getList() : resetQuery()">{{ loadError ? '重新加载' : '重置筛选' }}</el-button></OcspEmptyState
            >
          </template>
          <el-table-column label="响应者" min-width="190">
            <template #default="{ row }">
              <strong v-if="row.material">{{ row.name }}</strong>
              <el-button v-else link type="primary" @click="openDetail(row)">{{ row.name }}</el-button>
              <div v-if="row.id"><OcspCopy label="响应者 ID" :value="row.id" /></div>
              <div v-else class="secondary">{{ row.subject || '软件签名材料' }}</div>
            </template>
          </el-table-column>
          <el-table-column label="关联 CA" min-width="180">
            <template #default="{ row }">
              <div v-if="row.caId">{{ caNames[row.caId] }}</div>
              <OcspCopy v-if="row.caId" label="CA ID" :value="row.caId" />
              <span v-else class="secondary">未关联</span>
            </template>
          </el-table-column>
          <el-table-column label="签名类型" min-width="130"
            ><template #default="{ row }">{{ signerTypeLabel(row.signerType) }}</template></el-table-column
          >
          <el-table-column label="状态" width="145" align="center">
            <template #default="{ row }">
              <el-tag :type="row.status === 'ACTIVE' ? 'success' : row.status === 'PENDING' ? 'warning' : 'info'" size="small">{{
                responderStatusLabel(row.status)
              }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="签名证书到期日 (UTC)" min-width="170">
            <template #default="{ row }">
              <span v-if="row.material" class="secondary">{{ row.status === 'PENDING' ? '待签发' : '已导入' }}</span>
              <template v-else
                >{{ row.expiry.date }}
                <div v-if="row.expiry.label">
                  <el-tag size="small" :type="row.expiry.type">{{ row.expiry.label }}</el-tag>
                </div>
              </template>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="164" fixed="right">
            <template #default="{ row }">
              <el-button
                v-if="row.status === 'PENDING'"
                v-hasPermi="['ocsp:responder:save']"
                link
                type="primary"
                @click="openSigningMaterial(row.name)"
                >继续导入</el-button
              >
              <el-button
                v-if="row.status === 'UNBOUND' && findEntry('按 CA 配置')"
                v-hasPermi="['ocsp:source:save']"
                link
                type="primary"
                @click="associate(row)"
                >关联 CA</el-button
              >
              <template v-if="!row.material">
                <el-button link type="primary" @click="openDetail(row)">详情</el-button>
                <el-button v-if="row.status !== 'STAGED'" v-hasPermi="['ocsp:responder:save']" link type="primary" @click="openEdit(row)">
                  编辑
                </el-button>
                <el-button
                  v-if="row.status === 'ACTIVE' || row.status === 'INACTIVE'"
                  v-hasPermi="['ocsp:responder:status']"
                  link
                  type="warning"
                  @click="toggleStatus(row)"
                >
                  {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
                </el-button>
              </template>
            </template>
          </el-table-column>
        </el-table>
        <pagination v-show="total > 0" v-model:page="query.pageNum" v-model:limit="query.pageSize" :total="total" @pagination="getList" />
      </el-card>
    </template>

    <el-drawer v-model="materialVisible" title="继续导入签名证书" size="min(680px, 100vw)" @closed="refreshList">
      <el-form v-if="materialVisible" label-width="130px" @submit.prevent>
        <el-form-item label="材料名称" required>
          <el-input v-model="materialName" maxlength="100" :readonly="materialNameLocked" />
        </el-form-item>
        <ResponderCsrPanel
          :name="materialName"
          signer-type="SOFTWARE"
          signer-cert=""
          signer-conf=""
          cert-source="CSR"
          unassigned-only
          @imported="materialVisible = false"
        />
      </el-form>
      <template #footer>
        <el-button @click="materialVisible = false">关闭</el-button>
      </template>
    </el-drawer>

    <el-drawer destroy-on-close v-model="editVisible" :title="form.id ? '编辑响应者' : '新建响应者'" size="min(680px, 100vw)" @closed="refreshList">
      <el-radio-group v-if="!form.id" class="mb16 creation-mode" v-model="creationMode" aria-label="创建方式" @change="chooseMode">
        <el-radio-button value="CSR">生成 CSR 申请证书</el-radio-button>
        <el-radio-button value="PEM">已有软件签名证书</el-radio-button>
        <el-radio-button value="HSM">硬件密码设备 HSM</el-radio-button>
      </el-radio-group>
      <el-alert
        v-if="!form.id"
        class="mb16"
        type="info"
        :closable="false"
        :title="creationMode === 'CSR' ? '下载 CSR 交给 CA 签发，可关闭窗口，稍后从列表继续导入证书。' : '保存后，在「按 CA 配置」中关联此响应者。'"
      />
      <el-form ref="formRef" :model="form" :rules="rules" label-width="140px">
        <el-form-item label="名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item v-if="form.id" label="签名者类型" prop="signerType">
          <el-segmented v-model="form.signerType" :options="['SOFTWARE', 'HSM']" />
        </el-form-item>
        <template v-if="form.id || creationMode !== 'CSR'">
          <el-form-item label="响应有效期(秒)" prop="responseValidity">
            <el-input-number v-model="form.responseValidity" :min="60" :step="60" controls-position="right" class="w-full" />
          </el-form-item>
          <el-form-item label="响应选项">
            <el-checkbox v-model="form.includeCerts">包含证书链</el-checkbox>
            <el-checkbox v-model="form.nonceEnabled">启用 Nonce</el-checkbox>
          </el-form-item>
          <el-collapse>
            <el-collapse-item title="高级协议扩展（默认关闭）" name="protocol">
              <el-form-item label="Archive Cutoff"><el-switch v-model="form.protocolExtensionPolicy!.archiveCutoffEnabled" /></el-form-item>
              <el-form-item v-if="form.protocolExtensionPolicy?.archiveCutoffEnabled" label="Cutoff 值"
                ><el-input v-model="form.protocolExtensionPolicy!.archiveCutoff" placeholder="UTC/GeneralizedTime 风格值"
              /></el-form-item>
              <el-form-item label="CRL 引用"><el-switch v-model="form.protocolExtensionPolicy!.crlReferenceEnabled" /></el-form-item>
              <el-form-item v-if="form.protocolExtensionPolicy?.crlReferenceEnabled" label="CRL URL"
                ><el-input v-model="form.protocolExtensionPolicy!.crlUrl" placeholder="不得包含账号、口令或 token"
              /></el-form-item>
              <el-form-item v-if="form.protocolExtensionPolicy?.crlReferenceEnabled" label="CRL Number"
                ><el-input v-model="form.protocolExtensionPolicy!.crlNumber"
              /></el-form-item>
              <el-form-item label="签名算法协商"><el-switch v-model="form.protocolExtensionPolicy!.preferredSignatureEnabled" /></el-form-item>
            </el-collapse-item>
          </el-collapse>
          <el-form-item label="签名配置" prop="signerConf">
            <el-input
              v-model="form.signerConf"
              type="textarea"
              :rows="5"
              placeholder='{"keyAlias":"ocsp-responder-key","algorithm":"SM3withSM2","keyStoreRef":"ocsp-db"}'
            />
          </el-form-item>
        </template>
        <ResponderCsrPanel
          v-if="editVisible"
          :key="creationMode"
          :unassigned-only="!form.id && creationMode === 'CSR'"
          :name="form.name"
          :creating="!form.id"
          :signer-type="form.signerType"
          v-model:signer-cert="form.signerCert"
          v-model:signer-conf="form.signerConf"
          v-model:cert-source="certSource"
          @imported="handleCertificateImported"
        />
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">关闭</el-button>
        <el-button v-if="form.id || creationMode !== 'CSR'" type="primary" :loading="saving" @click="submit">保存</el-button>
      </template>
    </el-drawer>

    <el-drawer v-model="certVisible" title="响应者证书" size="min(720px, 100vw)">
      <X509Cert v-if="certVisible && certPem" :certPem="certPem" />
    </el-drawer>
  </div>
</template>

<script setup name="OcspResponder" lang="ts">
import OcspPageHeader from '@/views/ocsp/components/OcspPageHeader.vue';
import OcspEmptyState from '@/views/ocsp/components/OcspEmptyState.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { FormInstance, FormRules } from 'element-plus';
import { ElMessage, ElMessageBox } from 'element-plus';
import X509Cert from '@/components/X509Cert/index.vue';
import ResponderDetail from '@/views/ocsp/components/ResponderDetail.vue';
import auth from '@/plugins/auth';
import { listServiceCaDrafts } from '@/api/ocsp/serviceCa';
import OcspCopy from '../components/OcspCopy.vue';
import { normalizeOptionalOcspId } from '@/utils/ocspIdentifier';
import { useOcspNavigation } from '@/utils/useOcspNavigation';
import { certificateExpiry, responderStatusLabel, signerTypeLabel } from '@/utils/ocspPresentation';
import ResponderCsrPanel from '@/views/ocsp/components/ResponderCsrPanel.vue';
import { assertSafeSignerCert, assertSafeSignerConf } from '@/api/ocsp/common';
import {
  createOcspResponder,
  getOcspResponder,
  listUnassignedOcspSignerMaterials,
  pageOcspResponders,
  updateOcspResponder,
  updateOcspResponderStatus
} from '@/api/ocsp/responder';
import type { OcspResponder, OcspSignerMaterialSummary } from '@/api/ocsp/types';

const route = useRoute();
const router = useRouter();
const { findEntry, openEntry } = useOcspNavigation();
const associate = (row: OcspResponder & { material?: boolean }) =>
  openEntry('按 CA 配置', row.material ? { material: row.name } : { responderId: String(row.id), responderName: row.name });
const caNames = ref<Record<string, string>>({});
const loadCaNames = async () => {
  if (!auth.hasPermi('ocsp:source')) return;
  try {
    caNames.value = Object.fromEntries((await listServiceCaDrafts()).map((row) => [row.caId, row.publishedIssuerSubject || row.issuerSubject || '']));
  } catch {
    caNames.value = {};
  }
};
const materialVisible = ref(false);
const materialName = ref('');
const materialNameLocked = ref(false);
const materialsLoading = ref(false);
const materialsError = ref(false);
const signingMaterials = ref<OcspSignerMaterialSummary[]>([]);

const openSigningMaterial = (name = '') => {
  materialName.value = name;
  materialNameLocked.value = Boolean(name);
  materialVisible.value = true;
};

const loadSigningMaterials = async () => {
  if (materialsLoading.value) return;
  materialsLoading.value = true;
  materialsError.value = false;
  try {
    signingMaterials.value = (await listUnassignedOcspSignerMaterials()) ?? [];
  } catch {
    signingMaterials.value = [];
    materialsError.value = true;
  } finally {
    materialsLoading.value = false;
  }
};
const detailRevision = ref(0);
const selectedId = computed(() => {
  try {
    return typeof route.query.id === 'string' ? normalizeOptionalOcspId(route.query.id) : undefined;
  } catch {
    return undefined;
  }
});
const openDetail = (row: OcspResponder) => router.push({ path: route.path, query: { ...route.query, id: row.id } });
const closeDetail = () => {
  const query = { ...route.query };
  delete query.id;
  router.push({ path: route.path, query });
};
const loading = ref(false);
const loadError = ref(false);
const saving = ref(false);
type ListRow = OcspResponder & { material?: boolean; subject?: string; expiry?: ReturnType<typeof certificateExpiry> };
const rows = ref<ListRow[]>([]);
const total = ref(0);
const editVisible = ref(false);
const certVisible = ref(false);
const certPem = ref('');
const formRef = ref<FormInstance>();
const certSource = ref<'CSR' | 'PEM'>('CSR');
const softwareSignerConf = '{\n  "keyAlias": "ocsp-responder-key",\n  "algorithm": "SM3withSM2",\n  "keyStoreRef": "ocsp-db"\n}';
const query = reactive({ pageNum: 1, pageSize: 10, name: '', status: '' });
const form = reactive<OcspResponder>({
  name: '',
  signerType: 'SOFTWARE',
  signerConf: softwareSignerConf,
  signerCert: '',
  responseValidity: 3600,
  includeCerts: true,
  nonceEnabled: true,
  protocolExtensionPolicy: {
    archiveCutoffEnabled: false,
    crlReferenceEnabled: false,
    preferredSignatureEnabled: false
  }
});

const rules: FormRules = {
  name: [{ required: true, message: '请输入响应者名称', trigger: 'blur' }],
  signerType: [{ required: true, message: '请选择签名者类型', trigger: 'change' }],
  signerConf: [{ required: true, message: '请输入签名配置', trigger: 'blur' }],
  signerCert: [
    {
      validator: (_rule, value, callback) => {
        if (certSource.value === 'CSR' && !String(value || '').trim()) {
          callback();
          return;
        }
        try {
          assertSafeSignerCert(value);
          callback();
        } catch (error: any) {
          callback(new Error(error.message || '请粘贴签名证书 PEM'));
        }
      },
      trigger: 'blur'
    }
  ]
};

let request = 0;
const getList = async (): Promise<void> => {
  const current = ++request;
  loading.value = true;
  loadError.value = false;
  const { pageNum, pageSize, status } = query;
  const name = query.name?.trim() || '';
  const start = (pageNum - 1) * pageSize;
  const materials: ListRow[] = signingMaterials.value
    .map((item) => ({
      ...item,
      material: true,
      signerType: 'SOFTWARE',
      status: item.status === 'PENDING' ? 'PENDING' : 'UNBOUND'
    }))
    .filter((item) => (!status || item.status === status) && item.name.toLowerCase().includes(name.toLowerCase()));
  const visible = materials.slice(start, start + pageSize);
  try {
    // Materials precede server-paginated responders. A boundary can intersect two server pages.
    const offset = Math.max(0, start - materials.length);
    const first = Math.floor(offset / pageSize) + 1;
    const read = (page: number) => pageOcspResponders({ pageNum: page, pageSize, name, status });
    const result = status === 'PENDING' ? { total: 0, records: [] } : await read(first);
    if (current !== request) return;
    const records = result.records.slice(offset % pageSize);
    if (visible.length + records.length < pageSize && first * pageSize < result.total) {
      records.push(...(await read(first + 1)).records);
    }
    if (current !== request) return;
    total.value = materials.length + Number(result.total);
    if (start && start >= total.value) {
      query.pageNum = 1;
      return getList();
    }
    rows.value = visible.concat(
      records.slice(0, pageSize - visible.length).map((row) => ({ ...row, expiry: certificateExpiry(row.signerNotAfter) }))
    );
  } catch {
    if (current !== request) return;
    rows.value = visible;
    total.value = materials.length;
    loadError.value = true;
  } finally {
    if (current === request) loading.value = false;
  }
};
const refreshList = async () => {
  await loadSigningMaterials();
  await getList();
};

const handleQuery = () => {
  query.pageNum = 1;
  getList();
};

const resetQuery = () => {
  query.name = '';
  query.status = '';
  handleQuery();
};

const creationMode = ref<'CSR' | 'PEM' | 'HSM'>('CSR');
const chooseMode = () => {
  form.signerType = creationMode.value === 'HSM' ? 'HSM' : 'SOFTWARE';
  form.signerConf = creationMode.value === 'HSM' ? '' : softwareSignerConf;
  form.signerCert = '';
  certSource.value = creationMode.value === 'CSR' ? 'CSR' : 'PEM';
  formRef.value?.clearValidate();
};
const openEdit = async (row?: OcspResponder) => {
  if (row?.id) {
    const detail = await getOcspResponder(row.id);
    Object.assign(form, detail, {
      protocolExtensionPolicy: {
        archiveCutoffEnabled: false,
        crlReferenceEnabled: false,
        preferredSignatureEnabled: false,
        ...detail.protocolExtensionPolicy
      }
    });
    certSource.value = detail.signerType === 'HSM' || detail.signerCert ? 'PEM' : 'CSR';
  } else {
    Object.assign(form, {
      id: undefined,
      name: '',
      signerType: 'SOFTWARE',
      signerConf: softwareSignerConf,
      signerCert: '',
      responseValidity: 3600,
      includeCerts: true,
      nonceEnabled: true,
      protocolExtensionPolicy: {
        archiveCutoffEnabled: false,
        crlReferenceEnabled: false,
        preferredSignatureEnabled: false
      }
    });
    creationMode.value = 'CSR';
    certSource.value = 'CSR';
  }
  editVisible.value = true;
};

const handleCertificateImported = () => {
  if (!form.id && creationMode.value === 'CSR') {
    editVisible.value = false;
    return;
  }
  detailRevision.value++;
  void getList();
};

const openCert = (row: OcspResponder) => {
  certPem.value = row.signerCert || '';
  certVisible.value = true;
};

const submit = async () => {
  if (certSource.value === 'CSR' && !String(form.signerCert || '').trim()) {
    ElMessage.error('请先导入 CA 签发的响应者证书');
    return;
  }
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) {
    return;
  }
  try {
    const crlUrl = form.protocolExtensionPolicy?.crlUrl || '';
    if (/@|password=|passwd=|secret=|token=|pin=/i.test(crlUrl)) {
      throw new Error('CRL URL 不得包含凭据或敏感参数');
    }
    form.signerConf = assertSafeSignerConf(form.signerConf || '');
    form.signerCert = assertSafeSignerCert(form.signerCert || '');
  } catch (error: any) {
    ElMessage.error(error.message || '签名配置不合法');
    return;
  }
  saving.value = true;
  try {
    const { name, signerType, signerConf, signerCert, responseValidity, includeCerts, nonceEnabled, protocolExtensionPolicy } = form;
    const payload = { name, signerType, signerConf, signerCert, responseValidity, includeCerts, nonceEnabled, protocolExtensionPolicy };
    if (form.id) {
      await updateOcspResponder(form.id, payload);
      ElMessage.success('保存成功');
    } else {
      await createOcspResponder(payload);
      ElMessage.success('已创建响应者，请在「按 CA 配置」中关联');
      query.pageNum = 1;
      query.name = '';
      query.status = '';
    }
    editVisible.value = false;
    detailRevision.value++;
  } finally {
    saving.value = false;
  }
};

const toggleStatus = async (row: OcspResponder) => {
  const next = row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
  if (next === 'INACTIVE') {
    await ElMessageBox.confirm(`确认停用响应者「${row.name}」？至少一个 ACTIVE 响应者必须保留。`, '停用确认', {
      type: 'warning'
    });
  }
  await updateOcspResponderStatus(row.id!, next);
  ElMessage.success(next === 'ACTIVE' ? '已启用' : '已停用');
  await getList();
};

watch(
  () => form.signerType,
  (type) => {
    if (!form.id) return;
    if (type === 'HSM') {
      certSource.value = 'PEM';
      return;
    }
    if (!form.signerCert) {
      certSource.value = 'CSR';
      if (!String(form.signerConf || '').includes('ocsp-db')) {
        form.signerConf = softwareSignerConf;
      }
    }
  }
);

onMounted(() => {
  void refreshList();
  void loadCaNames();
});
</script>

<style scoped>
@media (max-width: 600px) {
  .ocsp-page :deep(.el-table .el-button + .el-button) {
    margin-left: 6px;
  }
  .creation-mode {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 100%;
  }
  .creation-mode :deep(.el-radio-button__inner) {
    width: 100%;
    padding: 6px;
    white-space: normal;
    text-wrap: balance;
    font-size: 13px;
    line-height: 1.5;
  }
  .ocsp-page :deep(.el-form--inline .el-form-item) {
    margin-right: 0;
    max-width: 100%;
  }
  .ocsp-page :deep(.el-drawer .el-form-item) {
    display: block;
  }
  .ocsp-page :deep(.el-drawer .el-form-item__label) {
    display: block;
    width: auto !important;
    text-align: left;
  }
  .ocsp-page :deep(.el-drawer .el-form-item__content) {
    margin-left: 0 !important;
  }
}

.secondary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.ocsp-page {
  padding: 24px;
}
@media (max-width: 760px) {
  .ocsp-page {
    padding: 12px;
  }
}
.mb16 {
  margin-bottom: 16px;
}
.w-full {
  width: 100%;
}
</style>
