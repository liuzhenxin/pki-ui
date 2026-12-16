export function hasRootCertificatePolicy(extensions: unknown): boolean {
  return (
    Array.isArray(extensions) &&
    extensions.some(
      (extension) =>
        extension?.type === 'CertificatePolicies' &&
        Array.isArray(extension.certificatePolicies?.certificatePolicyInformations) &&
        extension.certificatePolicies.certificatePolicyInformations.some((policy: unknown) => policy !== null && typeof policy === 'object')
    )
  );
}
