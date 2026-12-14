import { ASN1HEX, hextoip, hextoutf8, KJUR, X509 } from 'jsrsasign';

const SM2 = '1.2.156.10197.1.301';
const algorithmNames: Record<string, string> = {
  '1.2.156.10197.1.501': 'sm2sign_with_sm3',
  [SM2]: 'SM2',
  '2.16.840.1.101.3.4.3.17': 'ML-DSA-44',
  '2.16.840.1.101.3.4.3.18': 'ML-DSA-65',
  '2.16.840.1.101.3.4.3.19': 'ML-DSA-87',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
  '1.2.840.113549.1.1.1': 'rsaEncryption',
  '1.2.840.10045.2.1': 'id-ecPublicKey'
};

const extensionNames: Record<string, string> = {
  subjectKeyIdentifier: 'X509v3 Subject Key Identifier',
  keyUsage: 'X509v3 Key Usage',
  subjectAltName: 'X509v3 Subject Alternative Name',
  issuerAltName: 'X509v3 Issuer Alternative Name',
  basicConstraints: 'X509v3 Basic Constraints',
  nameConstraints: 'X509v3 Name Constraints',
  cRLDistributionPoints: 'X509v3 CRL Distribution Points',
  certificatePolicies: 'X509v3 Certificate Policies',
  policyMappings: 'X509v3 Policy Mappings',
  authorityKeyIdentifier: 'X509v3 Authority Key Identifier',
  policyConstraints: 'X509v3 Policy Constraints',
  extKeyUsage: 'X509v3 Extended Key Usage',
  inhibitAnyPolicy: 'X509v3 Inhibit Any Policy',
  authorityInfoAccess: 'Authority Information Access',
  cRLNumber: 'X509v3 CRL Number',
  cRLReason: 'X509v3 CRL Reason',
  subjectDirectoryAttributes: 'X509v3 Subject Directory Attributes',
  ocspNonce: 'OCSP Nonce',
  ocspNoCheck: 'OCSP No Check',
  adobeTimeStamp: 'Adobe Timestamp',
  '1.3.6.1.5.5.7.1.11': 'Subject Information Access',
  '2.5.29.46': 'X509v3 Freshest CRL'
};

type DistinguishedName = { type: string; value: string }[][];

const tag = (hex: string, at = 0) => hex.slice(at, at + 2);
const child = (hex: string, at: number) => ASN1HEX.getTLV(hex, at) as string;
const value = (hex: string, at = 0) => ASN1HEX.getV(hex, at) as string;
const children = (hex: string) => (ASN1HEX.getChildIdx(hex, 0) as number[]).map((at) => child(hex, at));
const oid = (hex: string) => ASN1HEX.hextooidstr(value(hex)) as string;
const oidName = (id: string) => (KJUR.asn1.x509.OID.oid2name(id) as string) || id;
const integer = (hex: string) => BigInt('0x' + value(hex)).toString();
const bytes = (hex: string) => (hex.match(/../g) || []).join(':');
const hexBlock = (hex: string) => (hex.toLowerCase().match(/.{1,30}/g) || []).map(bytes).join(':\n');
const indent = (text: string, spaces: number) =>
  text
    .split('\n')
    .map((line) => ' '.repeat(spaces) + line)
    .join('\n');
const raw = (hex: string) => 'DER: ' + hexBlock(hex).replaceAll('\n', '\n     ');

function formatDn(dn: DistinguishedName) {
  return dn.map((rdn) => rdn.map(({ type, value }) => `${type} = ${value}`).join(' + ')).join(', ') || '(empty DN)';
}

function formatDate(time: string) {
  const timestamp = /^(\d{4}|\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(time);
  if (!timestamp) return time;
  const [, year, month, day, hour, minute, second] = timestamp;
  const fullYear = year.length === 4 ? year : (Number(year) < 50 ? '20' : '19') + year;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[Number(month) - 1]} ${day.replace(/^0/, ' ')} ${hour}:${minute}:${second} ${fullYear} GMT`;
}

function displayAsn1(hex: string) {
  const decoded = ASN1HEX.parse(hex) as Record<string, { str?: string }>;
  return Object.values(decoded)[0]?.str ?? raw(hex);
}

function generalName(hex: string, x509: InstanceType<typeof X509>): string {
  switch (tag(hex)) {
    case '81':
      return 'RFC822 Name=' + hextoutf8(value(hex));
    case '82':
      return 'DNS Name=' + hextoutf8(value(hex));
    case '86':
      return 'URI=' + hextoutf8(value(hex));
    case '87':
      return 'IP Address=' + hextoip(value(hex));
    case 'a4':
      return 'Directory Name=' + formatDn(x509.getX500Name(value(hex)).array);
    case '88':
      return 'Registered ID=' + oid(hex);
    case 'a0': {
      const [type, wrapped] = children(hex);
      return `Other Name=${oid(type)}: ${displayAsn1(value(wrapped))}`;
    }
    case 'a3':
      return 'X.400 Address=' + raw(hex);
    case 'a5':
      return (
        'EDI Party Name=' +
        children(hex)
          .map((part) => {
            if (tag(part) === 'a0') return 'Name Assigner: ' + displayAsn1(value(part));
            if (tag(part) === 'a1') return 'Party Name: ' + displayAsn1(value(part));
            return raw(part);
          })
          .join(', ')
      );
    default:
      return 'General Name=' + raw(hex);
  }
}

function generalNames(hex: string, x509: InstanceType<typeof X509>) {
  return children(hex).map((name) => {
    try {
      return generalName(name, x509);
    } catch {
      return 'General Name=' + raw(name);
    }
  });
}

function accessDescriptions(hex: string, x509: InstanceType<typeof X509>) {
  const methods: Record<string, string> = { '1.3.6.1.5.5.7.48.1': 'OCSP', '1.3.6.1.5.5.7.48.2': 'CA Issuers' };
  return children(hex).map((entry) => {
    const [method, name] = children(entry);
    const id = oid(method);
    return `${methods[id] || id} - ${generalName(name, x509)}`;
  });
}

function distributionPoints(hex: string, x509: InstanceType<typeof X509>) {
  const reasons = [
    'unused',
    'keyCompromise',
    'cACompromise',
    'affiliationChanged',
    'superseded',
    'cessationOfOperation',
    'certificateHold',
    'privilegeWithdrawn',
    'aACompromise'
  ];
  return children(hex).flatMap((point) => [
    'Distribution Point:',
    ...children(point).flatMap((field) => {
      switch (tag(field)) {
        case 'a0': {
          const [name] = children(field);
          return tag(name) === 'a0'
            ? ['  Full Name:', ...generalNames(name, x509).map((entry) => '    ' + entry)]
            : ['  Relative Name: ' + raw(name)];
        }
        case '81':
          return ['  Reasons: ' + bitNames(field, reasons)];
        case 'a2':
          return ['  CRL Issuer:', ...generalNames(field, x509).map((entry) => '    ' + entry)];
        default:
          return ['  ' + raw(field)];
      }
    })
  ]);
}

function bitNames(hex: string, labels: string[]) {
  const [unused, ...octets] = (value(hex).match(/../g) || []).map((byte) => parseInt(byte, 16));
  const bits = octets
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('')
    .slice(0, octets.length * 8 - unused);
  return [...bits].flatMap((bit, index) => (bit === '1' ? [labels[index] || `Bit ${index}`] : [])).join(', ') || 'None';
}

function readExtension(hex: string, id: string, x509: InstanceType<typeof X509>, encoded: string): string {
  switch (id) {
    case '2.5.29.19': {
      const fields = children(hex);
      const ca = fields.some((field) => tag(field) === '01' && value(field) !== '00');
      const path = fields.find((field) => tag(field) === '02');
      return `Subject Type=${ca ? 'CA' : 'End Entity'}\nPath Length Constraint=${path ? integer(path) : 'None'}`;
    }
    case '2.5.29.17':
    case '2.5.29.18':
      return generalNames(hex, x509).join('\n');
    case '2.5.29.14':
      return hexBlock(value(hex));
    case '2.5.29.15':
      return bitNames(hex, X509.KEYUSAGE_NAME);
    case '2.5.29.37':
      return children(hex)
        .map((usage) => oidName(oid(usage)))
        .join(', ');
    case '2.5.29.35':
      return children(hex)
        .flatMap((field) => {
          switch (tag(field)) {
            case '80':
              return ['keyid:' + hexBlock(value(field))];
            case 'a1':
              return ['Issuer:', ...generalNames(field, x509).map((name) => '  ' + name)];
            case '82':
              return ['Serial Number: ' + bytes(value(field))];
            default:
              return [raw(field)];
          }
        })
        .join('\n');
    case '1.3.6.1.5.5.7.1.1':
    case '1.3.6.1.5.5.7.1.11':
      return accessDescriptions(hex, x509).join('\n');
    case '2.5.29.31':
    case '2.5.29.46':
      return distributionPoints(hex, x509).join('\n');
    case '2.5.29.30':
      return children(hex)
        .flatMap((group) => [
          tag(group) === 'a0' ? 'Permitted:' : 'Excluded:',
          ...children(group).flatMap((subtree) => {
            const [base, ...bounds] = children(subtree);
            return [
              '  ' + generalName(base, x509),
              ...bounds.map((bound) => `    ${tag(bound) === '80' ? 'Minimum' : 'Maximum'}: ${integer(bound)}`)
            ];
          })
        ])
        .join('\n');
    case '2.5.29.32':
      return children(hex)
        .flatMap((policy) => {
          const [type, qualifiers] = children(policy);
          return [
            'Policy: ' + oid(type),
            ...(qualifiers
              ? children(qualifiers).map((qualifier) => {
                  const [type, data] = children(qualifier);
                  switch (oid(type)) {
                    case '1.3.6.1.5.5.7.2.1':
                      return '  CPS: ' + hextoutf8(value(data));
                    case '1.3.6.1.5.5.7.2.2':
                      return '  User Notice: ' + JSON.stringify(ASN1HEX.parse(data));
                    default:
                      return `  Qualifier ${oid(type)}: ${raw(data)}`;
                  }
                })
              : [])
          ];
        })
        .join('\n');
    case '2.5.29.20':
    case '2.5.29.54':
      return integer(hex);
    case '1.3.6.1.5.5.7.48.1.5':
      return 'Yes';
    default: {
      const { extname, critical, extn, ...parsed } = x509.getExtParam(encoded);
      return Object.keys(parsed).length ? JSON.stringify(parsed, null, 2) : raw(hex);
    }
  }
}

function extensions(tbs: string) {
  const wrapper = children(tbs).find((field) => tag(field) === 'a3');
  return wrapper ? children(value(wrapper)) : [];
}

function renderExtension(encoded: string, x509: InstanceType<typeof X509>) {
  const [type, ...fields] = children(encoded);
  const id = oid(type);
  const name = extensionNames[oidName(id)] || extensionNames[id] || id;
  const critical = fields.length === 2 && value(fields[0]) !== '00';
  const hex = value(fields[fields.length - 1]);
  let content: string;
  try {
    content = readExtension(hex, id, x509, encoded) || raw(hex);
  } catch {
    content = raw(hex);
  }
  return indent(`${name}:${critical ? ' critical' : ''}`, 12) + '\n' + indent(content, 16);
}

function signatureName(hex: string, x509: InstanceType<typeof X509>) {
  const id = oid(children(hex)[0]);
  return algorithmNames[id] || x509.getAlgorithmIdentifierName(hex) || id;
}

function publicKeyInfo(x509: InstanceType<typeof X509>) {
  const [identifier, key] = children(x509.getSPKI());
  const [type, parameters] = children(identifier);
  const id = oid(type);
  const curve = parameters && tag(parameters) === '06' ? oid(parameters) : undefined;
  const sm2 = id === SM2 || (id === '1.2.840.10045.2.1' && curve === SM2);
  const name = sm2 ? 'SM2' : algorithmNames[id] || oidName(id);
  const lines = [`Public Key Algorithm: ${name}`];
  // SubjectPublicKey is a BIT STRING, whose first value octet is the unused-bit count.
  const material = value(key).slice(2);
  let bits = sm2 ? 256 : undefined;
  let modulus: string | undefined;
  let exponent: string | undefined;
  if (id === '1.2.840.113549.1.1.1' || id === '1.2.840.113549.1.1.10') {
    const [n, e] = children(material);
    modulus = value(n);
    bits = BigInt('0x' + modulus).toString(2).length;
    exponent = integer(e);
  } else if (!sm2 && id === '1.2.840.10045.2.1') {
    try {
      bits = x509.getPublicKey()?.ecparams?.keylen;
    } catch {
      // The encoded point and curve parameters remain visible for unsupported curves.
    }
  }
  if (bits) lines.push(`    Public-Key: (${bits} bit)`);
  if (modulus) {
    lines.push('    Modulus:', indent(hexBlock(modulus), 8), `    Exponent: ${exponent}`);
  } else {
    lines.push('    pub:', indent(hexBlock(material), 8));
  }
  if (sm2 || (id === '1.2.840.10045.2.1' && curve)) lines.push('    ASN1 OID: ' + (sm2 ? 'SM2' : oidName(curve)));
  if (id === '1.2.840.10045.2.1' && parameters && !curve) lines.push('    Parameters: ' + raw(parameters));
  return indent(lines.join('\n'), 12);
}

export function readCertificateIdentity(pem: string) {
  try {
    const x509 = new X509();
    x509.readCertPEM(pem);
    const [tbs] = children(x509.hex);
    const san = extensions(tbs).find((field) => oid(children(field)[0]) === '2.5.29.17');
    return {
      sha1: KJUR.crypto.Util.hashHex(x509.hex, 'sha1') as string,
      sha256: KJUR.crypto.Util.hashHex(x509.hex, 'sha256') as string,
      subjectAlternativeNames: san ? generalNames(value(children(san).at(-1)), x509) : []
    };
  } catch {
    return undefined;
  }
}

export function formatCertificate(pem: string) {
  try {
    const x509 = new X509();
    x509.readCertPEM(pem);
    const [tbs, signatureAlgorithm] = children(x509.hex);
    const fields = children(tbs);
    const tbsSignature = fields[tag(fields[0]) === 'a0' ? 2 : 1];
    const version = x509.getVersion();
    const extensionFields = extensions(tbs);
    return [
      'Certificate:',
      '    Data:',
      `        Version: ${version} (0x${version - 1})`,
      '        Serial Number:',
      '            ' + bytes(x509.getSerialNumberHex()),
      '        Signature Algorithm: ' + signatureName(tbsSignature, x509),
      '        Issuer: ' + formatDn(x509.getIssuer().array),
      '        Validity',
      '            Not Before: ' + formatDate(x509.getNotBefore()),
      '            Not After : ' + formatDate(x509.getNotAfter()),
      '        Subject: ' + formatDn(x509.getSubject().array),
      '        Subject Public Key Info:',
      publicKeyInfo(x509),
      ...(extensionFields.length ? ['        X509v3 extensions:', ...extensionFields.map((field) => renderExtension(field, x509))] : []),
      '    Signature Algorithm: ' + signatureName(signatureAlgorithm, x509),
      indent(hexBlock(x509.getSignatureValueHex()), 9),
      '    SHA-1 Fingerprint: ' + bytes(KJUR.crypto.Util.hashHex(x509.hex, 'sha1')).toUpperCase(),
      '    SHA-256 Fingerprint: ' + bytes(KJUR.crypto.Util.hashHex(x509.hex, 'sha256')).toUpperCase()
    ].join('\n');
  } catch {
    return 'Error parsing certificate';
  }
}
