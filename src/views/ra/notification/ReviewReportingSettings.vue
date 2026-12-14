<template>
  <el-button plain icon="Bell" :loading="loading" @click="open">审核积压上报设置</el-button>
  <el-dialog v-model="visible" title="审核积压上报设置" width="min(560px, calc(100vw - 32px))" append-to-body>
    <el-form v-if="preferences" label-width="125px" :disabled="loading">
      <el-divider content-position="left">OPS 上报配置</el-divider>
      <el-form-item label="启用上报">
        <el-switch v-model="preferences.enabled" aria-label="启用上报" />
      </el-form-item>
      <el-form-item label="OPS 上报地址">
        <el-input v-model="preferences.endpoint" clearable placeholder="输入服务端信任的 OPS 上报地址" />
      </el-form-item>
      <el-form-item label="上报间隔">
        <el-input v-model="intervalInput" class="reporting-interval" inputmode="numeric" aria-label="上报间隔" />
        <span class="reporting-unit">分钟</span>
      </el-form-item>
      <el-form-item label="来源标识">
        <span class="reporting-source">{{ preferences.sourceId || '未配置' }}</span>
      </el-form-item>
      <el-form-item label="认证配置状态">
        <el-tag :type="preferences.authenticationConfigured ? 'success' : 'info'">
          {{ preferences.authenticationConfigured ? '已配置' : '未配置' }}
        </el-tag>
      </el-form-item>

      <el-divider content-position="left">上报范围</el-divider>
      <el-form-item label="标准审核待审">
        <el-switch v-model="preferences.standard" aria-label="上报标准审核待审" />
      </el-form-item>
      <el-form-item label="录入证书待审">
        <el-switch v-model="preferences.publicLedger" aria-label="上报录入证书待审" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="loading" @click="visible = false">取消</el-button>
      <el-button v-if="preferences" type="primary" :loading="loading" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { getReviewReporting, saveReviewReporting, type ReviewReportingPreferences } from '@/api/ra/reviewReporting';

const visible = ref(false);
const loading = ref(false);
const intervalInput = ref('5');
const preferences = ref<ReviewReportingPreferences>();

async function open() {
  if (loading.value) return;
  loading.value = true;
  try {
    const { data } = await getReviewReporting();
    if (!data) return;
    preferences.value = data;
    intervalInput.value = String(data.intervalMinutes ?? 5);
    visible.value = true;
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!preferences.value || loading.value) return;
  const { enabled, endpoint, standard, publicLedger } = preferences.value;
  const intervalMinutes = Number(intervalInput.value);
  if (!/^\d+$/.test(intervalInput.value) || !Number.isSafeInteger(intervalMinutes) || intervalMinutes < 1) {
    ElMessage.warning('上报间隔必须为至少 1 分钟的整数');
    return;
  }
  if (enabled && !endpoint.trim()) {
    ElMessage.warning('请输入 OPS 上报地址');
    return;
  }
  if (enabled && !preferences.value.authenticationConfigured) {
    ElMessage.warning('请在 RA 服务端配置 OPS 来源标识及 OAuth2 机器身份');
    return;
  }
  loading.value = true;
  try {
    await saveReviewReporting({ enabled, endpoint: endpoint.trim(), intervalMinutes, standard, publicLedger });
    visible.value = false;
    ElMessage.success('审核积压上报设置已保存');
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.reporting-interval {
  width: 150px;
}

.reporting-unit {
  margin-left: 8px;
}

.reporting-source {
  overflow-wrap: anywhere;
}
</style>
