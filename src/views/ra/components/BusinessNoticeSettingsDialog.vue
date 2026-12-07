<template>
  <el-dialog v-model="visible" title="证书通知设置" width="min(850px, 96vw)" append-to-body>
    <el-tabs v-model="tab">
      <el-tab-pane label="证书预警" name="settings">
        <el-form :model="form" label-width="140px">
          <el-form-item label="通知开关">
            <div class="notice-switches">
              <el-switch v-model="form.automatic" active-text="自动到期提醒" aria-label="自动到期提醒" />
              <el-switch v-if="module !== 'root'" v-model="form.departure" active-text="离职提醒" aria-label="离职提醒" />
              <el-switch v-if="module === 'public'" v-model="form.approval" active-text="审批提醒" aria-label="审批提醒" />
            </div>
          </el-form-item>
          <el-form-item label="通知渠道"
            ><el-checkbox v-model="form.email">邮件</el-checkbox><el-checkbox v-model="form.dingtalk">钉钉</el-checkbox></el-form-item
          >
          <el-form-item label="通知人员">
            <el-checkbox v-model="form.administrators">证书管理员</el-checkbox>
            <el-checkbox v-if="module !== 'root'" v-model="form.owner">{{ module === 'public' ? '证书维护人' : '证书使用人' }}</el-checkbox>
          </el-form-item>
          <el-form-item label="提前提醒天数"><el-input v-model="form.days" placeholder="例如 3650,30,7,0" /></el-form-item>
          <el-form-item label="每日检查时间"><el-time-picker v-model="form.time" format="HH:mm" value-format="HH:mm" /></el-form-item>
          <el-form-item v-if="module !== 'root'" label="离职提醒周期"
            ><el-input-number v-model="form.departureIntervalDays" :min="1" :precision="0" /><span>天</span></el-form-item
          >
        </el-form>
      </el-tab-pane>
      <el-tab-pane label="模板配置" name="templates">
        <el-collapse>
          <el-collapse-item title="可用模板变量" name="variables">
            <p>把变量原样放入标题或正文，发送时以当前证书与收件人的信息替换。字段无值时留空。</p>
            <el-descriptions :column="1" border size="small">
              <el-descriptions-item v-for="[key, description] in noticeVariables" :key="key" :label="variable(key)">
                {{ description }}
              </el-descriptions-item>
            </el-descriptions>
            <p class="mt8">
              示例：<code>{{ variable('recipientName') }}，证书 {{ variable('serialNumber') }} {{ variable('expiryText') }}。</code>
            </p>
          </el-collapse-item>
        </el-collapse>
        <el-collapse>
          <el-collapse-item v-for="category in categories" :key="category.value" :name="category.value" :title="category.label">
            <el-button
              v-for="channel in channels"
              :key="channel.value"
              :disabled="hasTemplate(category.value, channel.value)"
              @click="addTemplate(category.value, channel.value)"
              >添加{{ channel.label }}模板</el-button
            >
            <el-empty v-if="!templatesFor(category.value).length" description="暂无模板" :image-size="52" />
            <el-form v-for="item in templatesFor(category.value)" :key="item.channel" label-width="110px">
              <el-form-item label="通知渠道">{{ item.channel === 'EMAIL' ? '邮件' : '钉钉' }}</el-form-item>
              <el-form-item label="消息类型">
                <el-select v-model="item.messageType">
                  <el-option :label="item.channel === 'EMAIL' ? 'TEXT' : 'text'" value="TEXT" />
                  <el-option v-if="item.channel === 'EMAIL'" label="MIXED" value="MIXED" />
                  <el-option v-else label="markdown" value="MARKDOWN" />
                </el-select>
              </el-form-item>
              <el-form-item label="标题"><el-input v-model="item.title" maxlength="200" /></el-form-item>
              <el-form-item label="内容"
                ><el-input v-model="item.content" type="textarea" :rows="6" maxlength="20000" show-word-limit
              /></el-form-item>
              <el-form-item
                ><el-button type="danger" plain @click="form.templates.splice(form.templates.indexOf(item), 1)">删除模板</el-button></el-form-item
              >
            </el-form>
          </el-collapse-item>
        </el-collapse>
      </el-tab-pane>
    </el-tabs>
    <template #footer
      ><el-button @click="visible = false">取消</el-button><el-button type="primary" :loading="saving" @click="save">保存</el-button></template
    >
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import {
  getBusinessNoticeSettings,
  saveBusinessNoticeSettings,
  type BusinessNoticeConfig,
  type NoticeModule,
  type BusinessNoticeTemplate
} from '@/api/ra/businessNoticeSettings';

const props = defineProps<{ module: NoticeModule }>();
const visible = ref(false);
const saving = ref(false);
const tab = ref('settings');
const form = reactive<BusinessNoticeConfig>({
  automatic: false,
  departure: false,
  approval: false,
  email: false,
  dingtalk: false,
  administrators: true,
  owner: false,
  days: '30,7,0',
  time: '09:00',
  departureIntervalDays: 30,
  templates: []
});
const categories = computed(() => [
  { label: '证书状态提醒', value: 'EXPIRY' },
  ...(props.module === 'root' ? [] : [{ label: '员工离职提醒', value: 'DEPARTURE' }]),
  ...(props.module === 'public'
    ? [
        { label: '审批结果提醒', value: 'APPROVAL_RESULT' },
        { label: '待审批通知', value: 'APPROVAL_PENDING' }
      ]
    : [])
]);
const moduleVariables: Record<NoticeModule, [string, string][]> = {
  root: [
    ['certificateName', '根证书管理列表中的证书名称'],
    ['subject', '根证书或中间证书的主题 DN'],
    ['issuer', '根证书或中间证书的颁发者 DN'],
    ['certTypeName', '证书类型，显示根证书或中间证书'],
    ['certificateTable', '根证书或中间证书的基本信息表']
  ],
  intranet: [
    ['certificateName', '内网证书主题，主题为空时使用证书序列号'],
    ['subject', '内网证书的主题'],
    ['issuer', '内网证书的颁发者'],
    ['certTypeName', '证书类型，取内网证书列表中的证书模板'],
    ['profileName', '内网证书列表中的证书模板名称'],
    ['applicantAccount', '证书申请人（使用人）的域账号'],
    ['applicantName', '证书申请人（使用人）的姓名'],
    ['departmentName', '台账内证书申请人（使用人）的科室'],
    ['ownerName', '员工目录中关联的证书使用人姓名'],
    ['systemName', '台账内填写的使用系统名称'],
    ['usageScenario', '台账内填写的使用场景'],
    ['certificateTable', '内网证书及其台账登记信息表']
  ],
  public: [
    ['certTypeName', '录入证书详情中的证书类型'],
    ['domainName', '录入证书详情中的证书域名'],
    ['issuer', '录入证书详情中的颁发机构'],
    ['vendor', '录入证书详情中的供应商'],
    ['maintainerAccount', '证书维护人的域账号'],
    ['maintainerName', '证书维护人的姓名'],
    ['departmentName', '录入证书台账中的科室'],
    ['ownerName', '关联人员的姓名，离职提醒取证书维护人'],
    ['systemName', '使用情况中的系统名称，多条以顿号连接'],
    ['usageScenario', '使用情况中的使用场景，多条以顿号连接'],
    ['systemOwner', '使用情况中的系统负责人，多条以顿号连接'],
    ['usageDomain', '使用情况中的使用域名，多条以顿号连接'],
    ['usageTable', '录入证书各条使用明细组成的表格'],
    ['certificateTable', '录入证书的基本信息和各条使用明细'],
    ['submitterName', '提交证书录入申请的人员姓名'],
    ['approvalResult', '待审批通知显示待审核，审批结果通知显示已通过或未通过'],
    ['approvalColor', '审批结果对应的颜色值。待审核为橙色 #e6a23c，已通过为绿色 #67c23a，未通过为红色 #f56c6c'],
    ['approvalComment', '管理员给出的审核意见，未填写时为空'],
    ['approvalTime', '审批/提交时间。待审批通知取用户提交时间，审批结果通知取管理员审批时间']
  ]
};
const noticeVariables = computed<[string, string][]>(() => {
  const variables: [string, string][] = [
    ['recipientName', '本条通知的收件人'],
    ['recipientRole', '收件人的角色，例如证书管理员'],
    ['expiryText', '例如“有效期还有 7 天”或“已过期”'],
    ['days', '剩余天数，到期日为 0，已过期按自然日计为负数'],
    ['serialNumber', '当前证书的序列号'],
    ['notBefore', '当前证书的生效时间'],
    ['notAfter', '当前证书的到期时间']
  ];
  if (props.module !== 'root') {
    const isPublic = props.module === 'public';
    variables.push(
      ['departureCount', '本轮离职提醒涉及的离职人数，同一人只计一次'],
      ['departureNames', '本轮离职人员的用户名，多个用顿号连接'],
      ['departureAccounts', '本轮离职人员的域账号，多个用顿号连接'],
      ['departureDepartments', '本轮离职人员的科室，多个用顿号连接'],
      [
        'departureCertificates',
        isPublic ? '离职关联域名，取证书详情中的域名，多个用顿号连接' : '离职关联证书名称，取主题，主题为空时取序列号，多个用顿号连接'
      ],
      ['departureSerialNumbers', '离职关联证书的序列号，多个用顿号连接'],
      ['departureCertificateTypes', isPublic ? '离职关联证书的证书类型，多个用顿号连接' : '离职关联证书的证书模板，多个用顿号连接'],
      ['departureTable', '本轮离职人员与关联证书的台账信息表，每张关联证书一行']
    );
  }
  return [...variables, ...moduleVariables[props.module]];
});

function variable(key: string) {
  return '${' + props.module + '.' + key + '}';
}
const channels = [
  { value: 'EMAIL', label: '邮件' },
  { value: 'DINGTALK', label: '钉钉' }
] as const;
function templatesFor(category: string) {
  return form.templates.filter((item) => item.category.toUpperCase() === category);
}
function hasTemplate(category: string, channel: BusinessNoticeTemplate['channel']) {
  return templatesFor(category).some((item) => item.channel === channel);
}
function addTemplate(category = 'EXPIRY', channel: BusinessNoticeTemplate['channel'] = 'EMAIL') {
  if (hasTemplate(category, channel)) return;
  form.templates.push({ category, channel, messageType: 'TEXT', title: '', content: '' });
}
function unwrap<T>(response: any): T {
  const body = response?.data ?? response;
  return (body?.data ?? body) as T;
}
async function open() {
  Object.assign(form, unwrap<BusinessNoticeConfig>(await getBusinessNoticeSettings(props.module)));
  tab.value = 'settings';
  visible.value = true;
}
async function save() {
  saving.value = true;
  try {
    Object.assign(form, unwrap<BusinessNoticeConfig>(await saveBusinessNoticeSettings(props.module, form)));
    visible.value = false;
    ElMessage.success('通知设置已保存');
  } finally {
    saving.value = false;
  }
}
defineExpose({ open });
</script>

<style scoped>
.notice-switches {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}
</style>
