import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Award,
  Briefcase,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Edit3,
  FileSpreadsheet,
  Plus,
  Printer,
  RotateCcw,
  Search,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDurationFa, parseTimeToMins } from '../lib/attendance';
import { formatJalaliShort, toPersianDigits } from '../lib/jalali';
import { Employee, LeaveRecord, ReportResult, WorkGroup } from '../lib/types';
import { Avatar } from './Avatar';
import { JalaliDatePicker } from './JalaliDatePicker';
import { LeaveMissionReportPanel } from './LeaveMissionReportPanel';
import { A4PrintPreviewModal } from './A4PrintPreviewModal';
import { VerifyBadge } from './VerifyBadge';

interface ReportsViewProps {
  report: ReportResult;
  employees: Employee[];
  groups: WorkGroup[];
  leaves?: LeaveRecord[];
  hoursPerDay?: number;
  companyName?: string;
  dateFrom: string;
  dateTo: string;
  selectedGroup: number | 'all';
  selectedEmp: string;
  includeInactive: boolean;
  excelUrl: string;
  reportError?: string;
  canEditPunches?: boolean;
  onSwapDates?: () => void;
  onResetDateRange?: () => void;
  onDownloadExcel?: (url: string, fallbackName?: string) => void;
  onDateFromChange: (v: string) => void;
  onDateToChange: (v: string) => void;
  onDateRangeChange?: (from: string, to: string) => void;
  onGroupChange: (v: number | 'all') => void;
  onEmpChange: (v: string) => void;
  onIncludeInactiveChange: (v: boolean) => void;
  onQuickPreset: (preset: 'today' | '7d' | '14d' | 'month') => void;
  onOpenEmployeeDetail: (empId: string) => void;
  onQuickFix: (empId: string, date: string, empName: string) => void;
  onEditPunches?: (empId: string, date: string, empName: string, jalaliDate: string) => void;
  onQuickLeave: (empId: string, date: string, empName: string) => void;
}

type ReportSubTab = 'daily' | 'monthly' | 'leaves' | 'groups' | 'analytics';

const STATUS_BADGE: Record<string, string> = {
  'عادی': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'تعطیل‌کاری': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'تأخیر/تعجیل': 'bg-amber-50 text-amber-800 border-amber-200',
  'تردد ناقص': 'bg-rose-50 text-rose-700 border-rose-200',
  'غیبت': 'bg-rose-50 text-rose-700 border-rose-200',
  'مرخصی روزانه': 'bg-sky-50 text-sky-700 border-sky-200',
  'مأموریت': 'bg-violet-50 text-violet-700 border-violet-200',
  'تعطیل': 'bg-slate-100 text-slate-600 border-slate-200',
};

const PUNCH_STATE_CLASS: Record<string, string> = {
  in: 'bg-teal-50 text-teal-700 border-teal-200',
  out: 'bg-slate-100 text-slate-600 border-slate-200',
  leave_out: 'bg-amber-50 text-amber-800 border-amber-200',
  leave_in: 'bg-sky-50 text-sky-700 border-sky-200',
  mission_out: 'bg-violet-50 text-violet-700 border-violet-200',
  mission_in: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  other: 'bg-slate-100 text-slate-600 border-slate-200',
};

function addDaysIsoLocal(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function ReportsView({
  report,
  employees,
  groups,
  leaves = [],
  hoursPerDay = 8,
  companyName = '',
  dateFrom,
  dateTo,
  selectedGroup,
  selectedEmp,
  includeInactive,
  excelUrl,
  reportError,
  canEditPunches = true,
  onSwapDates,
  onResetDateRange,
  onDownloadExcel,
  onDateFromChange,
  onDateToChange,
  onDateRangeChange,
  onGroupChange,
  onEmpChange,
  onIncludeInactiveChange,
  onQuickPreset,
  onOpenEmployeeDetail,
  onQuickFix,
  onEditPunches,
  onQuickLeave,
}: ReportsViewProps) {
  const [subTab, setSubTab] = useState<ReportSubTab>('daily');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [analyticsEmpId, setAnalyticsEmpId] = useState<string>('');
  const [page, setPage] = useState(1);
  const todayIsoStr = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; })();
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [printKind, setPrintKind] = useState<'daily' | 'monthly'>('daily');
  const [printOrientation, setPrintOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const PAGE_SIZE = 100;

  const filteredDaily = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.daily.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        return (
          r.name.toLowerCase().includes(q) ||
          r.emp_id.toLowerCase().includes(q) ||
          r.group_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [report.daily, statusFilter, search]);

  useEffect(() => {
    setPage(1);
  }, [filteredDaily.length, statusFilter, search, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filteredDaily.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedDaily = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredDaily.slice(start, start + PAGE_SIZE);
  }, [filteredDaily, safePage]);

  const filteredMonthly = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.monthly.filter((m) => {
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.emp_id.toLowerCase().includes(q) ||
        m.group_name.toLowerCase().includes(q)
      );
    });
  }, [report.monthly, search]);

  const activeAnalyticsEmpId = useMemo(() => {
    if (analyticsEmpId && report.analytics.rankings.some((r) => r.emp_id === analyticsEmpId)) {
      return analyticsEmpId;
    }
    return report.analytics.rankings[0]?.emp_id || '';
  }, [analyticsEmpId, report.analytics.rankings]);

  const smartAlerts = useMemo(() => {
    const alerts: Array<{ tone: 'warn' | 'err'; text: string; empId?: string }> = [];
    const conflictRows = report.daily.filter((r) => r.has_leave_conflict);
    for (const c of conflictRows.slice(0, 5)) {
      alerts.push({
        tone: 'warn',
        empId: c.emp_id,
        text: `تداخل حضور با مرخصی/مأموریت: ${toPersianDigits(c.name)} در تاریخ ${toPersianDigits(c.jalali_date)} هم تردد (${toPersianDigits(c.in_time)}${c.out_time !== '—' ? ` تا ${toPersianDigits(c.out_time)}` : ''}) و هم رکورد مرخصی/مأموریت روزانه دارد.`,
      });
    }

    // Detect consecutive absences (>= 2 working days in a row)
    const byEmp = new Map<string, typeof report.daily>();
    for (const row of report.daily) {
      const list = byEmp.get(row.emp_id) || [];
      list.push(row);
      byEmp.set(row.emp_id, list);
    }
    for (const [, rows] of byEmp.entries()) {
      const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
      let streak = 0;
      let maxStreak = 0;
      for (const r of sorted) {
        if (r.status === 'غیبت') {
          streak += 1;
          if (streak > maxStreak) maxStreak = streak;
        } else if (r.status !== 'تعطیل') {
          streak = 0;
        }
      }
      if (maxStreak >= 2) {
        alerts.push({
          tone: 'err',
          empId: sorted[0].emp_id,
          text: `هشدار غیبت متوالی: «${toPersianDigits(sorted[0].name)}» دارای ${toPersianDigits(maxStreak)} روز کاری غیبت پشت‌سرهم در این بازه است.`,
        });
      }
    }
    return alerts;
  }, [report.daily]);

  const individualAnalytics = useMemo(() => {
    if (!activeAnalyticsEmpId) return null;
    const ranking = report.analytics.rankings.find((r) => r.emp_id === activeAnalyticsEmpId);
    const monthly = report.monthly.find((m) => m.emp_id === activeAnalyticsEmpId);
    if (!ranking || !monthly) return null;
    const empRows = report.daily
      .filter((r) => r.emp_id === activeAnalyticsEmpId)
      .sort((a, b) => a.date.localeCompare(b.date));

    let inSum = 0;
    let inCount = 0;
    let outSum = 0;
    let outCount = 0;
    const methodCounts = new Map<string, number>();
    for (const r of empRows) {
      if (r.in_time !== '—') {
        inSum += parseTimeToMins(r.in_time);
        inCount += 1;
      }
      if (r.out_time !== '—') {
        outSum += parseTimeToMins(r.out_time);
        outCount += 1;
      }
      for (const p of r.punch_details || []) {
        methodCounts.set(p.method, (methodCounts.get(p.method) || 0) + 1);
      }
    }
    const fmt = (s: number, c: number) => {
      if (!c) return '—';
      const avg = Math.round(s / c);
      return `${String(Math.floor(avg / 60) % 24).padStart(2, '0')}:${String(avg % 60).padStart(2, '0')}`;
    };
    const methods = Array.from(methodCounts.entries()).sort((a, b) => b[1] - a[1]);
    const chartData = empRows.map((r) => ({
      day: formatJalaliShort(r.date),
      worked: Number((r.worked_mins / 60).toFixed(1)),
      overtime: Number((r.overtime_mins / 60).toFixed(1)),
    }));

    return {
      ranking,
      monthly,
      avgIn: fmt(inSum, inCount),
      avgOut: fmt(outSum, outCount),
      methods,
      chartData,
    };
  }, [activeAnalyticsEmpId, report]);

  return (
    <div className="space-y-6">
      {reportError && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold">بازه تاریخ انتخاب‌شده معتبر نیست: {toPersianDigits(reportError)}</div>
              <div className="text-[11px] text-amber-800">
                آخرین گزارش معتبر فعلاً روی صفحه نگه داشته شده است تا اطلاعات شما از بین نرود.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onSwapDates && dateFrom > dateTo && (
              <button
                type="button"
                onClick={onSwapDates}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold bg-amber-700 text-white rounded-lg hover:bg-amber-800 transition-colors"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                جابجایی تاریخ‌ها
              </button>
            )}
            {onResetDateRange && (
              <button
                type="button"
                onClick={onResetDateRange}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold bg-white text-amber-900 border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                ۱۵ روز اخیر
              </button>
            )}
          </div>
        </div>
      )}
      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
          <div className="lg:col-span-2">
            <JalaliDatePicker
              id="report-date-from"
              label="از تاریخ (شمسی)"
              value={dateFrom}
              onChange={onDateFromChange}
            />
          </div>
          <div className="lg:col-span-2">
            <JalaliDatePicker
              id="report-date-to"
              label="تا تاریخ (شمسی)"
              value={dateTo}
              onChange={onDateToChange}
            />
          </div>
          <div className="lg:col-span-2">
            <label
              htmlFor="report-group-filter"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              گروه کاری
            </label>
            <select
              id="report-group-filter"
              value={selectedGroup === 'all' ? 'all' : String(selectedGroup)}
              onChange={(e) =>
                onGroupChange(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">همه گروه‌های کاری</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-3">
            <label
              htmlFor="report-emp-filter"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              پرسنل
            </label>
            <select
              id="report-emp-filter"
              value={selectedEmp}
              onChange={(e) => onEmpChange(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">همه پرسنل</option>
              {employees.map((e) => (
                <option key={e.emp_id} value={e.emp_id}>
                  {toPersianDigits(`${e.name} (${e.emp_id})`)}{e.active ? '' : ' - غیرفعال'}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-3 flex items-center lg:justify-end">
            <div className="w-full lg:w-auto grid grid-cols-4 lg:inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { key: 'today', label: 'امروز', from: todayIsoStr },
                  { key: '7d', label: '۷ روزه', from: addDaysIsoLocal(todayIsoStr, -6) },
                  { key: '14d', label: '۱۴ روزه', from: addDaysIsoLocal(todayIsoStr, -13) },
                  { key: 'month', label: 'ماه جاری', from: '' },
                ] as const
              ).map((pr) => {
                const activePreset =
                  pr.key === 'month'
                    ? false
                    : dateFrom === pr.from && dateTo === todayIsoStr;
                return (
                  <button
                    key={pr.key}
                    type="button"
                    onClick={() => onQuickPreset(pr.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      activePreset
                        ? 'bg-white text-blue-700 font-semibold shadow-xs'
                        : 'text-slate-700 hover:bg-white hover:shadow-xs'
                    }`}
                  >
                    {pr.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>بازه گزارش:</span>
              <span className="font-medium text-slate-700">
                {toPersianDigits(report.jalali_from)} تا {toPersianDigits(report.jalali_to)}
              </span>
              <span>·</span>
              <span>{toPersianDigits(report.stats.total_employees)} نفر</span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => onIncludeInactiveChange(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              نمایش پرسنل غیرفعال
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPrintKind(subTab === 'monthly' ? 'monthly' : 'daily');
                setPrintPreviewOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              پیش‌نمایش و چاپ A4
            </button>
                      <button
            type="button"
            onClick={() => onDownloadExcel?.(excelUrl, 'attendance-report.xlsx')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4" />
            خروجی اکسل کامل (.xlsx)
          </button>
          </div>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">پرسنل تحت پایش</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {toPersianDigits(report.stats.active_employees)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              از {toPersianDigits(report.stats.total_employees)} نفر
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {toPersianDigits(report.stats.present_rows)} روز دارای تردد ثبت‌شده
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">مجموع کارکرد مفید</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {formatDurationFa(report.stats.total_worked_mins, '۰ ساعت')}
          </div>
          <div className="mt-1.5 text-xs text-emerald-700 tabular-nums">
            اضافه‌کاری: {formatDurationFa(report.stats.total_overtime_mins, '۰')}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">تأخیر و تعجیل</div>
          <div className="mt-2 text-2xl font-bold text-amber-700 tabular-nums">
            {toPersianDigits(report.stats.late_rows)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            تأخیر: {formatDurationFa(report.stats.total_late_mins, '۰')} · تعجیل:{' '}
            {formatDurationFa(report.stats.total_early_mins, '۰')}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">غیبت و تردد ناقص</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-rose-700 tabular-nums">
              {toPersianDigits(report.stats.absent_rows + report.stats.incomplete_rows)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">مورد نیازمند بررسی</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {toPersianDigits(report.stats.absent_rows)} غیبت · {toPersianDigits(report.stats.incomplete_rows)} ناقص ·{' '}
            {toPersianDigits(report.stats.leave_rows)} مرخصی/مأموریت
          </div>
        </div>
      </section>

      {/* Trend Chart */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-sm font-bold text-slate-900">روند روزانه وضعیت حضور و غیاب</h2>
          <span className="text-xs text-slate-500">
            بر اساس ترددهای ثبت‌شده در بازه انتخاب‌شده
          </span>
        </div>
        <div className="h-56 w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={report.trend} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="jalali_short"
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickFormatter={(v) => toPersianDigits(String(v))}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickFormatter={(v) => toPersianDigits(String(v))}
                width={30}
              />
              <Tooltip
                formatter={(val: unknown, name: unknown) => [
                  toPersianDigits(String(val ?? 0)),
                  name === 'present'
                    ? 'حضور'
                    : name === 'late'
                    ? 'تأخیر/تعجیل'
                    : name === 'absent'
                    ? 'غیبت'
                    : 'مرخصی/مأموریت',
                ]}
                labelFormatter={(label) => toPersianDigits(String(label ?? ''))}
                contentStyle={{
                  direction: 'rtl',
                  fontSize: 12,
                  borderRadius: 10,
                  borderColor: '#e2e8f0',
                }}
              />
              <Legend
                iconSize={10}
                wrapperStyle={{ fontSize: 12, paddingTop: 10 }}
                formatter={(value) => {
                  const label =
                    value === 'present'
                      ? 'حضور'
                      : value === 'late'
                      ? 'تأخیر/تعجیل'
                      : value === 'absent'
                      ? 'غیبت'
                      : 'مرخصی/مأموریت';
                  return (
                    <span className="text-slate-700" style={{ marginInlineStart: 4, marginInlineEnd: 12 }}>
                      {label}
                    </span>
                  );
                }}
              />
              <Bar dataKey="present" fill="#1d4ed8" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="late" fill="#d97706" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="absent" fill="#dc2626" radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="leave" fill="#0284c7" radius={[3, 3, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Sub-Tabs & Data Grid — no overflow-hidden so sticky thead tracks page scroll */}
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 rounded-t-xl">
          <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg gap-0.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'daily'}
              onClick={() => setSubTab('daily')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'daily'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ریز تردد روزانه ({toPersianDigits(report.daily.length)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'monthly'}
              onClick={() => setSubTab('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'monthly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              خلاصه کارکرد افراد ({toPersianDigits(report.monthly.length)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'leaves'}
              onClick={() => setSubTab('leaves')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'leaves'
                  ? 'bg-white text-blue-800 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              مرخصی و مأموریت‌ها
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'groups'}
              onClick={() => setSubTab('groups')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'groups'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              گزارش گروه‌های کاری ({toPersianDigits(report.groups.length)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'analytics'}
              onClick={() => setSubTab('analytics')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'analytics'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              گزارش تحلیلی
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {subTab === 'daily' && (
              <select
                aria-label="فیلتر وضعیت"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">همه وضعیت‌ها</option>
                <option value="عادی">عادی</option>
                <option value="تأخیر/تعجیل">تأخیر / تعجیل</option>
                <option value="تردد ناقص">تردد ناقص</option>
                <option value="غیبت">غیبت</option>
                <option value="مرخصی روزانه">مرخصی روزانه</option>
                <option value="مأموریت">مأموریت</option>
                <option value="تعطیل‌کاری">تعطیل‌کاری</option>
                <option value="تعطیل">تعطیل</option>
              </select>
            )}
            {subTab !== 'groups' && subTab !== 'analytics' && subTab !== 'leaves' && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="جستجوی نام یا کد..."
                  aria-label="جستجوی نام یا کد پرسنلی"
                  className="pr-8 pl-3 py-1.5 text-xs w-48 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}
          </div>
        </div>

        {/* Daily Table — Contained horizontal/vertical scroll so headers never collide at any screen size or font scale */}
        {subTab === 'daily' && (
          <div className="rounded-b-xl">
            <div className="overflow-auto max-h-[70vh] table-scroll">
              <table className="w-full text-xs border-separate border-spacing-0 table-grid sticky-col-first min-w-[1220px]">
                <thead className="sticky-inner-thead">
                  <tr className="text-slate-600">
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap min-w-[165px]">پرسنل</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap min-w-[105px]">گروه کاری</th>
                    <th className="px-2.5 py-2.5 text-center font-semibold whitespace-nowrap min-w-[105px]">تاریخ</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[74px]">ورود</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[74px]">خروج</th>
                    <th className="px-2.5 py-2.5 text-center font-semibold whitespace-nowrap min-w-[165px]">کل ترددها</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[74px]">احراز</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[78px]">کارکرد</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[68px]">تأخیر</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[68px]">تعجیل</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[68px]">اضافه</th>
                    <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[92px]">وضعیت</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap min-w-[155px]">اقدام / توضیح</th>
                  </tr>
                </thead>
                <tbody>
                {filteredDaily.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="px-4 py-12 text-center text-sm text-slate-500">
                      رکوردی مطابق فیلترهای انتخاب‌شده یافت نشد.
                    </td>
                  </tr>
                ) : (
                  paginatedDaily.map((r) => (
                    <tr
                      key={`${r.emp_id}-${r.date}`}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          onClick={() => onOpenEmployeeDetail(r.emp_id)}
                          className="flex items-center gap-2 text-right group min-w-0 w-full"
                        >
                          <Avatar name={r.name} src={r.photo_url} size="sm" dimmed={!r.active} />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                              {toPersianDigits(r.name)}
                            </div>
                            <div className="text-[10px] text-slate-500 tabular-nums">
                              کد {toPersianDigits(r.emp_id)}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="px-1.5 py-2 text-slate-600 break-words leading-snug">
                        {toPersianDigits(r.group_name)}
                      </td>
                      <td className="px-1.5 py-2 text-center">
                        <div className="tabular-nums font-medium text-slate-800 whitespace-nowrap">
                          {toPersianDigits(r.jalali_date)}
                        </div>
                        <div className="text-[10px] text-slate-500">{r.weekday_name}</div>
                      </td>
                      <td className="px-1 py-2 text-center">
                        <div className="tabular-nums font-medium text-slate-800">
                          {toPersianDigits(r.in_time)}
                        </div>
                        {r.in_verify_method && (
                          <div className="mt-0.5 flex justify-center">
                            <VerifyBadge method={r.in_verify_method} compact />
                          </div>
                        )}
                      </td>
                      <td className="px-1 py-2 text-center">
                        <div className="tabular-nums font-medium text-slate-800">
                          {toPersianDigits(r.out_time)}
                        </div>
                        {r.out_verify_method && (
                          <div className="mt-0.5 flex justify-center">
                            <VerifyBadge method={r.out_verify_method} compact />
                          </div>
                        )}
                      </td>
                      <td className="px-1.5 py-2 text-center">
                        {r.punch_details && r.punch_details.length > 0 ? (
                          <div className="flex flex-wrap items-center justify-center gap-1">
                            {r.punch_details.map((p, idx) => (
                              <span
                                key={`${p.time}-${idx}`}
                                title={
                                  p.punch_state !== undefined
                                    ? `وضعیت دستگاه: ${toPersianDigits(p.punch_state)}${
                                        p.state_label ? ` (${p.state_label})` : ''
                                      }${
                                        p.work_code !== undefined
                                          ? ` · کد کار: ${toPersianDigits(p.work_code)}`
                                          : ''
                                      }`
                                    : undefined
                                }
                                className="inline-flex flex-wrap items-center justify-center gap-0.5 px-1 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px]"
                              >
                                <span className="tabular-nums font-semibold text-slate-800">
                                  {toPersianDigits(p.time)}
                                </span>
                                <VerifyBadge method={p.method} compact />
                                {p.state_label && (
                                  <span
                                    className={`px-1 py-0 rounded border text-[9px] font-semibold leading-tight ${
                                      PUNCH_STATE_CLASS[p.state_kind || 'other'] ||
                                      PUNCH_STATE_CLASS.other
                                    }`}
                                  >
                                    {toPersianDigits(p.state_label)}
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="tabular-nums text-slate-400">
                            {toPersianDigits(r.all_punches)}
                          </span>
                        )}
                      </td>
                      <td className="px-1 py-2 text-center text-slate-700 break-words leading-snug text-[11px]">
                        {r.verify_summary}
                      </td>
                      <td className="px-1 py-2 text-center tabular-nums font-medium text-slate-900 leading-snug">
                        {formatDurationFa(r.worked_mins, '—')}
                      </td>
                      <td className="px-1 py-2 text-center tabular-nums text-amber-700 leading-snug">
                        {formatDurationFa(r.late_mins, '—')}
                      </td>
                      <td className="px-1 py-2 text-center tabular-nums text-amber-700 leading-snug">
                        {formatDurationFa(r.early_mins, '—')}
                      </td>
                      <td className="px-1 py-2 text-center tabular-nums text-emerald-700 leading-snug">
                        {formatDurationFa(r.overtime_mins, '—')}
                      </td>
                      <td className="px-1.5 py-2 text-center">
                        <div className="inline-flex flex-col items-center gap-1">
                          <span
                            className={`inline-block px-1.5 py-0.5 border rounded text-[11px] font-medium leading-tight ${
                              STATUS_BADGE[r.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {r.status}
                          </span>
                          {r.has_leave_conflict && (
                            <span
                              title="برای این روز هم تردد و هم مرخصی/مأموریت روزانه ثبت شده است"
                              className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold"
                            >
                              <AlertTriangle className="h-2.5 w-2.5" />
                              تداخل
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-slate-600">
                        <div className="flex flex-col gap-1 items-start">
                          {r.note && (
                            <span
                              className="max-w-[180px] truncate text-[10px] text-slate-500"
                              title={toPersianDigits(r.note)}
                            >
                              {toPersianDigits(r.note)}
                            </span>
                          )}
                          <div className="flex flex-wrap items-center gap-1">
                            {canEditPunches && onEditPunches ? (
                              <button
                                type="button"
                                onClick={() => onEditPunches(r.emp_id, r.date, r.name, r.jalali_date)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 transition-colors cursor-pointer"
                                title="ویرایش، حذف یا افزودن دستی تردد این روز"
                              >
                                <Edit3 className="h-3 w-3" />
                                ویرایش تردد
                              </button>
                            ) : (
                              canEditPunches && (r.status === 'تردد ناقص' || r.status === 'غیبت') && (
                                <button
                                  type="button"
                                  onClick={() => onQuickFix(r.emp_id, r.date, r.name)}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 transition-colors cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                  ساعت
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => onQuickLeave(r.emp_id, r.date, r.name)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded hover:bg-sky-100 transition-colors cursor-pointer"
                            >
                              <Briefcase className="h-3 w-3" />
                              مرخصی
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
            {filteredDaily.length > PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 rounded-b-xl text-xs">
                <div className="text-slate-600 tabular-nums">
                  نمایش ردیف {toPersianDigits((safePage - 1) * PAGE_SIZE + 1)} تا{' '}
                  {toPersianDigits(Math.min(safePage * PAGE_SIZE, filteredDaily.length))} از{' '}
                  {toPersianDigits(filteredDaily.length)} رکورد
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    صفحه قبل
                  </button>
                  <span className="px-3 py-1 font-semibold text-slate-800 tabular-nums">
                    صفحه {toPersianDigits(safePage)} از {toPersianDigits(totalPages)}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    صفحه بعد
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Monthly Employee Summary Table */}
        {subTab === 'monthly' && (
          <div className="overflow-auto max-h-[70vh] table-scroll rounded-b-xl">
            <table className="w-full text-xs border-separate border-spacing-0 table-grid sticky-col-first min-w-[1020px]">
              <thead className="sticky-inner-thead">
                <tr className="text-slate-600">
                  <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap min-w-[170px]">پرسنل</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap min-w-[130px]">گروه / شیفت</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">حضور</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">غیبت</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">مرخصی</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">ناقص</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">کارکرد</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">تأخیر</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">تعجیل</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">اضافه</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">نرخ</th>
                  <th className="px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">فردی</th>
                </tr>
              </thead>
              <tbody>
                {filteredMonthly.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-12 text-center text-sm text-slate-500">
                      پرسنلی برای نمایش وجود ندارد.
                    </td>
                  </tr>
                ) : (
                  filteredMonthly.map((m) => (
                    <tr key={m.emp_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-2.5 py-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar name={m.name} src={m.photo_url} size="sm" dimmed={!m.active} />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {toPersianDigits(m.name)}
                              {!m.active && (
                                <span className="mr-1 text-[10px] font-normal text-rose-600">
                                  (غیرفعال)
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 tabular-nums truncate">
                              کد {toPersianDigits(m.emp_id)} · {m.role_title}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="text-slate-800 font-medium break-words leading-snug">
                          {toPersianDigits(m.group_name)}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          {toPersianDigits(m.shift_window)}
                        </div>
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums font-semibold text-slate-900">
                        {toPersianDigits(m.present_days)} روز
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums font-medium text-rose-700">
                        {toPersianDigits(m.absent_days)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-sky-700">
                        {toPersianDigits(m.leave_days + m.mission_days)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-rose-700">
                        {toPersianDigits(m.incomplete_days)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums font-semibold text-slate-900">
                        {formatDurationFa(m.worked_mins, '۰')}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-amber-700">
                        {formatDurationFa(m.late_mins, '—')}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-amber-700">
                        {formatDurationFa(m.early_mins, '—')}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-emerald-700">
                        {formatDurationFa(m.overtime_mins, '—')}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums font-semibold text-slate-800">
                        {toPersianDigits(m.attendance_rate)}٪
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => onOpenEmployeeDetail(m.emp_id)}
                          className="max-w-full inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap"
                        >
                          <UserCheck className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">مشاهده</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Comprehensive Leave & Mission Report Tab */}
        {subTab === 'leaves' && (
          <LeaveMissionReportPanel
            companyName={companyName}
            leaves={leaves}
            employees={employees}
            groups={groups}
            dateFrom={dateFrom}
            dateTo={dateTo}
            selectedGroup={selectedGroup}
            selectedEmp={selectedEmp}
            includeInactive={includeInactive}
            hoursPerDay={hoursPerDay}
            onDateRangeChange={onDateRangeChange}
            onOpenEmployeeDetail={onOpenEmployeeDetail}
          />
        )}

        {/* Work Groups Summary Table */}
        {subTab === 'groups' && (
          <div className="overflow-auto max-h-[70vh] table-scroll rounded-b-xl">
            <table className="w-full text-xs border-separate border-spacing-0 table-grid min-w-[880px]">
              <thead className="sticky-inner-thead">
                <tr className="text-slate-600">
                  <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">گروه کاری</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap">شیفت پیش‌فرض</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">پرسنل</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">حضور</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">غیبت</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">مرخصی</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">ناقص</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">کارکرد</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">تأخیر</th>
                  <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">اضافه‌کاری</th>
                  <th className="px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">نرخ</th>
                </tr>
              </thead>
              <tbody>
                {report.groups.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center text-sm text-slate-500">
                      هنوز گروه کاری یا پرسنلی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  report.groups.map((g) => (
                    <tr key={g.group_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-3 py-2.5 font-semibold text-slate-900 break-words">
                        {toPersianDigits(g.group_name)}
                      </td>
                      <td className="px-2 py-2.5 text-slate-600 break-words">
                        {toPersianDigits(g.shift_name)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums font-medium">
                        {toPersianDigits(g.employee_count)} نفر
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums">
                        {toPersianDigits(g.present_rows)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-rose-700">
                        {toPersianDigits(g.absent_rows)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-sky-700">
                        {toPersianDigits(g.leave_rows)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-rose-700">
                        {toPersianDigits(g.incomplete_rows)}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums font-semibold">
                        {formatDurationFa(g.worked_mins, '۰')}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-amber-700">
                        {formatDurationFa(g.late_mins, '—')}
                      </td>
                      <td className="px-1.5 py-2.5 text-center tabular-nums text-emerald-700">
                        {formatDurationFa(g.overtime_mins, '—')}
                      </td>
                      <td className="px-2 py-2.5 text-center tabular-nums font-bold text-slate-900">
                        {toPersianDigits(g.attendance_rate)}٪
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Analytical Report Tab */}
        {subTab === 'analytics' && (
          <div className="p-5 sm:p-6 space-y-6">
            {report.analytics.rankings.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                هنوز داده یا پرسنلی در این بازه برای تولید گزارش تحلیلی وجود ندارد.
              </div>
            ) : (
              <>
                {/* Highlights Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                      <Award className="h-4 w-4 shrink-0" />
                      منظم‌ترین فرد بازه
                    </div>
                    {report.analytics.most_punctual ? (
                      <button
                        type="button"
                        onClick={() => onOpenEmployeeDetail(report.analytics.most_punctual!.emp_id)}
                        className="mt-2.5 text-right w-full group"
                      >
                        <div className="text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors">
                          {toPersianDigits(report.analytics.most_punctual.name)}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 tabular-nums">
                          امتیاز نظم {toPersianDigits(report.analytics.most_punctual.punctuality_score)} از ۱۰۰ · حضور{' '}
                          {toPersianDigits(report.analytics.most_punctual.attendance_rate)}٪
                        </div>
                      </button>
                    ) : (
                      <div className="mt-2.5 text-xs text-slate-500">ترددی ثبت نشده است</div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/50">
                    <div className="flex items-center gap-2 text-xs font-semibold text-blue-800">
                      <Clock className="h-4 w-4 shrink-0" />
                      بیشترین کارکرد مفید
                    </div>
                    {report.analytics.top_worked ? (
                      <button
                        type="button"
                        onClick={() => onOpenEmployeeDetail(report.analytics.top_worked!.emp_id)}
                        className="mt-2.5 text-right w-full group"
                      >
                        <div className="text-base font-bold text-slate-900 group-hover:text-blue-800 transition-colors">
                          {toPersianDigits(report.analytics.top_worked.name)}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 tabular-nums">
                          {formatDurationFa(report.analytics.top_worked.worked_mins, '۰')} در{' '}
                          {toPersianDigits(report.analytics.top_worked.present_days)} روز حضور
                        </div>
                      </button>
                    ) : (
                      <div className="mt-2.5 text-xs text-slate-500">ترددی ثبت نشده است</div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/80">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <TrendingUp className="h-4 w-4 shrink-0 text-emerald-700" />
                      بیشترین اضافه‌کاری
                    </div>
                    {report.analytics.top_overtime ? (
                      <button
                        type="button"
                        onClick={() => onOpenEmployeeDetail(report.analytics.top_overtime!.emp_id)}
                        className="mt-2.5 text-right w-full group"
                      >
                        <div className="text-base font-bold text-slate-900 group-hover:text-blue-800 transition-colors">
                          {toPersianDigits(report.analytics.top_overtime.name)}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 tabular-nums">
                          {formatDurationFa(report.analytics.top_overtime.overtime_mins, '۰')}
                        </div>
                      </button>
                    ) : (
                      <div className="mt-2.5 text-xs text-slate-500">اضافه‌کاری ثبت نشده است</div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      نیازمند پیگیری
                    </div>
                    {report.analytics.needs_attention ? (
                      <button
                        type="button"
                        onClick={() => onOpenEmployeeDetail(report.analytics.needs_attention!.emp_id)}
                        className="mt-2.5 text-right w-full group"
                      >
                        <div className="text-base font-bold text-slate-900 group-hover:text-amber-800 transition-colors">
                          {toPersianDigits(report.analytics.needs_attention.name)}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 tabular-nums">
                          {toPersianDigits(report.analytics.needs_attention.absent_days)} غیبت ·{' '}
                          {toPersianDigits(report.analytics.needs_attention.incomplete_days)} ناقص ·{' '}
                          {formatDurationFa(report.analytics.needs_attention.late_early_mins, '۰')} تأخیر/تعجیل
                        </div>
                      </button>
                    ) : (
                      <div className="mt-2.5 text-xs text-emerald-700 font-medium">
                        موردی نیازمند پیگیری نیست
                      </div>
                    )}
                  </div>
                </div>

                {/* Averages & Rates (5 Cards) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] text-slate-500">نرخ حضور کل مجموعه</div>
                    <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {toPersianDigits(report.analytics.overall_attendance_rate)}٪
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] text-slate-500">نرخ به‌موقع‌بودن (عادی)</div>
                    <div className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
                      {toPersianDigits(report.analytics.overall_punctuality_rate)}٪
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] text-slate-500">میانگین ساعت ورود</div>
                    <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {toPersianDigits(report.analytics.avg_in_time)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-white">
                    <div className="text-[11px] text-slate-500">میانگین ساعت خروج</div>
                    <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {toPersianDigits(report.analytics.avg_out_time)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-white col-span-2 sm:col-span-1">
                    <div className="text-[11px] text-slate-500">میانگین کارکرد روزانه</div>
                    <div className="mt-1 text-base font-bold text-blue-700 tabular-nums">
                      {formatDurationFa(report.analytics.avg_worked_mins_per_day || 0, '—')}
                    </div>
                  </div>
                </div>

                {/* Leave, Mission & Device Events Summary Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50/40">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-800">
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      مرخصی روزانه ثبت‌شده
                    </div>
                    <div className="mt-1 text-lg font-bold text-sky-900 tabular-nums">
                      {toPersianDigits(report.analytics.total_daily_leave_days ?? 0)} روز
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-800">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      مرخصی ساعتی ثبت‌شده
                    </div>
                    <div className="mt-1 text-lg font-bold text-emerald-900 tabular-nums">
                      {toPersianDigits(report.analytics.total_hourly_leave_hours ?? 0)} ساعت
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-violet-200 bg-violet-50/40">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-violet-800">
                      <Briefcase className="h-3.5 w-3.5 shrink-0" />
                      مأموریت‌های بازه
                    </div>
                    <div className="mt-1 text-lg font-bold text-violet-900 tabular-nums">
                      {toPersianDigits(report.analytics.total_mission_days ?? 0)} روز
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/40">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800">
                      <Cpu className="h-3.5 w-3.5 shrink-0" />
                      تردد مرخصی / مأموریت دستگاه
                    </div>
                    <div className="mt-1 text-sm font-bold text-amber-900 tabular-nums">
                      {toPersianDigits(report.analytics.total_device_leave_events ?? 0)} مرخصی ·{' '}
                      {toPersianDigits(report.analytics.total_device_mission_events ?? 0)} مأموریت
                    </div>
                  </div>
                </div>

                {/* Smart Status Alerts */}
                {smartAlerts.length > 0 && (
                  <div className="p-4 rounded-xl border border-amber-300 bg-amber-50/70 space-y-2">
                    <h3 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      هشدارهای هوشمند وضعیت ({toPersianDigits(smartAlerts.length)})
                    </h3>
                    <ul className="space-y-1.5 text-xs text-amber-950 list-disc pr-4 leading-6">
                      {smartAlerts.map((al, i) => (
                        <li key={i}>
                          {al.empId ? (
                            <button
                              type="button"
                              onClick={() => onOpenEmployeeDetail(al.empId!)}
                              className="text-right hover:underline"
                            >
                              {al.text}
                            </button>
                          ) : (
                            al.text
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Analytical Insights */}
                {report.analytics.insights.length > 0 && (
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                    <h3 className="text-xs font-bold text-slate-800">جمع‌بندی تحلیلی بازه</h3>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pr-4 leading-6">
                      {report.analytics.insights.map((line, i) => (
                        <li key={i}>{toPersianDigits(line)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Daily Hours, Overtime & Delay Trend Chart */}
                {report.analytics.hours_trend && report.analytics.hours_trend.length > 0 && (
                  <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <Activity className="h-4 w-4 text-blue-700 shrink-0" />
                          روند روزانه کارکرد مفید، اضافه‌کاری و تأخیر
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          مقایسه مجموع ساعت کارکرد و اضافه‌کاری روزانه در کنار خط روند تأخیر (دقیقه)
                        </p>
                      </div>
                    </div>
                    <div className="h-56 w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={report.analytics.hours_trend}
                          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis
                            dataKey="jalali_short"
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickFormatter={(v) => toPersianDigits(String(v))}
                          />
                          <YAxis
                            yAxisId="left"
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickFormatter={(v) => toPersianDigits(String(v))}
                            width={34}
                          />
                          <YAxis
                            yAxisId="right"
                            orientation="right"
                            tick={{ fontSize: 11, fill: '#d97706' }}
                            tickFormatter={(v) => toPersianDigits(String(v))}
                            width={34}
                          />
                          <Tooltip
                            formatter={(val: unknown, name: unknown) => {
                              const num = toPersianDigits(String(val ?? 0));
                              if (name === 'worked_hours') return [`${num} ساعت`, 'کارکرد مفید'];
                              if (name === 'overtime_hours') return [`${num} ساعت`, 'اضافه‌کاری'];
                              return [`${num} دقیقه`, 'تأخیر'];
                            }}
                            labelFormatter={(label) => toPersianDigits(String(label ?? ''))}
                            contentStyle={{
                              direction: 'rtl',
                              fontSize: 12,
                              borderRadius: 10,
                              borderColor: '#e2e8f0',
                            }}
                          />
                          <Legend
                            iconSize={10}
                            wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                            formatter={(value) => {
                              const label =
                                value === 'worked_hours'
                                  ? 'کارکرد مفید (ساعت)'
                                  : value === 'overtime_hours'
                                  ? 'اضافه‌کاری (ساعت)'
                                  : 'تأخیر (دقیقه)';
                              return (
                                <span
                                  className="text-slate-700"
                                  style={{ marginInlineStart: 4, marginInlineEnd: 12 }}
                                >
                                  {label}
                                </span>
                              );
                            }}
                          />
                          <Bar
                            yAxisId="left"
                            dataKey="worked_hours"
                            fill="#1d4ed8"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={24}
                          />
                          <Bar
                            yAxisId="left"
                            dataKey="overtime_hours"
                            fill="#15803d"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={24}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="late_mins"
                            stroke="#d97706"
                            strokeWidth={2}
                            dot={{ r: 3 }}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Weekday Pattern + Work Group Comparison */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200 bg-white">
                    <div className="mb-3">
                      <h3 className="text-xs font-bold text-slate-800">
                        تحلیل الگوی روزهای هفته
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        شناسایی روزهایی از هفته که بیشترین تأخیر یا غیبت در آن‌ها رخ می‌دهد
                      </p>
                    </div>
                    {!report.analytics.weekday_stats ||
                    report.analytics.weekday_stats.length === 0 ? (
                      <div className="h-48 flex items-center justify-center text-xs text-slate-500">
                        داده‌ای برای نمایش وجود ندارد
                      </div>
                    ) : (
                      <div className="h-52 w-full" dir="ltr">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={report.analytics.weekday_stats}
                            margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                            <XAxis
                              dataKey="weekday_name"
                              tick={{ fontSize: 10, fill: '#475569' }}
                            />
                            <YAxis
                              allowDecimals={false}
                              tick={{ fontSize: 11, fill: '#64748b' }}
                              tickFormatter={(v) => toPersianDigits(String(v))}
                              width={28}
                            />
                            <Tooltip
                              formatter={(val: unknown, name: unknown) => [
                                toPersianDigits(String(val ?? 0)),
                                name === 'late_count'
                                  ? 'تأخیر/تعجیل'
                                  : name === 'absent_count'
                                  ? 'غیبت'
                                  : 'حضور',
                              ]}
                              contentStyle={{
                                direction: 'rtl',
                                fontSize: 12,
                                borderRadius: 10,
                                borderColor: '#e2e8f0',
                              }}
                            />
                            <Legend
                              iconSize={10}
                              wrapperStyle={{ fontSize: 11, paddingTop: 6 }}
                              formatter={(value) => {
                                const label =
                                  value === 'late_count'
                                    ? 'تأخیر/تعجیل'
                                    : value === 'absent_count'
                                    ? 'غیبت'
                                    : 'حضور';
                                return (
                                  <span
                                    className="text-slate-700"
                                    style={{ marginInlineStart: 4, marginInlineEnd: 10 }}
                                  >
                                    {label}
                                  </span>
                                );
                              }}
                            />
                            <Bar dataKey="present_count" fill="#1d4ed8" radius={[3, 3, 0, 0]} maxBarSize={18} />
                            <Bar dataKey="late_count" fill="#d97706" radius={[3, 3, 0, 0]} maxBarSize={18} />
                            <Bar dataKey="absent_count" fill="#dc2626" radius={[3, 3, 0, 0]} maxBarSize={18} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 bg-white">
                    <div className="mb-3">
                      <h3 className="text-xs font-bold text-slate-800">
                        مقایسه عملکرد گروه‌های کاری
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        نرخ حضور (درصد) و مجموع کارکرد مفید هر گروه کاری
                      </p>
                    </div>
                    {report.groups.length === 0 ? (
                      <div className="h-48 flex items-center justify-center text-xs text-slate-500">
                        گروه کاری فعالی یافت نشد
                      </div>
                    ) : (
                      <div className="h-52 w-full" dir="ltr">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={report.groups.map((g) => ({
                              name: g.group_name,
                              attendance_rate: g.attendance_rate,
                              worked_hours: Number((g.worked_mins / 60).toFixed(1)),
                            }))}
                            margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                            <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                            <YAxis
                              tick={{ fontSize: 11, fill: '#64748b' }}
                              tickFormatter={(v) => toPersianDigits(String(v))}
                              width={32}
                            />
                            <Tooltip
                              formatter={(val: unknown, name: unknown) => [
                                name === 'attendance_rate'
                                  ? `${toPersianDigits(String(val ?? 0))}٪`
                                  : `${toPersianDigits(String(val ?? 0))} ساعت`,
                                name === 'attendance_rate' ? 'نرخ حضور' : 'کارکرد مفید',
                              ]}
                              contentStyle={{
                                direction: 'rtl',
                                fontSize: 12,
                                borderRadius: 10,
                                borderColor: '#e2e8f0',
                              }}
                            />
                            <Legend
                              iconSize={10}
                              wrapperStyle={{ fontSize: 11, paddingTop: 6 }}
                              formatter={(value) => (
                                <span
                                  className="text-slate-700"
                                  style={{ marginInlineStart: 4, marginInlineEnd: 10 }}
                                >
                                  {value === 'attendance_rate' ? 'نرخ حضور (٪)' : 'کارکرد (ساعت)'}
                                </span>
                              )}
                            />
                            <Bar dataKey="attendance_rate" fill="#0f766e" radius={[3, 3, 0, 0]} maxBarSize={24} />
                            <Bar dataKey="worked_hours" fill="#2563eb" radius={[3, 3, 0, 0]} maxBarSize={24} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </div>

                {/* Top-5 Compact Cards Row */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl border border-amber-200 bg-white space-y-2.5">
                    <h3 className="text-xs font-bold text-amber-800">
                      بیشترین تأخیر و غیبت (۵ نفر اول)
                    </h3>
                    {!report.analytics.top_late_list ||
                    report.analytics.top_late_list.length === 0 ? (
                      <div className="text-xs text-slate-500 py-3">
                        موردی با تأخیر یا غیبت ثبت نشده است.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {report.analytics.top_late_list.map((row, idx) => (
                          <button
                            key={row.emp_id}
                            type="button"
                            onClick={() => onOpenEmployeeDetail(row.emp_id)}
                            className="w-full py-2 flex items-center justify-between gap-2 text-right hover:bg-slate-50 rounded px-1"
                          >
                            <span className="truncate font-medium text-slate-800">
                              {toPersianDigits(idx + 1)}. {toPersianDigits(row.name)}
                            </span>
                            <span className="tabular-nums text-[11px] text-amber-700 whitespace-nowrap">
                              {row.absent_days > 0
                                ? `${toPersianDigits(row.absent_days)} غیبت · `
                                : ''}
                              {formatDurationFa(row.late_early_mins, '۰')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-emerald-200 bg-white space-y-2.5">
                    <h3 className="text-xs font-bold text-emerald-800">
                      بیشترین اضافه‌کاری (۵ نفر اول)
                    </h3>
                    {!report.analytics.top_overtime_list ||
                    report.analytics.top_overtime_list.length === 0 ? (
                      <div className="text-xs text-slate-500 py-3">
                        اضافه‌کاری در این بازه ثبت نشده است.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {report.analytics.top_overtime_list.map((row, idx) => (
                          <button
                            key={row.emp_id}
                            type="button"
                            onClick={() => onOpenEmployeeDetail(row.emp_id)}
                            className="w-full py-2 flex items-center justify-between gap-2 text-right hover:bg-slate-50 rounded px-1"
                          >
                            <span className="truncate font-medium text-slate-800">
                              {toPersianDigits(idx + 1)}. {toPersianDigits(row.name)}
                            </span>
                            <span className="tabular-nums text-[11px] text-emerald-700 whitespace-nowrap font-semibold">
                              {formatDurationFa(row.overtime_mins, '۰')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-sky-200 bg-white space-y-2.5">
                    <h3 className="text-xs font-bold text-sky-800">
                      بیشترین مرخصی و مأموریت (۵ نفر اول)
                    </h3>
                    {!report.analytics.top_leave_list ||
                    report.analytics.top_leave_list.length === 0 ? (
                      <div className="text-xs text-slate-500 py-3">
                        مرخصی یا مأموریتی در این بازه ثبت نشده است.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {report.analytics.top_leave_list.map((row, idx) => (
                          <button
                            key={row.emp_id}
                            type="button"
                            onClick={() => onOpenEmployeeDetail(row.emp_id)}
                            className="w-full py-2 flex items-center justify-between gap-2 text-right hover:bg-slate-50 rounded px-1"
                          >
                            <span className="truncate font-medium text-slate-800">
                              {toPersianDigits(idx + 1)}. {toPersianDigits(row.name)}
                            </span>
                            <span className="tabular-nums text-[11px] text-sky-700 whitespace-nowrap">
                              {row.daily_leave_days > 0
                                ? `${toPersianDigits(row.daily_leave_days)}ر مرخصی `
                                : ''}
                              {row.mission_days > 0
                                ? `${toPersianDigits(row.mission_days)}ر مأموریت `
                                : ''}
                              {row.hourly_leave_hours > 0
                                ? `${toPersianDigits(row.hourly_leave_hours)}س`
                                : ''}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Device Punch States & Leave Breakdown */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div>
                      <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Cpu className="h-4 w-4 text-blue-700 shrink-0" />
                        تفکیک کدهای وضعیت ثبت‌شده توسط دستگاه (ST-Face 130)
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        کدهای عددی دریافت‌شده از دستگاه؛ در صورت تفاوت با کلیدهای دستگاه، از بخش «تنظیمات دستگاه» قابل تغییر است.
                      </p>
                    </div>
                    {!report.analytics.device_state_breakdown ||
                    report.analytics.device_state_breakdown.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        کد وضعیتی از دستگاه روی ترددهای این بازه ثبت نشده است (برای تکمیل ترددهای قبلی، دوباره همگام‌سازی یا فایل تردد را وارد کنید).
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {report.analytics.device_state_breakdown.map((st) => (
                          <div
                            key={`${st.code}-${st.label}`}
                            className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
                              PUNCH_STATE_CLASS[st.kind] || PUNCH_STATE_CLASS.other
                            }`}
                          >
                            <span className="font-semibold">
                              کد {toPersianDigits(st.code)} — {toPersianDigits(st.label)}
                            </span>
                            <span className="tabular-nums font-bold">
                              {toPersianDigits(st.count)} بار
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div>
                      <h3 className="text-xs font-bold text-slate-800">
                        تفکیک مرخصی‌ها و مأموریت‌های بازه
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        تعداد رکورد، مجموع روز و مجموع ساعت به تفکیک نوع ثبت
                      </p>
                    </div>
                    {!report.analytics.leave_breakdown ||
                    report.analytics.leave_breakdown.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        در این بازه مرخصی یا مأموریتی ثبت نشده است.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {report.analytics.leave_breakdown.map((item) => (
                          <div
                            key={item.leave_type}
                            className="p-3 rounded-lg border border-slate-200 bg-slate-50/70"
                          >
                            <div className="text-[11px] font-semibold text-slate-700">
                              {item.leave_type}
                            </div>
                            <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                              {toPersianDigits(item.count)} مورد
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                              {item.total_days > 0
                                ? `${toPersianDigits(item.total_days)} روز`
                                : `${toPersianDigits(item.total_hours)} ساعت`}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Individual Employee Deep Analytics */}
                {individualAnalytics && (
                  <div className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900">تحلیل فردی پرسنل</h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          عملکرد دقیق، حضور/غیبت، مرخصی/مأموریت، میانگین ورود/خروج و سهم هر روش احراز هویت
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="انتخاب پرسنل برای تحلیل فردی"
                          value={activeAnalyticsEmpId}
                          onChange={(e) => setAnalyticsEmpId(e.target.value)}
                          className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          {report.analytics.rankings.map((r) => (
                            <option key={r.emp_id} value={r.emp_id}>
                              {toPersianDigits(`${r.name} (کد ${r.emp_id})`)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => onOpenEmployeeDetail(individualAnalytics.ranking.emp_id)}
                          className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                        >
                          گزارش کامل فرد
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500">امتیاز نظم</div>
                        <div className="mt-1 text-base font-bold text-emerald-700 tabular-nums">
                          {toPersianDigits(individualAnalytics.ranking.punctuality_score)} / ۱۰۰
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500">نرخ حضور</div>
                        <div className="mt-1 text-base font-bold text-blue-700 tabular-nums">
                          {toPersianDigits(individualAnalytics.monthly.attendance_rate)}٪
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500">میانگین ورود</div>
                        <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                          {toPersianDigits(individualAnalytics.avgIn)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500">میانگین خروج</div>
                        <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                          {toPersianDigits(individualAnalytics.avgOut)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500">کارکرد / اضافه</div>
                        <div className="mt-1 text-xs font-bold text-slate-900 tabular-nums">
                          {formatDurationFa(individualAnalytics.monthly.worked_mins, '۰')}
                        </div>
                        <div className="text-[10px] text-emerald-700 tabular-nums">
                          +{formatDurationFa(individualAnalytics.monthly.overtime_mins, '۰')}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500">غیبت / ناقص</div>
                        <div className="mt-1 text-xs font-bold text-rose-700 tabular-nums">
                          {toPersianDigits(individualAnalytics.monthly.absent_days)} غیبت
                        </div>
                        <div className="text-[10px] text-amber-700 tabular-nums">
                          {toPersianDigits(individualAnalytics.monthly.incomplete_days)} ناقص
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500">مرخصی / مأموریت</div>
                        <div className="mt-1 text-xs font-bold text-sky-700 tabular-nums">
                          {toPersianDigits(individualAnalytics.monthly.leave_days)}ر مرخصی
                        </div>
                        <div className="text-[10px] text-violet-700 tabular-nums">
                          {toPersianDigits(individualAnalytics.monthly.mission_days)}ر مأموریت
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] text-slate-500 mb-1">روش‌های ثبت</div>
                        <div className="flex flex-wrap gap-1">
                          {individualAnalytics.methods.length === 0 ? (
                            <span className="text-[11px] text-slate-400">—</span>
                          ) : (
                            individualAnalytics.methods.map(([method, cnt]) => (
                              <span key={method} className="inline-flex items-center gap-0.5 text-[10px]">
                                <VerifyBadge method={method} compact />
                                <span className="tabular-nums text-slate-600">
                                  {toPersianDigits(cnt)}
                                </span>
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="h-44 w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={individualAnalytics.chartData}
                          margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis
                            dataKey="day"
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickFormatter={(v) => toPersianDigits(String(v))}
                          />
                          <YAxis
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickFormatter={(v) => toPersianDigits(String(v))}
                            width={32}
                          />
                          <Tooltip
                            formatter={(val: unknown, name: unknown) => [
                              `${toPersianDigits(String(val ?? 0))} ساعت`,
                              name === 'worked' ? 'کارکرد مفید' : 'اضافه‌کاری',
                            ]}
                            labelFormatter={(label) => toPersianDigits(String(label ?? ''))}
                            contentStyle={{
                              direction: 'rtl',
                              fontSize: 12,
                              borderRadius: 10,
                              borderColor: '#e2e8f0',
                            }}
                          />
                          <Bar dataKey="worked" fill="#1d4ed8" radius={[3, 3, 0, 0]} maxBarSize={26} />
                          <Bar dataKey="overtime" fill="#15803d" radius={[3, 3, 0, 0]} maxBarSize={26} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Charts Row */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-xs font-bold text-slate-800">
                        توزیع روش احراز هویت ({toPersianDigits(report.analytics.total_punches)} تردد)
                      </h3>
                    </div>
                    {report.analytics.verify_breakdown.length === 0 ? (
                      <div className="h-44 flex items-center justify-center text-xs text-slate-500">
                        ترددی ثبت نشده است
                      </div>
                    ) : (
                      <div className="h-48 w-full" dir="ltr">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={report.analytics.verify_breakdown}
                            margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                            <XAxis dataKey="method" tick={{ fontSize: 11, fill: '#475569' }} />
                            <YAxis
                              allowDecimals={false}
                              tick={{ fontSize: 11, fill: '#64748b' }}
                              tickFormatter={(v) => toPersianDigits(String(v))}
                              width={28}
                            />
                            <Tooltip
                              formatter={(val: unknown) => [
                                `${toPersianDigits(String(val ?? 0))} تردد`,
                                'تعداد',
                              ]}
                              contentStyle={{
                                direction: 'rtl',
                                fontSize: 12,
                                borderRadius: 10,
                                borderColor: '#e2e8f0',
                              }}
                            />
                            <Bar dataKey="count" fill="#1d4ed8" radius={[4, 4, 0, 0]} maxBarSize={36} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-xs font-bold text-slate-800">
                        پراکندگی وضعیت روزهای کاری
                      </h3>
                    </div>
                    {report.analytics.status_breakdown.length === 0 ? (
                      <div className="h-44 flex items-center justify-center text-xs text-slate-500">
                        داده‌ای ثبت نشده است
                      </div>
                    ) : (
                      <div className="h-48 w-full" dir="ltr">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={report.analytics.status_breakdown}
                            margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                            <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#475569' }} />
                            <YAxis
                              allowDecimals={false}
                              tick={{ fontSize: 11, fill: '#64748b' }}
                              tickFormatter={(v) => toPersianDigits(String(v))}
                              width={28}
                            />
                            <Tooltip
                              formatter={(val: unknown) => [
                                `${toPersianDigits(String(val ?? 0))} روز`,
                                'تعداد',
                              ]}
                              contentStyle={{
                                direction: 'rtl',
                                fontSize: 12,
                                borderRadius: 10,
                                borderColor: '#e2e8f0',
                              }}
                            />
                            <Bar dataKey="count" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={36} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </div>

                {/* Discipline Leaderboard Table */}
                <div className="border border-slate-200 rounded-xl">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 rounded-t-xl">
                    <h3 className="text-xs font-bold text-slate-800">
                      رتبه‌بندی نظم و انضباط پرسنل
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      امتیاز نظم: ۵۵٪ نرخ حضور + ۴۵٪ نسبت روزهای بدون تأخیر (با کسر امتیاز تأخیر و تردد ناقص)
                    </span>
                  </div>
                  <div className="overflow-auto max-h-[65vh] table-scroll rounded-b-xl">
                    <table className="w-full text-xs border-separate border-spacing-0 table-grid min-w-[940px]">
                      <thead className="sticky-inner-thead">
                        <tr className="text-slate-600">
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">رتبه</th>
                          <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap min-w-[165px]">پرسنل</th>
                          <th className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap">گروه کاری</th>
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">حضور</th>
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">به‌موقع</th>
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">غیبت</th>
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">ناقص</th>
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">تأخیر/تعجیل</th>
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">کارکرد</th>
                          <th className="px-2 py-2.5 text-center font-semibold whitespace-nowrap">اضافه‌کاری</th>
                          <th className="px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">امتیاز نظم</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.analytics.rankings.map((row) => (
                          <tr key={row.emp_id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="px-2 py-2.5 text-center tabular-nums font-bold text-slate-700">
                              {toPersianDigits(row.rank)}
                            </td>
                            <td className="px-2.5 py-2.5">
                              <button
                                type="button"
                                onClick={() => onOpenEmployeeDetail(row.emp_id)}
                                className="flex items-center gap-2 text-right group min-w-0 w-full"
                              >
                                <Avatar name={row.name} src={row.photo_url} size="sm" dimmed={!row.active} />
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                                    {toPersianDigits(row.name)}
                                  </div>
                                  <div className="text-[10px] text-slate-500 tabular-nums">
                                    کد {toPersianDigits(row.emp_id)}
                                  </div>
                                </div>
                              </button>
                            </td>
                            <td className="px-2 py-2.5 text-slate-600 break-words">
                              {toPersianDigits(row.group_name)}
                            </td>
                            <td className="px-1.5 py-2.5 text-center tabular-nums">
                              {toPersianDigits(row.present_days)} روز
                            </td>
                            <td className="px-1.5 py-2.5 text-center tabular-nums text-emerald-700">
                              {toPersianDigits(row.on_time_days)}
                            </td>
                            <td className="px-1.5 py-2.5 text-center tabular-nums text-rose-700">
                              {toPersianDigits(row.absent_days)}
                            </td>
                            <td className="px-1.5 py-2.5 text-center tabular-nums text-rose-700">
                              {toPersianDigits(row.incomplete_days)}
                            </td>
                            <td className="px-1.5 py-2.5 text-center tabular-nums text-amber-700">
                              {formatDurationFa(row.late_early_mins, '—')}
                            </td>
                            <td className="px-1.5 py-2.5 text-center tabular-nums font-medium">
                              {formatDurationFa(row.worked_mins, '۰')}
                            </td>
                            <td className="px-1.5 py-2.5 text-center tabular-nums text-emerald-700">
                              {formatDurationFa(row.overtime_mins, '—')}
                            </td>
                            <td className="px-2 py-2.5 text-center tabular-nums">
                              <span
                                className={`inline-block min-w-[44px] px-2 py-0.5 rounded font-bold text-xs ${
                                  row.punctuality_score >= 85
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : row.punctuality_score >= 60
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {toPersianDigits(row.punctuality_score)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <A4PrintPreviewModal
        open={printPreviewOpen}
        onClose={() => setPrintPreviewOpen(false)}
        title="پیش‌نمایش چاپ گزارش تردد"
        orientation={printOrientation}
        onOrientationChange={setPrintOrientation}
        toolbarExtra={
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setPrintKind('daily')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${printKind === 'daily' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
            >
              ریز روزانه ({toPersianDigits(filteredDaily.length)})
            </button>
            <button
              type="button"
              onClick={() => setPrintKind('monthly')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${printKind === 'monthly' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
            >
              خلاصه افراد ({toPersianDigits(filteredMonthly.length)})
            </button>
          </div>
        }
      >
        <div className="space-y-3" dir="rtl">
          <div className="flex items-start justify-between border-b-2 border-slate-800 pb-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {companyName ? `${companyName} — ` : ''}گزارش {printKind === 'daily' ? 'ریز تردد روزانه پرسنل' : 'خلاصه کارکرد پرسنل'}
              </h2>
              <p className="text-[11px] text-slate-600 mt-0.5">
                بازه: {toPersianDigits(report.jalali_from)} تا {toPersianDigits(report.jalali_to)}
                {' · '}گروه: {selectedGroup === 'all' ? 'همه گروه‌ها' : groups.find((g) => g.id === selectedGroup)?.name || 'انتخاب‌شده'}
                {' · '}پرسنل: {selectedEmp ? (employees.find((e) => e.emp_id === selectedEmp)?.name || selectedEmp) : 'همه پرسنل'}
                {includeInactive ? ' (شامل غیرفعال‌ها)' : ''}
              </p>
            </div>
            <div className="text-[10px] text-slate-500 text-left">
              ساعت چاپ: {new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>

          {printKind === 'daily' ? (
            <table>
              <thead>
                <tr>
                  <th>پرسنل</th>
                  <th>گروه</th>
                  <th>تاریخ</th>
                  <th>ورود</th>
                  <th>خروج</th>
                  <th>ترددها</th>
                  <th>کارکرد</th>
                  <th>تأخیر</th>
                  <th>تعجیل</th>
                  <th>اضافه</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {filteredDaily.map((r) => (
                  <tr key={`${r.emp_id}-${r.date}`}>
                    <td className="font-semibold whitespace-nowrap">{toPersianDigits(r.name)} ({toPersianDigits(r.emp_id)})</td>
                    <td>{toPersianDigits(r.group_name)}</td>
                    <td className="whitespace-nowrap text-center">{toPersianDigits(r.jalali_date)}</td>
                    <td className="text-center tabular-nums">{toPersianDigits(r.in_time)}</td>
                    <td className="text-center tabular-nums">{toPersianDigits(r.out_time)}</td>
                    <td className="text-center text-[10px] leading-snug">
                      {toPersianDigits((r.punch_details && r.punch_details.length > 0 ? r.punch_details.map((p) => p.time).join('، ') : r.all_punches) || '—')}
                    </td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(r.worked_mins, '—')}</td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(r.late_mins, '—')}</td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(r.early_mins, '—')}</td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(r.overtime_mins, '—')}</td>
                    <td className="text-center whitespace-nowrap">{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>پرسنل</th>
                  <th>گروه</th>
                  <th>حضور</th>
                  <th>غیبت</th>
                  <th>مرخصی</th>
                  <th>ناقص</th>
                  <th>کارکرد</th>
                  <th>تأخیر</th>
                  <th>تعجیل</th>
                  <th>اضافه</th>
                  <th>نرخ</th>
                </tr>
              </thead>
              <tbody>
                {filteredMonthly.map((m) => (
                  <tr key={m.emp_id}>
                    <td className="font-semibold whitespace-nowrap">{toPersianDigits(m.name)} ({toPersianDigits(m.emp_id)})</td>
                    <td>{toPersianDigits(m.group_name)}</td>
                    <td className="text-center">{toPersianDigits(m.present_days)}</td>
                    <td className="text-center">{toPersianDigits(m.absent_days)}</td>
                    <td className="text-center">{toPersianDigits(m.leave_days)}</td>
                    <td className="text-center">{toPersianDigits(m.incomplete_days)}</td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(m.worked_mins, '۰')}</td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(m.late_mins, '—')}</td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(m.early_mins, '—')}</td>
                    <td className="text-center whitespace-nowrap">{formatDurationFa(m.overtime_mins, '—')}</td>
                    <td className="text-center">{toPersianDigits(Math.round(m.attendance_rate))}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600">
            <span>
              تعداد ردیف‌های گزارش: {toPersianDigits(printKind === 'daily' ? filteredDaily.length : filteredMonthly.length)}
              {printKind === 'daily' ? ` · جمع کارکرد: ${formatDurationFa(filteredDaily.reduce((sum, r) => sum + (r.worked_mins || 0), 0), '۰')} · جمع تأخیر: ${formatDurationFa(filteredDaily.reduce((sum, r) => sum + (r.late_mins || 0), 0), '۰')} · جمع تعجیل: ${formatDurationFa(filteredDaily.reduce((sum, r) => sum + (r.early_mins || 0), 0), '۰')}` : ''}
            </span>
            <span>فرمت چاپ: کاغذ A4 — سامانه حضور و غیاب ST-Face 130</span>
          </div>
        </div>
      </A4PrintPreviewModal>
    </div>
  );
}
