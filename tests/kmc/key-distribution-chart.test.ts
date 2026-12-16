// @vitest-environment node

import * as echarts from 'echarts';
import { describe, expect, it } from 'vitest';
import { createKeyDistributionOption, normalizeKeyDistribution } from '@/utils/kmc/key-distribution-chart';

const renderLabels = (labels: string[], distribution: Record<string, number>, width: number) => {
  const chart = echarts.init(null, undefined, { renderer: 'svg', ssr: true, width, height: 220 });
  try {
    chart.setOption(createKeyDistributionOption(labels, distribution));
    return Array.from(chart.renderToSVGString().matchAll(/<text[^>]*>([^<]*)<\/text>/g), ([, label]) => label);
  } finally {
    chart.dispose();
  }
};

describe('KMC 密钥库分布图', () => {
  it('合并同一 RSA 位数的历史标签并保留各组总数', () => {
    expect(normalizeKeyDistribution({ 'RSA 2048': 20, 'RSA2048 2048': 500, RSA2048: '3', 'RSA4096 4096': 2, 'SM2 256': 5 })).toEqual({
      'RSA 2048': 523,
      'RSA 4096': 2,
      'SM2 256': 5
    });
  });

  it.each([390, 266])('在 %ipx 宽度下显示所有分类及整数刻度', (width) => {
    const algorithms = ['RSA 1024', 'RSA 2048', 'RSA 3072', 'RSA 4096', 'RSA 8192', 'SM2 256'];
    const labels = renderLabels(algorithms, { 'RSA 1024': 1 }, width);

    expect(labels).toEqual(expect.arrayContaining([...algorithms, '0', '1']));
    expect(labels).not.toContain('0.2');
    expect(labels.filter((label) => label === '0')).toHaveLength(1);
  });

  it('格式化较大的计数并显示空状态', () => {
    expect(renderLabels(['RSA 2048'], { 'RSA 2048': 20496 }, 266)).toContain('20,496');
    expect(renderLabels([], {}, 266)).toEqual(['暂无数据']);
  });

  it('保留其他库已有的分类，当前库没有密钥时不重复标注零', () => {
    const labels = renderLabels(['RSA 2048', 'SM2 256'], {}, 266);
    expect(labels).toEqual(expect.arrayContaining(['RSA 2048', 'SM2 256', '0']));
    expect(labels.filter((label) => label === '0')).toHaveLength(1);
  });
});
