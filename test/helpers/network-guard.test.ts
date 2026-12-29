import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { expect } from 'chai';
import { isLoopbackHost, takeNetworkViolations } from './network-guard.js';

describe('Network guard', () => {
  const rejects = async (action: () => Promise<unknown>): Promise<string> => {
    try {
      await action();
    } catch (err) {
      return (err as Error).message;
    }
    return expect.fail('expected the request to be blocked');
  };

  it('recognises loopback hosts', () => {
    for (const host of [undefined, 'localhost', 'LOCALHOST', '127.0.0.1', '127.1.2.3', '::1']) {
      expect(isLoopbackHost(host), String(host)).to.be.true;
    }
    for (const host of ['example.com', '10.0.0.1', 'login.salesforce.com']) {
      expect(isLoopbackHost(host), host).to.be.false;
    }
  });

  it('blocks outbound http requests', async () => {
    const message = await rejects(
      () =>
        new Promise((resolve, reject) => {
          http.get('http://example.com/', resolve).on('error', reject);
        })
    );
    expect(message).to.contain('Real network access is not allowed').and.to.contain('example.com:80');
    // the failure was already observed here - do not let the afterEach hook fail this test as well
    expect(takeNetworkViolations()).to.have.length(1);
  });

  it('blocks outbound https requests', async () => {
    const message = await rejects(
      () =>
        new Promise((resolve, reject) => {
          https.get('https://login.salesforce.com/', resolve).on('error', reject);
        })
    );
    expect(message).to.contain('login.salesforce.com:443');
    expect(takeNetworkViolations()).to.have.length(1);
  });

  it('blocks fetch', async () => {
    const message = await rejects(() => fetch('https://example.com/'));
    expect(message).to.be.a('string');
    expect(takeNetworkViolations().join()).to.contain('example.com:443');
  });

  it('allows requests to a local server', async () => {
    const server = http.createServer((_req, res) => res.end('pong'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const body = await new Promise<string>((resolve, reject) => {
        http
          .get(`http://127.0.0.1:${port}/`, (res) => {
            let data = '';
            res.on('data', (chunk) => (data += String(chunk)));
            res.on('end', () => resolve(data));
          })
          .on('error', reject);
      });
      expect(body).to.equal('pong');
      expect(takeNetworkViolations()).to.deep.equal([]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
