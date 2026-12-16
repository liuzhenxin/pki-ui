import { readFileSync } from 'node:fs';
import { parse } from '@vue/compiler-sfc';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SKFClient from '../../src/api/skf/skf_api.js';

const pinPosition: Record<string, number> = { createPKCS10: 7, importCertificate: 6, importKeyPair: 8, deleteContainer: 4 };

describe('CA USB Key PIN forwarding', () => {
  it.each([
    ['cert/index.vue', { createPKCS10: 4, importCertificate: 4, importKeyPair: 3, deleteContainer: 1, checkPIN: 1 }],
    ['init/index.vue', { createPKCS10: 2, importCertificate: 2 }],
    ['admin/legacy.vue', { createPKCS10: 1, importCertificate: 1 }],
    ['audit/legacy.vue', { createPKCS10: 1, importCertificate: 1 }]
  ])('%s passes the selected form PIN to each SKF operation', (file, expectedCounts) => {
    const path = new URL(`../../src/views/ca/${file}`, import.meta.url);
    const { descriptor } = parse(readFileSync(path, 'utf8'));
    const source = ts.createSourceFile(`${file}.ts`, descriptor.scriptSetup!.content, ts.ScriptTarget.Latest, true);
    const counts: Record<string, number> = {};

    function visit(node: ts.Node) {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText(source) === 'skf') {
        const method = node.expression.name.text;
        if (method in pinPosition) {
          const provider = node.arguments[0].getText(source);
          const pin = provider === 'provider' ? 'pin' : provider.replace(/\.provider$/, '.pin');
          expect(node.arguments.map((argument) => argument.getText(source)).slice(pinPosition[method])).toEqual([pin]);
          counts[method] = (counts[method] || 0) + 1;
        } else if (method === 'checkPIN') {
          counts[method] = (counts[method] || 0) + 1;
        }
      }
      ts.forEachChild(node, visit);
    }

    visit(source);
    expect(counts).toEqual(expectedCounts);
  });
});

describe('SKF operation PIN over WebSocket', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends PIN in the operation-specific position and propagates a PIN rejection', async () => {
    const send = vi.fn();
    const error = { error: 0x0a000024, message: 'fixture: PIN verification failed' };
    class FixtureSocket {
      static OPEN = 1;
      readyState = FixtureSocket.OPEN;
      onopen?: () => void;
      onmessage?: (event: { data: string }) => void;

      constructor() {
        queueMicrotask(() => this.onopen?.());
      }

      send(data: string) {
        const { method, params, id } = JSON.parse(data);
        send(method, params);
        const response = params.at(-1) === 'fixture-wrong-pin' ? error : { result: true };
        queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id, ...response }) }));
      }
    }

    vi.stubGlobal('WebSocket', FixtureSocket);
    const client = new SKFClient();
    const device = ['fixture-provider', 'fixture-device', 'fixture-app'] as const;
    const container = 'fixture-container';
    const pin = 'fixture-pin';
    await client.connect();
    await client.createPKCS10(...device, 'CN=Fixture', 'SM2', 256, container, pin);
    await client.importCertificate(...device, container, true, 'fixture-cert', pin);
    await client.importKeyPair(...device, container, 'RSA', 'fixture-envelope', 'fixture-wrap-key', 'CBC', pin);
    await client.deleteContainer(...device, container, pin);
    await expect(client.createPKCS10(...device, 'CN=Fixture', 'SM2', 256, container, 'fixture-wrong-pin')).rejects.toEqual({
      code: error.error,
      message: error.message
    });

    expect(send.mock.calls).toEqual([
      ['CreatePKCS10', [...device, 'CN=Fixture', 'SM2', 256, container, pin]],
      ['ImportCertificate', [...device, container, true, 'fixture-cert', pin]],
      ['ImportKeyPair', [...device, container, 'RSA', 'fixture-envelope', 'fixture-wrap-key', 'CBC', pin]],
      ['DeleteContainer', [...device, container, pin]],
      ['CreatePKCS10', [...device, 'CN=Fixture', 'SM2', 256, container, 'fixture-wrong-pin']]
    ]);
  });
});
