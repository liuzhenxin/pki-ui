import { createApp, defineAsyncComponent, defineComponent, getCurrentInstance, h, nextTick, reactive, ref, toRefs } from 'vue';
import ElementPlus, { ElMessage } from 'element-plus';
import { useStorage } from '@vueuse/core';
import 'element-plus/dist/index.css';
import UserManagement from '../../../src/components/ApplicationUserManagement/index.vue';
import UserEntry from '../../../src/components/ApplicationUserManagement/ApplicationUserEntry.vue';
import RoleManagement from '../../../src/components/ApplicationRoleManagement/index.vue';
import Installation from '../../../src/components/ApplicationInstallation/index.vue';
import CaAuditEntry from '../../../src/views/ca/audit/index.vue';
import KmcAuditEntry from '../../../src/views/kmc/audit/index.vue';
const Legacy = defineComponent({ render: () => h('p', 'LEGACY_ONLY') });
const surface = new URLSearchParams(location.search).get('surface');
const KmcBizEntry = defineAsyncComponent(() => import('../../../src/views/kmc/admin/biz/index.vue'));
const app = createApp(
  defineComponent({
    render: () =>
      surface === 'ca-audit'
        ? h(CaAuditEntry)
        : surface === 'kmc-audit'
          ? h(KmcAuditEntry)
          : surface === 'role'
            ? h(RoleManagement)
            : surface === 'installation'
              ? h(Installation)
              : surface === 'entry'
                ? h(UserEntry, { legacyComponent: Legacy })
                : surface === 'kmc-biz'
                  ? h(KmcBizEntry)
                  : h(UserManagement)
  })
);
app.use(ElementPlus);
if (surface === 'kmc-biz') {
  Object.assign(globalThis, { getCurrentInstance, nextTick, reactive, ref, toRefs });
  Object.assign(app.config.globalProperties, {
    useDict: () => reactive({ sys_common_status: [] }),
    addDateRange: (query: unknown) => query,
    parseTime: () => ''
  });
  app.directive('hasPermi', {});
  app.component('RightToolbar', () => null);
}
// The KMC legacy dialog uses the platform's auto-import and global plugins.
Object.assign(globalThis, { useStorage });
Object.assign(app.config.globalProperties, { animate: { searchAnimate: {} }, $modal: { msgSuccess: ElMessage.success } });
app.component(
  'Pagination',
  defineComponent({
    props: ['total'],
    render() {
      return h('span', { 'data-testid': 'pagination' }, '总数 ' + this.total);
    }
  })
);
app.mount('#app');
