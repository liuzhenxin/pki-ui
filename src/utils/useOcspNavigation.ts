import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { usePermissionStore } from '@/store/modules/permission';
import type { RouteRecordRaw } from 'vue-router';
export const useOcspNavigation = () => {
  const router = useRouter();
  const permissions = usePermissionStore();
  const entries = computed(() => {
    const result: Array<{ title: string; path: string }> = [];
    const walk = (routes: RouteRecordRaw[], base = '') => {
      for (const route of routes) {
        if (route.hidden) continue;
        const path = !route.path ? base : route.path.startsWith('/') ? route.path : (base + '/' + route.path).replace(/\/+/g, '/');
        if (route.children?.length) walk(route.children, path);
        else if (route.meta?.title) result.push({ title: String(route.meta.title), path });
      }
    };
    walk(permissions.getSidebarRoutes());
    return result;
  });
  const findEntry = (title: string) => entries.value.find((entry) => entry.title === title);
  const openEntry = (title: string, query?: Record<string, string>) => {
    const entry = findEntry(title);
    if (entry) void router.push(query ? { path: entry.path, query } : entry.path);
  };
  return { findEntry, openEntry };
};
