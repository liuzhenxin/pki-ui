<template>
  <el-dialog v-model="visible" :title="`证书续签与版本 · ${target?.name ?? ''}`" width="880px" :close-on-click-modal="!busy">
    <div v-loading="busy">
      <template v-if="data">
        <el-alert
          title="续签保留原签名者和密钥，登记后不会自动切换。启用前请分发所需证书链；绑定旧证书的下游仍需旧链。"
          type="info"
          :closable="false"
          show-icon
        />
        <el-table :data="data.versions" row-key="version">
          <el-table-column prop="version" label="版本" width="68" />
          <el-table-column label="状态" width="96">
            <template #default="{ row }">{{ statusLabel[row.status as CaCertificateVersion['status']] }}</template>
          </el-table-column>
          <el-table-column prop="serialNumber" label="序列号" min-width="128" show-overflow-tooltip />
          <el-table-column label="到期时间（本地）" min-width="175">
            <template #default="{ row }">{{ parseTime(row.notAfter) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="220">
            <template #default="{ row }">
              <el-button link type="primary" @click="download(row.certificatePem, `ca-v${row.version}.pem`)">证书</el-button>
              <el-button link type="primary" @click="download(row.chainPem, `ca-v${row.version}-chain.pem`)">证书链</el-button>
              <el-button
                v-if="row.status === 'PENDING' && data.signerBound && auth.hasPermi('ca:root:modify')"
                link
                type="primary"
                :disabled="busy"
                @click="activate(row)"
                >启用</el-button
              >
              <el-button
                v-if="data.selfSigned && (row.status === 'PENDING' || row.status === 'SUPERSEDED') && auth.hasPermi('ca:root:modify')"
                link
                type="danger"
                :disabled="busy"
                @click="deleteVersion(row)"
                >删除</el-button
              >
            </template>
          </el-table-column>
        </el-table>
        <el-alert v-if="!data.signerBound" title="请先绑定与当前证书公钥匹配的签名者。" type="warning" :closable="false" />
        <el-form v-else-if="data.selfSigned && auth.hasPermi('ca:root:gen')" label-position="top">
          <el-form-item label="新到期时间（本地）">
            <el-date-picker v-model="notAfter" type="datetime" placeholder="请选择晚于当前证书到期时间的日期" />
          </el-form-item>
          <el-button type="primary" :loading="busy" :disabled="!canRenew" @click="renew">生成待启用证书</el-button>
          <el-button v-if="data.sm2RootExtensionCorrectionAvailable" :disabled="busy" @click="correctExtensions"> 重签 SM2 根证书扩展 </el-button>
        </el-form>
        <template v-if="!data.selfSigned">
          <p v-if="data.signerBound && auth.hasPermi('ca:root:gen')">按原主题续签时，下载 CSR 交给原上级 CA 签发。</p>
          <el-button v-if="data.signerBound && auth.hasPermi('ca:root:gen')" :loading="busy" @click="generateCsr">下载续签 CSR</el-button>
          <div v-if="auth.hasPermi('ca:root:gen') && (data.apps01WindowsDcCsrAvailable || data.apps01WindowsDcCsrUnavailableReason)" class="mt-3">
            <el-button :disabled="!data.apps01WindowsDcCsrAvailable || busy" @click="downloadApps01WindowsCsr">按指定 DC 顺序下载 CSR</el-button>
            <p v-if="data.apps01WindowsDcCsrUnavailableReason" class="el-text el-text--info mt-2 block">
              {{ data.apps01WindowsDcCsrUnavailableReason }}
            </p>
            <p v-else class="el-text el-text--info mt-2 block">
              使用原数盾 SM2 密钥生成 CSR，下载后可交给重签后的顶级根。Windows 主题依次为 CN=FAW-VW-CA-SM2-APPS-01、DC=FAW-VW、DC=IN。
            </p>
          </div>
          <el-form v-if="data.signerBound && auth.hasPermi('ca:root:import')" label-position="top">
            <el-form-item label="新子 CA 证书（PEM）">
              <el-input v-model="certificatePem" type="textarea" :rows="3" maxlength="131072" />
            </el-form-item>
            <el-form-item label="上级证书链（PEM，可选；留空使用当前上级链）">
              <el-input v-model="parentChainPem" type="textarea" :rows="3" maxlength="131072" />
            </el-form-item>
            <el-button type="primary" :loading="busy" :disabled="!certificatePem.trim()" @click="importCertificate"> 登记待启用证书 </el-button>
          </el-form>
        </template>
        <div v-if="data.selfSigned && (auth.hasPermi('ca:root:gen') || auth.hasPermi('ca:root:import'))" class="mt-3">
          <el-descriptions v-if="data.windowsIssuerPreview" :column="1" size="small" border class="mb-3">
            <el-descriptions-item label="Windows 当前颁发者">{{ data.windowsIssuerPreview.current }}</el-descriptions-item>
            <el-descriptions-item v-if="data.windowsIssuerPreview.reissued" label="Windows 重签后颁发者">
              {{ data.windowsIssuerPreview.reissued }}
            </el-descriptions-item>
          </el-descriptions>
          <el-button :disabled="busy || Boolean(dcOrderReissueBlocker)" @click="reissueDcOrder">同密钥重签 DC 顺序</el-button>
          <p v-if="dcOrderReissueBlocker" class="el-text el-text--info mt-2 block">{{ dcOrderReissueBlocker }}</p>
        </div>
      </template>
      <el-button v-else-if="!busy" @click="reload">重新加载</el-button>
    </div>
    <template #footer><el-button @click="visible = false">关闭</el-button></template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { saveAs } from 'file-saver';
import {
  activateCaCertificateVersion,
  createCaRenewalCsr,
  deletePendingRootCertificateVersion,
  importCaRenewalCertificate,
  listCaCertificateVersions,
  reissueSm2RootWindowsDcOrder,
  reissueSm2RootExtensions,
  renewRootCertificate
} from '@/api/ca/root';
import type { CaCertificateVersion, CaCertificateVersions, RootHierarchyEntry } from '@/api/ca/root';
import auth from '@/plugins/auth';
import { parseTime } from '@/utils/ruoyi';

const emit = defineEmits<{ activated: []; registered: [] }>();
const visible = ref(false);
const busy = ref(false);
const target = ref<RootHierarchyEntry>();
const data = ref<CaCertificateVersions>();
const notAfter = ref<Date>();
const certificatePem = ref('');
const parentChainPem = ref('');
const statusLabel: Record<CaCertificateVersion['status'], string> = {
  CURRENT: '当前',
  PENDING: '待启用',
  HISTORICAL: '历史',
  SUPERSEDED: '已替代'
};
const canRenew = computed(() => {
  const current = data.value?.versions.find((version) => version.status === 'CURRENT');
  return current != null && notAfter.value instanceof Date && notAfter.value.getTime() > Date.parse(current.notAfter);
});
const dcOrderReissueBlocker = computed(() => {
  if (!auth.hasPermi('ca:root:gen')) return '此操作需要根 CA 生成权限（ca:root:gen）。';
  if (!auth.hasPermi('ca:root:import')) return '此操作需要根 CA 导入权限（ca:root:import）。';
  if (data.value?.sm2RootWindowsDcOrderReissueAvailable === undefined) {
    return '当前 CA 后端未返回按 Windows 显示顺序重签的状态，请核对后端镜像版本。';
  }
  if (data.value.sm2RootWindowsDcOrderReissueAvailable) return '';
  return data.value.sm2RootWindowsDcOrderReissueUnavailableReason || '当前证书或签名者不满足 DC 重签条件。';
});

async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  try {
    await action();
  } finally {
    busy.value = false;
  }
}

async function load(id: RootHierarchyEntry['id']) {
  data.value = undefined;
  data.value = (await listCaCertificateVersions(id)).data;
}

function reload() {
  const id = target.value?.id;
  if (id != null) return run(() => load(id));
}

function open(row: RootHierarchyEntry) {
  if (busy.value) return;
  target.value = row;
  notAfter.value = undefined;
  certificatePem.value = '';
  parentChainPem.value = '';
  visible.value = true;
  return reload();
}

function download(pem: string, filename: string) {
  saveAs(new Blob([pem], { type: 'application/x-pem-file' }), filename);
}

function renew() {
  const id = target.value?.id;
  const fingerprint = data.value?.currentCertificateSha256;
  if (id == null || !fingerprint || !canRenew.value || !notAfter.value) return;
  const expiry = notAfter.value.toISOString();
  return run(async () => {
    await renewRootCertificate(id, fingerprint, expiry);
    notAfter.value = undefined;
    ElMessage.success('已生成待启用证书');
    await load(id);
  });
}

async function correctExtensions() {
  const id = target.value?.id;
  const fingerprint = data.value?.currentCertificateSha256;
  if (id == null || !fingerprint || !data.value?.sm2RootExtensionCorrectionAvailable || busy.value) return;
  try {
    await ElMessageBox.confirm(
      '使用原密钥生成待启用证书，保留原到期时间。移除证书策略和授权密钥标识符，密钥用法设为非关键的证书签名和 CRL 签名，基本约束仍为关键并取消路径长度限制。',
      '重签 SM2 根证书扩展',
      { type: 'warning', confirmButtonText: '生成待启用证书' }
    );
  } catch {
    return;
  }
  if (target.value?.id !== id || data.value?.currentCertificateSha256 !== fingerprint) return;
  return run(async () => {
    await reissueSm2RootExtensions(id, fingerprint);
    ElMessage.success('已生成待启用证书');
    await load(id);
  });
}

async function reissueDcOrder() {
  const row = target.value;
  const fingerprint = data.value?.currentCertificateSha256;
  if (!row || !fingerprint || dcOrderReissueBlocker.value || busy.value) return;
  let name: string;
  try {
    const { value } = await ElMessageBox.prompt(
      '使用原数盾 SM2 密钥，使 Windows「颁发者」中 DC=FAW-VW 显示在 DC=IN 上方（DER 编码为 DC=IN,DC=FAW-VW）。新根独立登记为签发停用，旧根继续服务旧证书链。',
      '同密钥重签 DC 顺序',
      {
        type: 'warning',
        inputValue: `${row.name.slice(0, 97)}-DC`,
        inputPlaceholder: '请输入新 CA 名称',
        inputValidator: (value: string) => (value?.trim() && value.trim().length <= 100) || '请输入不超过 100 个字符的新 CA 名称',
        confirmButtonText: '重签并登记'
      }
    );
    name = value.trim();
  } catch {
    return;
  }
  if (target.value?.id !== row.id || data.value?.currentCertificateSha256 !== fingerprint) return;
  return run(async () => {
    await reissueSm2RootWindowsDcOrder(row.id, fingerprint, name);
    ElMessage.success(`已登记新根 CA「${name}」`);
    visible.value = false;
    emit('registered');
  });
}

function generateCsr() {
  const id = target.value?.id;
  const fingerprint = data.value?.currentCertificateSha256;
  if (id == null || !fingerprint) return;
  return run(async () => download((await createCaRenewalCsr(id, fingerprint)).data.csrPem, 'ca-renewal.csr.pem'));
}

function downloadApps01WindowsCsr() {
  const id = target.value?.id;
  const fingerprint = data.value?.currentCertificateSha256;
  if (id == null || !fingerprint || !data.value?.apps01WindowsDcCsrAvailable) return;
  return run(async () => download((await createCaRenewalCsr(id, fingerprint, true)).data.csrPem, 'apps-01-dc.csr.pem'));
}

function importCertificate() {
  const id = target.value?.id;
  const fingerprint = data.value?.currentCertificateSha256;
  if (id == null || !fingerprint) return;
  return run(async () => {
    await importCaRenewalCertificate(id, fingerprint, certificatePem.value.trim(), parentChainPem.value.trim());
    certificatePem.value = '';
    parentChainPem.value = '';
    ElMessage.success('已登记待启用证书');
    await load(id);
  });
}

async function activate(version: CaCertificateVersion) {
  const id = target.value?.id;
  const fingerprint = data.value?.currentCertificateSha256;
  if (id == null || !fingerprint) return;
  try {
    await ElMessageBox.confirm(`确认启用证书版本 ${version.version}？旧证书将保留，不会被吊销。`, '启用 CA 证书', { type: 'warning' });
  } catch {
    return;
  }
  if (target.value?.id !== id || data.value?.currentCertificateSha256 !== fingerprint) return;
  return run(async () => {
    await activateCaCertificateVersion(id, version.version, fingerprint);
    ElMessage.success('已启用续签证书');
    emit('activated');
    await load(id);
  });
}

async function deleteVersion(version: CaCertificateVersion) {
  const id = target.value?.id;
  if (id == null || busy.value) return;
  try {
    await ElMessageBox.confirm(`确认删除未启用的证书版本 ${version.version}？`, '删除续签版本', {
      type: 'warning',
      confirmButtonText: '删除'
    });
  } catch {
    return;
  }
  const selected = data.value?.versions.find((row) => row.version === version.version);
  if (target.value?.id !== id || selected?.certificateSha256 !== version.certificateSha256) return;
  return run(async () => {
    await deletePendingRootCertificateVersion(id, version.version, version.certificateSha256);
    ElMessage.success('已删除续签版本');
    await load(id);
  });
}

defineExpose({ open });
</script>
