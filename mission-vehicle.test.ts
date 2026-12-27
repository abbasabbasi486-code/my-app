import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MISSION_TRANSPORT_LABELS,
  evaluateMissionVehicleGate,
  formatAssignedVehicleLine,
  parseMissionTransportMode,
  summarizeVehicleForLeave,
  validateSpecialistVehicleSpecs,
} from './mission-vehicle';
import type { LeaveRequest, OfficeRequest } from './types';

const baseLeave: Pick<LeaveRequest, 'leave_type' | 'transport_mode'> = {
  leave_type: 'مأموریت',
  transport_mode: 'government',
};

function baseVehicle(overrides: Partial<OfficeRequest> = {}): OfficeRequest {
  return {
    id: 10,
    category: 'vehicle',
    emp_id: '101',
    emp_name: 'علی رضایی',
    group_id: 1,
    group_name: 'عمومی',
    target_date: '2027-02-01',
    items: [],
    vehicle_kind: 'خودروی اداری',
    vehicle_origin: 'محل اداره',
    vehicle_destination: 'گرگان',
    transport_mode: 'government',
    mission_request_id: 5,
    note: '',
    status: 'pending',
    approval_stage: 'deputy',
    submitted_by_user_id: 2,
    created_at: '2027-01-20T08:00:00.000Z',
    ...overrides,
  };
}

test('transport mode parser and labels support government, personal and none', () => {
  assert.equal(parseMissionTransportMode('government'), 'government');
  assert.equal(parseMissionTransportMode('personal'), 'personal');
  assert.equal(parseMissionTransportMode(undefined), 'none');
  assert.equal(parseMissionTransportMode('invalid'), 'none');
  assert.ok(MISSION_TRANSPORT_LABELS.government.includes('دولتی'));
});

test('government vehicle mission becomes ready ONLY after deputy approval AND specialist vehicle specs', () => {
  // 1. At deputy stage
  const v0 = baseVehicle();
  const g0 = evaluateMissionVehicleGate(baseLeave, v0);
  assert.equal(g0.required, true);
  assert.equal(g0.ready, false);
  assert.match(g0.reason || '', /معاون/);

  // 2. Deputy approved & referred to specialist -> still NOT final
  const v1 = baseVehicle({
    approval_stage: 'specialist',
    deputy_approved_by_user_id: 2,
    deputy_approved_by_name: 'معاون',
  });
  assert.equal(evaluateMissionVehicleGate(baseLeave, v1).ready, false);

  // 3. Specialist approved without plate -> NOT final
  const v2 = baseVehicle({
    approval_stage: 'specialist',
    deputy_approved_by_user_id: 2,
    status: 'approved',
    specialist_specs_by_name: 'کارشناس اداری',
  });
  assert.equal(evaluateMissionVehicleGate(baseLeave, v2).ready, false);

  // 4. Specialist approved with full vehicle specs -> FINAL (قطعی)
  const v3 = {
    ...v2,
    assigned_vehicle_type: 'پژو ۴۰۵',
    vehicle_plate: '۱۲ ب ۳۴۵ ایران ۶۸',
    vehicle_driver: 'حسینی',
  };
  assert.equal(evaluateMissionVehicleGate(baseLeave, v3).ready, true);
  // Summary object shape also works (used by UI)
  assert.equal(evaluateMissionVehicleGate(baseLeave, summarizeVehicleForLeave(v3)).ready, true);
});

test('personal vehicle mission requires deputy permit and specialist confirmation (plate optional)', () => {
  const leave = { leave_type: 'مأموریت' as const, transport_mode: 'personal' as const };
  const vDepOnly = baseVehicle({
    transport_mode: 'personal',
    approval_stage: 'specialist',
    deputy_approved_by_name: 'معاون',
  });
  assert.equal(evaluateMissionVehicleGate(leave, vDepOnly).ready, false);

  const vBoth = baseVehicle({
    transport_mode: 'personal',
    approval_stage: 'specialist',
    deputy_approved_by_name: 'معاون',
    status: 'approved',
    specialist_specs_by_name: 'کارشناس خدمات و کارپردازی',
  });
  assert.equal(evaluateMissionVehicleGate(leave, vBoth).ready, true);
});

test('rejected or cancelled vehicle blocks mission finalization; none mode never requires vehicle', () => {
  const rejected = baseVehicle({ status: 'rejected' });
  assert.equal(evaluateMissionVehicleGate(baseLeave, rejected).ready, false);
  assert.match(evaluateMissionVehicleGate(baseLeave, rejected).reason || '', /رد/);

  const cancelled = baseVehicle({ status: 'cancelled' });
  assert.equal(evaluateMissionVehicleGate(baseLeave, cancelled).ready, false);

  const noneGate = evaluateMissionVehicleGate({ leave_type: 'مأموریت', transport_mode: 'none' }, undefined);
  assert.equal(noneGate.required, false);
  assert.equal(noneGate.ready, true);

  const leaveDaily = evaluateMissionVehicleGate({ leave_type: 'مرخصی روزانه', transport_mode: 'government' }, undefined);
  assert.equal(leaveDaily.required, false);
});

test('specialist specs validation enforces plate & type for government mission vehicles only', () => {
  const bad = validateSpecialistVehicleSpecs({
    category: 'vehicle',
    transport_mode: 'government',
    mission_request_id: 7,
    decision: 'approve',
    assigned_vehicle_type: 'سمند',
    vehicle_plate: '',
  });
  assert.equal(bad.ok, false);

  const good = validateSpecialistVehicleSpecs({
    category: 'vehicle',
    transport_mode: 'government',
    mission_request_id: 7,
    decision: 'approve',
    assigned_vehicle_type: 'سمند',
    vehicle_plate: '۱۵-آ-۱۲۳-۱۰',
  });
  assert.equal(good.ok, true);

  // Personal vehicle without plate is allowed
  assert.equal(
    validateSpecialistVehicleSpecs({
      category: 'vehicle',
      transport_mode: 'personal',
      mission_request_id: 8,
      decision: 'approve',
    }).ok,
    true
  );

  // Rejection never requires specs
  assert.equal(
    validateSpecialistVehicleSpecs({
      category: 'vehicle',
      transport_mode: 'government',
      mission_request_id: 7,
      decision: 'reject',
    }).ok,
    true
  );

  const v = baseVehicle({ assigned_vehicle_type: 'سمند', vehicle_plate: '۱۲۳', vehicle_driver: 'کریمی' });
  assert.match(formatAssignedVehicleLine(v), /پلاک/);
});

test('multiple vehicles per mission: specialist specifies type and plate for EACH vehicle', () => {
  const approvedBase = {
    approval_stage: 'specialist' as const,
    deputy_approved_by_user_id: 2,
    deputy_approved_by_name: 'معاون',
    status: 'approved' as const,
    specialist_specs_by_name: 'کارشناس خدمات و کارپردازی',
  };
  const twoCars = baseVehicle({
    ...approvedBase,
    assigned_vehicles: [
      { type: 'پژو ۴۰۵', plate: '۱۱ ب ۲۲۲ ایران ۱۱' },
      { type: 'سمند', plate: '۲۲ د ۳۳۳ ایران ۲۲', driver: 'احمدی' },
    ],
  });
  assert.equal(evaluateMissionVehicleGate(baseLeave, twoCars).ready, true);
  const line = formatAssignedVehicleLine(twoCars);
  assert.match(line, /پژو ۴۰۵/);
  assert.match(line, /۲۲ د ۳۳۳ ایران ۲۲/);

  // Second row missing plate -> NOT ready & validation rejects
  const badCars = baseVehicle({
    ...approvedBase,
    assigned_vehicles: [
      { type: 'پژو ۴۰۵', plate: '۱۱ ب ۲۲۲ ایران ۱۱' },
      { type: 'سمند', plate: '' },
    ],
  });
  assert.equal(evaluateMissionVehicleGate(baseLeave, badCars).ready, false);
  const val = validateSpecialistVehicleSpecs({
    category: 'vehicle',
    transport_mode: 'government',
    mission_request_id: 9,
    decision: 'approve',
    assigned_vehicles: [{ type: 'پژو ۴۰۵', plate: '۱۲۳' }, { type: 'سمند', plate: '' }],
  });
  assert.equal(val.ok, false);
  assert.match(val.error || '', /کارشناس خدمات و کارپردازی/);
});
