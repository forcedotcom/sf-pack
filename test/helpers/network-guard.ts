/*
 * Mocha root hook plugin (registered through .mocharc.json "require"): unit tests must never reach the network.
 * Every socket connect (http, https, tls, undici/fetch used by jsforce, ...) ends in net.Socket.prototype.connect,
 * so that is the one place patched. Loopback hosts (local http servers started by a test) and unix sockets are allowed.
 * Anything else throws right away AND fails the current test in afterEach (in case the caller swallowed the error).
 * NUTs (*.nut.ts) talk to a real org and are not guarded.
 */
import net from 'node:net';
import type { Context } from 'mocha';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', '::']);

// eslint-disable-next-line @typescript-eslint/unbound-method
const originalConnect = net.Socket.prototype.connect;
let violations: string[] = [];
let installed = false;

export function isLoopbackHost(host: string | undefined): boolean {
  return !host || LOOPBACK_HOSTS.has(host.toLowerCase()) || host.startsWith('127.');
}

function describeTarget(args: unknown[]): { host?: string; label: string; local: boolean } {
  let first = args[0];
  // net normalizes the arguments into an array: [options, cb]
  if (Array.isArray(first)) {
    first = first[0];
  }
  if (first && typeof first === 'object') {
    const options = first as { host?: string; hostname?: string; port?: number; path?: string };
    if (options.path) {
      return { label: `unix:${options.path}`, local: true };
    }
    const host = options.host ?? options.hostname;
    return { host, label: `${host ?? 'localhost'}:${options.port ?? ''}`, local: isLoopbackHost(host) };
  }
  if (typeof first === 'string') {
    // connect(path)
    return { label: `unix:${first}`, local: true };
  }
  // connect(port, host)
  const host = typeof args[1] === 'string' ? args[1] : undefined;
  return { host, label: `${host ?? 'localhost'}:${String(first)}`, local: isLoopbackHost(host) };
}

export function installNetworkGuard(): void {
  if (installed) {
    return;
  }
  installed = true;
  net.Socket.prototype.connect = function guardedConnect(this: net.Socket, ...args: unknown[]): net.Socket {
    const target = describeTarget(args);
    if (!target.local) {
      const message = `Real network access is not allowed in unit tests (use MockOrg or a 127.0.0.1 server): ${target.label}`;
      violations.push(message);
      throw new Error(message);
    }
    return (originalConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  };
}

export function removeNetworkGuard(): void {
  net.Socket.prototype.connect = originalConnect;
  installed = false;
}

/** Returns (and resets) the blocked connection attempts. */
export function takeNetworkViolations(): string[] {
  const result = violations;
  violations = [];
  return result;
}

const isNut = (ctx: Context): boolean => /\.nut\.[jt]s$/.test(ctx.currentTest?.file ?? '');

export const mochaHooks = {
  beforeEach(this: Context): void {
    violations = [];
    if (isNut(this)) {
      removeNetworkGuard();
    } else {
      installNetworkGuard();
    }
  },
  afterEach(this: Context): void {
    const blocked = takeNetworkViolations();
    if (blocked.length > 0) {
      throw new Error(blocked.join('\n'));
    }
  },
};
