import { describe, expect, it } from 'vitest';
import { resolveIssueKeyOptions } from '../../src/utils/raIssueKeyOptions';
import { rsaKmcKeyRequest, rsaKmcKeySizes } from '../../src/utils/raKmcKeyRequest';

describe('standard RA signing key options', () => {
  it.each([
    [[2048, 3072, 4096], 3072, 2048],
    [[3072, 4096], 3072, 4096],
    [[3072], undefined, 3072],
    [[3072, 8192], 3072, 3072],
    [[3072, 8192], undefined, 8192],
    [[], 2048, undefined]
  ])('uses the permitted RSA sizes %j and the configured default %s', (sizes, defaultSize, expectedDefault) => {
    const result = resolveIssueKeyOptions({ algorithm: 'RSA', sizes, defaultSize });
    expect(result.choices.map((choice) => choice.label)).toEqual(sizes.map((size) => `RSA ${size}`));
    expect(result.defaultSize).toBe(expectedDefault);
  });

  it('displays SM2 while retaining the actual size in the request', () => {
    expect(resolveIssueKeyOptions({ algorithm: 'SM2', sizes: [256], defaultSize: 256 })).toEqual({
      choices: [{ label: 'SM2', keyAlgorithm: 'SM2', keySize: 256 }],
      defaultSize: 256
    });
  });

  it('intersects RSA KMC candidates with issuer and template options and uses the chosen request size', () => {
    const profile = '{"keyAlgorithms":["RSA-2048","RSA-3072","RSA-4096"]}';
    const { choices, defaultSize } = resolveIssueKeyOptions({ algorithm: 'RSA', sizes: [3072, 4096], defaultSize: 3072 }, rsaKmcKeySizes(profile));
    expect(choices).toEqual([{ label: 'RSA 4096', keyAlgorithm: 'RSA', keySize: 4096 }]);
    expect(defaultSize).toBe(4096);
    expect(rsaKmcKeyRequest(profile, choices[0].keySize)).toEqual({ keyAlgorithm: 'RSA', keySize: 4096 });
  });

  it('cannot synthesize a KMC option for an empty or mismatched CA policy', () => {
    expect(resolveIssueKeyOptions(undefined, [2048, 4096]).choices).toEqual([]);
    expect(resolveIssueKeyOptions({ algorithm: 'SM2', sizes: [256] }, [2048, 4096]).choices).toEqual([]);
    expect(resolveIssueKeyOptions({ algorithm: 'RSA', sizes: [3072] }, [2048, 4096]).choices).toEqual([]);
  });
});
