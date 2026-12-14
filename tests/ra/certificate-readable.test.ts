import forge from 'node-forge';
import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it } from 'vitest';
import { readIssuedCertificateValidity } from '@/utils/raIssuedCertificateValidity';
import X509Cert from '@/components/X509Cert/index.vue';
import { formatCertificate, readCertificateIdentity } from '@/components/X509Cert/formatCertificate';

it('renders the actual serial number, validity and RSA bit length in the readable certificate view', async () => {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '70db28';
  cert.validity.notBefore = new Date('2018-11-11T02:11:22Z');
  cert.validity.notAfter = new Date('2042-10-28T02:33:47Z');
  cert.setIssuer([{ name: 'commonName', value: 'Test CA' }]);
  cert.setSubject([{ name: 'commonName', value: 'Test Site' }]);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const pem = forge.pki.certificateToPem(cert);
  expect(readIssuedCertificateValidity(pem)).toEqual({
    notBefore: new Date('2018-11-11T02:11:22Z'),
    notAfter: new Date('2042-10-28T02:33:47Z')
  });
  expect(readIssuedCertificateValidity(undefined)).toEqual({});
  const view = await renderToString(
    createSSRApp({
      render: () => h(X509Cert, { certPem: pem })
    })
  );
  expect(view).toContain('Certificate:');
  expect(view).toContain('70:db:28');
  expect(view).toContain('Signature Algorithm: SHA256withRSA');
  expect(view).toContain('Issuer: CN = Test CA');
  expect(view).toContain('Subject: CN = Test Site');
  expect(view).toContain('Nov 11 02:11:22 2018 GMT');
  expect(view).toContain('Oct 28 02:33:47 2042 GMT');
  expect(view).toContain('Public Key Algorithm: rsaEncryption');
  expect(view).toContain('Public-Key: (2048 bit)');
  expect(view).toContain('Exponent: 65537');
  expect(view).not.toContain('X509v3 extensions:');
  const x509 = new X509Certificate(pem);
  expect(view).toContain('SHA-1 Fingerprint: ' + x509.fingerprint);
  expect(view).toContain('SHA-256 Fingerprint: ' + x509.fingerprint256);
  const signature = view.match(/Signature Algorithm: SHA256withRSA\n([\s:a-f0-9]+)\n    SHA-1/)?.[1];
  expect(signature?.replace(/[\s:]/g, '')).toBe(forge.util.bytesToHex(cert.signature));
  expect(readCertificateIdentity(pem)?.subjectAlternativeNames).toEqual([]);
});

it('shows a certificate containing only an unknown extension', () => {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.setSubject([{ name: 'commonName', value: 'Unknown extension test' }]);
  cert.setIssuer(cert.subject.attributes);
  cert.setExtensions([{ id: '1.2.3.4.99', value: forge.util.hexToBytes('04030102ff') }]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const view = formatCertificate(forge.pki.certificateToPem(cert));
  expect(view).toContain('1.2.3.4.99:\n                DER: 04:03:01:02:ff');
  expect(view).not.toContain('X509v3 Basic Constraints:');
});

it('renders every SM2 extension from the OpenSSL fixture, including uncommon SAN types and unknown extensions', () => {
  const pem = readFileSync(new URL('fixtures/sm2-certificate-details.pem', import.meta.url), 'utf8');
  const view = formatCertificate(pem);
  const x509 = new X509Certificate(pem);
  const names = [
    'RFC822 Name=alpha@example.test',
    'RFC822 Name=beta@example.test',
    'DNS Name=www.example.test',
    'DNS Name=mail.example.test',
    'IP Address=192.168.1.100',
    'IP Address=2001:db8::1',
    'URI=https://example.test',
    'Registered ID=1.2.3.4.54',
    'Directory Name=CN = Alternative Name',
    'Other Name=1.3.6.1.4.1.311.20.2.3: tester@example.test'
  ];
  expect(readCertificateIdentity(pem)).toEqual({
    sha1: x509.fingerprint.replaceAll(':', '').toLowerCase(),
    sha256: x509.fingerprint256.replaceAll(':', '').toLowerCase(),
    subjectAlternativeNames: names
  });
  const fields = [
    'Signature Algorithm: sm2sign_with_sm3',
    'Public Key Algorithm: SM2',
    'Public-Key: (256 bit)',
    'ASN1 OID: SM2',
    'X509v3 Basic Constraints: critical\n                Subject Type=CA\n                Path Length Constraint=0',
    'X509v3 Key Usage: critical\n                digitalSignature, keyCertSign, cRLSign',
    'emailProtection, serverAuth, 1.2.3.4.51',
    'X509v3 Subject Key Identifier:',
    'X509v3 Authority Key Identifier:',
    'keyid:',
    'Issuer:\n                  Directory Name=CN = FAW X509 SM2 test root, O = Test Fixtures',
    'Serial Number: 01:01',
    'DNS Name=issuer.example.test',
    'DNS Name=mirror.example.test',
    'OCSP - URI=http://ocsp.example.test',
    'CA Issuers - URI=http://ca.example.test/issuer.cer',
    'URI=http://ca.example.test/one.crl',
    'URI=http://ca.example.test/two.crl',
    'Policy: 1.2.3.4.50',
    'CPS: https://example.test/cps',
    'Policy: 1.2.3.4.52',
    'Permitted:\n                  DNS Name=.example.test',
    'Excluded:\n                  IP Address=192.168.0.0/16',
    '1.2.3.4.53: critical\n                DER: 04:03:01:02:ff',
    ...names
  ];
  for (const field of fields) expect(view).toContain(field);
  expect(view).not.toMatch(/\b(?:undefined|null)\b/i);
});

it.each([
  ['3000', 'End Entity', 'None'],
  ['3003010100', 'End Entity', 'None'],
  ['30030101ff', 'CA', 'None'],
  ['30060101ff020103', 'CA', '3']
])('renders basic constraints directly from DER %s', (value, type, path) => {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.setSubject([{ name: 'commonName', value: 'test' }]);
  cert.setIssuer(cert.subject.attributes);
  cert.setExtensions([
    { id: '2.5.29.19', critical: true, value: forge.util.hexToBytes(value) },
    { id: '2.5.29.17', value: forge.util.hexToBytes('3015a3023000a50fa10d0c0b5465737420506572736f6e') }
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const text = formatCertificate(forge.pki.certificateToPem(cert));
  expect(text).toContain(`Subject Type=${type}\n                Path Length Constraint=${path}`);
  expect(text).toContain('X.400 Address=DER: a3:02:30:00');
  expect(text).toContain('EDI Party Name=Party Name: Test Person');
});
