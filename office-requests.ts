import {
  OfficeRequest,
  OfficeRequestCategory,
  OfficeRequestItem,
  OfficeRequestStatus,
  PublicUser,
  RequestRoutingConfig,
} from './types';

export const OFFICE_REQUEST_STATUS_LABELS: Record<OfficeRequestStatus, string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأیید شده',
  fulfilled: 'انجام / تحویل شده',
  rejected: 'رد شده',
  cancelled: 'لغو شده',
};

export const OFFICE_REQUEST_CATEGORY_LABELS: Record<OfficeRequestCategory, string> = {
  supply: 'اقلام مصرفی',
  meal: 'غذا و ناهار',
  meeting: 'برگزاری جلسه',
  vehicle: 'وسیله نقلیه',
};

export const VEHICLE_KIND_OPTIONS = [
  'خودروی اداری',
  'خودروی اداری (سواری)',
  'مینی‌بوس',
  'اتوبوس',
  'خودروی امداد / ویژه',
];

/** فهرست پیشنهادی نوع خودروها برای انتخاب توسط کارشناس خدمات و کارپردازی (امکان تایپ دلخواه هم وجود دارد) */
export const SPECIALIST_VEHICLE_TYPE_OPTIONS = [
  ...VEHICLE_KIND_OPTIONS,
  'خودروی شخصی',
  'سمند',
  'سمند LX',
  'پژو ۴۰۵',
  'پژو پارس',
  'پژو ۲۰۷',
  'دنا',
  'دنا پلاس',
  'شاهین',
  'ساینا',
  'کوییک',
  'تیبا',
  'رنو ساندرو',
  'رنو تندر ۹۰',
  'رنو مگان',
  'هیوندای النترا',
  'جک S5',
  'ام‌وی‌ام ۳۱۵',
  'وانت نیسان',
  'وانت آریسان',
];

export const COMMON_SUPPLY_UNITS = ['عدد', 'بسته', 'کارتن', 'جلد', 'شیشه', 'کیلوگرم', 'متر', 'ست'];

export const DEFAULT_MEETING_HALL = 'سالن اجتماعات اداره';

export const MEETING_SERVICE_OPTIONS = [
  'پذیرایی (چای / شیرینی / میوه)',
  'ناهار مهمانان',
  'ویدئو پروژکتور و نمایشگر',
  'سیستم صوتی و میکروفون',
  'چیدمان صندلی‌ها',
  'تنظیم صورتجلسه / دعوت‌نامه',
];

export function formatOfficeRequestStatus(status: OfficeRequestStatus): string {
  return OFFICE_REQUEST_STATUS_LABELS[status] || status;
}

export function getRoutingListForCategory(
  routing: RequestRoutingConfig | undefined,
  category: OfficeRequestCategory
): number[] {
  if (!routing) return [];
  if (category === 'supply') return Array.isArray(routing.supply_handler_user_ids) ? routing.supply_handler_user_ids : [];
  if (category === 'meal') return Array.isArray(routing.meal_handler_user_ids) ? routing.meal_handler_user_ids : [];
  if (category === 'meeting') return Array.isArray(routing.meeting_handler_user_ids) ? routing.meeting_handler_user_ids : [];
  if (category === 'vehicle') return Array.isArray(routing.vehicle_handler_user_ids) ? routing.vehicle_handler_user_ids : [];
  return [];
}

export function canUserManageOfficeCategory(
  user: Pick<PublicUser, 'id' | 'role' | 'permissions'> | null | undefined,
  category: OfficeRequestCategory,
  routing?: RequestRoutingConfig
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'employee') return false;
  const routedIds = getRoutingListForCategory(routing, category);
  if (routedIds.length > 0) {
    return typeof user.id === 'number' && routedIds.includes(user.id);
  }
  if (category === 'supply') return Boolean(user.permissions?.manage_supplies);
  if (category === 'meal') return Boolean(user.permissions?.manage_meals);
  if (category === 'meeting') return Boolean(user.permissions?.manage_meetings);
  if (category === 'vehicle') return Boolean(user.permissions?.manage_vehicles);
  return false;
}

export function isOfficeDeputyUser(
  user: Pick<PublicUser, 'id' | 'role'> | null | undefined,
  routing?: RequestRoutingConfig
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Array.isArray(routing?.deputy_approver_user_ids) && routing.deputy_approver_user_ids.includes(user.id);
}

export function officeRequestStatusLabel(req: Pick<OfficeRequest, 'status' | 'approval_stage'>): string {
  if (req.status === 'pending' && req.approval_stage === 'deputy') return 'در انتظار تأیید معاون';
  return formatOfficeRequestStatus(req.status);
}

export function formatOfficeRequestDetails(r: OfficeRequest): string {
  if (r.category === 'supply') {
    return (r.items || []).map((it) => `${it.name}: ${it.quantity} ${it.unit}`).join(' | ') || '—';
  }
  if (r.category === 'meal') {
    return `${r.meal_type || 'ناهار'} — ${r.meal_count || 1} پرس`;
  }
  if (r.category === 'vehicle') {
    const route = `${r.vehicle_origin || 'محل اداره'} به ${r.vehicle_destination || '—'}`;
    const times = r.vehicle_depart_time
      ? `ساعت ${r.vehicle_depart_time}${r.vehicle_return_time ? ` تا ${r.vehicle_return_time}` : ''}`
      : '';
    const platePart = r.vehicle_plate ? ` | پلاک: ${r.vehicle_plate}` : '';
    const driverPart = r.vehicle_driver ? ` | راننده: ${r.vehicle_driver}` : '';
    const kindLabel = r.assigned_vehicle_type || r.vehicle_kind || 'خودروی اداری';
    return `نوع: ${kindLabel}${platePart}${driverPart} | مسیر: ${route}${times ? ` | ${times}` : ''} | مسافران: ${r.passenger_count || 1} نفر`;
  }
  return `${r.meeting_title || '—'} (${r.meeting_hall || DEFAULT_MEETING_HALL} — ${r.meeting_time_from || ''} تا ${r.meeting_time_to || ''} — ${r.attendee_count || 0} نفر)`;
}

export function canUserHandleOfficeRequest(
  user: Pick<PublicUser, 'id' | 'role' | 'permissions'> | null | undefined,
  request: Pick<OfficeRequest, 'category' | 'assigned_handler_user_id'>,
  routing?: RequestRoutingConfig
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'employee') return false;
  if (request.assigned_handler_user_id) {
    return typeof user.id === 'number' && request.assigned_handler_user_id === user.id;
  }
  return canUserManageOfficeCategory(user, request.category, routing);
}

export function filterOfficeRequestsForUser(
  user: Pick<PublicUser, 'id' | 'role' | 'permissions' | 'emp_id'> | null | undefined,
  requests: OfficeRequest[],
  routing?: RequestRoutingConfig,
  options?: { personalOnly?: boolean }
): OfficeRequest[] {
  if (!user) return [];
  if (options?.personalOnly) {
    return user.emp_id ? requests.filter((r) => r.emp_id === user.emp_id) : [];
  }
  if (user.role === 'admin') return requests;
  if (user.role === 'employee') {
    return user.emp_id ? requests.filter((r) => r.emp_id === user.emp_id) : [];
  }
  const deputyIds = Array.isArray(routing?.deputy_approver_user_ids) ? routing.deputy_approver_user_ids : [];
  return requests.filter((r) => {
    if (r.status === 'pending' && r.approval_stage === 'deputy') {
      // Awaiting deputy stage: visible in cartable ONLY to designated deputy approvers (admin handled above).
      // If no explicit deputy list is configured, allow mission/leave approvers (deputies) to see it.
      if (deputyIds.length > 0) return user.id !== undefined && deputyIds.includes(user.id);
      return user.id !== undefined && Boolean(user.permissions?.approve_requests);
    }
    if (canUserHandleOfficeRequest(user, r, routing)) return true;
    if (typeof user.id === 'number' && r.referred_from_user_id === user.id) return true;
    if (typeof user.id === 'number' && r.deputy_approved_by_user_id === user.id) return true;
    return false;
  });
}

export function hasMeetingHallConflict(
  requests: OfficeRequest[],
  candidate: {
    target_date: string;
    meeting_hall: string;
    meeting_time_from: string;
    meeting_time_to: string;
    exclude_id?: number;
  }
): OfficeRequest | null {
  const normHall = candidate.meeting_hall.trim().toLowerCase();
  for (const r of requests) {
    if (r.category !== 'meeting') continue;
    if (candidate.exclude_id && r.id === candidate.exclude_id) continue;
    if (r.status === 'cancelled' || r.status === 'rejected') continue;
    if (r.target_date !== candidate.target_date) continue;
    const rHall = (r.meeting_hall || DEFAULT_MEETING_HALL).trim().toLowerCase();
    if (rHall !== normHall) continue;
    if (!r.meeting_time_from || !r.meeting_time_to) continue;
    const overlaps =
      r.meeting_time_from < candidate.meeting_time_to &&
      candidate.meeting_time_from < r.meeting_time_to;
    if (overlaps) return r;
  }
  return null;
}

export function validateOfficeRequestInput(input: {
  category?: unknown;
  target_date?: unknown;
  items?: unknown;
  meal_type?: unknown;
  meal_count?: unknown;
  meeting_title?: unknown;
  meeting_hall?: unknown;
  meeting_time_from?: unknown;
  meeting_time_to?: unknown;
  attendee_count?: unknown;
  meeting_services?: unknown;
  vehicle_kind?: unknown;
  vehicle_origin?: unknown;
  vehicle_destination?: unknown;
  vehicle_depart_time?: unknown;
  vehicle_return_time?: unknown;
  passenger_count?: unknown;
  note?: unknown;
}): {
  ok: boolean;
  error?: string;
  data?: {
    category: OfficeRequestCategory;
    target_date: string;
    items: OfficeRequestItem[];
    meal_type?: string;
    meal_count?: number;
    meeting_title?: string;
    meeting_hall?: string;
    meeting_time_from?: string;
    meeting_time_to?: string;
    attendee_count?: number;
    meeting_services?: string[];
    vehicle_kind?: string;
    vehicle_origin?: string;
    vehicle_destination?: string;
    vehicle_depart_time?: string;
    vehicle_return_time?: string;
    passenger_count?: number;
    note: string;
  };
} {
  const category = input.category;
  if (category !== 'supply' && category !== 'meal' && category !== 'meeting' && category !== 'vehicle') {
    return { ok: false, error: 'نوع درخواست معتبر نیست.' };
  }

  const target_date = typeof input.target_date === 'string' ? input.target_date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target_date)) {
    return { ok: false, error: 'تاریخ مورد نیاز باید معتبر باشد.' };
  }

  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 400) : '';

  if (category === 'supply') {
    const rawItems = Array.isArray(input.items) ? input.items : [];
    const items: OfficeRequestItem[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
      const unit = typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim().slice(0, 20) : 'عدد';
      const qty = Number(r.quantity);
      if (!name) continue;
      if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) {
        return { ok: false, error: `تعداد قلم «${name}» باید عددی معتبر باشد.` };
      }
      items.push({ name, quantity: Math.round(qty * 10) / 10, unit });
    }
    if (items.length === 0) {
      return { ok: false, error: 'حداقل یک قلم مصرفی را وارد کنید.' };
    }
    return {
      ok: true,
      data: { category, target_date, items, note },
    };
  }

  if (category === 'meal') {
    const meal_type =
      typeof input.meal_type === 'string' && input.meal_type.trim()
        ? input.meal_type.trim().slice(0, 60)
        : 'ناهار';
    const rawCount = Number(input.meal_count ?? 1);
    if (!Number.isFinite(rawCount) || !Number.isInteger(rawCount) || rawCount < 1 || rawCount > 50) {
      return { ok: false, error: 'تعداد پرس غذا باید عددی صحیح بین ۱ تا ۵۰ باشد.' };
    }
    return {
      ok: true,
      data: {
        category,
        target_date,
        items: [],
        meal_type,
        meal_count: rawCount,
        note,
      },
    };
  }

  if (category === 'vehicle') {
    const clockReV = /^([01]\d|2[0-3]):[0-5]\d$/;
    const vehicle_kind =
      typeof input.vehicle_kind === 'string' && input.vehicle_kind.trim()
        ? input.vehicle_kind.trim().slice(0, 60)
        : 'خودروی اداری';
    const vehicle_origin =
      typeof input.vehicle_origin === 'string' && input.vehicle_origin.trim()
        ? input.vehicle_origin.trim().slice(0, 120)
        : 'محل اداره';
    const vehicle_destination =
      typeof input.vehicle_destination === 'string' ? input.vehicle_destination.trim().slice(0, 150) : '';
    if (!vehicle_destination) {
      return { ok: false, error: 'مقصد حرکت وسیله نقلیه را وارد کنید.' };
    }
    const vehicle_depart_time =
      typeof input.vehicle_depart_time === 'string' ? input.vehicle_depart_time.trim() : '';
    const vehicle_return_time =
      typeof input.vehicle_return_time === 'string' ? input.vehicle_return_time.trim() : '';
    if (vehicle_depart_time && !clockReV.test(vehicle_depart_time)) {
      return { ok: false, error: 'ساعت حرکت باید به‌صورت HH:MM معتبر باشد.' };
    }
    if (vehicle_return_time && !clockReV.test(vehicle_return_time)) {
      return { ok: false, error: 'ساعت بازگشت باید به‌صورت HH:MM معتبر باشد.' };
    }
    if (vehicle_depart_time && vehicle_return_time && vehicle_return_time <= vehicle_depart_time) {
      return { ok: false, error: 'ساعت بازگشت باید بعد از ساعت حرکت باشد.' };
    }
    const passengerRaw = Number(input.passenger_count ?? 1);
    if (!Number.isInteger(passengerRaw) || passengerRaw < 1 || passengerRaw > 60) {
      return { ok: false, error: 'تعداد مسافران باید عددی صحیح بین ۱ تا ۶۰ باشد.' };
    }
    return {
      ok: true,
      data: {
        category,
        target_date,
        items: [],
        vehicle_kind,
        vehicle_origin,
        vehicle_destination,
        ...(vehicle_depart_time ? { vehicle_depart_time } : {}),
        ...(vehicle_return_time ? { vehicle_return_time } : {}),
        passenger_count: passengerRaw,
        note,
      },
    };
  }

  // Meeting / assembly hall validation
  const meeting_title =
    typeof input.meeting_title === 'string' ? input.meeting_title.trim().slice(0, 120) : '';
  if (!meeting_title) {
    return { ok: false, error: 'لطفاً عنوان یا موضوع جلسه را وارد کنید.' };
  }
  const meeting_hall =
    typeof input.meeting_hall === 'string' && input.meeting_hall.trim()
      ? input.meeting_hall.trim().slice(0, 80)
      : DEFAULT_MEETING_HALL;
  const clockRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  const meeting_time_from =
    typeof input.meeting_time_from === 'string' ? input.meeting_time_from.trim() : '';
  const meeting_time_to =
    typeof input.meeting_time_to === 'string' ? input.meeting_time_to.trim() : '';
  if (!clockRe.test(meeting_time_from) || !clockRe.test(meeting_time_to)) {
    return { ok: false, error: 'ساعت شروع و پایان جلسه باید به‌صورت معتبر (HH:MM) وارد شود.' };
  }
  if (meeting_time_to <= meeting_time_from) {
    return { ok: false, error: 'ساعت پایان جلسه باید بعد از ساعت شروع باشد.' };
  }
  const rawAttendees = Number(input.attendee_count ?? 1);
  if (!Number.isFinite(rawAttendees) || !Number.isInteger(rawAttendees) || rawAttendees < 1 || rawAttendees > 1000) {
    return { ok: false, error: 'تعداد شرکت‌کنندگان باید عددی صحیح بین ۱ تا ۱۰۰۰ باشد.' };
  }
  const meeting_services = Array.isArray(input.meeting_services)
    ? Array.from(
        new Set(
          input.meeting_services
            .map((s) => (typeof s === 'string' ? s.trim().slice(0, 60) : ''))
            .filter(Boolean)
        )
      )
    : [];

  return {
    ok: true,
    data: {
      category,
      target_date,
      items: [],
      meeting_title,
      meeting_hall,
      meeting_time_from,
      meeting_time_to,
      attendee_count: rawAttendees,
      meeting_services,
      note,
    },
  };
}

export function computeOfficeRequestStats(
  requests: OfficeRequest[],
  todayIso: string
): {
  supplyPending: number;
  mealPending: number;
  meetingPending: number;
  vehiclePending: number;
  todayMealCount: number;
  todayMealRequests: number;
  todayMeetingCount: number;
  totalPending: number;
} {
  let supplyPending = 0;
  let mealPending = 0;
  let meetingPending = 0;
  let vehiclePending = 0;
  let todayMealCount = 0;
  let todayMealRequests = 0;
  let todayMeetingCount = 0;

  for (const r of requests) {
    if (r.status === 'pending') {
      if (r.category === 'supply') supplyPending += 1;
      else if (r.category === 'meal') mealPending += 1;
      else if (r.category === 'meeting') meetingPending += 1;
      else if (r.category === 'vehicle') vehiclePending += 1;
    }
    if (
      r.category === 'meal' &&
      r.target_date === todayIso &&
      (r.status === 'pending' || r.status === 'approved' || r.status === 'fulfilled')
    ) {
      todayMealCount += Number(r.meal_count) || 1;
      todayMealRequests += 1;
    }
    if (
      r.category === 'meeting' &&
      r.target_date === todayIso &&
      (r.status === 'pending' || r.status === 'approved' || r.status === 'fulfilled')
    ) {
      todayMeetingCount += 1;
    }
  }

  return {
    supplyPending,
    mealPending,
    meetingPending,
    vehiclePending,
    todayMealCount,
    todayMealRequests,
    todayMeetingCount,
    totalPending: supplyPending + mealPending + meetingPending + vehiclePending,
  };
}
