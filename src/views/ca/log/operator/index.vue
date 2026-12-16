<template>
  <div class="p-2">
    <!-- 统计信息卡片 -->
    <el-row :gutter="16" class="statistics-row">
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-content">
            <div class="stat-icon" style="background-color: #409eff">
              <el-icon :size="28"><Document /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ statistics?.total ?? '—' }}</div>
              <div class="stat-label">操作总数</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-content">
            <div class="stat-icon" style="background-color: #67c23a">
              <el-icon :size="28"><SuccessFilled /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ statistics?.success ?? '—' }}</div>
              <div class="stat-label">成功</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-content">
            <div class="stat-icon" style="background-color: #f56c6c">
              <el-icon :size="28"><CircleCloseFilled /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ statistics?.fail ?? '—' }}</div>
              <div class="stat-label">失败</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-content">
            <div class="stat-icon" style="background-color: #e6a23c">
              <el-icon :size="28"><Timer /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ formatDuration(statistics?.avgTime) }}</div>
              <div class="stat-label">平均耗时</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-content">
            <div class="stat-icon" style="background-color: #67c23a">
              <el-icon :size="28"><Timer /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ formatDuration(statistics?.successAvgTime) }}</div>
              <div class="stat-label">成功平均耗时</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-content">
            <div class="stat-icon" style="background-color: #f56c6c">
              <el-icon :size="28"><Timer /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value">{{ formatDuration(statistics?.failAvgTime) }}</div>
              <div class="stat-label">失败平均耗时</div>
            </div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <!-- 搜索表单 -->
    <transition :enter-active-class="proxy?.animate.searchAnimate.enter" :leave-active-class="proxy?.animate.searchAnimate.leave">
      <div v-show="showSearch" class="mb-[10px] mt-[16px]">
        <el-card shadow="hover">
          <el-form ref="queryFormRef" :model="queryParams" :inline="true">
            <el-form-item label="操作人员" prop="operName">
              <el-input v-model="queryParams.operName" placeholder="请输入操作人员" clearable @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="日志类别" prop="moduleName">
              <el-input v-model="queryParams.moduleName" placeholder="请输入日志类别" clearable @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="操作名称" prop="operationName">
              <el-input v-model="queryParams.operationName" placeholder="请输入操作名称" clearable @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="状态" prop="status">
              <el-select v-model="queryParams.status" placeholder="操作状态" clearable style="width: 200px">
                <el-option label="成功" :value="0" />
                <el-option label="失败" :value="1" />
              </el-select>
            </el-form-item>
            <el-form-item label="操作时间" style="width: 308px">
              <el-date-picker
                v-model="dateRange"
                value-format="YYYY-MM-DD HH:mm:ss"
                type="daterange"
                range-separator="-"
                start-placeholder="开始日期"
                end-placeholder="结束日期"
                :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" icon="Search" @click="handleQuery">搜索</el-button>
              <el-button icon="Refresh" @click="resetQuery">重置</el-button>
            </el-form-item>
          </el-form>
        </el-card>
      </div>
    </transition>

    <!-- 日志列表 -->
    <el-card shadow="hover">
      <template #header>
        <el-row :gutter="10">
          <el-col :span="1.5">
            <span class="card-header-title">业务日志记录</span>
          </el-col>
          <right-toolbar v-model:show-search="showSearch" @query-table="getList" />
        </el-row>
      </template>

      <el-table v-loading="loading" :data="operlogList" :empty-text="listError || '暂无业务日志'" border>
        <el-table-column label="日志编号" align="center" prop="id" width="180" />
        <el-table-column label="日志类别" align="center" prop="moduleName" :show-overflow-tooltip="true" min-width="120" />
        <el-table-column label="操作名称" align="center" prop="name" min-width="140" :show-overflow-tooltip="true" />
        <el-table-column label="操作人员" align="center" prop="operator" width="110" :show-overflow-tooltip="true" />
        <el-table-column label="操作地址" align="center" prop="ipAddress" width="130" :show-overflow-tooltip="true" />
        <el-table-column label="操作状态" align="center" prop="status" width="90">
          <template #default="scope">
            <el-tag v-if="String(scope.row.status) === '0'" type="success">成功</el-tag>
            <el-tag v-else-if="String(scope.row.status) === '1'" type="danger">失败</el-tag>
            <span v-else>{{ scope.row.status ?? '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作日期" align="center" prop="createTime" width="170">
          <template #default="scope">
            <span>{{ proxy.parseTime(scope.row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="消耗时间" align="center" prop="costTime" width="100">
          <template #default="scope">
            <span>{{ formatDuration(scope.row.costTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" align="center" width="80" class-name="small-padding fixed-width">
          <template #default="scope">
            <el-tooltip content="详细" placement="top">
              <el-button link type="primary" icon="View" aria-label="查看审计日志详情" @click="handleView(scope.row)" />
            </el-tooltip>
          </template>
        </el-table-column>
      </el-table>

      <pagination v-show="total > 0" v-model:page="queryParams.pageNum" v-model:limit="queryParams.pageSize" :total="total" @pagination="getList" />
    </el-card>

    <el-dialog v-model="detailsOpen" title="操作日志详细" width="700px" append-to-body @closed="selectedLog = undefined">
      <el-descriptions v-if="selectedLog" :column="1" border>
        <el-descriptions-item label="日志类别">{{ selectedLog.moduleName || '—' }}</el-descriptions-item>
        <el-descriptions-item label="操作名称">{{ selectedLog.name || '—' }}</el-descriptions-item>
        <el-descriptions-item label="操作人员">{{ selectedLog.operator || '—' }}</el-descriptions-item>
        <el-descriptions-item label="IP 地址">{{ selectedLog.ipAddress || '—' }}</el-descriptions-item>
        <el-descriptions-item v-if="selectedLog.address" label="操作地点">{{ selectedLog.address }}</el-descriptions-item>
        <el-descriptions-item label="请求信息">{{ selectedLog.requestType }} {{ selectedLog.uri }}</el-descriptions-item>
        <el-descriptions-item label="操作方法">{{ selectedLog.methodName || '—' }}</el-descriptions-item>
        <el-descriptions-item label="操作时间">{{ proxy.parseTime(selectedLog.createTime) || '—' }}</el-descriptions-item>
        <el-descriptions-item label="消耗时间">{{ formatDuration(selectedLog.costTime) }}</el-descriptions-item>
        <el-descriptions-item label="操作状态">
          <el-tag v-if="String(selectedLog.status) === '0'" type="success">成功</el-tag>
          <el-tag v-else-if="String(selectedLog.status) === '1'" type="danger">失败</el-tag>
          <span v-else>{{ selectedLog.status ?? '—' }}</span>
        </el-descriptions-item>
        <el-descriptions-item v-if="selectedLog.errorMessage" label="异常信息">{{ selectedLog.errorMessage }}</el-descriptions-item>
      </el-descriptions>
    </el-dialog>
  </div>
</template>

<script setup name="CaOperlog" lang="ts">
import { ref, reactive, getCurrentInstance, ComponentInternalInstance, onMounted } from 'vue';
import type { ElFormInstance } from 'element-plus';
import { Document, SuccessFilled, CircleCloseFilled, Timer } from '@element-plus/icons-vue';
import { getCaOperateLogStatistics, pageCaOperateLogs } from '@/api/ca/operateLog';
import type { OperLogForm } from '@/api/system/operlog/types';

const { proxy } = getCurrentInstance() as ComponentInternalInstance;
const operlogList = ref<OperLogForm[]>([]);
const loading = ref(true);
const listError = ref('');
const showSearch = ref(true);
const total = ref(0);
const dateRange = ref<[string, string]>(['', '']);
const queryFormRef = ref<ElFormInstance>();

interface OperateLogStatistics {
  total: number;
  success: number;
  fail: number;
  avgTime: number;
  successAvgTime: number;
  failAvgTime: number;
}

const statistics = ref<OperateLogStatistics>();
const queryParams = reactive({
  pageNum: 1,
  pageSize: 10,
  moduleName: '',
  operationName: '',
  operName: '',
  status: undefined as number | undefined
});

const buildQuery = () => {
  const [startTime, endTime] = dateRange.value ?? [];
  return {
    pageNum: queryParams.pageNum,
    pageSize: queryParams.pageSize,
    name: queryParams.operationName || undefined,
    moduleName: queryParams.moduleName || undefined,
    operator: queryParams.operName || undefined,
    status: queryParams.status ?? undefined,
    // Admin 使用 params.startTime/endTime 过滤 create_time。
    params: startTime && endTime ? { startTime, endTime } : undefined
  };
};

const formatDuration = (duration?: number) => (duration == null ? '—' : duration + 'ms');

let latestRequest = 0;

const getList = async () => {
  const requestId = ++latestRequest;
  const query = buildQuery();
  loading.value = true;
  listError.value = '';
  statistics.value = undefined;
  const pageRequest = pageCaOperateLogs(query).catch(() => undefined);
  const statisticsRequest = getCaOperateLogStatistics(query).catch(() => undefined);

  const response = await pageRequest;
  if (requestId !== latestRequest) return;

  if (response) {
    const page = response.data ?? response;
    operlogList.value = page.records ?? page.rows ?? [];
    total.value = page.total ?? 0;
  } else {
    operlogList.value = [];
    total.value = 0;
    listError.value = '业务日志查询失败，请重试';
  }
  loading.value = false;

  const summary = await statisticsRequest;
  if (requestId === latestRequest) statistics.value = summary?.data ?? summary;
};

const handleQuery = () => {
  queryParams.pageNum = 1;
  getList();
};

const resetQuery = () => {
  dateRange.value = ['', ''];
  queryFormRef.value?.resetFields();
  handleQuery();
};

const detailsOpen = ref(false);
const selectedLog = ref<OperLogForm>();

const handleView = (row: OperLogForm) => {
  selectedLog.value = row;
  detailsOpen.value = true;
};

onMounted(() => {
  getList();
});
</script>

<style scoped lang="scss">
.statistics-row {
  margin-bottom: 0;
}

.stat-card {
  .stat-content {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .stat-icon {
    width: 56px;
    height: 56px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    flex-shrink: 0;
  }

  .stat-info {
    flex: 1;

    .stat-value {
      font-size: 24px;
      font-weight: 600;
      color: #303133;
      line-height: 1.2;
    }

    .stat-label {
      font-size: 13px;
      color: #909399;
      margin-top: 4px;
    }
  }
}

.card-header-title {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
}
</style>
