import {
  AssignedVehicleSpec,
  LeaveRequest,
  LeaveRequestVehicleSummary,
  MissionTransportMode,
  OfficeRequest,
} from './types';

export const MISSION_TRANSPORT_LABELS: Record<MissionTransportMode, string> = {
  government: 'وسیله نقلیه دولتی (اداری)',
  personal: 'وسیله نقلیه شخصی',
  none: 'بدون نیاز به درخواست وسیله نقلیه',
};

export function parseMissionTransportMode(raw: unknown): MissionTransportMode {
  if (raw === 'government' || raw === 'personal') return raw;
  return 'none';
}

export function summarizeVehicleForLeave(office: OfficeRequest): LeaveRequestVehicleSummary {
  return {
    id: office.id,
    status: office.status,
    approval_stage: office.approval_stage,
    transport_mode: office.transport_mode,
    vehicle_kind: office.vehicle_kind,
    assigned_vehicle_type: office.assigned_vehicle_type,
    vehicle_plate: office.vehicle_plate,
    vehicle_driver: office.vehicle_driver,
    vehicle_origin: office.vehicle_origin,
    vehicle_destination: office.vehicle_destination,
    deputy_approved_by_user_id: office.deputy_approved_by_user_id,
    deputy_approved_by_name: office.deputy_approved_by_name,
    deputy_approved_at: office.deputy_approved_at,
    specialist_specs_by_name: office.specialist_specs_by_name,
    handler_note: office.handler_note,
    ...(Array.isArray(office.assigned_vehicles) ? { assigned_vehicles: office.assigned_vehicles } : {}),
  };
}

/** نرمال‌سازی فهرست خودروهای تخصیص‌داده‌شده توسط کارشناس خدمات و کارپردازی (حداکثر ۱۰ خودرو) */
export function normalizeAssignedVehicleSpecs(raw: unknown): AssignedVehicleSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: AssignedVehicleSpec[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const type = typeof rec.type === 'string' ? rec.type.trim().slice(0, 80) : '';
    const plate = typeof rec.plate === 'string' ? rec.plate.trim().slice(0, 40) : '';
    const driver = typeof rec.driver === 'string' ? rec.driver.trim().slice(0, 80) : '';
    if (!type && !plate && !driver) continue;
    out.push({ type, plate, ...(driver ? { driver } : {}) });
  }
  return out;
}

export interface MissionVehicleGateResult {
  /** آیا این مأموریت نیازمند درخواست وسیله نقلیه است */
  required: boolean;
  /** آیا مأموریت اکنون قابل قطعی شدن است */
  ready: boolean;
  /** عنوان مرحله فعلی برای نمایش به کاربر */
  stageLabel: string;
  /** علت قفل بودن (در صورت عدم آمادگی) */
  reason?: string;
}

/**
 * قاعده قطعی شدن مأموریت:
 * - دولتی: تأیید معاون + بررسی/تأیید کارشناس + تعیین مشخصات وسیله (نوع و پلاک) توسط کارشناس
 * - شخصی: اخذ مجوز معاون + تأیید/ثبت کارشناس خدمات و کارپردازی (ارجاع داده شده)
 */
type VehicleGateSource = Pick<
  OfficeRequest,
  | 'status'
  | 'approval_stage'
  | 'vehicle_kind'
  | 'assigned_vehicle_type'
  | 'vehicle_plate'
  | 'specialist_specs_by_name'
  | 'handler_note'
  | 'assigned_vehicles'
> & {
  deputy_approved_by_user_id?: number;
  deputy_approved_at?: string;
  deputy_approved_by_name?: string;
};

export function evaluateMissionVehicleGate(
  leave: Pick<LeaveRequest, 'leave_type' | 'transport_mode'>,
  office: VehicleGateSource | null | undefined
): MissionVehicleGateResult {
  const mode = leave.transport_mode || 'none';
  if (leave.leave_type !== 'مأموریت' || mode === 'none') {
    return { required: false, ready: true, stageLabel: '' };
  }

  if (!office) {
    return {
      required: true,
      ready: false,
      stageLabel: 'درخواست خودرو ثبت نشده است',
      reason: 'درخواست وسیله نقلیه مرتبط با این مأموریت یافت نشد؛ مأموریت قابل قطعی شدن نیست.',
    };
  }

  if (office.status === 'rejected') {
    return {
      required: true,
      ready: false,
      stageLabel: 'درخواست وسیله نقلیه رد شد',
      reason: `درخواست وسیله نقلیه به دلیل «${office.handler_note || 'عدم تأیید'}» رد شده است.`,
    };
  }
  if (office.status === 'cancelled') {
    return {
      required: true,
      ready: false,
      stageLabel: 'درخواست وسیله نقلیه لغو شده است',
      reason: 'درخواست وسیله نقلیه مرتبط لغو شده است؛ برای قطعی شدن مأموریت باید درخواست جدید ثبت شود.',
    };
  }

  const deputyOk = Boolean(
    office.deputy_approved_by_user_id || office.deputy_approved_at || office.deputy_approved_by_name
  );
  if (!deputyOk || office.approval_stage === 'deputy') {
    return {
      required: true,
      ready: false,
      stageLabel:
        mode === 'government'
          ? 'در انتظار تأیید معاون و ارجاع به کارشناس خدمات و کارپردازی'
          : 'در انتظار اخذ مجوز معاون برای وسیله شخصی',
      reason:
        mode === 'government'
          ? 'مأموریت با خودروی دولتی تا زمانی که معاون تأیید نکند و به کارشناس ارجاع نشود قطعی نمی‌شود.'
          : 'استفاده از وسیله شخصی نیازمند اخذ مجوز معاون و ارجاع به کارشناس خدمات و کارپردازی است.',
    };
  }

  const specialistDone = office.status === 'approved' || office.status === 'fulfilled';
  if (!specialistDone) {
    return {
      required: true,
      ready: false,
      stageLabel:
        mode === 'government'
          ? 'ارجاع شده به کارشناس — در انتظار تعیین مشخصات خودرو'
          : 'مجوز معاون صادر شد — در انتظار بررسی کارشناس خدمات و کارپردازی',
      reason:
        mode === 'government'
          ? 'درخواست به کارشناس ارجاع شده است؛ پس از تعیین مشخصات وسیله توسط کارشناس، مأموریت قطعی می‌شود.'
          : 'پس از تأیید و ثبت درخواست توسط کارشناس خدمات و کارپردازی، مأموریت قطعی می‌شود.',
    };
  }

  if (mode === 'government') {
    const multi = office.assigned_vehicles;
    if (Array.isArray(multi) && multi.length > 0) {
      const allRowsValid = multi.every((v) => Boolean(v.type?.trim()) && Boolean(v.plate?.trim()));
      if (!office.specialist_specs_by_name || !allRowsValid) {
        return {
          required: true,
          ready: false,
          stageLabel: 'در انتظار تعیین مشخصات کامل وسایل نقلیه توسط کارشناس',
          reason: 'نوع و پلاک همه وسایل نقلیه باید توسط کارشناس خدمات و کارپردازی ثبت شود تا مأموریت قطعی شود.',
        };
      }
      return {
        required: true,
        ready: true,
        stageLabel: 'وسایل نقلیه تأیید و مشخصات آن‌ها ثبت شد',
      };
    }
    const hasType = Boolean((office.assigned_vehicle_type || office.vehicle_kind || '').trim());
    const hasPlate = Boolean((office.vehicle_plate || '').trim());
    if (!office.specialist_specs_by_name || !hasType || !hasPlate) {
      return {
        required: true,
        ready: false,
        stageLabel: 'در انتظار تعیین مشخصات کامل وسیله توسط کارشناس',
        reason: 'مشخصات وسیله (نوع خودرو و پلاک) باید توسط کارشناس خدمات و کارپردازی ثبت شود تا مأموریت قطعی شود.',
      };
    }
  }

  return {
    required: true,
    ready: true,
    stageLabel: 'خودرو تأیید و مشخصات آن ثبت شد',
  };
}

export function validateSpecialistVehicleSpecs(input: {
  category: string;
  transport_mode?: 'government' | 'personal';
  mission_request_id?: number;
  decision: string;
  assigned_vehicle_type?: unknown;
  vehicle_plate?: unknown;
  existing_vehicle_kind?: string;
  assigned_vehicles?: unknown;
}): { ok: boolean; error?: string } {
  if (input.category !== 'vehicle') return { ok: true };
  if (input.decision !== 'approve' && input.decision !== 'fulfill') return { ok: true };

  const multi = normalizeAssignedVehicleSpecs(input.assigned_vehicles);
  if (Array.isArray(input.assigned_vehicles)) {
    if (input.transport_mode === 'government' && input.mission_request_id) {
      if (multi.length === 0) {
        return {
          ok: false,
          error: 'برای قطعی شدن مأموریت، کارشناس خدمات و کارپردازی باید حداقل مشخصات یک خودرو (نوع و پلاک) را ثبت کند.',
        };
      }
      for (let i = 0; i < multi.length; i++) {
        if (!multi[i].type || !multi[i].plate) {
          return {
            ok: false,
            error: `ردیف خودرو ${i + 1}: تعیین هم «نوع وسیله نقلیه» و هم «شماره پلاک» توسط کارشناس خدمات و کارپردازی الزامی است.`,
          };
        }
      }
    }
    return { ok: true };
  }

  const plate = typeof input.vehicle_plate === 'string' ? input.vehicle_plate.trim() : '';
  const specType = typeof input.assigned_vehicle_type === 'string' ? input.assigned_vehicle_type.trim() : '';

  if (input.transport_mode === 'government' && input.mission_request_id) {
    const effectiveType = specType || (input.existing_vehicle_kind || '').trim();
    if (!effectiveType || !plate) {
      return {
        ok: false,
        error:
          'برای قطعی شدن مأموریت، کارشناس خدمات و کارپردازی باید مشخصات وسیله دولتی شامل «نوع خودرو» و «پلاک وسیله نقلیه» را کامل وارد کند.',
      };
    }
  }
  return { ok: true };
}

export function formatAssignedVehicleLine(office: OfficeRequest): string {
  if (Array.isArray(office.assigned_vehicles) && office.assigned_vehicles.length > 0) {
    const multi = office.assigned_vehicles.length > 1;
    return office.assigned_vehicles
      .map((v, i) =>
        [
          multi ? `خودرو ${i + 1}` : '',
          `نوع: ${v.type}`,
          `پلاک: ${v.plate}`,
          v.driver ? `راننده: ${v.driver}` : '',
        ]
          .filter(Boolean)
          .join(' ')
      )
      .join(' / ');
  }
  const parts = [
    office.assigned_vehicle_type ? `نوع: ${office.assigned_vehicle_type}` : office.vehicle_kind ? `نوع: ${office.vehicle_kind}` : '',
    office.vehicle_plate ? `پلاک: ${office.vehicle_plate}` : '',
    office.vehicle_driver ? `راننده: ${office.vehicle_driver}` : '',
  ].filter(Boolean);
  return parts.join(' | ');
}
