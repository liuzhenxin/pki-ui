import { defineStore } from 'pinia';
import router, { constantRoutes, dynamicRoutes } from '@/router';
import store from '@/store';
import { getInitRouters, getRouters } from '@/api/menu';
import auth from '@/plugins/auth';
import { RouteRecordRaw } from 'vue-router';
import Layout from '@/layout/index.vue';
import sidebarIcons from '@/components/IconSelect/requireIcons';
import ParentView from '@/components/ParentView/index.vue';
import InnerLink from '@/layout/components/InnerLink/index.vue';
import { ref } from 'vue';
import { createCustomNameComponent } from '@/utils/createCustomNameComponent';
import { Result } from '@/api/types';
import { useUserStore } from '@/store/modules/user';
import { isSvsProduct, svsRoutes } from '@/utils/svsNavigation';
import { isHsmProduct, buildHsmRoutes } from '@/utils/hsmNavigation';
import { buildOcspNavigation } from '@/utils/ocspNavigation';
import { groupFawvwEmployeeNavigation, isRaApplicantDirectory, isRaDepartmentDirectory } from '@/utils/fawvwEmployeeNavigation';

// 匹配views里面所有的.vue文件
const modules = ['7', '9'].includes(import.meta.env.VITE_APP_TENANT_IDS) ? {} : import.meta.glob('./../../views/**/*.vue');
export const usePermissionStore = defineStore('permission', () => {
  const routes = ref<RouteRecordRaw[]>([]);
  const addRoutes = ref<RouteRecordRaw[]>([]);
  const defaultRoutes = ref<RouteRecordRaw[]>([]);
  const topbarRouters = ref<RouteRecordRaw[]>([]);
  const sidebarRouters = ref<RouteRecordRaw[]>([]);

  const getRoutes = (): RouteRecordRaw[] => {
    return routes.value as RouteRecordRaw[];
  };
  const getDefaultRoutes = (): RouteRecordRaw[] => {
    return defaultRoutes.value as RouteRecordRaw[];
  };
  const getSidebarRoutes = (): RouteRecordRaw[] => {
    return sidebarRouters.value as RouteRecordRaw[];
  };
  const getTopbarRoutes = (): RouteRecordRaw[] => {
    return topbarRouters.value as RouteRecordRaw[];
  };

  const setRoutes = (newRoutes: RouteRecordRaw[]): void => {
    addRoutes.value = newRoutes;
    routes.value = constantRoutes.concat(newRoutes);
  };
  const setDefaultRoutes = (routes: RouteRecordRaw[]): void => {
    defaultRoutes.value = constantRoutes.concat(routes);
  };
  const setTopbarRoutes = (routes: RouteRecordRaw[]): void => {
    topbarRouters.value = routes;
  };
  const setSidebarRouters = (routes: RouteRecordRaw[]): void => {
    sidebarRouters.value = routes;
  };
  const generateRoutes = async (): Promise<RouteRecordRaw[]> => {
    if (isSvsProduct() || isHsmProduct()) {
      const productRoutes = isHsmProduct() ? buildHsmRoutes((permission) => auth.hasPermi(permission)) : await svsRoutes();
      setRoutes(productRoutes);
      setSidebarRouters(productRoutes);
      setDefaultRoutes(productRoutes);
      setTopbarRoutes(productRoutes);
      return productRoutes;
    }
    const res = await getRouters({ types: ['M', 'C'] });
    const { data } = res;
    const sourceRoutes = filterFawvwAdminRoutes(removeRetiredKmcRoutes(JSON.parse(JSON.stringify(data))));
    const sdata = JSON.parse(JSON.stringify(sourceRoutes));
    const rdata = JSON.parse(JSON.stringify(sourceRoutes));
    const defaultData = JSON.parse(JSON.stringify(sourceRoutes));
    const sidebarRoutes = filterAsyncRouter(
      buildOcspNavigation(groupFawvwEmployeeNavigation(orderFawvwCertBusinessMenu(sdata)), auth.hasPermi('ocsp:monitoring'))
    );
    const rewriteRoutes = filterAsyncRouter(rdata, undefined, true);
    const defaultRoutes = filterAsyncRouter(groupFawvwEmployeeNavigation(defaultData));
    const asyncRoutes = filterDynamicRoutes(dynamicRoutes);
    asyncRoutes.forEach((route) => {
      router.addRoute(route);
    });
    setRoutes(rewriteRoutes);
    setSidebarRouters(constantRoutes.concat(sidebarRoutes));
    setDefaultRoutes(sidebarRoutes);
    setTopbarRoutes(defaultRoutes);
    // 路由name重复检查
    duplicateRouteChecker(asyncRoutes, sidebarRoutes);
    return new Promise<RouteRecordRaw[]>((resolve) => resolve(rewriteRoutes));
  };

  const generateInitRoutes = async (): Promise<RouteRecordRaw[]> => {
    if (isSvsProduct() || isHsmProduct()) return generateRoutes();
    const res = await getInitRouters({ types: ['M', 'C'] });
    // const { data } = res.data;
    const sourceRoutes = filterFawvwAdminRoutes(removeRetiredKmcRoutes(JSON.parse(JSON.stringify(res.data))));
    const sdata = JSON.parse(JSON.stringify(sourceRoutes));
    const rdata = JSON.parse(JSON.stringify(sourceRoutes));
    const defaultData = JSON.parse(JSON.stringify(sourceRoutes));
    const sidebarRoutes = filterAsyncRouter(buildOcspNavigation(groupFawvwEmployeeNavigation(orderFawvwCertBusinessMenu(sdata)), false));
    const rewriteRoutes = filterAsyncRouter(rdata, undefined, true);
    const defaultRoutes = filterAsyncRouter(groupFawvwEmployeeNavigation(defaultData));
    const asyncRoutes = filterDynamicRoutes(dynamicRoutes);
    asyncRoutes.forEach((route) => {
      router.addRoute(route);
    });
    setRoutes(rewriteRoutes);
    setSidebarRouters(constantRoutes.concat(sidebarRoutes));
    setDefaultRoutes(sidebarRoutes);
    setTopbarRoutes(defaultRoutes);
    // 路由name重复检查
    duplicateRouteChecker(asyncRoutes, sidebarRoutes);
    return new Promise<RouteRecordRaw[]>((resolve) => resolve(rewriteRoutes));
  };

  /**
   * 遍历后台传来的路由字符串，转换为组件对象
   * @param asyncRouterMap 后台传来的路由字符串
   * @param lastRouter 上一级路由
   * @param type 是否是重写路由
   */
  const filterAsyncRouter = (asyncRouterMap: RouteRecordRaw[], lastRouter?: RouteRecordRaw, type = false): RouteRecordRaw[] => {
    return asyncRouterMap.filter((route) => {
      // Ensure top-level route paths start with '/' as required by Vue Router
      if (!lastRouter && route.path && !route.path.startsWith('/')) {
        route.path = '/' + route.path;
      }
      if (type && route.children) {
        route.children = filterChildren(route.children, undefined);
      }
      // Layout ParentView 组件特殊处理
      if (route.component?.toString() === 'Layout') {
        route.component = Layout;
      } else if (route.component?.toString() === 'ParentView') {
        route.component = ParentView;
      } else if (route.component?.toString() === 'InnerLink') {
        route.component = InnerLink;
      } else {
        const view = String(route.component ?? '');
        if (view.startsWith('ra/')) {
          route.meta = { ...route.meta, raWorkspace: true };
        }
        if (view.replace(/\/index$/, '') === 'ra/public-cert') {
          route.meta = { ...route.meta, title: '录入证书管理' };
        }
        if (view.replace(/\/index$/, '') === 'ra/audit') {
          route.meta = { ...route.meta, raAuditorManagement: true };
        }
        if ((view.replace(/\/index$/, '') === 'ops/alert' || route.path === '/ops/alert') && !sidebarIcons.includes(route.meta?.icon ?? '')) {
          route.meta = { ...route.meta, icon: 'bell' };
        }
        if (isRaApplicantDirectory(route.component)) route.meta = { ...route.meta, fawvwApplicantDirectory: true };
        if (isRaDepartmentDirectory(route.component)) route.meta = { ...route.meta, fawvwDepartmentDirectory: true };
        route.component = loadView(route.component, route.name as string);
      }
      if (route.children != null && route.children && route.children.length) {
        route.children = filterAsyncRouter(route.children, route, type);
      } else {
        delete route.children;
        delete route.redirect;
      }
      return true;
    });
  };
  const filterChildren = (childrenMap: RouteRecordRaw[], lastRouter?: RouteRecordRaw): RouteRecordRaw[] => {
    let children: RouteRecordRaw[] = [];
    childrenMap.forEach((el) => {
      el.path = lastRouter ? lastRouter.path + '/' + el.path : el.path;
      if (el.children && el.children.length && el.component?.toString() === 'ParentView') {
        children = children.concat(filterChildren(el.children, el));
      } else {
        children.push(el);
      }
    });
    return children;
  };
  return {
    routes,
    topbarRouters,
    sidebarRouters,
    defaultRoutes,

    getRoutes,
    getDefaultRoutes,
    getSidebarRoutes,
    getTopbarRoutes,

    setRoutes,
    generateRoutes,
    generateInitRoutes,
    setSidebarRouters
  };
});

// 动态路由遍历，验证是否具备权限
export const filterDynamicRoutes = (routes: RouteRecordRaw[]) => {
  const res: RouteRecordRaw[] = [];
  routes.forEach((route) => {
    if (route.permissions) {
      if (auth.hasPermiOr(route.permissions)) {
        res.push(route);
      }
    } else if (route.roles) {
      if (auth.hasRoleOr(route.roles)) {
        res.push(route);
      }
    }
  });
  return res;
};

export const loadView = (view: any, name: string) => {
  let res;
  const viewStr = String(view ?? '');
  for (const path in modules) {
    const viewsIndex = path.indexOf('/views/');
    let dir = path.substring(viewsIndex + 7);
    dir = dir.substring(0, dir.lastIndexOf('.vue'));
    // 精确匹配 或 双向去除 /index 后缀匹配
    if (dir === viewStr || dir.replace(/\/index$/, '') === viewStr || dir === viewStr.replace(/\/index$/, '')) {
      res = createCustomNameComponent(modules[path], { name });
      return res;
    }
  }
  return res;
};

const isRetiredKmcRoute = (route: RouteRecordRaw): boolean => {
  const rawRoute = route as any;
  const path = String(rawRoute.path ?? '');
  const component = String(rawRoute.component ?? '');
  return path === 'kmc-key-recovery' || path === '/kmc-key-recovery' || component === 'kmc/judge/recover/index';
};

const removeRetiredKmcRoutes = (routes: RouteRecordRaw[]): RouteRecordRaw[] => {
  return routes
    .filter((route) => !isRetiredKmcRoute(route))
    .map((route) => {
      if (route.children?.length) {
        route.children = removeRetiredKmcRoutes(route.children);
      }
      return route;
    });
};

const FAWVW_ADMIN_HIDDEN_PATHS = new Set(['ra-cert-management', '/ra-cert-management', 'ra-employees', '/ra-employees']);

const orderFawvwCertBusinessMenu = (routes: RouteRecordRaw[]): RouteRecordRaw[] => {
  const children = routes.find((route) => route.path === '/ra-certificate' || route.path === 'ra-certificate')?.children;
  if (!children) return routes;

  const apply = children.find((route) => /^(?:\/ra-certificate\/|\/)?ra-cert-apply$/.test(route.path));
  const issueIndex = children.findIndex((route) => /^ra\/issue(?:\/index)?$/.test(String(route.component ?? '')));
  if (!apply || issueIndex < 0) return routes;

  const [issue] = children.splice(issueIndex, 1);
  children.splice(children.indexOf(apply) + 1, 0, issue);
  return routes;
};

const isFawvwAdminHiddenRoute = (route: RouteRecordRaw): boolean => {
  const rawRoute = route as any;
  return FAWVW_ADMIN_HIDDEN_PATHS.has(String(rawRoute.path ?? ''));
};

const filterFawvwAdminRoutes = (routes: RouteRecordRaw[]): RouteRecordRaw[] => {
  const userStore = useUserStore();
  if (userStore.name !== 'admin') {
    return routes;
  }
  return routes
    .filter((route) => !isFawvwAdminHiddenRoute(route))
    .map((route) => {
      if (route.children?.length) {
        route.children = filterFawvwAdminRoutes(route.children);
      }
      return route;
    });
};

// 非setup
export const usePermissionStoreHook = () => {
  return usePermissionStore(store);
};

interface Route {
  name?: string | symbol;
  path: string;
  children?: Route[];
}

/**
 * 检查路由name是否重复
 * @param localRoutes 本地路由
 * @param routes 动态路由
 */
function duplicateRouteChecker(localRoutes: Route[], routes: Route[]) {
  // 展平
  function flatRoutes(routes: Route[]) {
    const res: Route[] = [];
    routes.forEach((route) => {
      if (route.children) {
        res.push(...flatRoutes(route.children));
      } else {
        res.push(route);
      }
    });
    return res;
  }

  const allRoutes = flatRoutes([...localRoutes, ...routes]);

  const nameList: string[] = [];
  allRoutes.forEach((route) => {
    if (route.name) {
      const name = route.name.toString();
      if (name && nameList.includes(name)) {
        const message = `路由名称: [${name}] 重复, 会造成 404`;
        console.error(message);
        ElNotification({
          title: '路由名称重复',
          message,
          type: 'error'
        });
        return;
      }
      nameList.push(name);
    }
  });
}
