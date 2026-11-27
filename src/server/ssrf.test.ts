import { describe, expect, it } from 'vitest';
import { isPrivateOrReservedIp, validateSafePublicUrl } from './ssrf.ts';

describe('BEACON Crawler SSRF Safeguards', () => {
  it('blocks private IPv4, CGNAT, and IPv6 ranges and cloud metadata IPs', () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('100.64.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('0:0:0:0:0:0:0:1')).toBe(true);
    expect(isPrivateOrReservedIp('0:0:0:0:0:0:0:0')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1%eth0')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateOrReservedIp('0:0:0:0:0:ffff:7f00:1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:a9fe:a9fe')).toBe(true);
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('::ffff:8.8.8.8')).toBe(false);
  });

  it('rejects non-HTTP protocols, embedded credentials, localhost, and IPv4-mapped IPv6 bypasses', async () => {
    await expect(validateSafePublicUrl('file:///etc/passwd')).rejects.toThrow();
    await expect(validateSafePublicUrl('http://user:pass@example.com')).rejects.toThrow();
    await expect(validateSafePublicUrl('http://localhost:3000/api')).rejects.toThrow();
    await expect(validateSafePublicUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow();
    await expect(validateSafePublicUrl('http://[::ffff:7f00:1]/')).rejects.toThrow();
    await expect(validateSafePublicUrl('http://[0:0:0:0:0:ffff:7f00:1]/')).rejects.toThrow();
  });
});

