<template>
  <el-dialog v-if="visible" v-model="visible" title="AD 当前证书" width="min(920px, 94vw)" append-to-body @close="cancel">
    <div class="ad-certificate-body">
      <el-tabs v-model="activeField">
        <el-tab-pane v-for="field in fields" :key="field.key" :name="field.key" :label="field.label">
          <el-empty v-if="!certificates[field.key].length" description="该字段无证书" :image-size="64" />
          <el-collapse v-else v-model="expanded">
            <el-collapse-item v-for="(pem, index) in certificates[field.key]" :key="index" :name="index" :title="`证书 ${index + 1}`">
              <div class="ad-certificate-tools">
                <el-radio-group v-model="view" size="small" aria-label="证书显示格式">
                  <el-radio-button value="pem">原始</el-radio-button>
                  <el-radio-button value="details">查看</el-radio-button>
                </el-radio-group>
                <el-button icon="Download" @click="download(pem, field.key, index)">下载 CER</el-button>
              </div>
              <el-input v-if="view === 'pem'" type="textarea" :model-value="pem" :rows="10" readonly />
              <X509Cert v-else-if="activeField === field.key" :cert-pem="pem" />
            </el-collapse-item>
          </el-collapse>
        </el-tab-pane>
      </el-tabs>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { saveAs } from 'file-saver';
import type { EmployeeAdCurrentCertificates } from '@/api/ra/employeeCert';

const X509Cert = defineAsyncComponent(() => import('@/components/X509Cert/index.vue'));
const fields = [
  { key: 'userCertificate', label: '已发布证书' },
  { key: 'userSMIMECertificate', label: 'S/MIME 证书' }
] as const;
const visible = ref(false);
const loading = ref(false);
const certificates = ref<EmployeeAdCurrentCertificates>({ userCertificate: [], userSMIMECertificate: [] });
const activeField = ref<keyof EmployeeAdCurrentCertificates>('userCertificate');
const view = ref<'pem' | 'details'>('pem');
const expanded = ref<number[]>([0]);
let requestId = 0;

function cancel() {
  requestId++;
  loading.value = false;
  visible.value = false;
}

async function open(load: () => Promise<EmployeeAdCurrentCertificates>) {
  if (loading.value || visible.value) return;
  const id = ++requestId;
  loading.value = true;
  try {
    const data = await load();
    if (id !== requestId) return;
    if (!Array.isArray(data?.userCertificate) || !Array.isArray(data?.userSMIMECertificate)) {
      throw new Error('AD 证书查询返回格式无效');
    }
    if (fields.every(({ key }) => !data[key].length)) {
      ElMessage.info('当前用户无证书');
      return;
    }
    certificates.value = data;
    activeField.value = data.userCertificate.length ? 'userCertificate' : 'userSMIMECertificate';
    view.value = 'pem';
    expanded.value = [0];
    visible.value = true;
  } catch (error) {
    if (id === requestId) {
      ElMessage.error(error instanceof Error && error.message
        ? error.message
        : '无法读取当前 AD 证书，请核对连接与目录权限');
    }
  } finally {
    if (id === requestId) loading.value = false;
  }
}

function download(pem: string, field: string, index: number) {
  saveAs(new Blob([pem], { type: 'application/x-pem-file' }), `${field}-${index + 1}.cer`);
}

defineExpose({ open, cancel, loading });
</script>

<style scoped>
.ad-certificate-body { min-height: 72px; }
.ad-certificate-tools { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
</style>
