import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MY_MEDU_URL,
  DEFAULT_OFFICE_AUTOMATION_URL,
  formatUrlDisplayHost,
  normalizeSafeExternalUrl,
  resolvePortalLinks,
  sanitizeEssentialApps,
} from './portal-links';

test('normalizeSafeExternalUrl handles IPs, domains, explicit schemes, and rejects unsafe URLs', () => {
  assert.equal(normalizeSafeExternalUrl('172.21.15.2'), 'http://172.21.15.2');
  assert.equal(normalizeSafeExternalUrl('172.21.15.2:8080/app'), 'http://172.21.15.2:8080/app');
  assert.equal(normalizeSafeExternalUrl('dabir.goledu.ir'), 'https://dabir.goledu.ir');
  assert.equal(normalizeSafeExternalUrl('my.medu.ir'), 'https://my.medu.ir');
  assert.equal(normalizeSafeExternalUrl('http://dabir.goledu.ir/login'), 'http://dabir.goledu.ir/login');
  assert.equal(normalizeSafeExternalUrl('   '), '');
  assert.equal(normalizeSafeExternalUrl('javascript:alert(1)'), null);
  assert.equal(normalizeSafeExternalUrl('data:text/html,<script>'), null);
  assert.equal(normalizeSafeExternalUrl('ftp://example.com'), null);
});

test('formatUrlDisplayHost strips protocol cleanly', () => {
  assert.equal(formatUrlDisplayHost('http://172.21.15.2'), '172.21.15.2');
  assert.equal(formatUrlDisplayHost('https://dabir.goledu.ir/'), 'dabir.goledu.ir');
  assert.equal(formatUrlDisplayHost('https://my.medu.ir/login'), 'my.medu.ir/login');
});

test('resolvePortalLinks applies defaults and sanitizes essential apps', () => {
  const defaults = resolvePortalLinks(undefined);
  assert.equal(defaults.office_automation_url, DEFAULT_OFFICE_AUTOMATION_URL);
  assert.equal(defaults.my_medu_url, DEFAULT_MY_MEDU_URL);
  assert.deepEqual(defaults.essential_apps, []);

  const custom = resolvePortalLinks({
    office_automation_url: 'dabir.goledu.ir',
    office_automation_label: 'دبیرخانه و اتوماسیون',
    my_medu_url: 'https://my.medu.ir',
    essential_apps: [
      { id: '1', title: 'پورتال سیدا', url: 'sida.medu.ir', description: 'مدیریت دانش‌آموزان' },
      { id: 'bad', title: 'مخرب', url: 'javascript:alert(1)', description: '' },
    ],
  });
  assert.equal(custom.office_automation_url, 'https://dabir.goledu.ir');
  assert.equal(custom.office_automation_label, 'دبیرخانه و اتوماسیون');
  assert.equal(custom.essential_apps.length, 1);
  assert.equal(custom.essential_apps[0].url, 'https://sida.medu.ir');

  assert.equal(sanitizeEssentialApps('invalid').length, 0);
});
