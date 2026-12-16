import type { EChartsOption } from 'echarts';

const formatCount = new Intl.NumberFormat('zh-CN').format;

export const normalizeKeyDistribution = (distribution?: Record<string, unknown> | null): Record<string, number> => {
  const counts = new Map<string, number>();
  for (const [key, count] of Object.entries(distribution ?? {})) {
    // 旧数据可能在 key_type 中已包含位数，统计接口还会拼接 key_bits。
    const label = key.replace(/^RSA\s*(\d+)(?:\s+\1)?$/i, 'RSA $1');
    counts.set(label, (counts.get(label) ?? 0) + Number(count || 0));
  }
  return Object.fromEntries(counts);
};

export const createKeyDistributionOption = (labels: string[], distribution: Record<string, number>): EChartsOption => {
  if (labels.length === 0) {
    return {
      title: {
        text: '暂无数据',
        left: 'center',
        top: 'middle',
        textStyle: { color: '#909399', fontWeight: 'normal', fontSize: 14 }
      }
    };
  }

  const values = labels.map((label) => distribution[label] ?? 0);
  const maxCount = values.reduce((max, value) => Math.max(max, value), 0);
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true, valueFormatter: (value) => formatCount(Number(value)) },
    grid: { left: 8, right: formatCount(maxCount).length * 8 + 8, top: 8, bottom: 8, containLabel: true },
    xAxis: {
      type: 'value',
      minInterval: 1,
      splitNumber: 3,
      axisLabel: { hideOverlap: true, formatter: (value: number) => formatCount(value) }
    },
    yAxis: {
      type: 'category',
      data: labels,
      inverse: true,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { interval: 0, width: 96, overflow: 'truncate' }
    },
    series: [
      {
        name: '数量',
        type: 'bar',
        barMaxWidth: 16,
        data: values,
        itemStyle: { color: '#409eff', borderRadius: [0, 3, 3, 0] },
        label: {
          show: true,
          position: 'right',
          formatter: ({ value }) => (value ? formatCount(Number(value)) : '')
        }
      }
    ]
  };
};
