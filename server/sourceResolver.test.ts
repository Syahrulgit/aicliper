import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateAddress } from './sourceResolver.ts';

test('blocks private, loopback, link-local, and carrier-grade IPv4 ranges', () => {
  for (const address of ['10.0.0.1', '127.0.0.1', '169.254.10.2', '172.20.1.2', '192.168.1.1', '100.64.0.1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
});

test('blocks IPv6 loopback, unique-local, link-local, multicast, and mapped IPv4', () => {
  for (const address of ['::', '::1', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
});

test('allows ordinary public IP addresses', () => {
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  assert.equal(isPrivateAddress('2606:4700:4700::1111'), false);
});

test('fails closed for invalid address strings', () => {
  assert.equal(isPrivateAddress('not-an-ip'), true);
});
