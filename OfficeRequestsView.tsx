import {
  Car,
  CheckCircle2,
  Download,
  Forward,
  Package,
  PackageCheck,
  Plus,
  Trash2,
  Printer,
  RefreshCw,
  Search,
  Users,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, downloadAuthenticated } from '../lib/api';
import { gregorianToJalali, toPersianDigits } from '../lib/jalali';
import {
  canUserManageOfficeCategory,
  formatOfficeRequestStatus,
  OFFICE_REQUEST_CATEGORY_LABELS,
  SPECIALIST_VEHICLE_TYPE_OPTIONS,
  formatOfficeRequestDetails,
  isOfficeDeputyUser,
  officeRequestStatusLabel,
} from '../lib/office-requests';
import {
  ApproverDirectoryItem,
  OfficeRequest,
  OfficeRequestCategory,
  OfficeRequestStatus,
  PublicUser,
  RequestRoutingConfig,
} from '../lib/types';
import { JalaliDatePicker } from './JalaliDatePicker';
import { PrintableRequestSlipModal, PrintableSlipData } from './PrintableRequestSlipModal';
import { A4PrintPreviewModal } from './A4PrintPreviewModal';

interface OfficeRequestsViewProps {
  currentUser: PublicUser;
  routing?: RequestRoutingConfig;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onPendingCountChange?: (count: number) => void;
  dbVersion?: number;
  companyName?: string;
}

const STATUS_STYLE: Record<OfficeRequestStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-blue-50 text-blue-800 border-blue-200',
  fulfilled: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatDateTimeFa(iso?: string): string {
  if (!iso || iso.length < 16) return '—';
  return `${toPersianDigits(gregorianToJalali(iso.slice(0, 10)))} — ${toPersianDigits(iso.slice(11, 16))}`;
}

export function OfficeRequestsView({
  currentUser,
  routing,
  onNotify,
  onPendingCountChange,
  dbVersion = 0,
  companyName = '',
}: OfficeRequestsViewProps) {
  const canSupplies = canUserManageOfficeCategory(currentUser, 'supply', routing);
  const canMeals = canUserManageOfficeCategory(currentUser, 'meal', routing);
  const canMeetings = canUserManageOfficeCategory(currentUser, 'meeting', routing);
  const canVehicles = canUserManageOfficeCategory(currentUser, 'vehicle', routing);
  const canDeputy = isOfficeDeputyUser(currentUser, routing);
  const enabledCount = [canSupplies, canMeals, canMeetings, canVehicles].filter(Boolean).length;

  const [requests, setRequests] = useState<OfficeRequest[]>([]);
  const [directory, setDirectory] = useState<ApproverDirectoryItem[]>([]);
  const [todayIso, setTodayIso] = useState('');
  const [stats, setStats] = useState({
    supplyPending: 0,
    mealPending: 0,
    meetingPending: 0,
    vehiclePending: 0,
    todayMealCount: 0,
    todayMealRequests: 0,
    todayMeetingCount: 0,
    totalPending: 0,
  });
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<'all' | OfficeRequestCategory>(
    enabledCount > 1 || canDeputy ? 'all' : canSupplies ? 'supply' : canMeals ? 'meal' : canVehicles ? 'vehicle' : canMeetings ? 'meeting' : 'all'
  );
  const [statusFilter, setStatusFilter] = useState<'all' | OfficeRequestStatus | 'deputy_pending'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [printSlip, setPrintSlip] = useState<PrintableSlipData | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [referTarget, setReferTarget] = useState<Record<number, number>>({});
  const [specDrafts, setSpecDrafts] = useState<Record<number, { type: string; plate: string; driver: string }[]>>({});
  const getSpecDrafts = (req: OfficeRequest) =>
    specDrafts[req.id] ||
    (Array.isArray(req.assigned_vehicles) && req.assigned_vehicles.length > 0
      ? req.assigned_vehicles.map((v) => ({ type: v.type || '', plate: v.plate || '', driver: v.driver || '' }))
      : [
          {
            type: req.assigned_vehicle_type || (req.transport_mode === 'personal' ? '' : req.vehicle_kind || ''),
            plate: req.vehicle_plate || '',
            driver: req.vehicle_driver || '',
          },
        ]);
  const [actingId, setActingId] = useState<number | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printOrient, setPrintOrient] = useState<'landscape' | 'portrait'>('landscape');

  const loadData = useCallback(async () => {
    try {
      const [res, dir] = await Promise.all([
        api.getOfficeRequests(),
        api.getApprovers().catch(() => null),
      ]);
      setRequests(res.requests);
      setTodayIso(res.todayIso);
      setStats(res.stats);
      if (dir) setDirectory(dir.approvers.filter((a) => a.id !== currentUser.id));
      onPendingCountChange?.(res.stats.totalPending);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در دریافت کارتابل خدمات', 'err');
    } finally {
      setLoading(false);
    }
  }, [currentUser.id, onNotify, onPendingCountChange]);

  useEffect(() => {
    loadData();
  }, [loadData, dbVersion]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (statusFilter === 'deputy_pending') {
        if (!(r.status === 'pending' && r.approval_stage === 'deputy')) return false;
      } else if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (dateFrom && r.target_date < dateFrom) return false;
      if (dateTo && r.target_date > dateTo) return false;
      if (q) {
        const itemsText = r.items.map((it) => it.name).join(' ');
        const hay = `${r.emp_name} ${r.emp_id} ${r.group_name} ${itemsText} ${r.meeting_title || ''} ${r.vehicle_destination || ''} ${r.vehicle_origin || ''} ${r.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, categoryFilter, statusFilter, dateFrom, dateTo, search]);

  const officeReport = useMemo(() => {
    const itemTotals = new Map<string, { name: string; unit: string; qty: number; people: Set<string> }>();
    let totalMeals = 0;
    let totalMealReqs = 0;
    let totalMeetings = 0;
    let totalAttendees = 0;
    for (const r of filtered) {
      if (r.status === 'rejected' || r.status === 'cancelled') continue;
      if (r.category === 'supply') {
        for (const it of r.items) {
          const key = `${it.name.trim().toLowerCase()}|${it.unit.trim()}`;
          const cur = itemTotals.get(key) || {
            name: it.name.trim(),
            unit: it.unit.trim() || 'عدد',
            qty: 0,
            people: new Set<string>(),
          };
          cur.qty += Number(it.quantity) || 0;
          cur.people.add(r.emp_name);
          itemTotals.set(key, cur);
        }
      } else if (r.category === 'meal') {
        totalMealReqs++;
        totalMeals += Number(r.meal_count) || 1;
      } else if (r.category === 'meeting') {
        totalMeetings++;
        totalAttendees += Number(r.attendee_count) || 0;
      }
    }
    return {
      items: Array.from(itemTotals.values()).sort((a, b) => b.qty - a.qty),
      totalMeals,
      totalMealReqs,
      totalMeetings,
      totalAttendees,
    };
  }, [filtered]);

  const reportMeta = useMemo(() => {
    const titles: Record<'all' | OfficeRequestCategory, string> = {
      all: 'گزارش جامع درخواست‌های خدمات داخلی',
      supply: 'گزارش کارشناس اقلام مصرفی',
      meal: 'گزارش کارشناس غذا و ناهار',
      meeting: 'گزارش زمان‌بندی جلسات و سالن اجتماعات',
      vehicle: 'گزارش کارشناس وسیله نقلیه',
    };
    const summaryHeaders: string[] = [];
    let summaryRows: Array<Array<string | number>> = [];
    let detailHeaders: string[] = [];
    let detailRows: Array<Array<string | number>> = [];

    const fmtDate = (iso?: string) => (iso ? toPersianDigits(gregorianToJalali(iso)) : '—');
    const valid = filtered.filter((r) => r.status !== 'rejected' && r.status !== 'cancelled');
    const person = (r: OfficeRequest) => `${toPersianDigits(r.emp_name)} (${toPersianDigits(r.emp_id)})`;
    const approverInfo = (r: OfficeRequest) => r.handled_by_name || r.assigned_handler_name || '—';
    const deputyInfo = (r: OfficeRequest) => r.deputy_approved_by_name || '—';

    if (categoryFilter === 'supply') {
      const map = new Map<string, { name: string; qty: number; unit: string; count: number }>();
      for (const r of valid) {
        for (const it of r.items || []) {
          const k = `${it.name}|${it.unit}`;
          const cur = map.get(k) || { name: it.name, qty: 0, unit: it.unit, count: 0 };
          cur.qty += Number(it.quantity) || 0;
          cur.count += 1;
          map.set(k, cur);
        }
      }
      summaryHeaders.push('نام کالا / قلم', 'جمع تعداد درخواستی', 'واحد', 'تعداد درخواست‌ها');
      summaryRows = Array.from(map.values()).sort((a, b) => b.qty - a.qty).map((v) => [v.name, toPersianDigits(v.qty), v.unit, toPersianDigits(v.count)]);
      detailHeaders = ['ردیف', 'تاریخ نیاز', 'متقاضی (کد)', 'گروه', 'اقلام و مقادیر', 'وضعیت', 'تأیید معاون', 'کارشناس اقدام'];
      detailRows = filtered.map((r, i) => [i + 1, fmtDate(r.target_date), person(r), r.group_name || '—', formatOfficeRequestDetails(r), officeRequestStatusLabel(r), deputyInfo(r), approverInfo(r)]);
    } else if (categoryFilter === 'meal') {
      const map = new Map<string, { date: string; type: string; meals: number; count: number }>();
      for (const r of valid) {
        const k = `${r.target_date}|${r.meal_type || 'ناهار'}`;
        const cur = map.get(k) || { date: r.target_date, type: r.meal_type || 'ناهار', meals: 0, count: 0 };
        cur.meals += Number(r.meal_count) || 1;
        cur.count += 1;
        map.set(k, cur);
      }
      summaryHeaders.push('تاریخ مورد نیاز', 'وعده', 'جمع پرس', 'تعداد درخواست‌ها');
      summaryRows = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date)).map((v) => [fmtDate(v.date), v.type, toPersianDigits(v.meals), toPersianDigits(v.count)]);
      detailHeaders = ['ردیف', 'تاریخ نیاز', 'متقاضی (کد)', 'وعده', 'تعداد پرس', 'وضعیت', 'تأیید معاون', 'تأییدکننده / کارشناس'];
      detailRows = filtered.map((r, i) => [i + 1, fmtDate(r.target_date), person(r), r.meal_type || 'ناهار', toPersianDigits(r.meal_count || 1), officeRequestStatusLabel(r), deputyInfo(r), approverInfo(r)]);
    } else if (categoryFilter === 'meeting') {
      const sorted = [...filtered].sort((a, b) => `${a.target_date} ${a.meeting_time_from || ''}`.localeCompare(`${b.target_date} ${b.meeting_time_from || ''}`));
      detailHeaders = ['ردیف', 'تاریخ و ساعت', 'موضوع جلسه', 'سالن', 'شرکت‌کنندگان و خدمات', 'متقاضی', 'وضعیت', 'تأییدکننده'];
      detailRows = sorted.map((r, i) => [
        i + 1,
        `${fmtDate(r.target_date)} — ${toPersianDigits(r.meeting_time_from || '—')}`,
        r.meeting_title || '—',
        r.meeting_hall || 'سالن اجتماعات اداره',
        `${toPersianDigits(r.attendee_count || 1)} نفر${r.meeting_services?.length ? ' / ' + r.meeting_services.join('، ') : ''}`,
        person(r),
        officeRequestStatusLabel(r),
        approverInfo(r),
      ]);
    } else if (categoryFilter === 'vehicle') {
      const map = new Map<string, { dest: string; trips: number; passengers: number }>();
      for (const r of valid) {
        const d = r.vehicle_destination || '—';
        const cur = map.get(d) || { dest: d, trips: 0, passengers: 0 };
        cur.trips += 1;
        cur.passengers += Number(r.passenger_count) || 1;
        map.set(d, cur);
      }
      summaryHeaders.push('مقصد حرکت', 'تعداد درخواست‌ها', 'جمع مسافران');
      summaryRows = Array.from(map.values()).map((v) => [v.dest, toPersianDigits(v.trips), toPersianDigits(v.passengers)]).map((r) => [...r]);
      detailHeaders = ['ردیف', 'تاریخ / ساعت حرکت', 'مسیر (مبدأ به مقصد)', 'خودرو / مسافران', 'متقاضی', 'وضعیت', 'تأیید معاون', 'کارشناس'];
      detailRows = filtered.map((r, i) => [
        i + 1,
        `${fmtDate(r.target_date)} ${toPersianDigits(r.vehicle_depart_time || '')}`,
        `${r.vehicle_origin || 'محل اداره'} به ${r.vehicle_destination || '—'}`,
        `${r.vehicle_kind || 'خودروی اداری'} / ${toPersianDigits(r.passenger_count || 1)} نفر`,
        person(r),
        officeRequestStatusLabel(r),
        deputyInfo(r),
        approverInfo(r),
      ]);
    } else {
      const cats: OfficeRequestCategory[] = ['supply', 'meal', 'meeting', 'vehicle'];
      summaryHeaders.push('نوع درخواست', 'تعداد فیلترشده', 'تأیید/انجام شده');
      summaryRows = cats.map((c) => {
        const list = filtered.filter((r) => r.category === c);
        return [OFFICE_REQUEST_CATEGORY_LABELS[c], toPersianDigits(list.length), toPersianDigits(list.filter((r) => r.status === 'approved' || r.status === 'fulfilled').length)];
      });
      detailHeaders = ['ردیف', 'نوع', 'تاریخ نیاز', 'متقاضی', 'جزئیات درخواست', 'وضعیت', 'تأیید معاون', 'کارشناس / اقدام'];
      detailRows = filtered.map((r, i) => [i + 1, OFFICE_REQUEST_CATEGORY_LABELS[r.category], fmtDate(r.target_date), person(r), formatOfficeRequestDetails(r), officeRequestStatusLabel(r), deputyInfo(r), approverInfo(r)]);
    }
    return { title: titles[categoryFilter], summaryHeaders, summaryRows, detailHeaders, detailRows };
  }, [categoryFilter, filtered]);

  const handleDeputyReview = async (req: OfficeRequest, decision: 'approve' | 'reject') => {
    setActingId(req.id);
    try {
      const res = await api.reviewOfficeRequest(req.id, {
        decision,
        handler_note: (notes[req.id] || '').trim(),
        assign_specialist_user_id: referTarget[req.id] || undefined,
      });
      onNotify(res.message || (decision === 'approve' ? 'تأیید معاون ثبت و به کارشناس ارجاع شد.' : 'درخواست رد شد.'), 'ok');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در بررسی معاون', 'err');
    } finally {
      setActingId(null);
    }
  };

  const handleExportCsv = async () => {
    try {
      const ids = filtered.map((r) => r.id).join(',');
      await downloadAuthenticated(
        `/api/export/office-requests.xlsx?ids=${encodeURIComponent(ids)}`,
        `office-requests-official-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خروجی اکسل ناموفق بود.', 'err');
    }
  };

  const handleReview = async (req: OfficeRequest, decision: 'approve' | 'fulfill' | 'reject') => {
    const drafts = req.category === 'vehicle' ? getSpecDrafts(req).map((r) => ({ type: r.type.trim(), plate: r.plate.trim(), driver: r.driver.trim() })) : [];
    if (decision === 'approve' || decision === 'fulfill') {
      if (req.category === 'vehicle' && req.transport_mode === 'government' && req.mission_request_id) {
        if (drafts.length === 0 || drafts.some((r) => !r.type || !r.plate)) {
          onNotify('برای قطعی شدن مأموریت، لطفاً «نوع وسیله نقلیه» و «شماره پلاک» هر خودرو را توسط کارشناس خدمات و کارپردازی کامل وارد کنید.', 'err');
          return;
        }
      }
    }
    setActingId(req.id);
    try {
      const activeDrafts = drafts.filter((r) => r.type || r.plate || r.driver);
      const res = await api.reviewOfficeRequest(req.id, {
        decision,
        handler_note: (notes[req.id] || '').trim(),
        ...(req.category === 'vehicle' && decision !== 'reject'
          ? {
              assigned_vehicles: activeDrafts.map((r) => ({ type: r.type, plate: r.plate, ...(r.driver ? { driver: r.driver } : {}) })),
              assigned_vehicle_type: activeDrafts[0]?.type || undefined,
              vehicle_plate: activeDrafts[0]?.plate || undefined,
              vehicle_driver: activeDrafts[0]?.driver || undefined,
            }
          : {}),
      });
      onNotify(
        res.message ||
          (decision === 'approve'
            ? 'درخواست تأیید شد.'
            : decision === 'fulfill'
            ? 'درخواست به عنوان انجام/تحویل‌شده ثبت شد.'
            : 'درخواست رد شد.'),
        'ok'
      );
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در بررسی درخواست', 'err');
    } finally {
      setActingId(null);
    }
  };

  const handleRefer = async (req: OfficeRequest) => {
    const toUserId = referTarget[req.id];
    if (!toUserId) {
      onNotify('لطفاً کارشناس مقصد را برای ارجاع انتخاب کنید.', 'err');
      return;
    }
    setActingId(req.id);
    try {
      await api.referOfficeRequest(req.id, {
        to_user_id: toUserId,
        note: (notes[req.id] || '').trim(),
      });
      onNotify('درخواست با موفقیت به کارشناس انتخاب‌شده ارجاع شد.', 'ok');
      setReferTarget((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ارجاع درخواست', 'err');
    } finally {
      setActingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <datalist id="specialist-vehicle-type-options">
        {SPECIALIST_VEHICLE_TYPE_OPTIONS.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            کارتابل خدمات داخلی (اقلام، غذا، جلسات و وسیله نقلیه)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            درخواست‌ها بر اساس نقش و مسیریابی مدیر سیستم در این کارتابل قرار می‌گیرند و قابلیت ارجاع به همکار دیگر را دارند.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            خروجی اکسل رسمی (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            پیش‌نمایش و چاپ A4
          </button>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            به‌روزرسانی
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <div className="text-xs text-slate-500">کل درخواست‌های منتظر بررسی</div>
          <div className="mt-1 text-xl font-bold text-amber-700 tabular-nums">
            {toPersianDigits(stats.totalPending)}
          </div>
        </div>
        {canSupplies && (
          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <Package className="h-4 w-4 text-blue-700" />
              اقلام مصرفی در انتظار
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              {toPersianDigits(stats.supplyPending)}
            </div>
          </div>
        )}
        {canMeals && (
          <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200">
            <div className="text-xs text-emerald-900 flex items-center gap-1.5">
              <UtensilsCrossed className="h-4 w-4 text-emerald-700" />
              ناهار امروز ({todayIso ? toPersianDigits(gregorianToJalali(todayIso)) : '—'})
            </div>
            <div className="mt-1 text-xl font-bold text-emerald-800 tabular-nums">
              {toPersianDigits(stats.todayMealCount)} پرس
              <span className="mr-2 text-[11px] font-medium text-emerald-700">
                (در انتظار: {toPersianDigits(stats.mealPending)})
              </span>
            </div>
          </div>
        )}
        {canMeetings && (
          <div className="p-4 rounded-xl bg-violet-50/60 border border-violet-200">
            <div className="text-xs text-violet-900 flex items-center gap-1.5">
              <Users className="h-4 w-4 text-violet-700" />
              جلسات در انتظار / امروز
            </div>
            <div className="mt-1 text-xl font-bold text-violet-800 tabular-nums">
              {toPersianDigits(stats.meetingPending)} در انتظار
              <span className="mr-2 text-[11px] font-medium text-violet-700">
                (امروز: {toPersianDigits(stats.todayMeetingCount)})
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(enabledCount > 1 || canDeputy) && (
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                categoryFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              همه
            </button>
          )}
          {(canSupplies || requests.some((r) => r.category === 'supply')) && (
            <button
              type="button"
              onClick={() => setCategoryFilter('supply')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                categoryFilter === 'supply'
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Package className="h-3.5 w-3.5" />
              اقلام مصرفی
            </button>
          )}
          {(canMeals || requests.some((r) => r.category === 'meal')) && (
            <button
              type="button"
              onClick={() => setCategoryFilter('meal')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                categoryFilter === 'meal'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <UtensilsCrossed className="h-3.5 w-3.5" />
              غذا و ناهار
            </button>
          )}
          {(canMeetings || requests.some((r) => r.category === 'meeting')) && (
            <button
              type="button"
              onClick={() => setCategoryFilter('meeting')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                categoryFilter === 'meeting'
                  ? 'bg-violet-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              جلسات و سالن اجتماعات
            </button>
          )}
          {(canVehicles || canDeputy || requests.some((r) => r.category === 'vehicle')) && (
            <button
              type="button"
              onClick={() => setCategoryFilter('vehicle')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                categoryFilter === 'vehicle'
                  ? 'bg-cyan-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Car className="h-3.5 w-3.5" />
              وسیله نقلیه
            </button>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | OfficeRequestStatus)}
          className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
        >
          <option value="all">همه وضعیت‌ها</option>
          <option value="pending">در انتظار بررسی</option>
          <option value="deputy_pending">در انتظار تأیید معاون</option>
          <option value="approved">تأیید شده</option>
          <option value="fulfilled">انجام / تحویل شده</option>
          <option value="rejected">رد شده</option>
          <option value="cancelled">لغو شده</option>
        </select>
      </div>

      {/* Date-Range & Search Filter Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
        <div className="relative lg:col-span-2">
          <Search className="h-4 w-4 text-slate-400 absolute right-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجو نام فرد، کالا، عنوان جلسه یا واحد..."
            className="w-full pr-9 pl-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          />
        </div>
        <JalaliDatePicker
          id="or-date-from"
          label="از تاریخ (گزارش)"
          value={dateFrom}
          onChange={setDateFrom}
        />
        <JalaliDatePicker
          id="or-date-to"
          label="تا تاریخ (گزارش)"
          value={dateTo}
          onChange={setDateTo}
        />
      </div>

      {/* Aggregated Report Summary: Who took what / Meal & Meeting totals */}
      {(officeReport.items.length > 0 || officeReport.totalMeals > 0 || officeReport.totalMeetings > 0) && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-slate-800">
              خلاصه گزارش تحلیلی فیلتر فعلی (جمع اقلام تحویلی/درخواستی، پرس غذا و جلسات)
            </h2>
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                }}
                className="text-[11px] text-blue-700 font-semibold hover:underline cursor-pointer"
              >
                پاک کردن بازه تاریخ
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-3 text-xs tabular-nums">
            {officeReport.totalMeals > 0 && (
              <span className="px-3 py-1.5 rounded-lg bg-emerald-100/80 border border-emerald-200 text-emerald-900 font-semibold">
                جمع کل غذا: {toPersianDigits(officeReport.totalMeals)} پرس ({toPersianDigits(officeReport.totalMealReqs)} درخواست)
              </span>
            )}
            {officeReport.totalMeetings > 0 && (
              <span className="px-3 py-1.5 rounded-lg bg-violet-100/80 border border-violet-200 text-violet-900 font-semibold">
                جمع جلسات: {toPersianDigits(officeReport.totalMeetings)} جلسه ({toPersianDigits(officeReport.totalAttendees)} شرکت‌کننده)
              </span>
            )}
          </div>
          {officeReport.items.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {officeReport.items.map((item) => (
                <div
                  key={`${item.name}|${item.unit}`}
                  className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-[11px] space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{item.name}</span>
                    <span className="font-bold text-blue-700 tabular-nums">
                      {toPersianDigits(item.qty)} {item.unit}
                    </span>
                  </div>
                  <div className="text-slate-500 truncate" title={Array.from(item.people).join('، ')}>
                    درخواست‌کنندگان: {Array.from(item.people).join('، ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Request Cards */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          در حال دریافت لیست درخواست‌ها...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          درخواستی با فیلتر انتخاب‌شده ثبت نشده است.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => {
            const isSupply = req.category === 'supply';
            const isMeeting = req.category === 'meeting';
            const isVehicle = req.category === 'vehicle';
            const isDeputyStage = req.status === 'pending' && req.approval_stage === 'deputy';
            const canAct = req.status !== 'cancelled' && req.status !== 'rejected' && !isDeputyStage;
            const badgeStyle = isSupply
              ? 'bg-blue-50 text-blue-800 border-blue-200'
              : isMeeting
              ? 'bg-violet-50 text-violet-800 border-violet-200'
              : isVehicle
              ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200';
            return (
              <div
                key={req.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold border ${badgeStyle}`}
                      >
                        {isSupply ? (
                          <Package className="h-3 w-3" />
                        ) : isMeeting ? (
                          <Users className="h-3 w-3" />
                        ) : isVehicle ? (
                          <Car className="h-3 w-3" />
                        ) : (
                          <UtensilsCrossed className="h-3 w-3" />
                        )}
                        {OFFICE_REQUEST_CATEGORY_LABELS[req.category]}
                      </span>
                      <span className="text-sm font-bold text-slate-900">
                        {req.emp_name}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        ({req.group_name} · کد {toPersianDigits(req.emp_id)})
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${STATUS_STYLE[req.status]}`}
                      >
                        {officeRequestStatusLabel(req)}
                      </span>
                      {req.assigned_handler_name && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] text-slate-700">
                          مسئول: {req.assigned_handler_name}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      تاریخ مورد نیاز: {toPersianDigits(gregorianToJalali(req.target_date))} · ثبت در:{' '}
                      {formatDateTimeFa(req.created_at)}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    شماره #{toPersianDigits(req.id)}
                  </div>
                </div>

                {/* Details */}
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs space-y-1.5">
                  {isSupply ? (
                    <div className="flex flex-wrap gap-2">
                      {req.items.map((it, idx) => (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-md bg-white border border-slate-200 font-medium text-slate-800 tabular-nums"
                        >
                          {it.name}: {toPersianDigits(it.quantity)} {it.unit}
                        </span>
                      ))}
                    </div>
                  ) : isMeeting ? (
                    <div className="space-y-1.5">
                      <div className="font-bold text-slate-900">
                        موضوع جلسه: {req.meeting_title || '—'}
                      </div>
                      <div className="flex flex-wrap gap-3 text-[11px] text-slate-700 tabular-nums">
                        <span>مکان: <strong>{req.meeting_hall || 'سالن اجتماعات اداره'}</strong></span>
                        <span>
                          ساعت: <strong>{toPersianDigits(req.meeting_time_from || '—')} تا {toPersianDigits(req.meeting_time_to || '—')}</strong>
                        </span>
                        <span>تعداد شرکت‌کنندگان: <strong>{toPersianDigits(req.attendee_count || 1)} نفر</strong></span>
                      </div>
                      {req.meeting_services && req.meeting_services.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {req.meeting_services.map((srv) => (
                            <span
                              key={srv}
                              className="px-2 py-0.5 rounded bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-medium"
                            >
                              {srv}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : isVehicle ? (
                    <div className="space-y-1.5 text-xs text-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold">نوع خودرو: {req.assigned_vehicle_type || req.vehicle_kind || 'خودروی اداری'} — مسافران: {toPersianDigits(req.passenger_count || 1)} نفر</span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${req.transport_mode === 'personal' ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-cyan-50 text-cyan-800 border-cyan-200'}`}>
                          {req.transport_mode === 'personal' ? 'وسیله شخصی' : 'وسیله دولتی / اداری'}
                        </span>
                        {req.mission_request_id && (
                          <span className="px-2 py-0.5 rounded border text-[10px] font-bold bg-violet-50 text-violet-800 border-violet-200">
                            مرتبط با مأموریت #{toPersianDigits(req.mission_request_id)}
                            {req.linked_mission ? (req.linked_mission.status === 'approved' ? ' (قطعی)' : req.linked_mission.status === 'rejected' ? ' (رد شده)' : ' (در انتظار)') : ''}
                          </span>
                        )}
                      </div>
                      <div>مسیر: <strong>{req.vehicle_origin || 'محل اداره'}</strong> ← <strong>{req.vehicle_destination || '—'}</strong></div>
                      <div className="tabular-nums">ساعت حرکت: {toPersianDigits(req.vehicle_depart_time || '—')} · بازگشت: {toPersianDigits(req.vehicle_return_time || '—')}</div>
                      {req.linked_mission && (
                        <div className="rounded-lg bg-violet-50/60 border border-violet-200 px-2.5 py-1.5 text-[11px] text-violet-950 space-y-0.5">
                          <div>
                            مأموریت #{toPersianDigits(req.linked_mission.id)} برای «{req.linked_mission.emp_name}» — از {toPersianDigits(gregorianToJalali(req.linked_mission.date_from))}
                            {req.linked_mission.date_to !== req.linked_mission.date_from ? ` تا ${toPersianDigits(gregorianToJalali(req.linked_mission.date_to))}` : ''}
                            {req.linked_mission.letter_number ? ` — نامه: ${toPersianDigits(req.linked_mission.letter_number)}` : ''}
                          </div>
                        </div>
                      )}
                      {(req.vehicle_plate || req.assigned_vehicle_type || req.specialist_specs_by_name) && (
                        <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 px-2.5 py-1.5 text-[11px] text-emerald-950">
                          <strong>مشخصات ثبت‌شده توسط کارشناس خدمات و کارپردازی:</strong>
                          {Array.isArray(req.assigned_vehicles) && req.assigned_vehicles.length > 0 ? (
                            <ul className="mt-1 space-y-0.5">
                              {req.assigned_vehicles.map((v, i) => (
                                <li key={i}>
                                  {req.assigned_vehicles && req.assigned_vehicles.length > 1 ? `خودرو ${toPersianDigits(i + 1)} — ` : ''}
                                  نوع: <strong>{v.type}</strong> | پلاک: <strong>{v.plate}</strong>
                                  {v.driver ? ` | راننده: ${v.driver}` : ''}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="mr-1">
                              {[
                                req.assigned_vehicle_type ? `نوع: ${req.assigned_vehicle_type}` : '',
                                req.vehicle_plate ? `پلاک: ${req.vehicle_plate}` : '',
                                req.vehicle_driver ? `راننده: ${req.vehicle_driver}` : '',
                              ].filter(Boolean).join(' | ') || 'ثبت شده'}
                            </span>
                          )}
                          {req.specialist_specs_by_name ? <span> (ثبت توسط: {req.specialist_specs_by_name})</span> : null}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="font-semibold text-slate-800 tabular-nums">
                      وعده: {req.meal_type || 'ناهار'} — تعداد:{' '}
                      {toPersianDigits(req.meal_count || 1)} پرس
                    </div>
                  )}
                  {req.note && (
                    <div className="text-slate-600">توضیحات متقاضی: {req.note}</div>
                  )}
                  {req.deputy_approved_by_name && (
                    <div className="text-emerald-800 font-semibold text-[11px]">
                      تأیید معاون: {req.deputy_approved_by_name}
                    </div>
                  )}
                  {req.handler_note && (
                    <div className="text-blue-800 font-medium">
                      پاسخ / وضعیت ({req.handled_by_name || req.referred_from_name || 'سیستم'}): {req.handler_note}
                    </div>
                  )}
                </div>

                {isDeputyStage && (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 space-y-2 text-xs">
                    <div className="font-bold text-indigo-900">
                      {req.transport_mode === 'personal'
                        ? 'مرحله اول: اخذ مجوز معاون برای خودروی شخصی و ارجاع به کارشناس خدمات و کارپردازی'
                        : req.mission_request_id
                        ? 'مرحله اول: تأیید معاون درخواست خودروی دولتی و ارجاع به کارشناس خدمات و کارپردازی'
                        : 'مرحله اول: تأیید معاون و ارجاع به کارشناس'}
                    </div>
                    {req.mission_request_id && (
                      <p className="text-[11px] text-indigo-800">
                        این درخواست به یک مأموریت متصل است؛ با تأیید شما به کارتابل کارشناس ارجاع می‌شود و رد کردن آن، مأموریت مرتبط را نیز رد می‌کند.
                      </p>
                    )}
                    {canDeputy ? (
                      <>
                        <input
                          type="text"
                          value={notes[req.id] || ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                          placeholder="یادداشت معاون (اختیاری)..."
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={referTarget[req.id] ? String(referTarget[req.id]) : ''}
                            onChange={(e) => setReferTarget((prev) => ({ ...prev, [req.id]: Number(e.target.value) || 0 }))}
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            <option value="">کارشناس مقصد: پیش‌فرض مسیریابی</option>
                            {directory.map((a) => (
                              <option key={a.id} value={a.id}>{a.display_name}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={actingId === req.id}
                            onClick={() => handleDeputyReview(req, 'approve')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg disabled:opacity-60 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            تأیید معاون و ارجاع به کارشناس
                          </button>
                          <button
                            type="button"
                            disabled={actingId === req.id}
                            onClick={() => handleDeputyReview(req, 'reject')}
                            className="px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 cursor-pointer"
                          >
                            رد در مرحله معاون
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="text-indigo-700 text-[11px]">این درخواست در انتظار تأیید معاون تعیین‌شده در مسیریابی است و پس از تأیید، به کارتابل کارشناس ارجاع می‌شود.</p>
                    )}
                  </div>
                )}

                {/* Action bar */}
                {canAct && isVehicle && (
                  <div className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-3 space-y-2 text-xs">
                    <div className="font-bold text-cyan-950">
                      مشخصات وسیله نقلیه (تعیین و ثبت توسط کارشناس خدمات و کارپردازی)
                    </div>
                    {req.mission_request_id && req.status === 'pending' && (
                      <p className="text-[11px] text-cyan-900 leading-relaxed">
                        {req.transport_mode === 'personal'
                          ? 'این درخواست مربوط به خودروی شخصی یک مأموریت است؛ تأیید شما پس از اخذ مجوز معاون، باعث قطعی شدن مأموریت می‌شود (ثبت پلاک و راننده اختیاری است).'
                          : 'این درخواست مربوط به خودروی دولتی یک مأموریت است؛ نوع خودرو و پلاک را وارد کنید. با زدن دکمه «تأیید» یا «آماده / تحویل شد»، مأموریت مرتبط بلافاصله «قطعی» می‌شود.'}
                      </p>
                    )}
                    <div className="space-y-2">
                      {getSpecDrafts(req).map((row, idx, all) => (
                        <div key={idx} className="space-y-1">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <div className="sm:col-span-4 flex items-center gap-1.5">
                              {all.length > 1 && (
                                <span className="text-[10px] font-bold text-cyan-900 shrink-0 bg-white border border-cyan-200 rounded px-1.5 py-1">
                                  خودرو {toPersianDigits(idx + 1)}
                                </span>
                              )}
                              <input
                                type="text"
                                list="specialist-vehicle-type-options"
                                value={row.type}
                                onChange={(e) =>
                                  setSpecDrafts((prev) => ({
                                    ...prev,
                                    [req.id]: all.map((r, i) => (i === idx ? { ...r, type: e.target.value } : r)),
                                  }))
                                }
                                placeholder="نوع وسیله نقلیه (انتخاب یا تایپ)"
                                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                              />
                            </div>
                            <input
                              type="text"
                              value={row.plate}
                              onChange={(e) =>
                                setSpecDrafts((prev) => ({
                                  ...prev,
                                  [req.id]: all.map((r, i) => (i === idx ? { ...r, plate: e.target.value } : r)),
                                }))
                              }
                              placeholder={req.transport_mode === 'personal' ? `شماره پلاک خودرو ${idx + 1} (اختیاری)` : `شماره پلاک خودرو ${toPersianDigits(idx + 1)} (الزامی)`}
                              className="sm:col-span-3 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                            />
                            <input
                              type="text"
                              value={row.driver}
                              onChange={(e) =>
                                setSpecDrafts((prev) => ({
                                  ...prev,
                                  [req.id]: all.map((r, i) => (i === idx ? { ...r, driver: e.target.value } : r)),
                                }))
                              }
                              placeholder="نام راننده (اختیاری)"
                              className="sm:col-span-4 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                            />
                            {all.length > 1 && (
                              <button
                                type="button"
                                title="حذف این خودرو"
                                onClick={() =>
                                  setSpecDrafts((prev) => ({
                                    ...prev,
                                    [req.id]: all.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="sm:col-span-1 p-1.5 rounded-lg text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 inline-flex justify-center"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSpecDrafts((prev) => ({
                            ...prev,
                            [req.id]: [...getSpecDrafts(req), { type: '', plate: '', driver: '' }],
                          }))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-cyan-800 bg-white border border-cyan-300 hover:bg-cyan-50 rounded-lg"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        افزودن خودرو دیگر (نوع و پلاک مجزا)
                      </button>
                      <span className="text-[10px] text-slate-500">پیشنهاد نوع از فهرست یا تایپ آزاد توسط کارشناس خدمات و کارپردازی</span>
                    </div>
                  </div>
                )}

                {canAct && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={notes[req.id] || ''}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="یادداشت کارشناس (یا علت ارجاع)..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                      {req.status === 'pending' && (
                        <button
                          type="button"
                          disabled={actingId === req.id}
                          onClick={() => handleReview(req, 'approve')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          تأیید
                        </button>
                      )}
                      {req.status !== 'fulfilled' && (
                        <button
                          type="button"
                          disabled={actingId === req.id}
                          onClick={() => handleReview(req, 'fulfill')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60"
                        >
                          <PackageCheck className="h-3.5 w-3.5" />
                          {isSupply ? 'تحویل شد' : isMeeting ? 'هماهنگ / برگزار شد' : 'آماده / تحویل شد'}
                        </button>
                      )}
                      {(req.status === 'approved' || req.status === 'fulfilled') && (
                        <button
                          type="button"
                          onClick={() => setPrintSlip({ kind: 'office', request: req })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          چاپ برگه
                        </button>
                      )}
                      {req.status === 'pending' && (
                        <button
                          type="button"
                          disabled={actingId === req.id}
                          onClick={() => handleReview(req, 'reject')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          رد
                        </button>
                      )}
                    </div>
                    {directory.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="text-slate-500">ارجاع به کارشناس دیگر:</span>
                        <select
                          value={referTarget[req.id] ? String(referTarget[req.id]) : ''}
                          onChange={(e) =>
                            setReferTarget((prev) => ({
                              ...prev,
                              [req.id]: Number(e.target.value) || 0,
                            }))
                          }
                          className="px-2.5 py-1 text-[11px] bg-white border border-slate-300 rounded-lg"
                        >
                          <option value="">-- انتخاب همکار --</option>
                          {directory.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.display_name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={actingId === req.id || !referTarget[req.id]}
                          onClick={() => handleRefer(req)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg disabled:opacity-50"
                        >
                          <Forward className="h-3 w-3" />
                          ارجاع
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <A4PrintPreviewModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        title={`پیش‌نمایش چاپ — ${reportMeta.title}`}
        orientation={printOrient}
        onOrientationChange={setPrintOrient}
      >
        <div dir="rtl" className="space-y-3 text-slate-900">
          <div className="flex items-start justify-between border-b-2 border-slate-800 pb-2">
            <div>
              <div className="text-xs text-slate-600">{companyName}</div>
              <h2 className="text-base font-bold mt-0.5">{reportMeta.title}</h2>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {dateFrom || dateTo ? `بازه تاریخ: ${dateFrom ? toPersianDigits(gregorianToJalali(dateFrom)) : 'ابتدا'} تا ${dateTo ? toPersianDigits(gregorianToJalali(dateTo)) : 'انتها'}` : 'بازه تاریخ: همه تاریخ‌های ثبت‌شده'}
                {' · '}تعداد ردیف‌ها: {toPersianDigits(reportMeta.detailRows.length)}
              </p>
            </div>
            <div className="text-[10px] text-slate-500">گزارش رسمی کارشناس — کاغذ A4</div>
          </div>

          {reportMeta.summaryRows.length > 0 && (
            <div>
              <div className="text-xs font-bold mb-1 text-blue-900">خلاصه و گزارش جمع (بدون ردیف‌های رد یا لغو شده):</div>
              <table>
                <thead>
                  <tr>{reportMeta.summaryHeaders.map((h) => <th key={h}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {reportMeta.summaryRows.map((row, i) => (
                    <tr key={i}>{row.map((c, j) => <td key={j} className="text-center">{String(c)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div>
            <div className="text-xs font-bold mb-1 text-blue-900">فهرست کامل درخواست‌ها مطابق فیلتر:</div>
            <table>
              <thead>
                <tr>{reportMeta.detailHeaders.map((h) => <th key={h}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {reportMeta.detailRows.map((row, i) => (
                  <tr key={i}>{row.map((c, j) => <td key={j}>{String(c)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </A4PrintPreviewModal>

      <PrintableRequestSlipModal
        data={printSlip}
        onClose={() => setPrintSlip(null)}
      />
    </div>
  );
}
