import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractLanUrls,
  sanitizeSettingsForUser,
  shouldProbeDeviceForUser,
} from './device-isolation';
import { ALL_PERMISSIONS, DEFAULT_USER_PERMISSIONS } from './permissions';
import type { DeviceSettings } from './types';

const sampleSettings: DeviceSettings = {
  device_ip: '192.168.1.201',
  device_port: 4370,
  comm_key: 1234,
  auto_sync_minutes: 5,
  last_sync_at: '2026-12-24 09:00:00',
  last_sync_status: 'اتصال موفق',
  company_name: 'شرکت نمونه',
};

test('shouldProbeDeviceForUser allows admin and manage_device users only', () => {
  assert.equal(shouldProbeDeviceForUser(null), false);
  assert.equal(shouldProbeDeviceForUser({ role: 'admin', permissions: { ...DEFAULT_USER_PERMISSIONS } }), true);
  assert.equal(shouldProbeDeviceForUser({ role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS } }), false);
  assert.equal(
    shouldProbeDeviceForUser({
      role: 'user',
      permissions: { ...DEFAULT_USER_PERMISSIONS, manage_alerts: true },
    }),
    false
  );
  assert.equal(
    shouldProbeDeviceForUser({
      role: 'user',
      permissions: { ...DEFAULT_USER_PERMISSIONS, manage_device: true },
    }),
    true
  );
  assert.equal(
    shouldProbeDeviceForUser({ role: 'user', permissions: { ...ALL_PERMISSIONS, manage_device: false } }),
    false
  );
});

test('sanitizeSettingsForUser hides device IP, port, and comm_key from non-device users', () => {
  const hidden = sanitizeSettingsForUser(sampleSettings, false);
  assert.equal(hidden.device_ip, '');
  assert.equal(hidden.device_port, 0);
  assert.equal(hidden.comm_key, 0);
  assert.equal(hidden.auto_sync_minutes, 0);
  assert.equal(hidden.company_name, 'شرکت نمونه');
  assert.equal(hidden.last_sync_at, '2026-12-24 09:00:00');
  assert.equal(hidden.last_sync_status, 'اتصال موفق');

  const full = sanitizeSettingsForUser(sampleSettings, true);
  assert.deepEqual(full, sampleSettings);
});

test('extractLanUrls filters loopback/IPv6 and ranks 192.168 first', () => {
  const urls = extractLanUrls(
    {
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      eth0: [
        { address: 'fe80::1', family: 'IPv6', internal: false },
        { address: '169.254.1.1', family: 'IPv4', internal: false },
        { address: '172.20.0.10', family: 'IPv4', internal: false },
      ],
      wlan0: [{ address: '192.168.1.50', family: 4, internal: false }],
    },
    3000
  );
  assert.equal(urls.length, 2);
  assert.equal(urls[0].url, 'http://192.168.1.50:3000');
  assert.equal(urls[1].url, 'http://172.20.0.10:3000');
});
