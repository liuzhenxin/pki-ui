<template>
  <div class="enterprise-gateway">
    <el-card shadow="never">
      <template #header>
        <div class="gateway-header">
          <strong>共享网关配置</strong>
          <el-tag v-if="loaded" size="small" :type="credentialsConfigured ? 'success' : 'info'"
            >共享凭据{{ credentialsConfigured ? '已配置' : '未配置' }}</el-tag
          >
        </div>
      </template>
      <el-form v-loading="loading || saving" label-position="top" class="gateway-form" @submit.prevent="save">
        <el-alert v-if="loadFailed" title="无法读取企业网关配置" type="error" :closable="false" show-icon />
        <template v-if="loaded">
          <el-alert v-if="!editable" title="当前账号仅可查看，请联系 OPS 管理员配置接口地址和共享凭据。" type="info" :closable="false" show-icon />
          <el-form-item label="企业钉钉接口地址" required>
            <el-input
              v-model.trim="dingtalkServerUrl"
              :readonly="!editable"
              :disabled="saving || stale"
              placeholder="https://gateway.example.test/cmp/dingtalk/v1/sendMessage"
              maxlength="2048"
            />
          </el-form-item>
          <el-form-item label="企业邮件接口地址" required>
            <el-input
              v-model.trim="emailServerUrl"
              :readonly="!editable"
              :disabled="saving || stale"
              placeholder="https://gateway.example.test/cmp/mail/v2/send"
              maxlength="2048"
            />
          </el-form-item>
          <p class="gateway-help">
            请分别填写包含路径的完整接口地址。企业钉钉和企业邮件共用一组凭据。
            <el-tag v-if="revision === null && configuredDing && configuredMail" size="small" type="info">Compose 默认值</el-tag>
          </p>
          <p v-if="editable && credentialsConfigured && endpointsChanged" class="gateway-help">修改任一接口地址后，请重新输入两项共享凭据。</p>
          <div v-if="editable" class="credential-fields">
            <el-form-item label="Access Key" :required="credentialsRequired">
              <el-input
                v-model="accessKey"
                type="password"
                autocomplete="new-password"
                maxlength="1024"
                :disabled="saving || stale"
                :placeholder="credentialPlaceholder"
              />
            </el-form-item>
            <el-form-item label="Secret Key" :required="credentialsRequired">
              <el-input
                v-model="secretKey"
                type="password"
                autocomplete="new-password"
                maxlength="1024"
                :disabled="saving || stale"
                :placeholder="credentialPlaceholder"
              />
            </el-form-item>
          </div>
        </template>
        <el-button
          v-if="loaded && editable"
          type="primary"
          native-type="submit"
          :loading="saving"
          :disabled="!dingtalkServerUrl || !emailServerUrl || stale"
          >保存配置</el-button
        >
        <el-alert v-if="stale" title="网关配置已更新，请刷新后重新编辑" type="warning" :closable="false" show-icon />
        <el-button v-if="loadFailed || stale" :disabled="loading || saving" @click="load">刷新配置</el-button>
      </el-form>
    </el-card>
    <el-tabs v-if="loaded" v-model="activeChannel" type="border-card">
      <el-tab-pane label="企业钉钉" name="ding">
        <FawVwChannelPane
          :key="'ding-' + revision"
          kind="FAW_VW_DINGTALK"
          :editable="editable && !stale"
          :gateway-configured="credentialsConfigured"
        />
      </el-tab-pane>
      <el-tab-pane label="企业邮件" name="mail-channel">
        <FawVwChannelPane :key="'mail-' + revision" kind="FAW_VW_EMAIL" :editable="editable && !stale" :gateway-configured="credentialsConfigured" />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { getFawVwGateway, saveFawVwGateway } from '@/api/ops';
import type { FawVwGatewaySettings } from '@/api/ops/types';
import FawVwChannelPane from './FawVwChannelPane.vue';

const activeChannel = ref('ding');
const dingtalkServerUrl = ref('');
const emailServerUrl = ref('');
const accessKey = ref('');
const secretKey = ref('');
const credentialsConfigured = ref(false);
const configuredDing = ref('');
const configuredMail = ref('');
const revision = ref<string | null>(null);
const loaded = ref(false);
const editable = ref(false);
const loading = ref(false);
const saving = ref(false);
const loadFailed = ref(false);
const stale = ref(false);
const endpointsChanged = computed(() => dingtalkServerUrl.value !== configuredDing.value || emailServerUrl.value !== configuredMail.value);
const credentialsRequired = computed(() => !credentialsConfigured.value || endpointsChanged.value);
const credentialPlaceholder = computed(() =>
  credentialsConfigured.value && !credentialsRequired.value ? '已配置，成对输入可更新' : '填写企业网关共享凭据'
);

function apply(data: { settings: FawVwGatewaySettings; editable: boolean }) {
  configuredDing.value = data.settings.dingtalkServerUrl ?? '';
  configuredMail.value = data.settings.emailServerUrl ?? '';
  dingtalkServerUrl.value = configuredDing.value;
  emailServerUrl.value = configuredMail.value;
  revision.value = data.settings.revision;
  credentialsConfigured.value = data.settings.credentialsConfigured;
  accessKey.value = '';
  secretKey.value = '';
  editable.value = data.editable;
  loaded.value = true;
  stale.value = false;
}

async function load() {
  loading.value = true;
  loadFailed.value = false;
  try {
    apply(await getFawVwGateway());
  } catch {
    loaded.value = false;
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!loaded.value || !editable.value || loading.value || saving.value || stale.value || !dingtalkServerUrl.value || !emailServerUrl.value) return;
  if (!!accessKey.value !== !!secretKey.value || (credentialsRequired.value && !accessKey.value)) {
    ElMessage.warning('请同时填写 Access Key 和 Secret Key');
    return;
  }
  saving.value = true;
  try {
    apply(
      await saveFawVwGateway({
        dingtalkServerUrl: dingtalkServerUrl.value,
        emailServerUrl: emailServerUrl.value,
        revision: revision.value,
        accessKey: accessKey.value || undefined,
        secretKey: secretKey.value || undefined
      })
    );
    ElMessage.success('企业网关已保存并生效');
  } catch (error) {
    if ((error as { response?: { status?: number } })?.response?.status === 409) stale.value = true;
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.enterprise-gateway {
  display: grid;
  gap: 16px;
}

.gateway-form {
  max-width: 920px;
}

.gateway-header {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.credential-fields {
  display: grid;
  gap: 0 20px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
}
.enterprise-gateway > * {
  min-width: 0;
}
.gateway-help {
  color: var(--el-text-color-secondary);
  margin: 0 0 16px;
  font-size: 13px;
  line-height: 1.6;
}
.gateway-form > .el-alert {
  margin-bottom: 16px;
}
</style>
