<template>
  <article class="audit-feed" :aria-label="title" :aria-busy="loading">
    <header>
      <span class="feed-icon" :class="kind" aria-hidden="true"
        ><el-icon><component :is="icon" /></el-icon
      ></span>
      <div class="feed-heading">
        <h3>{{ title }}</h3>
        <small v-if="page">共 {{ page.total }} 条</small>
      </div>
      <router-link :to="path" :aria-label="`查看全部${title}`">查看全部 <span aria-hidden="true">→</span></router-link>
    </header>

    <p v-if="error" class="feed-state" role="status">{{ title }}加载失败，请刷新重试。</p>
    <p v-else-if="loading && !page" class="feed-state" role="status">正在加载{{ title }}…</p>
    <ul v-else-if="page?.records.length">
      <li v-for="log in page.records" :key="log.id">
        <strong>{{ kind === 'login' ? log.username || '未知账号' : log.name || log.moduleName || '管理操作' }}</strong>
        <el-tag size="small" :type="log.status === 0 ? 'success' : log.status === 1 ? 'danger' : 'info'">
          {{ log.status === 0 ? '成功' : log.status === 1 ? '失败' : '未知' }}
        </el-tag>
        <small>{{ kind === 'login' ? log.ipAddress || '来源 IP 未记录' : log.operator || '操作人未记录' }}</small>
        <time :datetime="log.createTime">{{ formatTime(log.createTime) }}</time>
      </li>
    </ul>
    <p v-else class="feed-state">暂无{{ title }}</p>
  </article>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { pageOpsAuditLogs, type OpsAuditLog, type OpsAuditLogKind } from '@/api/ops/auditLogs';
import { parseTime } from '@/utils/ruoyi';

const props = defineProps<{ kind: OpsAuditLogKind; title: string; path: string; icon: string; refresh: number }>();
const page = ref<{ records: OpsAuditLog[]; total: number }>();
const loading = ref(true);
const error = ref(false);

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? parseTime(date) : '—';
}

watch(
  () => [props.kind, props.refresh] as const,
  async (_, previous, onCleanup) => {
    let active = true;
    onCleanup(() => {
      active = false;
    });
    if (previous?.[0] !== props.kind) page.value = undefined;
    loading.value = true;
    error.value = false;
    try {
      const { data } = await pageOpsAuditLogs(props.kind, { pageNum: 1, pageSize: 4 });
      if (active) page.value = data;
    } catch {
      if (active) {
        page.value = undefined;
        error.value = true;
      }
    } finally {
      if (active) loading.value = false;
    }
  },
  { immediate: true }
);
</script>

<style lang="scss" scoped>
.audit-feed {
  min-width: 0;
  padding: clamp(16px, 2vw, 26px);
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);

  header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .feed-icon {
    display: grid;
    flex: 0 0 42px;
    height: 42px;
    place-items: center;
    border-radius: 10px;
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
    font-size: 21px;

    &.operate {
      color: var(--el-color-success-dark-2);
      background: var(--el-color-success-light-9);
    }
  }

  h3 {
    margin: 0;
    font-size: 18px;
  }
  small,
  time {
    color: var(--el-text-color-regular);
    font-size: 13px;
  }
  .feed-heading small {
    display: block;
    margin-top: 3px;
  }

  a {
    margin-left: auto;
    padding: 6px 0;
    color: var(--el-color-primary);
    font-size: 14px;
    white-space: nowrap;
    &:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 3px;
    }
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 5px 10px;
    padding: 14px 0;
    overflow-wrap: anywhere;
    & + li {
      border-top: 1px solid var(--el-border-color-lighter);
    }
    &:last-child {
      padding-bottom: 0;
    }
  }

  .el-tag,
  time {
    justify-self: end;
  }
  time {
    font-variant-numeric: tabular-nums;
  }
  .feed-state {
    margin: 0;
    padding: 24px 0 8px;
    color: var(--el-text-color-regular);
    font-size: 14px;
  }
}

@media (max-width: 480px) {
  .audit-feed li {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .audit-feed time {
    grid-column: 1 / -1;
    justify-self: start;
  }
}
</style>
