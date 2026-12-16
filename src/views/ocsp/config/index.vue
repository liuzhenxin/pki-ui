<template>
  <div class="app-container ocsp-page">
    <OcspPageHeader title="运行参数" description="保存后刷新当前实例的缓存配置。环境参数由部署配置管理。">
      <el-button v-hasPermi="['ocsp:config:cache-clear']" @click="clearCache">清空状态缓存</el-button>
      <el-button v-hasPermi="['ocsp:config:save']" type="primary" :disabled="!ready || loading" :loading="saving" @click="save">保存</el-button>
    </OcspPageHeader>
    <el-alert v-if="loadError" type="error" title="运行参数未读取成功，已暂停保存。" :closable="false"
      ><el-button @click="load">重新加载</el-button></el-alert
    >
    <el-card v-else v-loading="loading" shadow="never">
      <el-form v-if="ready" :model="form" label-width="180px" class="config-form">
        <h2>证书状态与响应者缓存</h2>
        <p class="hint">默认开启，状态和响应者各缓存 60 秒，最大条目数为 10,000。</p>
        <el-form-item label="状态缓存">
          <el-switch v-model="form.cacheEnabled" />
        </el-form-item>
        <el-form-item label="状态缓存 TTL(秒)">
          <el-input-number v-model="form.ttlSeconds" :min="1" controls-position="right" />
        </el-form-item>
        <el-form-item label="响应者缓存 TTL(秒)">
          <el-input-number v-model="form.responderTtlSeconds" :min="1" controls-position="right" />
        </el-form-item>
        <el-form-item label="缓存最大条目">
          <el-input-number v-model="form.maximumSize" :min="100" :step="100" controls-position="right" />
        </el-form-item>
        <h2>已签名响应缓存</h2>
        <p class="hint">默认关闭，开启时的默认缓存时间为 300 秒，默认容量为 10,000 条。</p>
        <el-alert title="仅缓存无 Nonce、单条目且满足安全策略的响应；Canary 和协商请求会绕过。" type="info" :closable="false" class="mb16" />
        <el-form-item label="响应缓存"><el-switch v-model="form.responseCacheEnabled" /></el-form-item>
        <el-form-item label="响应缓存 TTL(秒)"
          ><el-input-number v-model="form.responseCacheTtlSeconds" :min="1" controls-position="right"
        /></el-form-item>
        <el-form-item label="响应缓存最大条目"
          ><el-input-number v-model="form.responseCacheMaximumSize" :min="100" :step="100" controls-position="right"
        /></el-form-item>
        <p v-if="cacheError" class="hint">缓存统计暂不可用</p>
        <el-descriptions v-if="cacheStatus" :column="4" border class="mb16"
          ><el-descriptions-item label="当前条目">{{ cacheStatus.size || 0 }}</el-descriptions-item
          ><el-descriptions-item label="命中">{{ cacheStatus.hits || 0 }}</el-descriptions-item
          ><el-descriptions-item label="未命中">{{ cacheStatus.misses || 0 }}</el-descriptions-item
          ><el-descriptions-item label="绕过">{{ cacheStatus.bypasses || 0 }}</el-descriptions-item></el-descriptions
        >
        <h2>环境参数 · 重启生效</h2>
        <el-form-item label="协议端口">
          <el-input :model-value="form.protocolPort" disabled />
          <div class="hint">来自环境变量，修改后需重启服务</div>
        </el-form-item>
        <el-form-item label="密钥库路径">
          <el-input :model-value="form.keystorePath" disabled />
          <div class="hint">来自环境变量，页面不回显密钥库密码</div>
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<script setup name="OcspRuntimeConfig" lang="ts">
import OcspPageHeader from '../components/OcspPageHeader.vue';
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { clearOcspCache, getOcspRuntimeConfig, saveOcspRuntimeConfig } from '@/api/ocsp/config';
import { getOcspResponseCacheStatus } from '@/api/ocsp/operations';
import type { OcspResponseCacheStatus, OcspRuntimeConfig } from '@/api/ocsp/types';

const loading = ref(false);
const saving = ref(false);
const cacheStatus = ref<OcspResponseCacheStatus>();
const form = reactive<OcspRuntimeConfig>({
  cacheEnabled: true,
  ttlSeconds: 60,
  responderTtlSeconds: 60,
  maximumSize: 10000,
  responseCacheEnabled: false,
  responseCacheTtlSeconds: 300,
  responseCacheMaximumSize: 10000,
  protocolPort: '6960',
  keystorePath: ''
});

const ready = ref(false);
const loadError = ref(false);
const cacheError = ref(false);
const loadCache = async () => {
  cacheError.value = false;
  try {
    cacheStatus.value = await getOcspResponseCacheStatus();
  } catch {
    cacheStatus.value = undefined;
    cacheError.value = true;
  }
};
const load = async () => {
  ready.value = false;
  loadError.value = false;
  loading.value = true;
  try {
    const data = await getOcspRuntimeConfig();
    if (
      !data ||
      data.cacheEnabled == null ||
      data.ttlSeconds == null ||
      data.maximumSize == null ||
      data.responderTtlSeconds == null ||
      data.responseCacheEnabled == null ||
      data.responseCacheTtlSeconds == null ||
      data.responseCacheMaximumSize == null
    )
      throw new Error('参数不完整');
    Object.assign(form, data);
    ready.value = true;
    await loadCache();
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
};

const save = async () => {
  if (!ready.value || loading.value || saving.value) return;
  saving.value = true;
  try {
    Object.assign(form, await saveOcspRuntimeConfig(form));
    ElMessage.success('已保存');
    await loadCache();
  } finally {
    saving.value = false;
  }
};

const clearCache = async () => {
  await ElMessageBox.confirm('清空状态、响应者和已签名响应缓存？不会删除配置，但会短暂增加实时查询/签名负载。', '清空缓存', { type: 'warning' });
  await clearOcspCache();
  await loadCache();
  ElMessage.success('缓存已清空');
};

onMounted(load);
</script>

<style scoped>
h2 {
  font-size: 16px;
  margin: 20px 0 12px;
  padding-top: 18px;
  border-top: 1px solid var(--el-border-color-light);
}
h2:first-child {
  margin-top: 0;
  padding-top: 0;
  border: 0;
}
.ocsp-page {
  padding: 24px;
}
.config-form {
  max-width: 640px;
}
.hint {
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
@media (max-width: 760px) {
  .config-form :deep(.el-form-item) {
    display: block;
  }
  .config-form :deep(.el-form-item__label) {
    width: auto !important;
    display: block;
    text-align: left;
  }
  .ocsp-page {
    padding: 12px;
  }
}
</style>
