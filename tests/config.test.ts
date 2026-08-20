import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig, nodeVersionIsSupported } from '../src/server/config.js';

const originalHost = process.env.PACS_HOST;

afterEach(() => {
  if (originalHost === undefined) delete process.env.PACS_HOST;
  else process.env.PACS_HOST = originalHost;
});

describe('local runtime boundary', () => {
  it('pins the API host to IPv4 loopback', () => {
    delete process.env.PACS_HOST;
    expect(loadConfig().host).toBe('127.0.0.1');
  });

  it.each(['0.0.0.0', 'localhost', '192.168.1.5', '::'])('rejects non-exact host %s', (host) => {
    process.env.PACS_HOST = host;
    expect(() => loadConfig()).toThrow(/127\.0\.0\.1|localhost-only/i);
  });

  it('enforces the documented Node support window', () => {
    expect(nodeVersionIsSupported('24.15.0')).toBe(true);
    expect(nodeVersionIsSupported('24.99.0')).toBe(true);
    expect(nodeVersionIsSupported('24.14.9')).toBe(false);
    expect(nodeVersionIsSupported('23.99.0')).toBe(false);
    expect(nodeVersionIsSupported('25.0.0')).toBe(false);
  });
});
