<template>
  <dialog ref="panel" class="crl-panel" aria-labelledby="crl-title" @close="emit('close')">
    <header>
      <div>
        <h2 id="crl-title">CRL 访问监控</h2>
        <small>仅统计分发服务收到的请求。完整下载不代表客户端已使用这份 CRL。</small>
      </div>
      <button aria-label="关闭监控" class="close" @click="panel?.close()">×</button>
    </header>
    <div class="scroll">
      <form class="filters" @submit.prevent="search">
        <select v-model.number="query.days" aria-label="时间范围">
          <option :value="1">近 24 小时</option>
          <option :value="7">近 7 天</option>
          <option :value="30">近 30 天</option>
        </select>
        <select v-model="query.ca" aria-label="签发 CA 或分发目录">
          <option value="">全部 CA / 分发目录</option>
          <option v-for="ca in report?.issuers" :key="ca">{{ ca }}</option>
        </select>
        <input v-model.trim="query.ip" placeholder="精确来源 IP" aria-label="来源 IP" maxlength="45" />
        <select v-model="query.state" aria-label="筛选条件">
          <option value="">全部请求</option>
          <option value="UNKNOWN">待识别</option>
          <option value="BOUND">已关联</option>
          <option value="SHARED">共享出口</option>
          <option value="FAILED">访问失败</option>
        </select>
        <button class="primary" :disabled="busy">查询</button><button type="button" @click="reset">重置</button>
        <small aria-live="polite">{{ busy ? '正在读取…' : updated ? '刷新于 ' + updated : '' }}</small>
      </form>
      <p v-if="error" class="warning" role="alert">{{ error }} <button @click="load()">重试</button></p>
      <template v-if="report">
        <section class="metrics">
          <div v-for="item in metrics" :key="item.name">
            <span>{{ item.name }}</span
            ><strong :class="{ red: item.warn }">{{ item.value }}</strong>
          </div>
        </section>
        <details v-if="report.trend.length" class="trend">
          <summary>访问趋势 · {{ applied.days === 1 ? '按小时' : '按日（UTC）' }} · 仅展示有访问的时段</summary>
          <div v-for="t in report.trend" :key="t.bucket">
            <small
              >{{
                new Date(Number(t.bucket))
                  .toISOString()
                  .slice(5, applied.days === 1 ? 13 : 10)
                  .replace('T', ' ')
              }}
              UTC</small
            >
            <i :style="{ width: (100 * t.requests) / peak + '%' }"></i>
            <span>{{ t.requests }} 次 · {{ t.downloads }} 下载 · {{ t.failures }} 失败</span>
          </div>
        </details>
        <nav aria-label="CRL 访问视图">
          <button v-for="(name, index) in tabs" :key="name" :aria-pressed="tab === index" @click="tab = index">
            {{ name }} <b v-if="index === 2 && alerts.length">{{ alerts.length > 500 ? '500+' : alerts.length }}</b>
          </button>
        </nav>
        <p v-if="tab === 0">按来源 IP 和分发路径汇总。带 * 的 CA 按目录推断。时间以所选时段为限，关联结果按当前登记展示。</p>
        <p v-if="tab === 2">
          全局告警每分钟刷新，独立于上方筛选。近一小时检查待识别、404 和连续 3 次下载失败，近一分钟超过 120 次为高频。超期按已登记的间隔判断。
        </p>
        <p v-if="tab === 2 && alertError" class="warning" role="alert">告警读取失败，请重试。</p>
        <div class="table-wrap">
          <table v-if="tab === 0">
            <thead>
              <tr>
                <th>应用 / 来源 IP</th>
                <th>CA / 分发路径</th>
                <th>请求</th>
                <th>完整下载</th>
                <th>失败</th>
                <th>最近成功下载</th>
                <th>最近访问</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.sources.slice(0, 500)" :key="row.ip + row.path">
                <td>
                  <strong>{{ applicationOf(row) }}</strong
                  ><small>{{ row.ip }}</small>
                </td>
                <td>
                  <button class="link" @click="byCa(row)">{{ issuerOf(row) }}{{ row.issuer ? '' : ' *' }}</button><small>{{ row.path }}</small>
                </td>
                <td>{{ row.requests }}</td>
                <td>{{ row.downloads }}</td>
                <td :class="{ red: +row.failures > 0 }">{{ row.failures }}</td>
                <td>
                  {{ time(row.lastSuccess) }}<small v-if="row.expectedHours">预期间隔 {{ row.expectedHours }} 小时</small>
                </td>
                <td>
                  {{ time(row.lastSeen) }}<small>首次 {{ time(row.firstSeen) }}</small>
                </td>
                <td>
                  <button class="link" @click="byIp(row.ip)">明细</button>
                  <template v-if="report.summary.editable"
                    ><button class="link" @click="edit(row, 'source')">关联应用</button
                    ><button class="link" @click="edit(row, 'distribution')">指定 CA</button></template
                  >
                </td>
              </tr>
            </tbody>
          </table>
          <table v-else-if="tab === 1">
            <thead>
              <tr>
                <th>访问时间</th>
                <th>应用 / 来源 IP</th>
                <th>节点 / 分发路径</th>
                <th>方法</th>
                <th>状态</th>
                <th>传输字节</th>
                <th>耗时</th>
                <th>客户端</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.details" :key="row.node + row.requestId">
                <td>{{ time(row.time) }}</td>
                <td>
                  {{ applicationOf(row) }}<small>{{ row.ip }}</small>
                </td>
                <td>
                  {{ row.node }}<small>{{ row.host + row.path }}</small>
                </td>
                <td>{{ row.method }}</td>
                <td :class="{ red: row.outcome === 'FAILED' }">{{ row.status }} · {{ outcomes[row.outcome] }}</td>
                <td>{{ row.bytes }}</td>
                <td>{{ row.elapsed }} ms</td>
                <td class="agent">{{ row.agent }}</td>
              </tr>
            </tbody>
          </table>
          <table v-else>
            <thead>
              <tr>
                <th>告警</th>
                <th>来源 IP</th>
                <th>应用 / 出口</th>
                <th>路径</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in alerts.slice(0, 500)" :key="row.ip + row.path + row.reason">
                <td class="red">{{ row.reason }}</td>
                <td>{{ row.ip }}</td>
                <td>{{ row.application || '—' }}</td>
                <td>{{ row.path }}</td>
                <td><button class="link" @click="byIp(row.ip, true)">查看来源</button></td>
              </tr>
            </tbody>
          </table>
          <p v-if="empty" class="empty">{{ tab === 2 ? '当前没有访问告警' : '所选条件下没有 CRL 访问记录' }}</p>
        </div>
        <p v-if="tab === 0 && report.sources.length > 500">仅展示最近 500 组。请按 CA 或 IP 缩小范围。</p>
        <footer v-if="tab === 1">
          <button :disabled="busy || report.page === 1" @click="paginate(-1)">上一页</button>第 {{ report.page }} 页 · 共
          {{ report.summary.requests }} 条<button :disabled="busy || report.page * report.pageSize >= report.summary.requests" @click="paginate(1)">
            下一页
          </button>
        </footer>
      </template>
    </div>
    <dialog v-if="report?.summary.editable" ref="editor" aria-labelledby="crl-edit" class="editor">
      <form @submit.prevent="save(false)">
        <h3 id="crl-edit">{{ target === 'source' ? '关联应用' : '指定签发 CA' }}</h3>
        <template v-if="target === 'source'">
          <p>来源 {{ draft.ip }} · 对该 IP 的所有分发路径生效</p>
          <label><input v-model="draft.shared" type="checkbox" /> 标记为共享出口，单独统计</label>
          <label
            >{{ draft.shared ? '出口备注' : '应用名称'
            }}<input
              v-model.trim="draft.application"
              list="applications"
              maxlength="120"
              :required="!draft.shared"
              placeholder="选择已登记应用或输入新名称"
          /></label>
          <datalist id="applications"><option v-for="name in report?.applications" :key="name" :value="name" /></datalist>
          <label>预期下载间隔（小时，0 表示不告警）<input v-model.number="draft.expectedHours" type="number" min="0" max="672" required /></label>
        </template>
        <template v-else
          ><p>所有节点的 {{ draft.path }}</p>
          <label>签发 CA 名称<input v-model.trim="draft.issuer" maxlength="160" required /></label
        ></template>
        <p v-if="saveError" class="warning" role="alert">{{ saveError }}</p>
        <footer>
          <button type="button" :disabled="saving" @click="save(true)">解除关联</button><button type="button" @click="editor?.close()">取消</button
          ><button class="primary" :disabled="saving">保存</button>
        </footer>
      </form>
    </dialog>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { getCrlReport, getCrlFindings, saveCrlAssociation, applicationOf, issuerOf, outcomes } from '@/api/ops/crlAccess';
import type { Finding, Query, Report, Source } from '@/api/ops/crlAccess';

const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLDialogElement>();
const editor = ref<HTMLDialogElement>();
const tabs = ['应用与 CA', '访问明细', '当前告警'];
const tab = ref(0);
const defaults = (): Query => ({ days: 1, ip: '', ca: '', state: '', page: 1 });
const query = reactive(defaults());
const applied = ref(defaults());
const report = ref<Report>();
const alerts = ref<Finding[]>([]);
const busy = ref(false);
const error = ref('');
const alertError = ref(false);
const updated = ref('');
const saving = ref(false);
const saveError = ref('');
const target = ref<'source' | 'distribution'>('source');
const draft = reactive({ ip: '', application: '', shared: false, expectedHours: 0, path: '', issuer: '' });
let generation = 0;
let timer: ReturnType<typeof setInterval>;
const metrics = computed(() => {
  const data = report.value!.summary;
  return [
    { name: '请求总数', value: data.requests },
    { name: '完整下载', value: data.downloads },
    { name: '访问应用', value: data.apps },
    { name: '来源 IP', value: data.ips },
    { name: '待识别 IP', value: data.unknowns },
    { name: '失败请求', value: data.failures, warn: +data.failures > 0 }
  ];
});
const peak = computed(() => Math.max(1, ...(report.value?.trend.map((t) => t.requests) || [])));
const empty = computed(() =>
  tab.value === 0 ? !report.value?.sources.length : tab.value === 1 ? !report.value?.details.length : !alerts.value.length && !alertError.value
);
const time = (ms?: number) => (ms ? new Date(+ms).toLocaleString('zh-CN', { hour12: false }) : '—');

async function load() {
  const id = ++generation;
  busy.value = true;
  error.value = '';
  const [data, issues] = await Promise.allSettled([getCrlReport({ ...applied.value }), getCrlFindings()]);
  if (id !== generation) return;
  busy.value = false;
  if (data.status === 'fulfilled' && data.value?.summary) {
    report.value = data.value;
    updated.value = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  } else {
    report.value = undefined;
    error.value = '无法读取 CRL 监控数据，请确认服务已启用且账号具有查看权限。';
  }
  alertError.value = issues.status === 'rejected' || !Array.isArray(issues.value);
  alerts.value = issues.status === 'fulfilled' && Array.isArray(issues.value) ? issues.value : [];
}
function search() {
  applied.value = { ...query, page: 1 };
  if (tab.value === 2) tab.value = 0;
  void load();
}
function reset() {
  Object.assign(query, defaults());
  tab.value = 0;
  search();
}
function byIp(ip: string, source = false) {
  if (source) Object.assign(query, defaults(), { days: 30 });
  query.ip = ip;
  tab.value = source ? 0 : 1;
  search();
}
function byCa(row: Source) {
  query.ca = issuerOf(row);
  query.ip = '';
  search();
}
function paginate(delta: number) {
  applied.value.page += delta;
  void load();
}
function edit(row: Source, kind: 'source' | 'distribution') {
  target.value = kind;
  saveError.value = '';
  Object.assign(draft, {
    ip: row.ip,
    application: row.application || '',
    shared: Boolean(+String(row.shared || 0)),
    expectedHours: Number(row.expectedHours || 0),
    path: row.path,
    issuer: row.issuer || ''
  });
  editor.value?.showModal();
}
async function save(clear: boolean) {
  if (saving.value || (clear && !window.confirm('确认解除当前关联？历史请求记录将保留。'))) return;
  saving.value = true;
  saveError.value = '';
  const data =
    target.value === 'source'
      ? { ip: draft.ip, application: clear ? '' : draft.application, shared: !clear && draft.shared, expectedHours: clear ? 0 : draft.expectedHours }
      : { path: draft.path, issuer: clear ? '' : draft.issuer };
  try {
    await saveCrlAssociation(target.value, data);
    editor.value?.close();
    query.state = '';
    query.ca = '';
    search();
  } catch {
    saveError.value = '保存失败，请检查编辑权限及填写内容。';
  } finally {
    saving.value = false;
  }
}
onMounted(() => {
  panel.value?.showModal();
  void load();
  timer = setInterval(() => {
    if (!document.hidden && !busy.value && !editor.value?.open) void load();
  }, 60000);
});
onBeforeUnmount(() => {
  generation++;
  clearInterval(timer);
});
</script>

<style scoped>
.crl-panel,
.editor {
  color: var(--el-text-color-primary, #17283c);
  background: var(--el-bg-color, #fff);
  border: 1px solid var(--el-border-color, #dde3ec);
  padding: 0;
  border-radius: 12px;
  margin: auto;
  box-shadow: 0 16px 60px #0c25431f;
  font:
    14px/1.55 system-ui,
    sans-serif;
}
.crl-panel {
  width: min(1380px, 96vw);
  height: min(850px, 92vh);
  max-width: 96vw;
  max-height: 92vh;
}
.crl-panel[open] {
  display: flex;
  flex-direction: column;
}
dialog::backdrop {
  background: #10243960;
}
header,
.filters,
nav,
footer,
.metrics,
.trend div {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  justify-content: space-between;
  padding: 18px 24px;
  border-bottom: 1px solid var(--el-border-color-lighter, #ebeff5);
}
h2,
h3,
p {
  margin: 0;
}
h2 {
  font-size: 20px;
}
p,
small {
  color: var(--el-text-color-secondary, #65758b);
  font-size: 13px;
}
p {
  margin: 12px 0;
  overflow-wrap: anywhere;
}
small {
  display: block;
}
.scroll {
  overflow: auto;
  padding: 20px 24px 28px;
  flex: 1;
}
.filters {
  flex-wrap: wrap;
}
.filters small {
  margin-left: auto;
}
input,
select,
button {
  box-sizing: border-box;
  background: transparent;
  border-radius: 6px;
  border: 1px solid var(--el-border-color, #d9e1eb);
  font: inherit;
  color: inherit;
  padding: 6px 12px;
  max-width: 100%;
}
option {
  background: var(--el-bg-color, #fff);
}
button,
summary {
  cursor: pointer;
}
button:hover,
.link,
nav button[aria-pressed='true'] {
  color: var(--el-color-primary, #246acc);
}
.primary,
.primary:hover {
  background: var(--el-color-primary, #246acc);
  color: white;
  border-color: transparent;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
.close {
  font-size: 26px;
  border: none;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  padding: 20px 0;
}
.metrics div {
  padding-left: 16px;
  border-left: 2px solid var(--el-border-color-light, #e0e9f1);
}
.metrics div:first-child {
  border-color: var(--el-color-primary, #246acc);
}
.metrics span {
  font-size: 13px;
  color: var(--el-text-color-regular, #536479);
}
.metrics strong {
  display: block;
  font-size: 24px;
  font-variant-numeric: tabular-nums;
}
.red,
.warning,
b {
  color: var(--el-color-danger, #bc3636);
}
.trend {
  padding: 10px 14px;
  border-radius: 6px;
  background: var(--el-fill-color-light, #f4f7fb);
  font-size: 13px;
}
.trend div {
  display: grid;
  grid-template-columns: 100px 1fr minmax(150px, auto);
  margin-top: 6px;
}
.trend i {
  background: var(--el-color-primary, #246acc);
  height: 8px;
  border-radius: 3px;
}
nav {
  margin: 12px 0;
  border-bottom: 1px solid var(--el-border-color-light, #e6eaf1);
  gap: 16px;
}
nav button {
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: 10px 0;
}
nav button[aria-pressed='true'] {
  border-bottom-color: currentColor;
  font-weight: 600;
}
.table-wrap {
  overflow: auto;
}
table {
  border-collapse: collapse;
  font: inherit;
  width: 100%;
  text-align: left;
  font-variant-numeric: tabular-nums;
}
td,
th {
  border-bottom: 1px solid var(--el-border-color-lighter, #e8edf3);
  padding: 11px 10px;
  white-space: nowrap;
}
th {
  background: var(--el-fill-color-light, #f4f7fb);
  font-size: 13px;
  font-weight: 600;
}
td small,
.agent {
  max-width: 270px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.link {
  border: 0;
  padding: 3px 5px 3px 0;
}
.empty {
  text-align: center;
  padding: 44px 0;
}
footer {
  justify-content: flex-end;
  margin-top: 16px;
}
.editor {
  padding: 22px;
  width: min(450px, 90vw);
}
.editor label {
  display: block;
  margin: 12px 0;
}
.editor input:not([type='checkbox']) {
  display: block;
  width: 100%;
  margin-top: 4px;
}
@media (max-width: 860px) {
  .metrics {
    grid-template-columns: repeat(3, 1fr);
  }
  .scroll,
  header {
    padding: 14px;
  }
  .filters > * {
    flex: 1 1 auto;
  }
  .filters select {
    max-width: 60vw;
  }
  .metrics strong {
    font-size: 20px;
  }
  nav {
    gap: 12px;
  }
}
</style>
