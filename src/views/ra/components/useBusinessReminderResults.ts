import { onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue';
import { getBusinessReminderResults, type BusinessReminderResult } from '@/api/ra/businessNoticeSettings';

export function useBusinessReminderResults(
  module: 'intranet' | 'public',
  visibleIds: () => (string | number)[],
  enabled: () => boolean = () => true
) {
  const reminderResults = ref<Record<string, BusinessReminderResult>>({});
  const reminderResultsFailed = ref(false);
  let active = true;
  let inFlight = false;
  let queued = false;
  let version = 0;
  let lastDiscovery = 0;
  let hasSuccessfulResult = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function refreshReminderResults(pendingOnly = false) {
    clearTimeout(timer);
    const discover = !pendingOnly || Date.now() - lastDiscovery >= 30000;
    const ids = enabled() ? visibleIds().filter((id) => discover || reminderResults.value[String(id)] === 'PENDING') : [];
    if (!active || !ids.length) return;
    if (inFlight) {
      queued = true;
      return;
    }
    inFlight = true;
    const requestVersion = version;
    let failed = false;
    try {
      const response = await getBusinessReminderResults(module, ids);
      if (requestVersion !== version) return;
      const latest = response.data || {};
      if (discover) {
        lastDiscovery = Date.now();
        reminderResults.value = latest;
      } else {
        const results = { ...reminderResults.value };
        for (const id of ids) {
          const status = latest[String(id)];
          if (status) results[String(id)] = status;
          else delete results[String(id)];
        }
        reminderResults.value = results;
      }
      hasSuccessfulResult = true;
      reminderResultsFailed.value = false;
    } catch {
      failed = true;
      if (requestVersion === version && !hasSuccessfulResult) reminderResultsFailed.value = true;
    } finally {
      inFlight = false;
      const refreshQueued = queued;
      queued = false;
      if (refreshQueued && (!failed || requestVersion !== version)) {
        void refreshReminderResults();
      } else if (active && requestVersion === version) {
        const pending = !failed && Object.values(reminderResults.value).includes('PENDING');
        timer = setTimeout(() => void refreshReminderResults(pending), pending ? 5000 : 30000);
      }
    }
  }

  watch(
    () => (enabled() ? visibleIds().map(String).join(',') : ''),
    () => {
      version++;
      hasSuccessfulResult = false;
      reminderResults.value = {};
      reminderResultsFailed.value = false;
      void refreshReminderResults();
    },
    { immediate: true }
  );

  function stop() {
    active = false;
    queued = false;
    version++;
    clearTimeout(timer);
  }
  onDeactivated(stop);
  onBeforeUnmount(stop);
  onActivated(() => {
    if (active) return;
    active = true;
    void refreshReminderResults();
  });

  return { reminderResults, reminderResultsFailed, refreshReminderResults };
}
