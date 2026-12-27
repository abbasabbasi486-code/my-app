import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  Forward,
  Globe,
  HeartPulse,
  History,
  KeyRound,
  LayoutGrid,
  LogOut,
  MapPin,
  Moon,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sun,
  Trash2,
  Users,
  UtensilsCrossed,
  XCircle,
  Car,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiRequestError, downloadAuthenticated } from '../lib/api';
import { formatDurationFa } from '../lib/attendance';
import { composeMissionDestination, getCitiesForProvince, IRAN_PROVINCES } from '../lib/iran-locations';
import { formatJalaliVerbose, gregorianToJalali, toPersianDigits } from '../lib/jalali';
import {
  computeHoursBetweenTimes,
  computeRequestDurationLabel,
  formatDaysAndHoursFa,
  formatRequestStatusLabel,
  inferLeaveSubtype,
} from '../lib/leave-requests';
import {
  COMMON_SUPPLY_UNITS,
  DEFAULT_MEETING_HALL,
  formatOfficeRequestStatus,
  MEETING_SERVICE_OPTIONS,
  VEHICLE_KIND_OPTIONS,
  officeRequestStatusLabel,
} from '../lib/office-requests';
import { MISSION_TRANSPORT_LABELS } from '../lib/mission-vehicle';
import { formatUrlDisplayHost, resolvePortalLinks } from '../lib/portal-links';
import { clampFontSizePx, UiPreferences } from '../lib/preferences';
import {
  EmployeePortalPayload,
  LeaveRequest,
  LeaveRequestStatus,
  LeaveSubtype,
  LeaveType,
  MissionTransportMode,
  OfficeRequest,
  OfficeRequestItem,
  OfficeRequestStatus,
  PublicUser,
} from '../lib/types';
import { APP_VERSION_FA } from '../lib/version';
import { Avatar } from './Avatar';
import { EmployeeAnalyticsTab } from './EmployeeAnalyticsTab';
import { JalaliDatePicker } from './JalaliDatePicker';
import { PrintableRequestSlipModal, PrintableSlipData } from './PrintableRequestSlipModal';
import { MinutesView } from './MinutesView';
import { minutesApi } from '../lib/minutes-api';

interface EmployeePortalViewProps {
  currentUser: PublicUser;
  uiPrefs: UiPreferences;
  onChangePrefs: (next: UiPreferences) => void;
  onLogout: () => void;
  onBackToAdmin?: () => void;
  onSaveAndExit?: () => void;
  savingAndExiting?: boolean;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type PortalTab = 'new' | 'history' | 'attendance' | 'analytics';

const STATUS_BADGE: Record<LeaveRequestStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const OFFICE_STATUS_BADGE: Record<OfficeRequestStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-blue-50 text-blue-800 border-blue-200',
  fulfilled: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatFileSizeFa(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toPersianDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(1))} مگابایت`;
}

const ROW_STATUS_BADGE: Record<string, string> = {
  عادی: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'تأخیر/تعجیل': 'bg-amber-50 text-amber-700 border-amber-200',
  'تردد ناقص': 'bg-rose-50 text-rose-700 border-rose-200',
  غیبت: 'bg-rose-50 text-rose-700 border-rose-200',
  تعطیل: 'bg-slate-100 text-slate-600 border-slate-200',
  تعطیل‌کاری: 'bg-sky-50 text-sky-700 border-sky-200',
  'مرخصی روزانه': 'bg-blue-50 text-blue-700 border-blue-200',
  مأموریت: 'bg-violet-50 text-violet-700 border-violet-200',
};

function formatTimestampFa(iso?: string): string {
  if (!iso || iso.length < 16) return '—';
  const datePart = iso.slice(0, 10);
  const timePart = iso.slice(11, 16);
  return `${toPersianDigits(gregorianToJalali(datePart))} — ${toPersianDigits(timePart)}`;
}

export function EmployeePortalView({
  currentUser,
  uiPrefs,
  onChangePrefs,
  onLogout,
  onBackToAdmin,
  onSaveAndExit,
  savingAndExiting = false,
  onNotify,
}: EmployeePortalViewProps) {
  const [portal, setPortal] = useState<EmployeePortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [section, setSection] = useState<'home' | 'leaves' | 'supplies' | 'meals' | 'meetings' | 'vehicle' | 'minutes'>('home');
  const [pendingMinutesBadge, setPendingMinutesBadge] = useState(0);
  const [tab, setTab] = useState<PortalTab>('new');
  const lastVersionRef = useRef<number>(0);
  const [officeReqs, setOfficeReqs] = useState<OfficeRequest[]>([]);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);

  // Request form state
  const [leaveType, setLeaveType] = useState<LeaveType>('مرخصی روزانه');
  const [leaveSubtype, setLeaveSubtype] = useState<LeaveSubtype>('استحقاقی');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timeFrom, setTimeFrom] = useState('08:00');
  const [timeTo, setTimeTo] = useState('10:00');
  const [useClockWindow, setUseClockWindow] = useState(true);
  const [manualHours, setManualHours] = useState('2');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [letterNumber, setLetterNumber] = useState('');
  const [destination, setDestination] = useState('');
  const [transportMode, setTransportMode] = useState<MissionTransportMode>('none');
  const [vehKind, setVehKind] = useState('خودروی اداری (سواری)');
  const [vehOrigin, setVehOrigin] = useState('محل اداره');
  const [vehPassengers, setVehPassengers] = useState('1');
  const [reason, setReason] = useState('');
  const [assignedApproverId, setAssignedApproverId] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);

  // Supply request form state
  const [supplyDate, setSupplyDate] = useState('');
  const [supplyItems, setSupplyItems] = useState<Array<{ name: string; quantity: string; unit: string }>>([
    { name: '', quantity: '1', unit: 'عدد' },
  ]);
  const [supplyNote, setSupplyNote] = useState('');
  const [submittingSupply, setSubmittingSupply] = useState(false);

  // Meal request form state
  const [mealDate, setMealDate] = useState('');
  const [mealType, setMealType] = useState('ناهار');
  const [mealCount, setMealCount] = useState('1');
  const [mealNote, setMealNote] = useState('');
  const [submittingMeal, setSubmittingMeal] = useState(false);

  // Meeting hall booking form state
  const [meetingDate, setMeetingDate] = useState('');
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingHall, setMeetingHall] = useState(DEFAULT_MEETING_HALL);
  const [meetingTimeFrom, setMeetingTimeFrom] = useState('09:00');
  const [meetingTimeTo, setMeetingTimeTo] = useState('11:00');
  const [attendeeCount, setAttendeeCount] = useState('15');
  const [meetingServices, setMeetingServices] = useState<string[]>([]);
  const [meetingNote, setMeetingNote] = useState('');
  const [submittingMeeting, setSubmittingMeeting] = useState(false);

  // Vehicle request form state
  const [vehicleDate, setVehicleDate] = useState('');
  const [vehicleKind, setVehicleKind] = useState(VEHICLE_KIND_OPTIONS[0]);
  const [vehicleOrigin, setVehicleOrigin] = useState('محل اداره');
  const [vehicleDestination, setVehicleDestination] = useState('');
  const [vehicleDepartTime, setVehicleDepartTime] = useState('08:00');
  const [vehicleReturnTime, setVehicleReturnTime] = useState('12:00');
  const [vehiclePassengers, setVehiclePassengers] = useState('2');
  const [vehicleNote, setVehicleNote] = useState('');
  const [submittingVehicle, setSubmittingVehicle] = useState(false);

  const [cancellingOfficeId, setCancellingOfficeId] = useState<number | null>(null);
  const [printSlip, setPrintSlip] = useState<PrintableSlipData | null>(null);

  // UI states
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  const loadPortal = useCallback(async (initDates = false) => {
    try {
      const [payload, ver, officeData] = await Promise.all([
        api.getPortalMe(),
        api.getVersion().catch(() => null),
        api.getOfficeRequests('mine').catch(() => null),
      ]);
      setPortal(payload);
      if (ver) lastVersionRef.current = ver.version;
      if (officeData) setOfficeReqs(officeData.requests);
      setError('');
      if (initDates) {
        setDateFrom(payload.todayIso);
        setDateTo(payload.todayIso);
        setSupplyDate(payload.todayIso);
        setMealDate(payload.todayIso);
        setMeetingDate(payload.todayIso);
        setVehicleDate(payload.todayIso);
        const approverOptions = (payload.available_approvers || []).filter(
          (a) => a.id !== currentUser.id
        );
        const preferred =
          payload.default_approver_user_id &&
          approverOptions.some((a) => a.id === payload.default_approver_user_id)
            ? payload.default_approver_user_id
            : approverOptions[0]?.id;
        if (preferred) setAssignedApproverId(preferred);
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onLogout();
        return;
      }
      setError(err instanceof Error ? err.message : 'خطا در دریافت اطلاعات پنل پرسنلی');
    } finally {
      setLoading(false);
    }
  }, [onLogout, currentUser.id]);

  useEffect(() => {
    let active = true;
    minutesApi
      .list()
      .then((r) => {
        if (!active) return;
        const cnt = (r.minutes || []).filter(
          (m) =>
            m.status === 'pending_signatures' &&
            m.members.some(
              (mb) =>
                mb.status === 'pending' &&
                ((currentUser.emp_id && mb.emp_id === currentUser.emp_id) || mb.name === currentUser.display_name)
            )
        ).length;
        setPendingMinutesBadge(cnt);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser.emp_id, currentUser.display_name, section]);

  useEffect(() => {
    loadPortal(true);
  }, [loadPortal]);

  // Live online sync: refresh automatically when admin/approver updates status or data
  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const ver = await api.getVersion();
        if (lastVersionRef.current > 0 && ver.version > lastVersionRef.current) {
          await loadPortal(false);
        } else if (lastVersionRef.current === 0) {
          lastVersionRef.current = ver.version;
        }
      } catch {
        // ignore transient poll error
      }
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [loadPortal]);

  const computedHourlyDuration = useMemo(() => {
    if (leaveType !== 'مرخصی ساعتی') return null;
    if (!useClockWindow) return Math.max(0.5, Number(manualHours) || 0);
    return computeHoursBetweenTimes(timeFrom, timeTo);
  }, [leaveType, useClockWindow, manualHours, timeFrom, timeTo]);

  const availableCities = useMemo(() => getCitiesForProvince(province), [province]);
  const mySupplyReqs = useMemo(() => officeReqs.filter((r) => r.category === 'supply'), [officeReqs]);
  const myMealReqs = useMemo(() => officeReqs.filter((r) => r.category === 'meal'), [officeReqs]);
  const myMeetingReqs = useMemo(() => officeReqs.filter((r) => r.category === 'meeting'), [officeReqs]);
  const approverOptions = useMemo(
    () => (portal?.available_approvers || []).filter((a) => a.id !== currentUser.id),
    [portal?.available_approvers, currentUser.id]
  );
  const pendingSupplyCount = useMemo(
    () => mySupplyReqs.filter((r) => r.status === 'pending').length,
    [mySupplyReqs]
  );
  const pendingMealCount = useMemo(
    () => myMealReqs.filter((r) => r.status === 'pending').length,
    [myMealReqs]
  );
  const pendingMeetingCount = useMemo(
    () => myMeetingReqs.filter((r) => r.status === 'pending').length,
    [myMeetingReqs]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dateFrom) {
      onNotify('لطفاً تاریخ شروع را انتخاب کنید.', 'err');
      return;
    }
    const finalDateTo = leaveType === 'مرخصی ساعتی' ? dateFrom : dateTo || dateFrom;
    const composedDestination =
      leaveType === 'مأموریت'
        ? composeMissionDestination({
            province,
            city,
            detail: destination,
          })
        : '';
    setSubmitting(true);
    try {
      const res = await api.submitLeaveRequest({
        leave_type: leaveType,
        leave_subtype: leaveType === 'مأموریت' ? undefined : leaveSubtype,
        date_from: dateFrom,
        date_to: finalDateTo,
        hours: leaveType === 'مرخصی ساعتی' && !useClockWindow ? Number(manualHours) || 1 : undefined,
        time_from:
          (leaveType === 'مرخصی ساعتی' && useClockWindow) || (leaveType === 'مأموریت' && timeFrom && timeTo)
            ? timeFrom
            : undefined,
        time_to:
          (leaveType === 'مرخصی ساعتی' && useClockWindow) || (leaveType === 'مأموریت' && timeFrom && timeTo)
            ? timeTo
            : undefined,
        province: leaveType === 'مأموریت' && province ? province : undefined,
        city: leaveType === 'مأموریت' && city ? city : undefined,
        letter_number: leaveType === 'مأموریت' && letterNumber.trim() ? letterNumber.trim() : undefined,
        destination: leaveType === 'مأموریت' ? composedDestination : undefined,
        transport_mode: leaveType === 'مأموریت' ? transportMode : undefined,
        ...(leaveType === 'مأموریت' && transportMode !== 'none'
          ? {
              vehicle_preferences: {
                vehicle_kind: transportMode === 'personal' ? 'خودروی شخصی' : vehKind,
                vehicle_origin: vehOrigin.trim() || 'محل اداره',
                passenger_count: Number(vehPassengers) || 1,
                ...(timeFrom ? { vehicle_depart_time: timeFrom } : {}),
                ...(timeTo ? { vehicle_return_time: timeTo } : {}),
              },
            }
          : {}),
        reason: reason.trim(),
        assigned_approver_user_id: assignedApproverId === '' ? undefined : assignedApproverId,
      });
      setReason('');
      setDestination('');
      setProvince('');
      setCity('');
      setLetterNumber('');
      setTransportMode('none');
      if (res.vehicle_request) {
        onNotify(
          transportMode === 'government'
            ? 'مأموریت و درخواست خودروی دولتی ثبت و به معاون و کارشناس خدمات و کارپردازی ارجاع شد؛ پس از تعیین مشخصات خودرو، مأموریت قطعی می‌شود.'
            : 'مأموریت و درخواست مجوز خودروی شخصی ثبت و به معاون و کارشناس خدمات و کارپردازی ارجاع شد؛ پس از تأییدها، مأموریت قطعی می‌شود.'
        );
      } else if (res.warnings && res.warnings.length > 0) {
        onNotify('درخواست ثبت شد و برای بررسی به تأییدکننده ارسال گردید (دارای هشدار تردد همزمان).');
      } else {
        onNotify('درخواست شما با موفقیت ثبت و برای تأیید ارسال شد.');
      }
      await loadPortal(false);
      setTab('history');
      setExpandedId(res.request.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ثبت درخواست', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSupply = async (e: FormEvent) => {
    e.preventDefault();
    if (!supplyDate) {
      onNotify('لطفاً تاریخ مورد نیاز را انتخاب کنید.', 'err');
      return;
    }
    const items: OfficeRequestItem[] = supplyItems
      .map((it) => ({
        name: it.name.trim(),
        quantity: Number(it.quantity),
        unit: it.unit.trim() || 'عدد',
      }))
      .filter((it) => it.name.length > 0);
    if (items.length === 0) {
      onNotify('حداقل یک قلم مصرفی وارد کنید.', 'err');
      return;
    }
    setSubmittingSupply(true);
    try {
      await api.submitOfficeRequest({
        category: 'supply',
        target_date: supplyDate,
        items,
        note: supplyNote.trim(),
      });
      setSupplyItems([{ name: '', quantity: '1', unit: 'عدد' }]);
      setSupplyNote('');
      onNotify('درخواست اقلام مصرفی ثبت و برای کارشناس مربوطه ارسال شد.');
      await loadPortal(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ثبت درخواست اقلام مصرفی', 'err');
    } finally {
      setSubmittingSupply(false);
    }
  };

  const handleSubmitMeal = async (e: FormEvent) => {
    e.preventDefault();
    if (!mealDate) {
      onNotify('لطفاً تاریخ مورد نیاز غذا را انتخاب کنید.', 'err');
      return;
    }
    const count = Number(mealCount);
    if (!Number.isInteger(count) || count < 1 || count > 50) {
      onNotify('تعداد پرس غذا باید عددی صحیح بین ۱ تا ۵۰ باشد.', 'err');
      return;
    }
    setSubmittingMeal(true);
    try {
      await api.submitOfficeRequest({
        category: 'meal',
        target_date: mealDate,
        meal_type: mealType.trim() || 'ناهار',
        meal_count: count,
        note: mealNote.trim(),
      });
      setMealCount('1');
      setMealNote('');
      onNotify('درخواست غذا با موفقیت ثبت و برای کارشناس غذا و ناهار ارسال شد.');
      await loadPortal(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ثبت درخواست غذا', 'err');
    } finally {
      setSubmittingMeal(false);
    }
  };

  const handleSubmitMeeting = async (e: FormEvent) => {
    e.preventDefault();
    if (!meetingDate) {
      onNotify('لطفاً تاریخ برگزاری جلسه را انتخاب کنید.', 'err');
      return;
    }
    if (!meetingTitle.trim()) {
      onNotify('عنوان جلسه را وارد کنید.', 'err');
      return;
    }
    const count = Number(attendeeCount);
    if (!Number.isInteger(count) || count < 1 || count > 500) {
      onNotify('تعداد شرکت‌کنندگان باید عددی صحیح بین ۱ تا ۵۰۰ باشد.', 'err');
      return;
    }
    setSubmittingMeeting(true);
    try {
      const res = await api.submitOfficeRequest({
        category: 'meeting',
        target_date: meetingDate,
        meeting_title: meetingTitle.trim(),
        meeting_hall: meetingHall.trim() || DEFAULT_MEETING_HALL,
        meeting_time_from: meetingTimeFrom,
        meeting_time_to: meetingTimeTo,
        attendee_count: count,
        meeting_services: meetingServices,
        note: meetingNote.trim(),
      });
      setMeetingTitle('');
      setMeetingServices([]);
      setMeetingNote('');
      if (res.warning) {
        onNotify(`درخواست ثبت شد (هشدار تداخل سالن: ${res.warning})`);
      } else {
        onNotify('درخواست برگزاری جلسه ثبت و برای کارشناس سالن اجتماعات ارسال شد.');
      }
      await loadPortal(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ثبت درخواست جلسه', 'err');
    } finally {
      setSubmittingMeeting(false);
    }
  };

  const handleSubmitVehicle = async (e: FormEvent) => {
    e.preventDefault();
    if (!vehicleDate) {
      onNotify('لطفاً تاریخ مورد نیاز خودرو را انتخاب کنید.', 'err');
      return;
    }
    if (!vehicleDestination.trim()) {
      onNotify('مقصد حرکت را وارد کنید.', 'err');
      return;
    }
    const pax = Number(vehiclePassengers);
    if (!Number.isInteger(pax) || pax < 1 || pax > 60) {
      onNotify('تعداد مسافران باید عددی بین ۱ تا ۶۰ باشد.', 'err');
      return;
    }
    setSubmittingVehicle(true);
    try {
      await api.submitOfficeRequest({
        category: 'vehicle',
        target_date: vehicleDate,
        vehicle_kind: vehicleKind,
        vehicle_origin: vehicleOrigin.trim() || 'محل اداره',
        vehicle_destination: vehicleDestination.trim(),
        vehicle_depart_time: vehicleDepartTime || undefined,
        vehicle_return_time: vehicleReturnTime || undefined,
        passenger_count: pax,
        note: vehicleNote.trim(),
      });
      setVehicleDestination('');
      setVehicleNote('');
      onNotify('درخواست وسیله نقلیه ثبت شد و برای بررسی ارسال گردید.');
      await loadPortal(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ثبت درخواست وسیله نقلیه', 'err');
    } finally {
      setSubmittingVehicle(false);
    }
  };

  const handleCancelOfficeReq = async (req: OfficeRequest) => {
    setCancellingOfficeId(req.id);
    try {
      await api.cancelOfficeRequest(req.id);
      onNotify('درخواست با موفقیت لغو شد.');
      await loadPortal(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در لغو درخواست', 'err');
    } finally {
      setCancellingOfficeId(null);
    }
  };

  const handleDownloadSharedFile = async (filename: string) => {
    setDownloadingFile(filename);
    try {
      await downloadAuthenticated(
        `/api/shared-apps/download/${encodeURIComponent(filename)}`,
        filename
      );
      onNotify(`دانلود فایل «${filename}» آغاز شد.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در دانلود فایل از سرور مرکزی', 'err');
    } finally {
      setDownloadingFile(null);
    }
  };

  const handleCancel = async (req: LeaveRequest) => {
    setCancellingId(req.id);
    try {
      await api.cancelLeaveRequest(req.id);
      onNotify('درخواست با موفقیت لغو شد.');
      await loadPortal(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در لغو درخواست', 'err');
    } finally {
      setCancellingId(null);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPwd.length < 6) {
      onNotify('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.', 'err');
      return;
    }
    if (newPwd !== confirmPwd) {
      onNotify('تکرار رمز عبور جدید مطابقت ندارد.', 'err');
      return;
    }
    setChangingPwd(true);
    try {
      await api.changePassword({ currentPassword: curPwd, newPassword: newPwd });
      setCurPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setPwdOpen(false);
      onNotify('رمز عبور شما با موفقیت تغییر کرد.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور', 'err');
    } finally {
      setChangingPwd(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        در حال بارگذاری پنل اختصاصی پرسنل...
      </div>
    );
  }

  if (error || !portal) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-4">
          <AlertTriangle className="h-8 w-8 text-rose-600 mx-auto" />
          <p className="text-sm text-slate-800">{error || 'اطلاعات پرونده پرسنلی یافت نشد.'}</p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => loadPortal(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
            >
              تلاش مجدد
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              خروج
            </button>
          </div>
        </div>
      </div>
    );
  }

  const quota = portal.quota;

  return (
    <div className="app-shell-bg min-h-screen text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={portal.employee.name} src={portal.employee.photo_url} size="md" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate">
                {portal.employee.name}
                <span className="mr-2 text-[11px] font-normal text-slate-500 tabular-nums">
                  (کد {toPersianDigits(portal.employee.emp_id)})
                </span>
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {portal.company_name}
                {portal.group ? ` • ${portal.group.name}` : ''}
                {portal.shift ? ` • ${portal.shift.name} (${toPersianDigits(portal.shift.start_time)} تا ${toPersianDigits(portal.shift.end_time)})` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onBackToAdmin && (
              <button
                type="button"
                onClick={onBackToAdmin}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">بازگشت به کارتابل مدیریت</span>
              </button>
            )}
            <span className="hidden md:inline-block text-[11px] text-slate-500 ml-2">
              {formatJalaliVerbose(portal.todayIso)}
            </span>
            <button
              type="button"
              onClick={() => loadPortal(false)}
              title="به‌روزرسانی وضعیت درخواست‌ها"
              className="p-2 text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <div className="hidden sm:inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => onChangePrefs({ ...uiPrefs, fontSizePx: clampFontSizePx(uiPrefs.fontSizePx - 1) })}
                className="px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white rounded"
              >
                الف-
              </button>
              <button
                type="button"
                onClick={() => onChangePrefs({ ...uiPrefs, fontSizePx: clampFontSizePx(uiPrefs.fontSizePx + 1) })}
                className="px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white rounded"
              >
                الف+
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                onChangePrefs({ ...uiPrefs, theme: uiPrefs.theme === 'dark' ? 'light' : 'dark' })
              }
              title={uiPrefs.theme === 'dark' ? 'حالت روز' : 'حالت شب'}
              className="p-2 text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              {uiPrefs.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setPwdOpen(true)}
              title="تغییر رمز عبور"
              className="p-2 text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            {onSaveAndExit && (
              <button
                type="button"
                disabled={savingAndExiting}
                onClick={onSaveAndExit}
                title="ذخیره تغییرات و خروج ایمن"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {savingAndExiting ? 'در حال ذخیره...' : 'ذخیره و خروج'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {section === 'home' ? (() => {
          const links = portal.portal_links || resolvePortalLinks(undefined);
          const lateEarlyMins =
            (portal.monthStats.late_mins || 0) + (portal.monthStats.early_mins || 0);
          return (
            <div className="space-y-6">
              {/* Compact Leave & Attendance Summary */}
              <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 className="text-sm font-bold text-slate-900">
                      خلاصه وضعیت مرخصی و حضور و غیاب
                    </h1>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      نمای سریع عملکرد ماه جاری و سهمیه سال {toPersianDigits(quota.jalaliYear)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('leaves')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800"
                  >
                    مشاهده جزئیات و ثبت درخواست
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] text-slate-500">مانده مرخصی استحقاقی</div>
                    <div
                      className={`text-sm sm:text-base font-bold tabular-nums ${
                        quota.remainingEarnedDays < 0 ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    >
                      {formatDaysAndHoursFa(quota.remainingEarnedDays, quota.hoursPerDay)}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] text-slate-500">استعلاجی / مأموریت</div>
                    <div className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                      {toPersianDigits(quota.sickLeaveDays)} روز ·{' '}
                      {quota.missionFullDays > 0
                        ? `${toPersianDigits(quota.missionFullDays)} روز`
                        : `${toPersianDigits(quota.missionTimedHours)} ساعت`}
                    </div>
                    <div className="text-[10px] text-slate-500 tabular-nums">
                      {quota.missionFullDays > 0 && quota.missionTimedHours > 0
                        ? `مأموریت ساعتی: ${toPersianDigits(quota.missionTimedHours)} ساعت`
                        : `در انتظار تأیید: ${toPersianDigits(quota.pendingCount)}`}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] text-slate-500">حضور و غیاب ماه جاری</div>
                    <div className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                      {toPersianDigits(portal.monthStats.present_days)} حضور
                      {portal.monthStats.absent_days > 0 && (
                        <span className="text-rose-700">
                          {' '}
                          · {toPersianDigits(portal.monthStats.absent_days)} غیبت
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 tabular-nums">
                      تأخیر/تعجیل: {lateEarlyMins > 0 ? formatDurationFa(lateEarlyMins) : '۰ دقیقه'}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] text-slate-500">درخواست‌های در انتظار</div>
                    <div className="text-sm sm:text-base font-bold text-amber-700 tabular-nums">
                      {toPersianDigits(quota.pendingCount)} درخواست
                    </div>
                    <div className="text-[10px] text-slate-500 tabular-nums">
                      تأییدشده: {toPersianDigits(quota.approvedCount)}
                    </div>
                  </div>
                </div>
              </section>

              {/* Main 3 Portal Options */}
              <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <a
                  href={links.office_automation_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group p-5 rounded-2xl bg-white border border-slate-200 hover:border-blue-400 hover:shadow-md transition-all flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900 group-hover:text-blue-800 transition-colors">
                        {links.office_automation_label}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        ورود مستقیم به سامانه نامه‌نگاری و مکاتبات اداری
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono text-[11px] text-slate-500 truncate" dir="ltr">
                      {formatUrlDisplayHost(links.office_automation_url)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-blue-700 shrink-0">
                      باز کردن
                      <ExternalLink className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </a>

                <button
                  type="button"
                  onClick={() => setSection('leaves')}
                  className="group text-right p-5 rounded-2xl bg-white border border-slate-200 hover:border-emerald-400 hover:shadow-md transition-all flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="h-11 w-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                      <CalendarDays className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors">
                        مرخصی و مأموریت‌ها
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        ثبت درخواست، مشاهده سوابق، کارکرد ماه جاری و گزارش تحلیلی سالانه
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs w-full">
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      مانده: {formatDaysAndHoursFa(quota.remainingEarnedDays, quota.hoursPerDay)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 shrink-0">
                      ورود به بخش
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>

                <a
                  href={links.my_medu_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group p-5 rounded-2xl bg-white border border-slate-200 hover:border-violet-400 hover:shadow-md transition-all flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="h-11 w-11 rounded-xl bg-violet-50 border border-violet-200 text-violet-700 flex items-center justify-center">
                      <Globe className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900 group-hover:text-violet-800 transition-colors">
                        مای مدیو
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        پنجره واحد خدمات الکترونیک آموزش و پرورش
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono text-[11px] text-slate-500 truncate" dir="ltr">
                      {formatUrlDisplayHost(links.my_medu_url)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-violet-700 shrink-0">
                      باز کردن
                      <ExternalLink className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </a>
              </section>

              {/* Service Request Cards (Supplies, Meals, Meeting Hall & Vehicle) */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => setSection('supplies')}
                  className="group text-right p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 hover:border-amber-400 hover:shadow-md transition-all flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                      <Package className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 group-hover:text-amber-800 transition-colors">
                        درخواست اقلام مصرفی
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-1">
                        نوشت‌افزار، کاغذ، تونر و ملزومات اداری
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {pendingSupplyCount > 0 && (
                      <span className="px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[10px] font-bold tabular-nums">
                        {toPersianDigits(pendingSupplyCount)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                      ورود
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSection('meals')}
                  className="group text-right p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 hover:border-teal-400 hover:shadow-md transition-all flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                      <UtensilsCrossed className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 group-hover:text-teal-800 transition-colors">
                        درخواست غذا / ناهار
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-1">
                        ناهار در روزهای ماندگاری در محل کار
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {pendingMealCount > 0 && (
                      <span className="px-2 py-0.5 rounded border border-teal-200 bg-teal-50 text-teal-800 text-[10px] font-bold tabular-nums">
                        {toPersianDigits(pendingMealCount)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
                      ورود
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSection('meetings')}
                  className="group text-right p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 hover:border-indigo-400 hover:shadow-md transition-all flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
                      <Users className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 group-hover:text-indigo-800 transition-colors">
                        برگزاری جلسه / سالن
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-1">
                        رزرو سالن اجتماعات، پذیرایی و تجهیزات
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {pendingMeetingCount > 0 && (
                      <span className="px-2 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-800 text-[10px] font-bold tabular-nums">
                        {toPersianDigits(pendingMeetingCount)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
                      ورود
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('vehicle')}
                  className="group text-right p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 hover:border-cyan-400 hover:shadow-md transition-all flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-xl bg-cyan-50 border border-cyan-200 text-cyan-700 flex items-center justify-center shrink-0">
                      <Car className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 group-hover:text-cyan-800 transition-colors">
                        درخواست وسیله نقلیه
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-1">
                        خودروی اداری، مینی‌بوس و حمل‌ونقل مأموریت
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {officeReqs.filter((r) => r.category === 'vehicle' && r.status === 'pending').length > 0 && (
                      <span className="px-2 py-0.5 rounded border border-cyan-200 bg-cyan-50 text-cyan-800 text-[10px] font-bold tabular-nums">
                        {toPersianDigits(officeReqs.filter((r) => r.category === 'vehicle' && r.status === 'pending').length)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-700">
                      ورود
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              </section>

              {/* Minutes of Meetings & Signatures */}
              <section>
                <button
                  type="button"
                  onClick={() => setSection('minutes')}
                  className="w-full group text-right p-5 rounded-2xl bg-gradient-to-l from-indigo-600 to-blue-700 text-white shadow-sm hover:shadow-md transition-all flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="h-12 w-12 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                      <FileText className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white">صورتجلسات و امضای من</h2>
                      <p className="text-xs text-blue-100 mt-1">
                        ایجاد صورتجلسه با عکس جلسه و اعضا، امضای دیجیتال و دریافت صورتجلسات در کارتابل شما
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {pendingMinutesBadge > 0 && (
                      <span className="px-3 py-1 rounded-full bg-amber-400 text-slate-900 text-xs font-extrabold tabular-nums shadow-xs">
                        {toPersianDigits(pendingMinutesBadge)} امضای باز
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-white">
                      ورود به بخش
                      <ArrowLeft className="h-4 w-4" />
                    </span>
                  </div>
                </button>
              </section>

              {/* Essential Software Section */}
              <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <LayoutGrid className="h-4 w-4 text-slate-600" />
                  <h2 className="text-sm font-bold text-slate-900">نرم‌افزارهای ضروری</h2>
                </div>
                {links.essential_apps.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    هنوز لینک وب‌سامانه جانبی دیگری توسط مدیر در تنظیمات سامانه ثبت نشده است.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {links.essential_apps.map((app) => (
                      <a
                        key={app.id}
                        href={app.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-blue-50/60 hover:border-blue-300 transition-colors flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {app.title}
                          </div>
                          {app.description && (
                            <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                              {app.description}
                            </div>
                          )}
                          <div
                            className="text-[10px] font-mono text-blue-700 mt-1.5 truncate"
                            dir="ltr"
                          >
                            {formatUrlDisplayHost(app.url)}
                          </div>
                        </div>
                        <ExternalLink className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                      </a>
                    ))}
                  </div>
                )}

                {/* Host Shared Software Downloads */}
                {portal.shared_app_files && portal.shared_app_files.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Download className="h-3.5 w-3.5 text-emerald-700" />
                        فایل‌های آماده دانلود از سرور مرکزی ({toPersianDigits(portal.shared_app_files.length)})
                      </div>
                      <span className="text-[11px] text-slate-500">
                        دریافت مستقیم از شبکه داخلی بدون نیاز به دانلود مجدد
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {portal.shared_app_files.map((f) => (
                        <div
                          key={f.filename}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div
                              className="text-xs font-semibold text-slate-900 truncate"
                              dir="ltr"
                              title={f.filename}
                            >
                              {f.filename}
                            </div>
                            <div className="text-[10px] text-slate-500 tabular-nums mt-0.5">
                              حجم: {formatFileSizeFa(f.sizeBytes)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={downloadingFile === f.filename}
                            onClick={() => handleDownloadSharedFile(f.filename)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 shrink-0"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {downloadingFile === f.filename ? 'در حال دریافت...' : 'دانلود'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>
          );
        })() : section === 'supplies' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSection('home')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <ArrowRight className="h-4 w-4" />
                بازگشت به صفحه اصلی پنل
              </button>
              <span className="text-[11px] font-medium text-slate-500">
                بخش درخواست اقلام مصرفی و ملزومات اداری
              </span>
            </div>

            <form
              onSubmit={handleSubmitSupply}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Package className="h-4 w-4 text-amber-700" />
                  ثبت درخواست اقلام مصرفی
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  اقلام مورد نیاز خود را با تعداد و واحد ثبت کنید تا در کارتابل کارشناس اقلام مصرفی قرار گیرد.
                </p>
              </div>

              <div className="max-w-xs">
                <JalaliDatePicker
                  id="portal-supply-date"
                  label="تاریخ مورد نیاز (شمسی)"
                  value={supplyDate}
                  onChange={setSupplyDate}
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">فهرست اقلام درخواستی</label>
                  <button
                    type="button"
                    onClick={() =>
                      setSupplyItems((prev) => [...prev, { name: '', quantity: '1', unit: 'عدد' }])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    افزودن ردیف
                  </button>
                </div>

                {supplyItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                  >
                    <div className="sm:col-span-6">
                      <input
                        type="text"
                        placeholder="نام کالا (مثلاً: کاغذ A4، تونر چاپگر، خودکار آبی)"
                        value={item.name}
                        maxLength={80}
                        onChange={(e) =>
                          setSupplyItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                          )
                        }
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={0.5}
                        max={10000}
                        step={0.5}
                        value={item.quantity}
                        onChange={(e) =>
                          setSupplyItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, quantity: e.target.value } : row
                            )
                          )
                        }
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <select
                        value={item.unit}
                        onChange={(e) =>
                          setSupplyItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row))
                          )
                        }
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        {COMMON_SUPPLY_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      {supplyItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSupplyItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          title="حذف ردیف"
                          className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label htmlFor="portal-supply-note" className="block text-xs font-medium text-slate-700 mb-1">
                  توضیحات تکمیلی (اختیاری)
                </label>
                <textarea
                  id="portal-supply-note"
                  rows={2}
                  maxLength={300}
                  value={supplyNote}
                  onChange={(e) => setSupplyNote(e.target.value)}
                  placeholder="مثلاً: محل مصرف، نوع دقیق تونر یا فوریت درخواست..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg resize-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingSupply}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {submittingSupply ? 'در حال ارسال...' : 'ارسال درخواست اقلام مصرفی'}
                </button>
              </div>
            </form>

            <section className="space-y-3">
              <h3 className="text-xs font-bold text-slate-700">
                سوابق درخواست‌های اقلام مصرفی شما ({toPersianDigits(mySupplyReqs.length)})
              </h3>
              {mySupplyReqs.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                  هنوز درخواست اقلام مصرفی ثبت نکرده‌اید.
                </div>
              ) : (
                mySupplyReqs.map((req) => (
                  <div
                    key={req.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 tabular-nums">
                          نیاز برای {toPersianDigits(gregorianToJalali(req.target_date))}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${OFFICE_STATUS_BADGE[req.status]}`}
                        >
                          {officeRequestStatusLabel(req)}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          #{toPersianDigits(req.id)}
                        </span>
                      </div>
                      <ul className="text-xs text-slate-700 list-disc list-inside space-y-0.5">
                        {req.items.map((it, idx) => (
                          <li key={idx}>
                            {it.name} — <span className="font-semibold tabular-nums">{toPersianDigits(it.quantity)}</span> {it.unit}
                          </li>
                        ))}
                      </ul>
                      {req.note && <div className="text-[11px] text-slate-500">{req.note}</div>}
                      {req.handled_by_name && (
                        <div className="text-[11px] text-slate-700">
                          پاسخ کارشناس ({req.handled_by_name})
                          {req.handler_note ? `: ${req.handler_note}` : ''}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(req.status === 'approved' || req.status === 'fulfilled') && (
                        <button
                          type="button"
                          onClick={() => setPrintSlip({ kind: 'office', request: req })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          چاپ درخواست
                        </button>
                      )}
                      {req.status === 'pending' && (
                        <button
                          type="button"
                          disabled={cancellingOfficeId === req.id}
                          onClick={() => handleCancelOfficeReq(req)}
                          className="px-3 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
                        >
                          {cancellingOfficeId === req.id ? 'در حال لغو...' : 'لغو درخواست'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        ) : section === 'meals' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSection('home')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <ArrowRight className="h-4 w-4" />
                بازگشت به صفحه اصلی پنل
              </button>
              <span className="text-[11px] font-medium text-slate-500">
                بخش درخواست غذا / ناهار سازمانی
              </span>
            </div>

            <form
              onSubmit={handleSubmitMeal}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <UtensilsCrossed className="h-4 w-4 text-teal-700" />
                  ثبت درخواست غذا / ناهار
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  در روزهایی که در محل کار حضور دارید، درخواست ناهار خود را ثبت کنید تا در فهرست روزانه کارشناس غذا قرار گیرد.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <JalaliDatePicker
                  id="portal-meal-date"
                  label="تاریخ مورد نیاز (شمسی)"
                  value={mealDate}
                  onChange={setMealDate}
                />
                <div>
                  <label htmlFor="portal-meal-type" className="block text-xs font-medium text-slate-700 mb-1">
                    وعده / نوع غذا
                  </label>
                  <select
                    id="portal-meal-type"
                    value={mealType}
                    onChange={(e) => setMealType(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="ناهار">ناهار</option>
                    <option value="شام (شیفت عصر)">شام (شیفت عصر)</option>
                    <option value="پذیرایی جلسه">پذیرایی جلسه</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="portal-meal-count" className="block text-xs font-medium text-slate-700 mb-1">
                    تعداد پرس
                  </label>
                  <input
                    id="portal-meal-count"
                    type="number"
                    min={1}
                    max={50}
                    step={1}
                    value={mealCount}
                    onChange={(e) => setMealCount(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="portal-meal-note" className="block text-xs font-medium text-slate-700 mb-1">
                  توضیحات (اختیاری)
                </label>
                <textarea
                  id="portal-meal-note"
                  rows={2}
                  maxLength={300}
                  value={mealNote}
                  onChange={(e) => setMealNote(e.target.value)}
                  placeholder="مثلاً: علت ماندگاری، ملاحظات غذایی یا محل تحویل..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg resize-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingMeal}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {submittingMeal ? 'در حال ارسال...' : 'ثبت درخواست غذا'}
                </button>
              </div>
            </form>

            <section className="space-y-3">
              <h3 className="text-xs font-bold text-slate-700">
                سوابق درخواست‌های غذای شما ({toPersianDigits(myMealReqs.length)})
              </h3>
              {myMealReqs.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                  هنوز درخواست غذایی ثبت نکرده‌اید.
                </div>
              ) : (
                myMealReqs.map((req) => (
                  <div
                    key={req.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {req.meal_type || 'ناهار'} — {toPersianDigits(req.meal_count || 1)} پرس
                        </span>
                        <span className="text-xs text-slate-600 tabular-nums">
                          ({toPersianDigits(gregorianToJalali(req.target_date))})
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${OFFICE_STATUS_BADGE[req.status]}`}
                        >
                          {officeRequestStatusLabel(req)}
                        </span>
                      </div>
                      {req.note && <div className="text-[11px] text-slate-500">{req.note}</div>}
                      {req.handled_by_name && (
                        <div className="text-[11px] text-slate-700">
                          پاسخ کارشناس ({req.handled_by_name})
                          {req.handler_note ? `: ${req.handler_note}` : ''}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(req.status === 'approved' || req.status === 'fulfilled') && (
                        <button
                          type="button"
                          onClick={() => setPrintSlip({ kind: 'office', request: req })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          چاپ درخواست
                        </button>
                      )}
                      {req.status === 'pending' && (
                        <button
                          type="button"
                          disabled={cancellingOfficeId === req.id}
                          onClick={() => handleCancelOfficeReq(req)}
                          className="px-3 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
                        >
                          {cancellingOfficeId === req.id ? 'در حال لغو...' : 'لغو درخواست'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        ) : section === 'meetings' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSection('home')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <ArrowRight className="h-4 w-4" />
                بازگشت به صفحه اصلی پنل
              </button>
              <span className="text-[11px] font-medium text-slate-500">
                بخش درخواست برگزاری جلسه در سالن اجتماعات اداره
              </span>
            </div>

            <form
              onSubmit={handleSubmitMeeting}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Users className="h-4 w-4 text-indigo-700" />
                  ثبت درخواست برگزاری جلسه / رزرو سالن
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  تاریخ، ساعت، تعداد شرکت‌کنندگان و نیاز به پذیرایی یا تجهیزات را مشخص کنید تا برای کارشناس سالن اجتماعات ارسال شود.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="portal-meeting-title" className="block text-xs font-medium text-slate-700 mb-1">
                    عنوان / موضوع جلسه
                  </label>
                  <input
                    id="portal-meeting-title"
                    type="text"
                    required
                    maxLength={120}
                    value={meetingTitle}
                    onChange={(e) => setMeetingTitle(e.target.value)}
                    placeholder="مثلاً: جلسه شورای معاونین / همایش مدیران مدارس"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="portal-meeting-hall" className="block text-xs font-medium text-slate-700 mb-1">
                    سالن / محل برگزاری
                  </label>
                  <input
                    id="portal-meeting-hall"
                    type="text"
                    maxLength={80}
                    value={meetingHall}
                    onChange={(e) => setMeetingHall(e.target.value)}
                    placeholder={DEFAULT_MEETING_HALL}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <JalaliDatePicker
                  id="portal-meeting-date"
                  label="تاریخ جلسه (شمسی)"
                  value={meetingDate}
                  onChange={setMeetingDate}
                />
                <div>
                  <label htmlFor="portal-meeting-from" className="block text-xs font-medium text-slate-700 mb-1">
                    از ساعت
                  </label>
                  <input
                    id="portal-meeting-from"
                    type="time"
                    dir="ltr"
                    required
                    value={meetingTimeFrom}
                    onChange={(e) => setMeetingTimeFrom(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="portal-meeting-to" className="block text-xs font-medium text-slate-700 mb-1">
                    تا ساعت
                  </label>
                  <input
                    id="portal-meeting-to"
                    type="time"
                    dir="ltr"
                    required
                    value={meetingTimeTo}
                    onChange={(e) => setMeetingTimeTo(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="portal-meeting-count" className="block text-xs font-medium text-slate-700 mb-1">
                    تعداد نفرات
                  </label>
                  <input
                    id="portal-meeting-count"
                    type="number"
                    min={1}
                    max={500}
                    step={1}
                    value={attendeeCount}
                    onChange={(e) => setAttendeeCount(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  خدمات و تجهیزات مورد نیاز (اختیاری)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {MEETING_SERVICE_OPTIONS.map((srv) => {
                    const checked = meetingServices.includes(srv);
                    return (
                      <label
                        key={srv}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer select-none ${
                          checked
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-semibold'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setMeetingServices((prev) =>
                              e.target.checked ? [...prev, srv] : prev.filter((x) => x !== srv)
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-700 shrink-0"
                        />
                        {srv}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="portal-meeting-note" className="block text-xs font-medium text-slate-700 mb-1">
                  توضیحات تکمیلی (اختیاری)
                </label>
                <textarea
                  id="portal-meeting-note"
                  rows={2}
                  maxLength={300}
                  value={meetingNote}
                  onChange={(e) => setMeetingNote(e.target.value)}
                  placeholder="مثلاً: نوع پذیرایی مد نظر، چیدمان خاص صندلی‌ها یا نیاز به مهمان‌دار..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg resize-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingMeeting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {submittingMeeting ? 'در حال ثبت...' : 'ارسال درخواست برگزاری جلسه'}
                </button>
              </div>
            </form>

            <section className="space-y-3">
              <h3 className="text-xs font-bold text-slate-700">
                سوابق درخواست‌های جلسه شما ({toPersianDigits(myMeetingReqs.length)})
              </h3>
              {myMeetingReqs.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                  هنوز درخواست برگزاری جلسه ثبت نکرده‌اید.
                </div>
              ) : (
                myMeetingReqs.map((req) => (
                  <div
                    key={req.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {req.meeting_title || 'جلسه اداری'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${OFFICE_STATUS_BADGE[req.status]}`}
                        >
                          {officeRequestStatusLabel(req)}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          #{toPersianDigits(req.id)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                        <span>{req.meeting_hall || DEFAULT_MEETING_HALL}</span>
                        <span>•</span>
                        <span>{toPersianDigits(gregorianToJalali(req.target_date))}</span>
                        {req.meeting_time_from && req.meeting_time_to && (
                          <>
                            <span>•</span>
                            <span>
                              ساعت {toPersianDigits(req.meeting_time_from)} تا {toPersianDigits(req.meeting_time_to)}
                            </span>
                          </>
                        )}
                        {req.attendee_count && (
                          <>
                            <span>•</span>
                            <span>{toPersianDigits(req.attendee_count)} نفر</span>
                          </>
                        )}
                      </div>
                      {req.meeting_services && req.meeting_services.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {req.meeting_services.map((srv) => (
                            <span
                              key={srv}
                              className="px-2 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-800 text-[10px] font-medium"
                            >
                              {srv}
                            </span>
                          ))}
                        </div>
                      )}
                      {req.assigned_handler_name && (
                        <div className="text-[11px] text-indigo-700 inline-flex items-center gap-1">
                          <Forward className="h-3 w-3" />
                          کارشناس مسئول: {req.assigned_handler_name}
                        </div>
                      )}
                      {req.note && <div className="text-[11px] text-slate-500">{req.note}</div>}
                      {req.handled_by_name && (
                        <div className="text-[11px] text-slate-700">
                          پاسخ کارشناس ({req.handled_by_name})
                          {req.handler_note ? `: ${req.handler_note}` : ''}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(req.status === 'approved' || req.status === 'fulfilled') && (
                        <button
                          type="button"
                          onClick={() => setPrintSlip({ kind: 'office', request: req })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          چاپ درخواست
                        </button>
                      )}
                      {req.status === 'pending' && (
                        <button
                          type="button"
                          disabled={cancellingOfficeId === req.id}
                          onClick={() => handleCancelOfficeReq(req)}
                          className="px-3 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
                        >
                          {cancellingOfficeId === req.id ? 'در حال لغو...' : 'لغو درخواست'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        ) : section === 'vehicle' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSection('home')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <ArrowRight className="h-4 w-4" />
                بازگشت به صفحه اصلی پنل
              </button>
              <span className="text-[11px] font-medium text-slate-500">بخش درخواست وسیله نقلیه و حمل‌ونقل</span>
            </div>

            <form onSubmit={handleSubmitVehicle} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Car className="h-4 w-4 text-cyan-700" />
                  ثبت درخواست وسیله نقلیه
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  مبدا، مقصد، زمان حرکت و تعداد مسافران را وارد کنید تا درخواست برای تأیید و برنامه‌ریزی ارسال شود.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <JalaliDatePicker id="portal-veh-date" label="تاریخ نیاز به خودرو (شمسی)" value={vehicleDate} onChange={setVehicleDate} />
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">نوع وسیله نقلیه</label>
                  <select value={vehicleKind} onChange={(e) => setVehicleKind(e.target.value)} className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg">
                    {VEHICLE_KIND_OPTIONS.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">تعداد مسافران</label>
                  <input type="number" min={1} max={60} value={vehiclePassengers} onChange={(e) => setVehiclePassengers(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">مبدأ حرکت</label>
                  <input type="text" value={vehicleOrigin} onChange={(e) => setVehicleOrigin(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">مقصد سفر / مأموریت *</label>
                  <input type="text" required value={vehicleDestination} onChange={(e) => setVehicleDestination(e.target.value)} placeholder="مثلاً شهرستان گرگان — اداره کل" className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">ساعت حرکت</label>
                    <input type="time" value={vehicleDepartTime} onChange={(e) => setVehicleDepartTime(e.target.value)} className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">ساعت بازگشت</label>
                    <input type="time" value={vehicleReturnTime} onChange={(e) => setVehicleReturnTime(e.target.value)} className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg" />
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">توضیحات یا هدف مأموریت (اختیاری)</label>
                <textarea rows={2} value={vehicleNote} onChange={(e) => setVehicleNote(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" placeholder="شرح مختصر مأموریت یا نکات توجه خودرو..." />
              </div>
              <button type="submit" disabled={submittingVehicle} className="px-5 py-2.5 text-xs font-bold text-white bg-cyan-700 rounded-lg hover:bg-cyan-800 disabled:opacity-60 cursor-pointer">
                {submittingVehicle ? 'در حال ثبت...' : 'ثبت درخواست وسیله نقلیه'}
              </button>
            </form>

            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">درخواست‌های وسیله نقلیه من</h3>
              {officeReqs.filter((r) => r.category === 'vehicle').length === 0 ? (
                <p className="text-xs text-slate-500">هنوز درخواستی ثبت نکرده‌اید.</p>
              ) : (
                officeReqs.filter((r) => r.category === 'vehicle').map((req) => (
                  <div key={req.id} className="border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 font-bold text-slate-900">
                        <span>{req.vehicle_origin} ← {req.vehicle_destination}</span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] ${OFFICE_STATUS_BADGE[req.status]}`}>{officeRequestStatusLabel(req)}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        تاریخ {toPersianDigits(gregorianToJalali(req.target_date))} · {req.vehicle_kind} · {toPersianDigits(req.passenger_count || 1)} مسافر · حرکت {toPersianDigits(req.vehicle_depart_time || '—')}
                      </div>
                      {req.deputy_approved_by_name && <div className="text-[11px] text-emerald-700">تأیید معاون: {req.deputy_approved_by_name}</div>}
                      {req.handled_by_name && <div className="text-[11px] text-slate-600">پاسخ کارشناس ({req.handled_by_name}): {req.handler_note || ''}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      {(req.status === 'approved' || req.status === 'fulfilled') && (
                        <button type="button" onClick={() => setPrintSlip({ kind: 'office', request: req })} className="px-3 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer">چاپ درخواست</button>
                      )}
                      {req.status === 'pending' && (
                        <button type="button" disabled={cancellingOfficeId === req.id} onClick={() => handleCancelOfficeReq(req)} className="px-3 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 cursor-pointer">لغو درخواست</button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        ) : section === 'minutes' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSection('home')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                بازگشت به صفحه اصلی پنل
              </button>
            </div>
            <MinutesView
              currentUser={currentUser}
              companyName={portal.company_name}
              onNotify={onNotify}
              onChanged={async () => {
                await loadPortal(false);
              }}
              mode="portal"
            />
          </div>
        ) : (
        <>
        {/* Back to Portal Home */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <ArrowRight className="h-4 w-4" />
            بازگشت به صفحه اصلی پنل
          </button>
          <span className="text-[11px] font-medium text-slate-500">
            بخش مرخصی، مأموریت و گزارش تحلیلی
          </span>
        </div>

        {/* Welcome & Isolation Banner */}
        <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-emerald-900">
            <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">پنل اختصاصی ثبت درخواست مرخصی و مأموریت</div>
              <div className="text-[11px] text-emerald-800 mt-0.5">
                درخواست شما به‌صورت آنلاین برای معاون / ریاست ارسال می‌شود و پس از تأیید، فوراً در سامانه اصلی حضور و غیاب ثبت می‌گردد.
              </div>
            </div>
          </div>
          <span className="text-[11px] font-medium text-emerald-800">
            کاربر فعال: {currentUser.username}
          </span>
        </div>

        {/* Yearly Quota KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                <CalendarDays className="h-4 w-4 text-blue-700" />
                مانده مرخصی استحقاقی ({toPersianDigits(quota.jalaliYear)})
              </span>
            </div>
            <div
              className={`text-lg font-bold tabular-nums ${
                quota.remainingEarnedDays < 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {formatDaysAndHoursFa(quota.remainingEarnedDays, quota.hoursPerDay)}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              مصرف: {formatDaysAndHoursFa(quota.usedEarnedTotalDays, quota.hoursPerDay)} از{' '}
              {toPersianDigits(quota.totalEarnedDays)} روز
              {quota.bonusEarnedDays > 0 && (
                <span className="text-emerald-700 font-semibold">
                  {' '}
                  (شامل {toPersianDigits(quota.bonusEarnedDays)} هدیه)
                </span>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <HeartPulse className="h-4 w-4 text-rose-600" />
              مرخصی استعلاجی ({toPersianDigits(quota.jalaliYear)})
            </div>
            <div className="flex items-baseline gap-1.5 text-lg font-bold text-slate-900 tabular-nums">
              {toPersianDigits(quota.sickLeaveDays)}{' '}
              <span className="text-xs font-medium text-slate-500">روز</span>
              {quota.sickLeaveHours > 0 && (
                <span className="text-xs font-semibold text-rose-700">
                  + {toPersianDigits(quota.sickLeaveHours)} ساعت
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              وابسته به طول درمان (کسر از سهمیه نمی‌شود)
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <Briefcase className="h-4 w-4 text-violet-700" />
              مأموریت‌های سال ({toPersianDigits(quota.jalaliYear)})
            </div>
            <div className="flex flex-wrap items-baseline gap-1.5 text-lg font-bold text-slate-900 tabular-nums">
              {quota.missionFullDays > 0 && (
                <>
                  {toPersianDigits(quota.missionFullDays)}{' '}
                  <span className="text-xs font-medium text-slate-500">روز</span>
                </>
              )}
              {quota.missionTimedHours > 0 && (
                <>
                  {quota.missionFullDays > 0 && <span className="text-xs text-slate-400">و</span>}
                  {toPersianDigits(quota.missionTimedHours)}{' '}
                  <span className="text-xs font-medium text-slate-500">ساعت</span>
                </>
              )}
              {quota.missionFullDays === 0 && quota.missionTimedHours === 0 && (
                <>
                  ۰ <span className="text-xs font-medium text-slate-500">روز</span>
                </>
              )}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              مجموع {toPersianDigits(quota.missionCount)} مأموریت ثبت‌شده
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <History className="h-4 w-4 text-amber-600" />
              در انتظار تأیید
            </div>
            <div className="flex items-baseline gap-1.5 text-lg font-bold text-slate-900 tabular-nums">
              {toPersianDigits(quota.pendingCount)}{' '}
              <span className="text-xs font-medium text-slate-500">درخواست</span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              تأییدشده: {toPersianDigits(quota.approvedCount)} · ردشده: {toPersianDigits(quota.rejectedCount)}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl p-1.5">
          <button
            type="button"
            onClick={() => setTab('new')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              tab === 'new'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <FilePlus2 className="h-4 w-4" />
            ثبت درخواست جدید
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              tab === 'history'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <History className="h-4 w-4" />
            سوابق درخواست‌ها ({toPersianDigits(portal.requests.length)})
          </button>
          <button
            type="button"
            onClick={() => setTab('attendance')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              tab === 'attendance'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <CalendarDays className="h-4 w-4" />
            کارکرد ماه جاری من
          </button>
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              tab === 'analytics'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            گزارش تحلیلی سالانه من
          </button>
        </div>

        {/* TAB 1: New Request Form */}
        {tab === 'new' && (
          <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">ارسال درخواست مرخصی یا مأموریت</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                نوع درخواست و بازه زمانی را مشخص کنید تا در کارتابل مسئول مربوطه قرار گیرد.
              </p>
            </div>

            {/* Leave Type Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(['مرخصی روزانه', 'مرخصی ساعتی', 'مأموریت'] as LeaveType[]).map((t) => {
                const active = leaveType === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setLeaveType(t);
                      if (t === 'مرخصی ساعتی') setDateTo(dateFrom);
                    }}
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      active
                        ? t === 'مأموریت'
                          ? 'bg-violet-50 border-violet-200 text-violet-900 ring-1 ring-violet-400'
                          : t === 'مرخصی ساعتی'
                          ? 'bg-teal-50 border-teal-200 text-teal-800 ring-1 ring-teal-400'
                          : 'bg-blue-50 border-blue-200 text-blue-900 ring-1 ring-blue-400'
                        : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {t === 'مأموریت' ? (
                      <Briefcase className="h-4 w-4" />
                    ) : t === 'مرخصی ساعتی' ? (
                      <Clock className="h-4 w-4" />
                    ) : (
                      <CalendarDays className="h-4 w-4" />
                    )}
                    {t}
                  </button>
                );
              })}
            </div>

            {/* Leave Subtype Selector (Earned vs Sick) */}
            {leaveType !== 'مأموریت' && (
              <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-semibold text-slate-700 ml-1">نوع مرخصی:</span>
                {(['استحقاقی', 'استعلاجی'] as LeaveSubtype[]).map((sub) => {
                  const active = leaveSubtype === sub;
                  return (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setLeaveSubtype(sub)}
                      className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        active
                          ? sub === 'استعلاجی'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {sub === 'استحقاقی' ? 'مرخصی استحقاقی (کسر از سهمیه)' : 'مرخصی استعلاجی (وابسته به طول درمان)'}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <JalaliDatePicker
                id="portal-date-from"
                label={leaveType === 'مرخصی ساعتی' ? 'تاریخ مرخصی' : 'از تاریخ (شمسی)'}
                value={dateFrom}
                onChange={(iso) => {
                  setDateFrom(iso);
                  if (leaveType === 'مرخصی ساعتی' || dateTo < iso) setDateTo(iso);
                }}
              />
              {leaveType !== 'مرخصی ساعتی' && (
                <JalaliDatePicker
                  id="portal-date-to"
                  label="تا تاریخ (شمسی)"
                  value={dateTo}
                  onChange={setDateTo}
                />
              )}
            </div>

            {/* Hourly Window / Mission Clock Window */}
            {(leaveType === 'مرخصی ساعتی' || leaveType === 'مأموریت') && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                {leaveType === 'مرخصی ساعتی' && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useClockWindow}
                      onChange={(e) => setUseClockWindow(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    انتخاب بازه ساعت دقیق (محاسبه خودکار مدت مرخصی)
                  </label>
                )}

                {leaveType === 'مرخصی ساعتی' && !useClockWindow ? (
                  <div className="max-w-xs">
                    <label htmlFor="portal-hours" className="block text-xs font-medium text-slate-700 mb-1">
                      مدت مرخصی (ساعت)
                    </label>
                    <input
                      id="portal-hours"
                      type="number"
                      min={0.5}
                      max={12}
                      step={0.5}
                      value={manualHours}
                      onChange={(e) => setManualHours(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label htmlFor="portal-time-from" className="block text-xs font-medium text-slate-700 mb-1">
                        {leaveType === 'مأموریت' ? 'ساعت خروج (اختیاری)' : 'از ساعت'}
                      </label>
                      <input
                        id="portal-time-from"
                        type="time"
                        dir="ltr"
                        value={timeFrom}
                        onChange={(e) => setTimeFrom(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="portal-time-to" className="block text-xs font-medium text-slate-700 mb-1">
                        {leaveType === 'مأموریت' ? 'ساعت بازگشت (اختیاری)' : 'تا ساعت'}
                      </label>
                      <input
                        id="portal-time-to"
                        type="time"
                        dir="ltr"
                        value={timeTo}
                        onChange={(e) => setTimeTo(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    {leaveType === 'مرخصی ساعتی' && (
                      <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800">
                        مدت محاسبه‌شده:{' '}
                        {computedHourlyDuration !== null
                          ? `${toPersianDigits(computedHourlyDuration)} ساعت`
                          : 'بازه ساعت نامعتبر'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Mission Destination (Province, County, Detail & Invitation Letter Number) */}
            {leaveType === 'مأموریت' && (
              <div className="p-4 rounded-xl bg-violet-50/40 border border-violet-200/80 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="portal-province" className="block text-xs font-medium text-slate-700 mb-1">
                      استان مقصد
                    </label>
                    <select
                      id="portal-province"
                      value={province}
                      onChange={(e) => {
                        setProvince(e.target.value);
                        setCity('');
                      }}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="">انتخاب استان...</option>
                      {IRAN_PROVINCES.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="portal-city" className="block text-xs font-medium text-slate-700 mb-1">
                      شهرستان / شهر مقصد
                    </label>
                    <select
                      id="portal-city"
                      value={city}
                      disabled={!province}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="">{province ? 'انتخاب شهرستان...' : 'ابتدا استان را انتخاب کنید'}</option>
                      {availableCities.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="portal-dest" className="block text-xs font-medium text-slate-700 mb-1">
                      محل دقیق / اداره مقصد (اختیاری)
                    </label>
                    <div className="relative">
                      <MapPin className="h-4 w-4 text-slate-400 absolute right-3 top-2.5" />
                      <input
                        id="portal-dest"
                        type="text"
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        placeholder="مثلاً: اداره کل، کارگاه مرکزی، سالن همایش..."
                        maxLength={120}
                        className="w-full pr-9 pl-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="portal-letter-no" className="block text-xs font-medium text-slate-700 mb-1">
                      شماره نامه دعوت / ابلاغ (اختیاری)
                    </label>
                    <div className="relative">
                      <FileText className="h-4 w-4 text-slate-400 absolute right-3 top-2.5" />
                      <input
                        id="portal-letter-no"
                        type="text"
                        value={letterNumber}
                        onChange={(e) => setLetterNumber(e.target.value)}
                        placeholder="مثلاً: ۱۴۰۵/۱۲۳۴۵"
                        maxLength={60}
                        className="w-full pr-9 pl-3 py-2 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Mission Vehicle Linkage Selector */}
            {leaveType === 'مأموریت' && (
              <div id="portal-mission-transport" className="p-4 rounded-xl bg-cyan-50/40 border border-cyan-200 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-cyan-950">
                  <Car className="h-4 w-4 text-cyan-700" />
                  وسیله نقلیه مأموریت
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        mode: 'government' as const,
                        title: 'وسیله نقلیه دولتی',
                        desc: 'ارجاع به معاون و کارشناس خدمات و کارپردازی؛ قطعی شدن پس از تعیین مشخصات خودرو توسط کارشناس',
                      },
                      {
                        mode: 'personal' as const,
                        title: 'وسیله نقلیه شخصی',
                        desc: 'نیازمند اخذ مجوز از معاون و ارجاع/تأیید کارشناس خدمات و کارپردازی',
                      },
                      {
                        mode: 'none' as const,
                        title: 'بدون نیاز به خودرو',
                        desc: 'حمل‌ونقل عمومی یا بدون درخواست خودرو — تأیید طبق روند عادی مأموریت',
                      },
                    ]
                  ).map((opt) => (
                    <label
                      key={opt.mode}
                      className={`cursor-pointer rounded-xl border p-3 transition ${
                        transportMode === opt.mode
                          ? 'bg-white border-cyan-500 ring-2 ring-cyan-200'
                          : 'bg-white/70 border-slate-200 hover:border-cyan-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="mission-transport-mode"
                          value={opt.mode}
                          checked={transportMode === opt.mode}
                          onChange={() => setTransportMode(opt.mode)}
                          className="accent-cyan-700"
                        />
                        <span className="text-xs font-bold text-slate-900">{opt.title}</span>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{opt.desc}</p>
                    </label>
                  ))}
                </div>

                {transportMode !== 'none' && (
                  <div className="space-y-2.5 pt-1 border-t border-cyan-200/70">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {transportMode === 'government' ? (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            نوع خودرو پیشنهادی (تعیین نهایی با کارشناس است)
                          </label>
                          <select
                            value={vehKind}
                            onChange={(e) => setVehKind(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            {VEHICLE_KIND_OPTIONS.map((k) => (
                              <option key={k} value={k}>{k}</option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="flex items-center rounded-lg bg-white/80 border border-slate-200 px-3 text-[11px] text-slate-700">
                          خودروی شخصی متقاضی — ثبت پلاک در مرحله کارشناس امکان‌پذیر است
                        </div>
                      )}
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">مبدأ حرکت</label>
                        <input
                          type="text"
                          value={vehOrigin}
                          onChange={(e) => setVehOrigin(e.target.value)}
                          maxLength={120}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">تعداد مسافران</label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={vehPassengers}
                          onChange={(e) => setVehPassengers(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-cyan-900 leading-relaxed">
                      {transportMode === 'government'
                        ? 'نکته: مأموریت تا قبل از تأیید معاون و ثبت «نوع خودرو و پلاک» توسط کارشناس خدمات و کارپردازی، در وضعیت «در انتظار» باقی می‌ماند و بلافاصله پس از ثبت مشخصات، به‌صورت خودکار قطعی می‌شود.'
                        : 'نکته: مأموریت تا قبل از صدور مجوز معاون و تأیید/ثبت توسط کارشناس خدمات و کارپردازی قطعی نمی‌شود.'}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Target Deputy / Approver Selector */}
            {approverOptions.length > 0 && (
              <div className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200/80 space-y-2">
                <label htmlFor="portal-approver" className="block text-xs font-bold text-slate-800">
                  معاون / تأییدکننده مقصد
                </label>
                <select
                  id="portal-approver"
                  value={assignedApproverId}
                  onChange={(e) =>
                    setAssignedApproverId(e.target.value ? Number(e.target.value) : '')
                  }
                  className="w-full max-w-md px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">-- ارسال پیش‌فرض (معاون واحد / ریاست) --</option>
                  {approverOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.display_name} ({a.role === 'admin' ? 'ادمین / ریاست' : 'معاون / تأییدکننده'})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  اگر معاون بخش شما در اداره حضور ندارد، می‌توانید درخواست خود را مستقیماً برای معاون دیگر یا ریاست ارسال کنید.
                </p>
              </div>
            )}

            {/* Reason */}
            <div>
              <label htmlFor="portal-reason" className="block text-xs font-medium text-slate-700 mb-1">
                {leaveType === 'مأموریت' ? 'شرح مأموریت' : 'علت / توضیحات درخواست'}
              </label>
              <textarea
                id="portal-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                placeholder="توضیح مختصری برای بررسی سریع‌تر مسئول تأیید بنویسید..."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {submitting ? 'در حال ارسال...' : 'ارسال درخواست برای تأیید'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: Requests History */}
        {tab === 'history' && (
          <div className="space-y-3">
            {portal.requests.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
                هنوز درخواستی ثبت نکرده‌اید. از تب «ثبت درخواست جدید» می‌توانید مرخصی یا مأموریت خود را ارسال کنید.
              </div>
            ) : (
              portal.requests.map((req) => {
                const isOpen = expandedId === req.id;
                return (
                  <div key={req.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="p-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {req.leave_type}
                            {req.leave_type !== 'مأموریت' && (
                              <span className="mr-1.5 text-[11px] font-medium text-slate-500">
                                ({inferLeaveSubtype({ leave_type: req.leave_type, leave_subtype: req.leave_subtype, note: req.reason })})
                              </span>
                            )}
                          </span>
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${STATUS_BADGE[req.status]}`}>
                            {req.leave_type === 'مأموریت' && req.status === 'approved'
                              ? 'مأموریت قطعی'
                              : formatRequestStatusLabel(req.status)}
                          </span>
                          {req.transport_mode && req.transport_mode !== 'none' && (
                            <span className="px-2 py-0.5 rounded bg-cyan-50 border border-cyan-200 text-[10px] font-semibold text-cyan-800">
                              {MISSION_TRANSPORT_LABELS[req.transport_mode]}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            #{toPersianDigits(req.id)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 tabular-nums">
                          <span>
                            {toPersianDigits(gregorianToJalali(req.date_from))}
                            {req.date_to !== req.date_from ? ` تا ${toPersianDigits(gregorianToJalali(req.date_to))}` : ''}
                          </span>
                          <span className="text-slate-400">•</span>
                          <span className="font-semibold">{computeRequestDurationLabel(req)}</span>
                        </div>
                        {(req.destination || req.letter_number) && (
                          <div className="text-[11px] text-violet-800 flex flex-wrap items-center gap-2">
                            {req.destination && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5" />
                                مقصد: {req.destination}
                              </span>
                            )}
                            {req.letter_number && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-50 border border-violet-200 font-medium tabular-nums">
                                <FileText className="h-3 w-3" />
                                شماره نامه: {toPersianDigits(req.letter_number)}
                              </span>
                            )}
                          </div>
                        )}
                        {req.vehicle_request_summary && (
                          <div className="mt-1 rounded-lg bg-cyan-50/70 border border-cyan-200 px-3 py-2 text-[11px] text-cyan-950 space-y-0.5">
                            <div className="font-bold">
                              درخواست خودرو #{toPersianDigits(req.vehicle_request_summary.id)}:{' '}
                              {req.status === 'approved'
                                ? 'تأیید و قطعی — خودرو اختصاص داده شد'
                                : officeRequestStatusLabel({
                                    status: req.vehicle_request_summary.status,
                                    approval_stage: req.vehicle_request_summary.approval_stage,
                                  })}
                            </div>
                            {Array.isArray(req.vehicle_request_summary.assigned_vehicles) &&
                            req.vehicle_request_summary.assigned_vehicles.length > 0 ? (
                              <div className="space-y-0.5">
                                {req.vehicle_request_summary.assigned_vehicles.map((v, idx) => (
                                  <div key={idx}>
                                    خودرو{(req.vehicle_request_summary?.assigned_vehicles?.length || 0) > 1 ? ` ${idx + 1}` : ''}: {v.type} — پلاک: {v.plate}
                                    {v.driver ? ` — راننده: ${v.driver}` : ''}
                                  </div>
                                ))}
                              </div>
                            ) : (req.vehicle_request_summary.assigned_vehicle_type || req.vehicle_request_summary.vehicle_kind) ? (
                              <div>
                                خودرو: {req.vehicle_request_summary.assigned_vehicle_type || req.vehicle_request_summary.vehicle_kind}
                                {req.vehicle_request_summary.vehicle_plate ? ` — پلاک: ${req.vehicle_request_summary.vehicle_plate}` : ''}
                                {req.vehicle_request_summary.vehicle_driver ? ` — راننده: ${req.vehicle_request_summary.vehicle_driver}` : ''}
                              </div>
                            ) : null}
                            {req.vehicle_request_summary.deputy_approved_by_name && (
                              <div className="text-emerald-800">مجوز/تأیید معاون: {req.vehicle_request_summary.deputy_approved_by_name}</div>
                            )}
                          </div>
                        )}
                        {req.assigned_approver_name && (
                          <div className="text-[11px] text-blue-700 inline-flex items-center gap-1">
                            <Forward className="h-3 w-3 shrink-0" />
                            <span>
                              ارسال / ارجاع‌شده به: {req.assigned_approver_name}
                              {req.referred_from_name ? ` (ارجاع از ${req.referred_from_name})` : ''}
                            </span>
                          </div>
                        )}
                        {req.reason && (
                          <div className="text-[11px] text-slate-600">{req.reason}</div>
                        )}
                        {req.reviewed_by_name && (
                          <div className={`text-[11px] mt-1 flex flex-wrap items-center gap-1.5 ${
                            req.status === 'approved' ? 'text-emerald-700' : 'text-rose-700'
                          }`}>
                            {req.status === 'approved' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>
                              {req.status === 'approved' ? 'تأیید توسط' : 'رد توسط'} {req.reviewed_by_name}
                              {req.review_note ? ` — ${req.review_note}` : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {req.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => setPrintSlip({ kind: 'leave', request: req })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            چاپ درخواست
                          </button>
                        )}
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            disabled={cancellingId === req.id}
                            onClick={() => handleCancel(req)}
                            className="px-3 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
                          >
                            {cancellingId === req.id ? 'در حال لغو...' : 'لغو درخواست'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : req.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
                        >
                          روند بررسی
                          {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 space-y-2">
                        {req.timeline.map((item, idx) => (
                          <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-medium text-slate-800">
                              {item.action === 'created'
                                ? 'ثبت درخواست'
                                : item.action === 'referred'
                                ? 'ارجاع درخواست'
                                : item.action === 'approved'
                                ? 'تأیید و ثبت در سامانه اصلی'
                                : item.action === 'rejected'
                                ? 'رد درخواست'
                                : 'لغو درخواست'}{' '}
                              توسط {item.by_name}
                              {item.note ? ` — «${item.note}»` : ''}
                            </span>
                            <span className="text-slate-500 tabular-nums">{formatTimestampFa(item.at)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 3: My Current Month Attendance (Read-Only) */}
        {tab === 'attendance' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 text-xs">
                <div className="text-slate-500">روزهای حضور</div>
                <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                  {toPersianDigits(portal.monthStats.present_days)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 text-xs">
                <div className="text-slate-500">کارکرد مفید ماه</div>
                <div className="text-lg font-bold text-emerald-700 mt-1 tabular-nums">
                  {formatDurationFa(portal.monthStats.worked_mins)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 text-xs">
                <div className="text-slate-500">تأخیر / تعجیل</div>
                <div className="text-lg font-bold text-amber-700 mt-1 tabular-nums">
                  {formatDurationFa(portal.monthStats.late_mins + portal.monthStats.early_mins)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 text-xs">
                <div className="text-slate-500">اضافه‌کاری</div>
                <div className="text-lg font-bold text-blue-700 mt-1 tabular-nums">
                  {formatDurationFa(portal.monthStats.overtime_mins)}
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <th className="px-4 py-2.5 text-right font-semibold">تاریخ</th>
                      <th className="px-3 py-2.5 text-center font-semibold">ورود</th>
                      <th className="px-3 py-2.5 text-center font-semibold">خروج</th>
                      <th className="px-3 py-2.5 text-center font-semibold">کارکرد</th>
                      <th className="px-3 py-2.5 text-center font-semibold">وضعیت</th>
                      <th className="px-4 py-2.5 text-right font-semibold">توضیحات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {portal.recentRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                          ترددی برای ماه جاری ثبت نشده است.
                        </td>
                      </tr>
                    ) : (
                      portal.recentRows.map((row) => (
                        <tr key={row.date} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className="font-semibold text-slate-800 tabular-nums">
                              {toPersianDigits(row.jalali_date)}
                            </div>
                            <div className="text-[10px] text-slate-500">{row.weekday_name}</div>
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                            {row.in_time ? toPersianDigits(row.in_time) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                            {row.out_time ? toPersianDigits(row.out_time) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-800 font-medium">
                            {row.worked_mins > 0 ? formatDurationFa(row.worked_mins) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${ROW_STATUS_BADGE[row.status] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                              {row.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-[11px] text-slate-500 max-w-xs truncate">
                            {row.note ? toPersianDigits(row.note) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: Personal Yearly Analytical Report */}
        {tab === 'analytics' && portal.yearAnalytics && (
          <EmployeeAnalyticsTab quota={quota} analytics={portal.yearAnalytics} />
        )}
        </>
        )}

        <footer className="pt-2 pb-4 text-center text-[11px] text-slate-400 tabular-nums">
          نسخه {portal.app_version ? toPersianDigits(portal.app_version) : APP_VERSION_FA}
        </footer>
      </main>

      {/* Change Password Modal */}
      {pwdOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleChangePassword} className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">تغییر رمز عبور</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">رمز عبور فعلی</label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">رمز عبور جدید (حداقل ۶ کاراکتر)</label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">تکرار رمز عبور جدید</label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPwdOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={changingPwd}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60"
              >
                {changingPwd ? 'در حال ذخیره...' : 'ذخیره رمز'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Printable Approved Request Slip Modal */}
      <PrintableRequestSlipModal
        data={printSlip}
        companyName={portal.company_name}
        onClose={() => setPrintSlip(null)}
      />
    </div>
  );
}
