<template>
  <el-dialog
    v-model="visible"
    :title="noticeMode ? '发送通知' : singleChannelLabel ? '证书分发 · ' + singleChannelLabel : retryOnly ? '补发钉钉' : messageType === 'TEXT' ? '发送纯文本通知' : '证书分发'"
    width="min(560px, 95vw)"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
  >
    <el-descriptions v-loading="loading" :column="1" :label-width="96" class="distribution-summary" border>
      <el-descriptions-item>
        <template #label><span class="summary-label" title="发送对象">发送对象</span></template>
        {{ target }}
      </el-descriptions-item>
      <el-descriptions-item v-if="options?.recipients?.length">
        <template #label><span class="summary-label" title="发送用户">发送用户</span></template>
        <ul class="recipient-list">
          <li v-for="(user, index) in options.recipients" :key="index">
            {{ user.name || '-' }}（{{ user.domainAccount || '-' }}）{{ user.email ? ' · ' + user.email : '' }}
          </li>
        </ul>
      </el-descriptions-item>
      <el-descriptions-item v-if="options?.profileName" label="签发模板">{{ options.profileName }}</el-descriptions-item>
      <el-descriptions-item v-if="options?.count">
        <template #label><span class="summary-label" title="证书数量">证书数量</span></template>
        {{ options.count }}
      </el-descriptions-item>
      <el-descriptions-item v-if="!noticeMode">
        <template #label><span class="summary-label" title="发送渠道">发送渠道</span></template>
        {{ retryOnly && !singleChannelLabel ? '仅钉钉' : dualChannelHelp ? '邮件、钉钉' : singleChannelLabel || configuredChannelLabel || (messageType === 'TEXT' ? '邮件' : '-') }}
        <DistributionModeHelp v-if="dualChannelHelp" :text="dualChannelHelp" />
      </el-descriptions-item>
      <el-descriptions-item v-if="options?.retryDingtalkCount && certificateChannel !== 'DINGTALK'" label="补发钉钉">
        {{ options.retryDingtalkCount }} 条邮件已成功，不再发邮件
      </el-descriptions-item>
    </el-descriptions>
    <el-alert
      v-if="messageType === 'TEXT' && !noticeMode && certificateChannel !== 'DINGTALK'"
      class="mt12"
      title="仅发送纯文本邮件，不发送证书、附件或钉钉密码。结果记录在分发日志。"
      type="info"
      :closable="false"
      show-icon
    />
    <el-form v-if="options" label-width="90px" class="mt12">
      <el-form-item v-if="noticeMode" label="发送渠道" required>
        <el-checkbox-group v-model="noticeChannels" :disabled="submitting">
          <el-checkbox value="EMAIL">邮件</el-checkbox>
          <el-checkbox value="DINGTALK">钉钉</el-checkbox>
        </el-checkbox-group>
      </el-form-item>
      <el-form-item v-if="options.schemes?.length && !chosenScheme?.groups?.length" :label="noticeMode ? '通知模板' : '分发方案'">
        <el-select v-model="schemeId" :disabled="submitting || !!options.retryDingtalkCount" :placeholder="noticeMode ? '请选择通知模板' : '请选择分发方案'" style="width: 100%">
          <el-option v-for="scheme in options.schemes" :key="scheme.id" :value="scheme.id"
            :label="scheme.name + (options.retryDingtalkCount ? '（原方案）' : scheme.id === options.defaultSchemeId ? '（默认）' : '')" />
        </el-select>
        <div v-if="certificateChannel === 'DINGTALK'" class="el-upload__tip dingtalk-delivery-tip">{{ boundDeliveryNote }}</div>
      </el-form-item>
      <el-form-item v-for="(section, sectionIndex) in boundSummary" :key="section.label" :label="section.label">
        <ul class="scheme-lines">
          <li v-for="(line, index) in section.lines" :key="index">{{ line }}</li>
          <li v-if="certificateChannel === 'DINGTALK' && sectionIndex === 0" class="el-upload__tip dingtalk-delivery-tip">{{ boundDeliveryNote }}</li>
        </ul>
        <div v-if="section.note" class="el-upload__tip">{{ section.note }}</div>
      </el-form-item>
      <p v-if="boundDeliveryNote && (certificateChannel !== 'DINGTALK' || (!boundSummary.length && !options.schemes?.length))" class="el-upload__tip">{{ boundDeliveryNote }}</p>
      <el-form-item v-if="!noticeMode && certificateChannel !== 'DINGTALK' && messageType && !retryOnly && !chosenScheme?.groups?.length" label="邮件附件">
        <div v-if="messageType === 'TEXT'" class="attachment-picker">
          <el-tooltip content="纯文本方案不能上传附件" placement="top">
            <span><el-button icon="Upload" disabled>上传附件</el-button></span>
          </el-tooltip>
          <div class="el-upload__tip">当前为纯文本模板，不能随邮件发送附件。</div>
        </div>
        <div v-else class="attachment-picker">
          <el-upload
            v-model:file-list="attachments"
            multiple
            :limit="19"
            :auto-upload="false"
            :show-file-list="false"
            :disabled="submitting"
            accept=".pdf,.docx,.xlsx,.txt,.png,.jpg,.jpeg,.zip,.rar"
            :on-exceed="() => ElMessage.warning('最多可选19个附加文件')"
          >
            <el-button icon="Upload" :disabled="submitting">上传附件</el-button>
            <template #tip>
              <div class="el-upload__tip">
                已上传的文件和证书一起打包。ZIP 不超过 {{ options.maxAttachmentBytes / 1024 / 1024 }} MB。
              </div>
            </template>
          </el-upload>
          <div v-if="attachments.length" class="attachment-list">
            <div class="attachment-list-header">
              <span>已添加 {{ attachments.length }} 个附件</span>
            </div>
            <ul>
              <li v-for="item in attachments" :key="item.uid" class="attachment-row">
                <span class="attachment-name" :title="item.name">{{ item.name }}</span>
                <el-tooltip content="移除附件" placement="top">
                  <el-button link icon="Close" :aria-label="`移除附件 ${item.name}`" :disabled="submitting" @click="removeAttachment(item.uid)" />
                </el-tooltip>
              </li>
            </ul>
          </div>
        </div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="submitting" @click="visible = false">取消</el-button>
      <el-button type="primary" :disabled="loading || !messageType || (noticeMode && !noticeChannels.length)" :loading="submitting" @click="submit">下一步</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue';
import DistributionModeHelp from './DistributionModeHelp.vue';
import { ElMessage, ElMessageBox, type UploadUserFile } from 'element-plus';
import {
  getEmployeeDistributionOptions,
  submitEmployeeDistribution,
  type EmployeeDistributionOptions,
  type EmployeeDistributionSelection,
  type EmployeeMailType,
  type EmployeeNoticeChannel,
  type EmployeeSendPurpose
} from '@/api/ra/employeeCert';

const emit = defineEmits<{ submitted: [selection: EmployeeDistributionSelection, type: EmployeeMailType, batchNo?: string, taskNo?: string] }>();
const visible = ref(false);
const loading = ref(false);
const submitting = ref(false);
const target = ref('');
const options = ref<EmployeeDistributionOptions>();
const schemeId = ref('');
const noticeMode = ref(false);
const noticeChannels = ref<EmployeeNoticeChannel[]>([]);
const certificateChannel = ref<EmployeeNoticeChannel>();
const singleChannelLabel = computed(() => certificateChannel.value === 'EMAIL' ? '仅邮件'
  : certificateChannel.value === 'DINGTALK' ? '仅钉钉' : '');
const chosenScheme = computed(() => options.value?.schemes?.find(scheme => scheme.id === schemeId.value));
const messageType = computed(() => options.value?.schemes?.length ? chosenScheme.value?.messageType : options.value?.messageType);
const retryOnly = computed(() => !!options.value?.retryDingtalkCount && options.value.retryDingtalkCount === options.value.count);
const configuredChannelLabel = computed(() => {
  const groups = chosenScheme.value?.groups;
  if (!groups?.some(group => group.email !== undefined)) return '';
  const email = groups.some(group => group.email);
  const ding = groups.some(group => group.dingtalk);
  if (email && ding) return groups.some(group => group.linked)
    ? '邮件、钉钉（先邮件后钉钉）' : '邮件、钉钉（独立发送）';
  return email ? '仅邮件' : ding ? '仅钉钉' : '';
});
const linkedHelp = '已开启通知联动。先发送邮件，邮件发送成功后再发送对应人员的钉钉通知；若邮件发送失败，则不发送该人员的钉钉通知。';
const independentHelp = '当前为独立发送模式。邮件与钉钉独立发送，任一渠道发送失败均不影响另一渠道。';
const dualChannelHelp = computed(() => {
  if (singleChannelLabel.value || retryOnly.value) return '';
  const groups = chosenScheme.value?.groups;
  if (!groups?.some(group => group.email !== undefined)) return messageType.value === 'MIXED' ? linkedHelp : '';
  if (!groups.some(group => group.email) || !groups.some(group => group.dingtalk)) return '';
  if (groups.every(group => group.email && group.dingtalk && group.linked)) return linkedHelp;
  if (groups.every(group => group.email && group.dingtalk && !group.linked)) return independentHelp;
  return groups.map(group => {
    const mode = group.retryOnly ? '补发钉钉' : group.email && group.dingtalk
      ? (group.linked ? linkedHelp : independentHelp) : group.email ? '仅邮件' : '仅钉钉';
    return `${group.name}（${group.count} 张证书） ${mode}`;
  }).join('；');
});
const attachments = ref<UploadUserFile[]>([]);
let selected: EmployeeDistributionSelection;
let targetTaskNo: string | undefined;

const boundSummary = computed(() => {
  const groups = chosenScheme.value?.groups;
  if (!groups?.length) return [];
  const emailGroups = certificateChannel.value === 'DINGTALK' ? [] : groups.filter(group => group.email ?? !group.retryOnly);
  const summaries: { label: string; lines: string[]; note?: string }[] = [
    {
      label: '分发模板',
      lines: [...new Set(groups.map(group => group.name))]
    }
  ];
  if (emailGroups.length) {
    summaries.push({
      label: '邮件附件',
      lines: emailGroups.flatMap(group => {
        const names = group.attachmentNames.length ? group.attachmentNames : ['无额外附件'];
        return emailGroups.length > 1 ? [group.name, ...names] : names;
      }),
      note: '模板附件与 PFX 一起打包为一个 ZIP。'
    });
  }
  return summaries;
});

const boundDeliveryNote = computed(() => {
  if (certificateChannel.value === 'DINGTALK') return '本次仅发送钉钉通知';
  if (!boundSummary.value.length || certificateChannel.value === 'EMAIL') return '';
  if (selected.freshBatch) return '本次新建分发批次，已分发的证书也会重新发送。'
    + (!configuredChannelLabel.value ? '每位员工的邮件受理成功后发送钉钉，邮件失败则跳过钉钉。' : '');
  if (retryOnly.value) return '按原分发记录中的钉钉文案补发。';
  const mailRetry = '邮件明确失败后，可按当前启用的分发模板重新发送。';
  return options.value?.retryDingtalkCount
    ? `${mailRetry} 对于邮件已受理、钉钉待补发的记录，沿用原钉钉文案。`
    : mailRetry;
});

function removeAttachment(uid: UploadUserFile['uid']) {
  attachments.value = attachments.value.filter((item) => item.uid !== uid);
}

function resetAttachments() {
  attachments.value = [];
}

async function open(selection: EmployeeDistributionSelection, description: string, taskNo = selection.taskNo,
  purpose: EmployeeSendPurpose = 'CERTIFICATE') {
  if (loading.value || submitting.value || visible.value) return;
  selected = { ...selection, ids: selection.ids ? [...selection.ids] : undefined };
  targetTaskNo = taskNo;
  target.value = description;
  options.value = undefined;
  schemeId.value = '';
  noticeMode.value = purpose === 'NOTICE';
  certificateChannel.value = selected.certificateChannel;
  noticeChannels.value = [];
  resetAttachments();
  visible.value = true;
  loading.value = true;
  try {
    options.value = (await getEmployeeDistributionOptions(selected, purpose)).data;
    schemeId.value = options.value?.defaultSchemeId ?? '';
  } catch {
    visible.value = false;
  } finally {
    loading.value = false;
  }
}

async function submit() {
  const type = messageType.value;
  const scheme = chosenScheme.value;
  if (!options.value || !type || submitting.value) return;
  const recipients = options.value.recipients;
  if (!selected.ids?.length || !scheme?.confirmation || recipients?.length !== selected.ids.length) {
    ElMessage.warning('发送对象无法核对，请重新勾选证书');
    return;
  }
  const channels = noticeMode.value ? [...noticeChannels.value] : undefined;
  if (channels && !channels.length) return;
  const { maxAttachmentBytes } = options.value;
  const files = type === 'MIXED' && !retryOnly.value && !noticeMode.value && !scheme.groups?.length
    ? attachments.value.flatMap((item) => item.raw ? [item.raw] : []) : [];
  if (files.some((file) => !file.size || !/\.(pdf|docx|xlsx|txt|png|jpg|jpeg|zip|rar)$/i.test(file.name))) {
    ElMessage.warning('附件包含空文件或不支持的格式');
    return;
  }
  if (files.reduce((total, file) => total + file.size, 0) >= maxAttachmentBytes) {
    ElMessage.warning('附加文件总大小超限，需为证书 ZIP 预留空间');
    return;
  }
  submitting.value = true;
  try {
    const action = channels ? `通过${channels.map(channel => channel === 'EMAIL' ? '邮件' : '钉钉').join('、')}发送通知`
      : certificateChannel.value === 'EMAIL' ? '仅发送证书邮件'
      : certificateChannel.value === 'DINGTALK' ? '本次仅发送钉钉通知'
      : retryOnly.value ? '按原方案补发钉钉，不重复发邮件'
      : configuredChannelLabel.value ? `发送渠道为${configuredChannelLabel.value}`
      : type === 'TEXT' ? '发送纯文本邮件'
        : `分发证书邮件和钉钉消息${scheme.groups?.length ? '' : `（ZIP 内含证书及 ${files.length} 个附件）`}${!scheme.groups?.length && options.value.retryDingtalkCount ? '，邮件已成功的只补发钉钉' : ''}`;
    const confirmed = await ElMessageBox.confirm(
      h('div', [
        h('p', `${action}${boundSummary.value.length ? '' : ' · ' + scheme.name} · 共 ${recipients.length} ${noticeMode.value ? '条' : '人'}。`),
        ...boundSummary.value.map(({ label, lines, note }) => h('div', [
          h('strong', label),
          h('ul', { style: { overflowWrap: 'anywhere', paddingLeft: '20px', textAlign: 'left' } }, lines.map(line => h('li', line))),
          note ? h('p', note) : null
        ])),
        boundDeliveryNote.value && certificateChannel.value !== 'DINGTALK' ? h('p', boundDeliveryNote.value) : null,
        h('strong', '请核对收件人'),
        h('ul', { style: { maxHeight: '160px', overflow: 'auto', overflowWrap: 'anywhere', paddingLeft: '20px' } },
          recipients.map(user => h('li', `${user.name || '-'}（${user.domainAccount || '-'}）${user.email ? ' · ' + user.email : ''}`)))
      ]),
      '发送确认', { type: 'warning', confirmButtonText: '确认发送', cancelButtonText: '取消', closeOnClickModal: false, autofocus: false }
    ).then(() => true).catch(() => false);
    if (!confirmed) return;
    const response = channels ? await submitEmployeeDistribution(selected, type, files, scheme, channels)
      : await submitEmployeeDistribution(selected, type, files, scheme);
    ElMessage.info(type === 'TEXT' ? '通知已提交，结果见发送记录' : '证书分发已提交');
    visible.value = false;
    resetAttachments();
    emit('submitted', selected, type, response.data?.batchNo, targetTaskNo);
  } catch {
    // The request interceptor displays the server error; keep files for correction.
  } finally {
    submitting.value = false;
  }
}

defineExpose({ open });
</script>

<style scoped>
.distribution-summary :deep(.el-descriptions__table) {
  table-layout: fixed;
}

.summary-label {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recipient-list {
  max-height: 144px;
  overflow: auto;
  overflow-wrap: anywhere;
  list-style: none;
  margin: 0;
  padding: 0;
}

.scheme-lines {
  width: 100%;
  margin: 0;
  padding-left: 18px;
  overflow-wrap: anywhere;
  text-align: left;
}

.dingtalk-delivery-tip {
  margin-top: 2px;
  line-height: 1.5;
  list-style: none;
}

.attachment-picker {
  width: 100%;
  min-width: 0;
}

.attachment-list {
  margin-top: 8px;
  line-height: 22px;
}

.attachment-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 24px;
  gap: 8px;
  align-items: center;
}

.attachment-list-header {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.attachment-list ul {
  margin: 0;
  padding: 0;
  max-height: 200px;
  overflow: auto;
  scrollbar-gutter: stable;
}

.attachment-row {
  padding: 4px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}

.attachment-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
