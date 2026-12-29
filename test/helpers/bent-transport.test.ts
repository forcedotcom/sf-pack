import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect } from 'chai';
import { bentTransport, RestAction } from '../../src/helpers/utils.js';

type Seen = { method?: string; url?: string; headers: http.IncomingHttpHeaders; body: string };

describe('bentTransport Tests', () => {
  let server: http.Server;
  let baseUrl: string;
  let seen: Seen[];
  let respond: (req: http.IncomingMessage, res: http.ServerResponse) => void;

  before(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
        respond(req, res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    seen = [];
    respond = (_req, res) => res.end();
  });

  it('returns the status, headers and body of a successful call', async () => {
    respond = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'x-test': 'yes' });
      res.end('{"id":"001"}');
    };

    const result = await bentTransport(RestAction.POST, `${baseUrl}/create`, '{"name":"a"}', { 'content-type': 'application/json' }, [200, 201]);

    expect(result.statusCode).to.equal(200);
    expect(result.headers['x-test']).to.equal('yes');
    expect(result.body).to.be.instanceOf(Buffer);
    expect(result.body!.toString('utf8')).to.equal('{"id":"001"}');
    expect(result.errorMessage).to.be.undefined;
    expect(seen).to.have.length(1);
    expect(seen[0].method).to.equal('POST');
    expect(seen[0].url).to.equal('/create');
    expect(seen[0].headers['content-type']).to.equal('application/json');
    expect(seen[0].body).to.equal('{"name":"a"}');
  });

  it('sends a GET without a body', async () => {
    respond = (_req, res) => res.end('hello');

    const result = await bentTransport(RestAction.GET, `${baseUrl}/get?x=1`, '{"ignored":true}', { authorization: 'Bearer abc' }, [200]);

    expect(result.body!.toString('utf8')).to.equal('hello');
    expect(seen[0].method).to.equal('GET');
    expect(seen[0].url).to.equal('/get?x=1');
    expect(seen[0].headers.authorization).to.equal('Bearer abc');
    expect(seen[0].body).to.equal('');
  });

  it('works without headers', async () => {
    const result = await bentTransport(RestAction.GET, `${baseUrl}/`, undefined, undefined, [200]);
    expect(result.statusCode).to.equal(200);
  });

  it('returns no body for 204 (No Content)', async () => {
    respond = (_req, res) => {
      res.writeHead(204);
      res.end();
    };

    const result = await bentTransport(RestAction.DELETE, `${baseUrl}/x`, undefined, {}, [204]);

    expect(result.statusCode).to.equal(204);
    expect(result.body).to.be.undefined;
    expect(seen[0].method).to.equal('DELETE');
  });

  it('keeps the error payload of a failed call', async () => {
    respond = (_req, res) => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end('[{"errorCode":"BAD","message":"nope"}]');
    };

    const result = await bentTransport(RestAction.POST, `${baseUrl}/bad`, 'x', {}, [200]);

    expect(result.statusCode).to.equal(400);
    expect(result.errorMessage).to.be.a('string').that.is.not.empty;
    expect(result.body).to.be.instanceOf(Buffer);
    expect(JSON.parse(result.body!.toString('utf8'))).to.deep.equal([{ errorCode: 'BAD', message: 'nope' }]);
  });

  it('passes a redirect through (not followed, body ignored, location header kept)', async () => {
    respond = (_req, res) => {
      res.writeHead(301, { location: `${baseUrl}/elsewhere` });
      res.end('moved');
    };

    const result = await bentTransport(RestAction.GET, `${baseUrl}/old`, undefined, {}, [200]);

    expect(result.statusCode).to.equal(301);
    expect(result.headers.location).to.equal(`${baseUrl}/elsewhere`);
    expect(result.body).to.be.undefined;
    expect(result.errorMessage).to.be.a('string');
    expect(seen).to.have.length(1);
  });

  it('reports a failed connection without a status code', async () => {
    const closed = http.createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));

    const result = await bentTransport(RestAction.GET, `http://127.0.0.1:${port}/`, undefined, {}, [200]);

    expect(result.statusCode).to.be.undefined;
    expect(result.body).to.be.undefined;
    expect(result.errorMessage).to.be.a('string').that.is.not.empty;
  });
});
