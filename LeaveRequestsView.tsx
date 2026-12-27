import {
  AlertTriangle,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Forward,
  MapPin,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiRequestError, EnrichedLeaveRequest, downloadAuthenticated } from '../lib/api';
import { gregorianToJalali, toPersianDigits } from '../lib/jalali';
import {
  computeRequestDurationLabel,
  formatDaysAndHoursFa,
  formatRequestStatusLabel,
  inferLeaveSubtype,
} from '../lib/leave-requests';
import {
  ApproverDirectoryItem,
  LeaveConflictItem,
  LeaveRequestStatus,
  PublicUser,
  WorkGroup,
} from '../lib/types';
import { MISSION_TRANSPORT_LABELS, evaluateMissionVehicleGate } from '../lib/mission-vehicle';
import { JalaliDatePicker } from './JalaliDatePicker';
import { A4PrintPreviewModal } from './A4PrintPreviewModal';
import { CalendarAndLeavesView, CalendarAndLeavesViewProps } from './CalendarAndLeavesView';
import { PrintableRequestSlipModal, PrintableSlipData } from './PrintableRequestSlipModal';

interface LeaveRequestsViewProps {
  currentUser: PublicUser;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onDataChanged: () => Promise<void>;
  onPendingCountChange?: (count: number) => void;
  dbVersion?: number;
  leaveManageProps?: Omit<CalendarAndLeavesViewProps, 'mode'>;
}

const STATUS_BADGE: Record<LeaveRequestStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatTimestampFa(iso?: string): string {
  if (!iso || iso.length < 16) return '—';
  const datePart = iso.slice(0, 10);
  const timePart = iso.slice(11, 16);
  return `${toPersianDigits(gregorianToJalali(datePart))} — ${toPersianDigits(timePart)}`;
}

export function LeaveRequestsView({
  currentUser,
  onNotify,
  onDataChanged,
  onPendingCountChange,
  dbVersion,
  leaveManageProps,
}: LeaveRequestsViewProps) {
  const [cartableTab, setCartableTab] = useState<'inbox' | 'leaveForm' | 'leaveQuota'>('inbox');
  const [requests, setRequests] = useState<EnrichedLeaveRequest[]>([]);
  const [groups, setGroups] = useState<WorkGroup[]>([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, approved: 0, rejected: 0, cancelled: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'all' | LeaveRequestStatus>('pending');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [groupFilter, setGroupFilter] = useState<number | 'all'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [printSlip, setPrintSlip] = useState<PrintableSlipData | null>(null);
  const [listPrintOpen, setListPrintOpen] = useState(false);
  const [listPrintOrient, setListPrintOrient] = useState<'landscape' | 'portrait'>('landscape');

  const [notesById, setNotesById] = useState<Record<number, string>>({});
  const [approvers, setApprovers] = useState<ApproverDirectoryItem[]>([]);
  const [referTargetById, setReferTargetById] = useState<Record<number, number>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<{
    req: EnrichedLeaveRequest;
    conflicts: LeaveConflictItem[];
    message: string;
  } | null>(null);

  const loadRequests = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [res, dir] = await Promise.all([
        api.getLeaveRequests(),
        api.getApprovers().catch(() => null),
      ]);
      setRequests(res.requests);
      setGroups(res.groups);
      setStats(res.stats);
      if (dir) {
        setApprovers(dir.approvers.filter((a) => a.can_approve_leaves && a.id !== currentUser.id));
      }
      onPendingCountChange?.(res.stats.pending);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در دریافت کارتابل درخواست‌ها', 'err');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUser.id, onNotify, onPendingCountChange]);

  useEffect(() => {
    loadRequests(false);
  }, [loadRequests, dbVersion]);

  const approverScopeLabel = useMemo(() => {
    if (currentUser.role === 'admin') return 'دسترسی کامل به همه واحدها (مدیر سیستم)';
    const scope = currentUser.approver_group_ids || [];
    if (scope.length === 0) return 'مجاز به تأیید درخواست همه واحدها';
    const names = groups.filter((g) => scope.includes(g.id)).map((g) => g.name);
    return names.length > 0 ? `واحدهای مجاز: ${names.join('، ')}` : 'محدوده گروهی فعال';
  }, [currentUser, groups]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (typeFilter !== 'all' && r.leave_type !== typeFilter) return false;
      if (groupFilter !== 'all' && r.group_id !== groupFilter) return false;
      if (dateFrom && r.date_to < dateFrom) return false;
      if (dateTo && r.date_from > dateTo) return false;
      if (q) {
        const hay = `${r.emp_name} ${r.emp_id} ${r.group_name} ${r.reason} ${r.destination || ''} ${r.letter_number || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, statusFilter, typeFilter, groupFilter, dateFrom, dateTo, search]);

  const reportSummary = useMemo(() => {
    let dailyCount = 0;
    let hourlyCount = 0;
    let missionCount = 0;
    let totalHours = 0;
    for (const r of filtered) {
      if (r.leave_type === 'مرخصی روزانه') dailyCount++;
      else if (r.leave_type === 'مرخصی ساعتی') hourlyCount++;
      else if (r.leave_type === 'مأموریت') missionCount++;
      totalHours += Number(r.hours) || 0;
    }
    return { total: filtered.length, dailyCount, hourlyCount, missionCount, totalHours };
  }, [filtered]);

  const handleExportCsv = async () => {
    try {
      const ids = filtered.map((r) => r.id).join(',');
      await downloadAuthenticated(
        `/api/export/leave-requests.xlsx?ids=${encodeURIComponent(ids)}`,
        `leave-requests-official-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خروجی اکسل ناموفق بود.', 'err');
    }
  };

  const handleReview = async (
    req: EnrichedLeaveRequest,
    decision: 'approve' | 'reject',
    confirmOverride = false
  ) => {
    setBusyId(req.id);
    const note = (notesById[req.id] || '').trim();
    try {
      await api.reviewLeaveRequest(req.id, {
        decision,
        review_note: note,
        confirm_override: confirmOverride,
      });
      setOverrideTarget(null);
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      onNotify(
        decision === 'approve'
          ? `درخواست ${req.emp_name} تأیید و در سامانه اصلی ثبت شد.`
          : `درخواست ${req.emp_name} رد شد.`
      );
      await Promise.all([loadRequests(false), onDataChanged()]);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.requiresOverride) {
        setOverrideTarget({
          req,
          conflicts: err.conflicts || [],
          message: err.message,
        });
        return;
      }
      onNotify(err instanceof Error ? err.message : 'خطا در بررسی درخواست', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleRefer = async (req: EnrichedLeaveRequest) => {
    const toUserId = referTargetById[req.id] || currentUser.delegate_approver_user_id || 0;
    if (!toUserId) {
      onNotify('لطفاً معاون یا تأییدکننده مقصد را انتخاب کنید.', 'err');
      return;
    }
    setBusyId(req.id);
    try {
      await api.referLeaveRequest(req.id, {
        to_user_id: toUserId,
        note: (notesById[req.id] || '').trim(),
      });
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      setReferTargetById((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      onNotify(`درخواست ${req.emp_name} با موفقیت ارجاع شد.`);
      await loadRequests(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ارجاع درخواست', 'err');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {leaveManageProps && (
        <div role="tablist" className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={cartableTab === 'inbox'}
            onClick={() => setCartableTab('inbox')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${cartableTab === 'inbox' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            تأیید درخواست‌ها
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={cartableTab === 'leaveForm'}
            onClick={() => setCartableTab('leaveForm')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${cartableTab === 'leaveForm' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            ثبت مرخصی و مأموریت
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={cartableTab === 'leaveQuota'}
            onClick={() => setCartableTab('leaveQuota')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${cartableTab === 'leaveQuota' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            سهمیه سالانه و مرخصی هدیه
          </button>
        </div>
      )}

      {leaveManageProps && cartableTab === 'leaveForm' && (
        <CalendarAndLeavesView {...leaveManageProps} mode="leaveForm" />
      )}
      {leaveManageProps && cartableTab === 'leaveQuota' && (
        <CalendarAndLeavesView {...leaveManageProps} mode="leaveQuota" />
      )}

      {cartableTab === 'inbox' && (
        <div className="space-y-5">
      {/* Header & Approver Scope */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-blue-700" />
            کارتابل تأیید درخواست‌های مرخصی و مأموریت
          </h2>
          <p className="text-xs text-slate-500">
            با تأیید هر درخواست، رکورد مرخصی یا مأموریت به‌صورت آنی در گزارش جامع تردد و تقویم سامانه اصلی ثبت می‌شود.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
            {approverScopeLabel}
          </span>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            خروجی اکسل رسمی (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => setListPrintOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            پیش‌نمایش و چاپ A4
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadRequests(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            به‌روزرسانی
          </button>
        </div>
      </div>

      <div className="px-4 py-2.5 rounded-xl bg-blue-50/70 border border-blue-200 text-[11px] leading-6 text-blue-950">
        <span className="font-bold">تعیین تأییدکننده درخواست‌ها:</span>{' '}
        از بخش «تنظیمات و پشتیبان‌گیری ← کاربران و سطح دسترسی» می‌توانید برای هر معاون یا کارشناس دسترسی «تأیید مرخصی و مأموریت» (به‌همراه محدوده واحدهای تحت نظر) را فعال کنید. اگر محدوده واحد خالی باشد، آن فرد می‌تواند درخواست‌های همه واحدها (ریاست) را بررسی کند.
      </div>

      {/* KPI Status Filter Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(
          [
            { key: 'pending', label: 'در انتظار تأیید', count: stats.pending, tone: 'text-amber-700 bg-amber-50 border-amber-200' },
            { key: 'approved', label: 'تأیید شده', count: stats.approved, tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
            { key: 'rejected', label: 'رد شده', count: stats.rejected, tone: 'text-rose-700 bg-rose-50 border-rose-200' },
            { key: 'all', label: 'همه درخواست‌ها', count: stats.total, tone: 'text-blue-700 bg-blue-50 border-blue-200' },
          ] as const
        ).map((card) => {
          const active = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(card.key)}
              className={`p-3.5 rounded-xl border text-right transition-all ${
                active
                  ? `${card.tone} ring-1 ring-current`
                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <div className="text-xs font-medium">{card.label}</div>
              <div className="text-xl font-bold mt-1 tabular-nums">{toPersianDigits(card.count)}</div>
            </button>
          );
        })}
      </div>

      {/* Filters & Report Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute right-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو نام، کد پرسنلی، مقصد یا شرح..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">همه انواع درخواست</option>
            <option value="مرخصی روزانه">مرخصی روزانه</option>
            <option value="مرخصی ساعتی">مرخصی ساعتی</option>
            <option value="مأموریت">مأموریت</option>
          </select>
          <select
            value={groupFilter === 'all' ? 'all' : String(groupFilter)}
            onChange={(e) => setGroupFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">همه گروه‌ها / واحدها</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <JalaliDatePicker
            id="lr-date-from"
            label="از تاریخ (گزارش)"
            value={dateFrom}
            onChange={setDateFrom}
          />
          <JalaliDatePicker
            id="lr-date-to"
            label="تا تاریخ (گزارش)"
            value={dateTo}
            onChange={setDateTo}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600 tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              نتیجه گزارش: <strong className="text-slate-900">{toPersianDigits(reportSummary.total)}</strong> درخواست
            </span>
            <span>روزانه: <strong>{toPersianDigits(reportSummary.dailyCount)}</strong></span>
            <span>ساعتی: <strong>{toPersianDigits(reportSummary.hourlyCount)}</strong></span>
            <span>مأموریت: <strong>{toPersianDigits(reportSummary.missionCount)}</strong></span>
            {reportSummary.totalHours > 0 && (
              <span>جمع ساعات ثبت‌شده: <strong>{toPersianDigits(reportSummary.totalHours)}</strong> ساعت</span>
            )}
          </div>
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="text-blue-700 font-semibold hover:underline cursor-pointer"
            >
              پاک کردن بازه تاریخ
            </button>
          )}
        </div>
      </div>

      {/* Requests List */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          در حال دریافت درخواست‌ها...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          درخواستی مطابق فیلتر انتخاب‌شده یافت نشد.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => {
            const isOpen = expandedId === req.id;
            const isBusy = busyId === req.id;
            const vehicleGate =
              req.leave_type === 'مأموریت' ? evaluateMissionVehicleGate(req, req.vehicle_request_summary) : null;
            const vehicleApproveLocked = Boolean(req.status === 'pending' && vehicleGate && vehicleGate.required && !vehicleGate.ready);
            return (
              <div key={req.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{req.emp_name}</span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          (کد {toPersianDigits(req.emp_id)})
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] text-slate-700 border border-slate-200">
                          {req.group_name}
                        </span>
                        <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${STATUS_BADGE[req.status]}`}>
                          {req.leave_type === 'مأموریت' && req.status === 'approved'
                            ? 'مأموریت قطعی'
                            : formatRequestStatusLabel(req.status)}
                        </span>
                        {req.assigned_approver_name && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-800">
                            ارجاع/تأییدکننده: {req.assigned_approver_name}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-800">
                          {req.leave_type === 'مأموریت' ? (
                            <Briefcase className="h-3.5 w-3.5" />
                          ) : req.leave_type === 'مرخصی ساعتی' ? (
                            <Clock className="h-3.5 w-3.5" />
                          ) : (
                            <CalendarDays className="h-3.5 w-3.5" />
                          )}
                          {req.leave_type}
                          {req.leave_type !== 'مأموریت' && (
                            <span className="text-[11px] font-normal text-slate-500">
                              ({inferLeaveSubtype({ leave_type: req.leave_type, leave_subtype: req.leave_subtype, note: req.reason })})
                            </span>
                          )}
                        </span>
                        <span>•</span>
                        <span className="tabular-nums">
                          {toPersianDigits(gregorianToJalali(req.date_from))}
                          {req.date_to !== req.date_from ? ` تا ${toPersianDigits(gregorianToJalali(req.date_to))}` : ''}
                        </span>
                        <span>•</span>
                        <span className="font-semibold tabular-nums">{computeRequestDurationLabel(req)}</span>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      ثبت: {formatTimestampFa(req.created_at)}
                    </span>
                  </div>

                  {/* Details & Reason */}
                  {(req.destination || req.letter_number || req.reason) && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                      {(req.destination || req.letter_number) && (
                        <div className="flex flex-wrap items-center gap-3 text-violet-800 font-medium">
                          {req.destination && (
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin className="h-3.5 w-3.5 shrink-0" />
                              مقصد مأموریت: {req.destination}
                            </span>
                          )}
                          {req.letter_number && (
                            <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-900 border border-violet-200 text-[11px] tabular-nums">
                              شماره نامه: {toPersianDigits(req.letter_number)}
                            </span>
                          )}
                        </div>
                      )}
                      {req.reason && <div className="text-slate-700">{req.reason}</div>}
                    </div>
                  )}

                  {/* Linked Vehicle Workflow Status */}
                  {req.leave_type === 'مأموریت' && vehicleGate && vehicleGate.required && (
                    <div
                      id={`mission-vehicle-info-${req.id}`}
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        req.status === 'approved'
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                          : vehicleGate.ready
                          ? 'bg-teal-50/70 border-teal-200 text-teal-950'
                          : 'bg-cyan-50/60 border-cyan-200 text-cyan-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 font-bold">
                        <span>{req.transport_mode ? MISSION_TRANSPORT_LABELS[req.transport_mode] : 'وسیله نقلیه'}</span>
                        {req.vehicle_request_id && (
                          <span className="font-normal text-[11px]">(درخواست خودرو #{toPersianDigits(req.vehicle_request_id)})</span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-white/80 border border-current/15 text-[10px]">
                          {req.status === 'approved' ? 'مأموریت قطعی شد' : vehicleGate.stageLabel}
                        </span>
                      </div>
                      {req.vehicle_request_summary && (
                        <div className="text-[11px] space-y-0.5">
                          {Array.isArray(req.vehicle_request_summary.assigned_vehicles) && req.vehicle_request_summary.assigned_vehicles.length > 0 ? (
                            req.vehicle_request_summary.assigned_vehicles.map((v, i) => (
                              <div key={i}>
                                خودرو{(req.vehicle_request_summary?.assigned_vehicles?.length || 0) > 1 ? ` ${toPersianDigits(i + 1)}` : ''}: نوع {v.type} | پلاک: {v.plate}
                                {v.driver ? ` | راننده: ${v.driver}` : ''}
                              </div>
                            ))
                          ) : (
                            <div>
                              خودرو: {req.vehicle_request_summary.assigned_vehicle_type || req.vehicle_request_summary.vehicle_kind || '—'}
                              {req.vehicle_request_summary.vehicle_plate ? ` | پلاک: ${req.vehicle_request_summary.vehicle_plate}` : ''}
                              {req.vehicle_request_summary.vehicle_driver ? ` | راننده: ${req.vehicle_request_summary.vehicle_driver}` : ''}
                            </div>
                          )}
                          <div>
                            {req.vehicle_request_summary.deputy_approved_by_name
                              ? `تأیید/مجوز معاون: ${req.vehicle_request_summary.deputy_approved_by_name}`
                              : 'در انتظار تأیید/مجوز معاون'}
                            {req.vehicle_request_summary.specialist_specs_by_name
                              ? ` — کارشناس: ${req.vehicle_request_summary.specialist_specs_by_name}`
                              : ''}
                          </div>
                        </div>
                      )}
                      {req.status === 'pending' && !vehicleGate.ready && (
                        <p className="text-[11px] font-medium text-amber-800">
                          ⏳ مأموریت هنوز قطعی نیست: {vehicleGate.reason}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Employee YTD Quota Strip */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 tabular-nums">
                    <span>
                      تراز سال {toPersianDigits(req.quota.jalaliYear)}:
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        req.quota.remainingEarnedDays < 0
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-blue-50 text-blue-800 border-blue-200'
                      }`}
                    >
                      مانده استحقاقی: {formatDaysAndHoursFa(req.quota.remainingEarnedDays, req.quota.hoursPerDay)} از {toPersianDigits(req.quota.totalEarnedDays)} روز
                      {req.quota.bonusEarnedDays > 0 ? ` (هدیه: ${toPersianDigits(req.quota.bonusEarnedDays)})` : ''}
                    </span>
                    {req.quota.sickLeaveDays > 0 || req.quota.sickLeaveHours > 0 ? (
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200">
                        استعلاجی: {toPersianDigits(req.quota.sickLeaveDays)} روز
                        {req.quota.sickLeaveHours > 0 ? ` و ${toPersianDigits(req.quota.sickLeaveHours)} ساعت` : ''}
                      </span>
                    ) : null}
                    <span className="px-2 py-0.5 rounded bg-violet-50 text-violet-800 border border-violet-200">
                      مأموریت: {req.quota.missionFullDays > 0 ? `${toPersianDigits(req.quota.missionFullDays)} روز` : ''}
                      {req.quota.missionFullDays > 0 && req.quota.missionTimedHours > 0 ? ' و ' : ''}
                      {req.quota.missionTimedHours > 0 ? `${toPersianDigits(req.quota.missionTimedHours)} ساعت` : ''}
                      {req.quota.missionFullDays === 0 && req.quota.missionTimedHours === 0 ? '۰ روز' : ''}
                    </span>
                  </div>

                  {/* Live Conflict Preview for Pending Requests */}
                  {req.status === 'pending' && req.conflicts && req.conflicts.length > 0 && (
                    <div
                      className={`p-3 rounded-lg border text-[11px] space-y-1 ${
                        req.hasBlockingConflict
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {req.hasBlockingConflict
                          ? 'هشدار تداخل با حضور یا مرخصی ثبت‌شده:'
                          : 'نکته قابل توجه قبل از تأیید:'}
                      </div>
                      <ul className="list-disc pr-5 space-y-0.5">
                        {req.conflicts.slice(0, 4).map((c, idx) => (
                          <li key={idx}>{c.message}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Review Action Bar for Pending Requests */}
                  {req.status === 'pending' ? (
                    <div className="pt-2 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <input
                          type="text"
                          value={notesById[req.id] || ''}
                          onChange={(e) =>
                            setNotesById((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          maxLength={250}
                          placeholder="یادداشت تأیید، علت رد یا توضیح ارجاع (اختیاری)..."
                          className="flex-1 min-w-[220px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          disabled={isBusy || vehicleApproveLocked}
                          title={vehicleApproveLocked ? vehicleGate?.reason : undefined}
                          onClick={() => handleReview(req, 'approve')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {vehicleApproveLocked ? 'قطعی نشده — در انتظار خودرو' : 'تأیید و ثبت در سامانه'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReview(req, 'reject')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 disabled:opacity-60"
                        >
                          <XCircle className="h-4 w-4" />
                          رد درخواست
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : req.id)}
                          className="p-2 text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
                          title="روند بررسی"
                        >
                          {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                      </div>
                      {approvers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="text-slate-500">ارجاع به معاون / تأییدکننده دیگر:</span>
                          <select
                            value={
                              referTargetById[req.id]
                                ? String(referTargetById[req.id])
                                : currentUser.delegate_approver_user_id &&
                                  approvers.some((a) => a.id === currentUser.delegate_approver_user_id)
                                ? String(currentUser.delegate_approver_user_id)
                                : ''
                            }
                            onChange={(e) =>
                              setReferTargetById((prev) => ({
                                ...prev,
                                [req.id]: Number(e.target.value) || 0,
                              }))
                            }
                            className="px-2.5 py-1 text-[11px] bg-white border border-slate-300 rounded-lg"
                          >
                            <option value="">-- انتخاب معاون / ریاست --</option>
                            {approvers.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.display_name}
                                {currentUser.delegate_approver_user_id === a.id ? ' (جانشین پیش‌فرض)' : ''}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRefer(req)}
                            className="inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-60"
                          >
                            <Forward className="h-3.5 w-3.5" />
                            ارجاع
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className={req.status === 'approved' ? 'text-emerald-700 font-medium' : req.status === 'rejected' ? 'text-rose-700 font-medium' : 'text-slate-500'}>
                        {req.reviewed_by_name
                          ? `${req.status === 'approved' ? 'تأیید شده' : 'رد شده'} توسط ${req.reviewed_by_name}${req.review_note ? ` — ${req.review_note}` : ''}`
                          : 'لغو شده توسط درخواست‌دهنده'}
                      </div>
                      <div className="flex items-center gap-2">
                        {req.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => setPrintSlip({ kind: 'leave', request: req })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            چاپ برگه
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : req.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                        >
                          روند بررسی
                          {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {isOpen && (
                  <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 space-y-1.5">
                    {req.timeline.map((item, idx) => (
                      <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-800">
                          {item.action === 'created'
                            ? 'ثبت درخواست'
                            : item.action === 'approved'
                            ? 'تأیید و ثبت در سامانه اصلی'
                            : item.action === 'rejected'
                            ? 'رد درخواست'
                            : item.action === 'referred'
                            ? 'ارجاع درخواست'
                            : 'لغو درخواست'}{' '}
                          توسط <strong>{item.by_name}</strong>
                          {item.note ? ` — «${item.note}»` : ''}
                        </span>
                        <span className="text-slate-500 tabular-nums">{formatTimestampFa(item.at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Blocking Conflict Override Modal */}
      {overrideTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white border border-rose-200 rounded-2xl p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  تداخل با وضعیت حضور یا مرخصی ثبت‌شده
                </h3>
                <p className="text-xs text-slate-600">{overrideTarget.message}</p>
              </div>
            </div>
            <ul className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 space-y-1 list-disc pr-5">
              {overrideTarget.conflicts.map((c, idx) => (
                <li key={idx}>{c.message}</li>
              ))}
            </ul>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={busyId === overrideTarget.req.id}
                onClick={() => handleReview(overrideTarget.req, 'approve', true)}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700 disabled:opacity-60"
              >
                تأیید و ثبت با وجود تداخل
              </button>
            </div>
          </div>
        </div>
      )}
        </div>
      )}

      <A4PrintPreviewModal
        open={listPrintOpen}
        onClose={() => setListPrintOpen(false)}
        title="پیش‌نمایش چاپ فهرست درخواست‌های مرخصی و مأموریت"
        orientation={listPrintOrient}
        onOrientationChange={setListPrintOrient}
      >
        <div dir="rtl" className="space-y-3 text-slate-900">
          <div className="border-b-2 border-slate-800 pb-2">
            <h2 className="text-base font-bold">فهرست درخواست‌های مرخصی و مأموریت</h2>
            <p className="text-xs text-slate-600 mt-1">تعداد ردیف‌ها: {toPersianDigits(filtered.length)} · تاریخ چاپ: {toPersianDigits(gregorianToJalali(new Date().toISOString().slice(0, 10)))}</p>
          </div>
          <table>
            <thead>
              <tr><th>شماره</th><th>نام متقاضی</th><th>نوع درخواست</th><th>از تاریخ</th><th>تا تاریخ</th><th>ساعت</th><th>مقصد / شرح</th><th>وضعیت</th><th>تأییدکننده</th></tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td className="text-center">{toPersianDigits(r.id)}</td>
                  <td className="font-semibold">{r.emp_name}</td>
                  <td>{r.leave_type}{r.leave_subtype ? ` (${r.leave_subtype})` : ''}</td>
                  <td className="text-center">{toPersianDigits(gregorianToJalali(r.date_from))}</td>
                  <td className="text-center">{toPersianDigits(gregorianToJalali(r.date_to))}</td>
                  <td className="text-center">{r.hours ? toPersianDigits(r.hours) + ' ساعت' : r.time_from ? `${toPersianDigits(r.time_from)}-${toPersianDigits(r.time_to || '')}` : '—'}</td>
                  <td>{[r.destination, r.reason].filter(Boolean).join(' — ') || '—'}</td>
                  <td className="text-center">{formatRequestStatusLabel(r.status)}</td>
                  <td className="text-center">{r.reviewed_by_name || r.assigned_approver_name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </A4PrintPreviewModal>
      {/* Printable Approved Request Slip Modal */}
      <PrintableRequestSlipModal
        data={printSlip}
        onClose={() => setPrintSlip(null)}
      />
    </div>
  );
}
