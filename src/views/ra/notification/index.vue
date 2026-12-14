<template>
  <div class="p-2">
    <el-card shadow="hover">
      <template #header>
        <div class="card-header">
          <span>通知管理</span>
          <div class="header-actions">
            <el-button v-hasPermi="['ra:notification']" icon="Refresh" @click="getList">刷新</el-button>
            <ReviewReportingSettings v-hasPermi="['ra:admin']" />
          </div>
        </div>
      </template>

      <el-form ref="queryFormRef" :model="queryParams" label-width="5.5rem" class="query-form">
        <el-form-item label="通知标题" prop="title">
          <el-input v-model="queryParams.title" clearable placeholder="请输入通知标题" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="通知类型" prop="notificationType">
          <el-select v-model="queryParams.notificationType" clearable placeholder="全部">
            <el-option v-for="item in notificationTypeOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="发送状态" prop="sendStatus">
          <el-select v-model="queryParams.sendStatus" clearable placeholder="全部">
            <el-option v-for="item in sendStatusOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="阅读状态" prop="isRead">
          <el-select v-model="queryParams.isRead" clearable placeholder="全部">
            <el-option label="未读" :value="0" />
            <el-option label="已读" :value="1" />
          </el-select>
        </el-form-item>
        <el-form-item label="优先级" prop="priority">
          <el-select v-model="queryParams.priority" clearable placeholder="全部">
            <el-option v-for="item in priorityOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="业务类型" prop="businessType">
          <el-select v-model="queryParams.businessType" clearable filterable placeholder="全部">
            <el-option v-for="item in businessTypeOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label-width="0" class="query-actions">
          <el-button type="primary" icon="Search" @click="handleQuery">搜索</el-button>
          <el-button icon="Refresh" @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="loading" :data="notificationList" border @selection-change="handleSelectionChange">
        <el-table-column type="selection" width="45" align="center" />
        <el-table-column label="通知标题" prop="title" min-width="220" show-overflow-tooltip />
        <el-table-column label="类型" width="100" align="center">
          <template #default="{ row }">{{ notificationTypeText(row.notificationType) }}</template>
        </el-table-column>
        <el-table-column label="接收人" min-width="190" show-overflow-tooltip>
          <template #default="{ row }">{{ recipientText(row) }}</template>
        </el-table-column>
        <el-table-column label="发送状态" width="110" align="center">
          <template #default="{ row }">
            <el-tag :type="sendStatusTag(row.sendStatus)" effect="light">{{ sendStatusText(row) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="阅读状态" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="readTag(row)" effect="light">{{ readText(row) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="优先级" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="priorityTag(row.priority)" effect="light">{{ priorityText(row.priority) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="业务类型" min-width="175" show-overflow-tooltip>
          <template #default="{ row }">{{ businessTypeText(row) }}</template>
        </el-table-column>
        <el-table-column label="创建时间" prop="createTime" width="170" />
        <el-table-column label="发送时间" width="178">
          <template #default="{ row }">{{ sendTimeText(row) }}</template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" width="150" align="center">
          <template #default="{ row }">
            <el-tooltip content="详情" placement="top">
              <el-button v-hasPermi="['ra:notification']" link type="primary" icon="View" aria-label="详情" @click="handleDetail(row)" />
            </el-tooltip>
            <el-tooltip v-if="supportsRead(row)" content="标记已读" placement="top">
              <el-button
                v-hasPermi="['ra:notification']"
                link
                type="primary"
                icon="Check"
                aria-label="标记已读"
                :disabled="statusCode(row.isRead) === 1"
                @click="handleRead(row)"
              />
            </el-tooltip>
            <el-tooltip content="删除" placement="top">
              <el-button v-hasPermi="['ra:notification']" link type="danger" icon="Delete" aria-label="删除" @click="handleDelete(row)" />
            </el-tooltip>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <el-button v-hasPermi="['ra:notification']" :disabled="multiple" type="danger" plain icon="Delete" @click="handleDelete()">删除</el-button>
        <pagination v-show="total > 0" v-model:page="queryParams.pageNum" v-model:limit="queryParams.pageSize" :total="total" @pagination="getList" />
      </div>
    </el-card>

    <el-dialog
      v-model="detail.visible"
      title="通知详情"
      class="notification-detail-dialog"
      width="min(900px, calc(100vw - 32px))"
      top="6vh"
      append-to-body
      destroy-on-close
    >
      <section aria-labelledby="notification-basic-title">
        <h3 id="notification-basic-title" class="detail-section-title">基本信息</h3>
        <el-descriptions :column="detailColumns" label-width="106px" border>
          <el-descriptions-item label="通知标题" :span="detailColumns">{{ detail.data?.title || '-' }}</el-descriptions-item>
          <el-descriptions-item label="通知类型">{{ notificationTypeText(detail.data?.notificationType) }}</el-descriptions-item>
          <el-descriptions-item label="优先级">{{ priorityText(detail.data?.priority) }}</el-descriptions-item>
          <el-descriptions-item label="发送状态">{{ sendStatusText(detail.data) }}</el-descriptions-item>
          <el-descriptions-item label="阅读状态">{{ readText(detail.data) }}</el-descriptions-item>
          <el-descriptions-item label="业务类型">{{ businessTypeText(detail.data) }}</el-descriptions-item>
          <el-descriptions-item label="业务ID">{{ detail.data?.businessId || '-' }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ detail.data?.createTime || '-' }}</el-descriptions-item>
          <el-descriptions-item label="发送时间">{{ sendTimeText(detail.data) }}</el-descriptions-item>
          <el-descriptions-item label="接收人" :span="detailColumns">{{ recipientText(detail.data) }}</el-descriptions-item>
          <el-descriptions-item label="重试次数" :span="supportsRead(detail.data) ? 1 : detailColumns">
            {{ detail.data?.retryCount ?? 0 }}
          </el-descriptions-item>
          <el-descriptions-item v-if="supportsRead(detail.data)" label="阅读时间">{{ detail.data?.readTime || '-' }}</el-descriptions-item>
          <el-descriptions-item
            v-if="detail.data?.errorMessage"
            :label="statusCode(detail.data.sendStatus) === 1 ? '发送回执' : '错误信息'"
            :span="detailColumns"
          >
            <span class="notice-content">{{ detail.data.errorMessage }}</span>
          </el-descriptions-item>
        </el-descriptions>
      </section>

      <section class="detail-content" aria-labelledby="notification-content-title">
        <div class="detail-content-header">
          <h3 id="notification-content-title" class="detail-section-title">通知内容</h3>
          <div class="detail-content-actions">
            <el-radio-group v-model="detail.mode" size="small" aria-label="通知内容展示方式">
              <el-radio-button value="preview">内容预览</el-radio-button>
              <el-radio-button value="raw">原始内容</el-radio-button>
            </el-radio-group>
            <el-button v-if="detail.mode === 'raw' && detail.data?.content" v-copy-text="detail.data.content" size="small" icon="CopyDocument">
              复制
            </el-button>
          </div>
        </div>
        <pre v-if="detail.mode === 'raw'" class="notice-content notice-source">{{ detail.data?.content || '未记录' }}</pre>
        <iframe
          v-else-if="previewDoc"
          ref="previewFrame"
          title="通知正文预览"
          class="notice-preview-frame"
          sandbox="allow-same-origin"
          :srcdoc="previewDoc"
          @load="sizePreview"
        ></iframe>
        <div v-else class="notice-content notice-text">{{ detail.data?.content || '未记录' }}</div>
      </section>

      <template #footer>
        <el-button @click="detail.visible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup name="RaNotification" lang="ts">
import { ComponentInternalInstance, computed, getCurrentInstance, reactive, ref } from 'vue';
import { ElMessage, FormInstance } from 'element-plus';
import { to } from 'await-to-js';
import { useMediaQuery, useResizeObserver } from '@vueuse/core';
import {
  getRaNotification,
  getRaNotificationBusinessTypes,
  pageRaNotification,
  readRaNotification,
  removeRaNotification
} from '@/api/ra/notification';
import type { RaNotification } from '@/api/ra/notification';
import ReviewReportingSettings from './ReviewReportingSettings.vue';
import { notificationPreview } from './notificationPreview';

const { proxy } = getCurrentInstance() as ComponentInternalInstance;

const notificationTypeOptions = [
  { label: '系统通知', value: 'inapp' },
  { label: '邮件', value: 'email' },
  { label: '钉钉', value: 'dingtalk' },
  { label: '短信', value: 'sms' },
  { label: 'Webhook 回调', value: 'webhook' }
];
const sendStatusOptions = [
  { label: '待发送', value: 0 },
  { label: '发送中', value: 3 },
  { label: '已受理 / 发送成功', value: 1 },
  { label: '发送失败', value: 2 },
  { label: '结果未知', value: 4 }
];
const priorityOptions = [
  { label: '普通', value: 0 },
  { label: '重要', value: 1 },
  { label: '紧急', value: 2 }
];

const businessTypeOptions = ref<Array<{ value: string; label: string }>>([]);
const loading = ref(false);
const total = ref(0);
const notificationList = ref<RaNotification[]>([]);
const ids = ref<Array<number | string>>([]);
const multiple = ref(true);
const queryFormRef = ref<FormInstance>();
const queryParams = reactive({
  pageNum: 1,
  pageSize: 10,
  title: '',
  notificationType: '',
  sendStatus: '' as number | string,
  isRead: '' as number | string,
  priority: '' as number | string,
  businessType: ''
});
type NotificationDetail = RaNotification & { messageType?: string; contentType?: string };

const detail = reactive({ visible: false, mode: 'preview', data: undefined as NotificationDetail | undefined });
const detailSingleColumn = useMediaQuery('(max-width: 600px)');
const detailColumns = computed(() => (detailSingleColumn.value ? 1 : 2));
const previewDoc = computed(() => {
  if (!detail.visible || detail.mode !== 'preview' || !detail.data?.content) return;
  return notificationPreview(detail.data.content, detail.data.messageType || detail.data.contentType);
});
const previewFrame = ref<HTMLIFrameElement>();
useResizeObserver(previewFrame, sizePreview);

function sizePreview() {
  const frame = previewFrame.value;
  const content = frame?.contentDocument?.getElementById('notification-body');
  if (frame && content) {
    const height = Math.ceil(Math.max(content.scrollHeight, content.getBoundingClientRect().height));
    frame.style.height = `${height + frame.offsetHeight - frame.clientHeight}px`;
  }
}
const unwrap = (response: any) => response?.data ?? response;

async function getList() {
  loading.value = true;
  try {
    const response = await pageRaNotification(queryParams);
    const data = unwrap(response) || {};
    notificationList.value = data.records || data.rows || [];
    total.value = data.total || 0;
  } finally {
    loading.value = false;
  }
}

function handleQuery() {
  queryParams.pageNum = 1;
  getList();
}

function resetQuery() {
  queryFormRef.value?.resetFields();
  handleQuery();
}

function handleSelectionChange(selection: RaNotification[]) {
  ids.value = selection.map((item) => item.id!).filter(Boolean);
  multiple.value = ids.value.length === 0;
}

async function handleDetail(row: RaNotification) {
  const response = await getRaNotification(row.id!);
  detail.data = unwrap(response);
  detail.mode = 'preview';
  detail.visible = true;
}

async function handleRead(row: RaNotification) {
  if (!row.id || !supportsRead(row) || statusCode(row.isRead) === 1) return;
  await readRaNotification(row.id);
  ElMessage.success('已标记为已读');
  await getList();
}

async function handleDelete(row?: RaNotification) {
  const deleteIds = row?.id ? [row.id] : ids.value;
  if (!deleteIds.length) {
    ElMessage.warning('请选择要删除的通知');
    return;
  }
  const [err] = await to(proxy?.$modal.confirm('是否确认删除选中的通知？') as any);
  if (!err) {
    await removeRaNotification(deleteIds);
    ElMessage.success('删除成功');
    await getList();
  }
}

function channel(value?: string) {
  if (value === 'email_text') return 'email';
  if (value === 'dingtalk_notice') return 'dingtalk';
  return value;
}

function notificationTypeText(value?: string) {
  return notificationTypeOptions.find((item) => item.value === channel(value))?.label || (value ? '其他通知' : '未记录');
}

function statusCode(value?: number | string | null) {
  return value == null || value === '' ? undefined : Number(value);
}

function sendStatusText(row?: RaNotification) {
  const value = statusCode(row?.sendStatus);
  if (value === 1) {
    const type = channel(row?.notificationType);
    return type === 'email' || type === 'dingtalk' ? '已受理' : '发送成功';
  }
  return sendStatusOptions.find((item) => item.value === value)?.label || '未知';
}

function sendStatusTag(value?: number | string | null) {
  const status = statusCode(value);
  return status === 1 ? 'success' : status === 2 ? 'danger' : status === 3 ? 'warning' : 'info';
}

function supportsRead(row?: RaNotification) {
  return row?.notificationType === 'inapp';
}

function readText(row?: RaNotification) {
  if (!supportsRead(row)) return '不适用';
  const status = statusCode(row?.isRead);
  return status === 1 ? '已读' : status === 0 ? '未读' : '未记录';
}

function readTag(row?: RaNotification) {
  if (!supportsRead(row)) return 'info';
  const status = statusCode(row?.isRead);
  return status === 1 ? 'success' : status === 0 ? 'warning' : 'info';
}

function priorityText(value?: number | string | null) {
  return priorityOptions.find((item) => item.value === statusCode(value))?.label || '未设置';
}

function priorityTag(value?: number | string | null) {
  const priority = statusCode(value);
  return priority === 2 ? 'danger' : priority === 1 ? 'warning' : 'info';
}

function recipientText(row?: RaNotification) {
  return row?.recipientDisplay || (row?.notificationType === 'webhook' ? '不适用' : '未记录');
}

function businessTypeText(row?: RaNotification) {
  return row?.businessTypeLabel || '未记录';
}

function sendTimeText(row?: RaNotification) {
  return row?.sendTime || '未记录';
}

async function loadBusinessTypes() {
  const [error, response] = await to(getRaNotificationBusinessTypes());
  if (!error) businessTypeOptions.value = unwrap(response) || [];
}

void loadBusinessTypes();
void getList();
</script>

<style scoped lang="scss">
.card-header,
.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.header-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.header-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.query-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
  gap: 12px 16px;
  margin-bottom: 16px;
}

.query-form :deep(.el-form-item) {
  min-width: 0;
  margin: 0;
}

.query-form :deep(.el-input),
.query-form :deep(.el-select) {
  width: 100%;
}

.query-actions {
  grid-column: -2 / -1;
}

.query-actions :deep(.el-form-item__content) {
  justify-content: flex-end;
}

.query-actions :deep(.el-button) {
  min-width: 5rem;
}

:global(.notification-detail-dialog.el-dialog) {
  display: flex;
  flex-direction: column;
  max-height: 88vh;
  max-height: 88dvh;
}

:global(.notification-detail-dialog > .el-dialog__header),
:global(.notification-detail-dialog > .el-dialog__footer) {
  flex: none;
}

:global(.notification-detail-dialog > .el-dialog__body) {
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

:global(.notification-detail-dialog .el-descriptions__label) {
  white-space: nowrap;
}

:global(.notification-detail-dialog .el-descriptions__content) {
  overflow-wrap: anywhere;
}

.detail-section-title {
  margin: 0 0 12px;
  padding-left: 8px;
  border-left: 3px solid var(--el-color-primary);
  color: var(--el-text-color-primary);
  font-size: 15px;
  font-weight: 600;
  line-height: 1.35;
}

.detail-content {
  margin-top: 20px;
}

.detail-content-header,
.detail-content-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.detail-content-header {
  justify-content: space-between;
  margin-bottom: 10px;
}

.detail-content-header .detail-section-title {
  margin-bottom: 0;
}

.notice-content {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.notice-source,
.notice-text,
.notice-preview-frame {
  width: 100%;
  margin: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
  box-sizing: border-box;
}

.notice-source,
.notice-text {
  padding: 12px;
}

.notice-source {
  background: var(--el-fill-color-light);
  font-family: ui-monospace, Consolas, monospace;
  tab-size: 4;
}

.notice-preview-frame {
  display: block;
  height: 48px;
}

.table-footer {
  margin-top: 12px;
}
</style>
