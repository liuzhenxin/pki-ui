import type { RaCertIssue } from '@/api/ra/certIssue';

export function resolveIssueKeyOptions(options: RaCertIssue['generatedKeyOptions'], rsaKmcSizes?: readonly number[]) {
  const algorithm = options?.algorithm;
  if (!options || !algorithm || (rsaKmcSizes && algorithm !== 'RSA')) return { choices: [], defaultSize: undefined };

  const sizes = options.sizes.filter((size) => !rsaKmcSizes || rsaKmcSizes.includes(size));
  const choices = sizes.map((size) => ({
    label: algorithm === 'SM2' ? 'SM2' : `RSA ${size}`,
    keyAlgorithm: algorithm,
    keySize: size
  }));
  const preferred = algorithm === 'RSA' ? [2048, 4096, options.defaultSize] : [options.defaultSize];
  const defaultSize = preferred.find((size) => size != null && sizes.includes(size)) ?? sizes[sizes.length - 1];
  return { choices, defaultSize };
}
