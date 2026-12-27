import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUserManageOfficeCategory,
  filterOfficeRequestsForUser,
  isOfficeDeputyUser,
  officeRequestStatusLabel,
  validateOfficeRequestInput,
} from './office-requests';
import { DEFAULT_USER_PERMISSIONS } from './permissions';
import type { OfficeRequest, PublicUser, RequestRoutingConfig } from './types';

const perms = (p: Partial<typeof DEFAULT_USER_PERMISSIONS>) => ({ ...DEFAULT_USER_PERMISSIONS, ...p });
const u = (id: number, p = {}): PublicUser => ({ id, username: `u${id}`, display_name: `کاربر ${id}`, role: 'user', active: true, permissions: perms(p), created_at: '2026-01-01T00:00:00Z' });

test('vehicle request validation requires destination, validates times and passenger count', () => {
  const bad = validateOfficeRequestInput({ category: 'vehicle', target_date: '2026-12-28', vehicle_destination: '' });
  assert.equal(bad.ok, false);
  const badTime = validateOfficeRequestInput({
    category: 'vehicle', target_date: '2026-12-28', vehicle_destination: 'گرگان', vehicle_depart_time: '10:00', vehicle_return_time: '09:00',
  });
  assert.equal(badTime.ok, false);
  const good = validateOfficeRequestInput({
    category: 'vehicle', target_date: '2026-12-28', vehicle_kind: 'مینی‌بوس', vehicle_origin: 'اداره مرکزی', vehicle_destination: 'گرگان',
    vehicle_depart_time: '07:30', vehicle_return_time: '13:00', passenger_count: 12, note: 'بازدید',
  });
  assert.equal(good.ok, true);
  assert.equal(good.data?.category, 'vehicle');
  assert.equal(good.data?.passenger_count, 12);
  assert.equal(good.data?.vehicle_kind, 'مینی‌بوس');
});

test('vehicle specialist permissions and routing overrides apply to vehicle category', () => {
  const spec = u(5, { manage_vehicles: true });
  assert.equal(canUserManageOfficeCategory(spec, 'vehicle'), true);
  assert.equal(canUserManageOfficeCategory(spec, 'supply'), false);
  const routing: RequestRoutingConfig = {
    supply_handler_user_ids: [], meal_handler_user_ids: [], meeting_handler_user_ids: [],
    vehicle_handler_user_ids: [8], deputy_approver_user_ids: [2],
  };
  assert.equal(canUserManageOfficeCategory(spec, 'vehicle', routing), false);
  assert.equal(canUserManageOfficeCategory(u(8), 'vehicle', routing), true);
  assert.equal(isOfficeDeputyUser(u(2), routing), true);
  assert.equal(isOfficeDeputyUser(u(5), routing), false);
});

test('deputy-stage items only appear in deputy cartable until approved and referred to specialist', () => {
  const routing: RequestRoutingConfig = {
    supply_handler_user_ids: [5], meal_handler_user_ids: [], meeting_handler_user_ids: [],
    vehicle_handler_user_ids: [5], deputy_approver_user_ids: [2],
  };
  const req: OfficeRequest = {
    id: 1, category: 'vehicle', emp_id: '10', emp_name: 'علی', group_id: 0, group_name: 'عمومی',
    target_date: '2026-12-28', items: [], vehicle_destination: 'گرگان', note: '', status: 'pending',
    approval_stage: 'deputy', submitted_by_user_id: 10, created_at: '2026-12-26T08:00:00.000Z',
  };
  const deputy = u(2);
  const specialist = u(5, { manage_vehicles: true });

  const depList = filterOfficeRequestsForUser(deputy, [req], routing);
  assert.equal(depList.length, 1);
  assert.equal(officeRequestStatusLabel(req), 'در انتظار تأیید معاون');

  // Specialist must NOT receive it in cartable before deputy referral
  const specBefore = filterOfficeRequestsForUser(specialist, [req], routing);
  assert.equal(specBefore.length, 0);

  // After deputy approval & referral
  const after = { ...req, approval_stage: 'specialist' as const, assigned_handler_user_id: 5, assigned_handler_name: 'کاربر 5', deputy_approved_by_name: 'کاربر 2' };
  assert.equal(filterOfficeRequestsForUser(specialist, [after], routing).length, 1);
  assert.equal(officeRequestStatusLabel(after), 'در انتظار بررسی');
  // PersonalOnly scope (requester portal history) unaffected
  assert.equal(filterOfficeRequestsForUser({ ...u(10), emp_id: '10' }, [req], routing, { personalOnly: true }).length, 1);
});
