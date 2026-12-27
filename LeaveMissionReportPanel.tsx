import {
  Briefcase,
  CalendarDays,
  Download,
  HeartPulse,
  Printer,
  Search,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  aggregateLeaveReportByEmployee,
  buildLeaveReportItems,
  LeaveReportCategory,
  summarizeLeaveReport,
} from '../lib/leave-report';
import {
  formatJalaliVerbose,
  getJalaliMonthDays,
  gregorianToJalali,
  gregorianToJalaliParts,
  jalaliToGregorian,
  toPersianDigits,
} from '../lib/jalali';
import { Employee, LeaveRecord, WorkGroup } from '../lib/types';
import { Avatar } from './Avatar';
import { A4PrintPreviewModal } from './A4PrintPreviewModal';
import { downloadRowsAsXlsx } from '../lib/xlsx-download';

interface LeaveMissionReportPanelProps {
  leaves: LeaveRecord[];
  employees: Employee[];
  groups: WorkGroup[];
  dateFrom: string;
  dateTo: string;
  selectedGroup: number | 'all';
  selectedEmp: string;
  includeInactive: boolean;
  hoursPerDay?: number;
  onDateRangeChange?: (from: string, to: string) => void;
  onOpenEmployeeDetail?: (empId: string) => void;
  companyName?: string;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function getCurrentJalaliYearRange(refIso: string): { from: string; to: string; year: number } {
  const iso = refIso && /^\d{4}-\d{2}-\d{2}$/.test(refIso) ? refIso : new Date().toISOString().slice(0, 10);
  const [gy, gm, gd] = iso.split('-').map(Number);
  const { jy } = gregorianToJalaliParts(gy, gm, gd);
  const from = jalaliToGregorian(`${jy}/01/01`);
  const lastDay = getJalaliMonthDays(jy, 12);
  const to = jalaliToGregorian(`${jy}/12/${String(lastDay).padStart(2, '0')}`);
  return { from, to, year: jy };
}

export function LeaveMissionReportPanel({
  leaves,
  employees,
  groups,
  dateFrom,
  dateTo,
  selectedGroup,
  selectedEmp,
  includeInactive,
  hoursPerDay = 8,
  onDateRangeChange,
  onOpenEmployeeDetail,
  companyName = '',
}: LeaveMissionReportPanelProps) {
  const [printOpen, setPrintOpen] = useState(false);
  const [printOrient, setPrintOrient] = useState<'landscape' | 'portrait'>('landscape');
  const [exporting, setExporting] = useState(false);
  const [category, setCategory] = useState<LeaveReportCategory>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'details' | 'by_employee'>('details');

  const items = useMemo(
    () =>
      buildLeaveReportItems(leaves, employees, groups, {
        dateFrom,
        dateTo,
        groupId: selectedGroup,
        empId: selectedEmp,
        includeInactive,
        category,
        search,
      }),
    [leaves, employees, groups, dateFrom, dateTo, selectedGroup, selectedEmp, includeInactive, category, search]
  );

  const summary = useMemo(() => summarizeLeaveReport(items, hoursPerDay), [items, hoursPerDay]);
  const byEmployee = useMemo(
    () => aggregateLeaveReportByEmployee(items, hoursPerDay),
    [items, hoursPerDay]
  );

  const yearRange = useMemo(() => getCurrentJalaliYearRange(dateTo || dateFrom), [dateTo, dateFrom]);

  const exportHeaders =
    viewMode === 'by_employee'
      ? ['کد پرسنلی', 'نام و نام خانوادگی', 'واحد / گروه کاری', 'مرخصی استحقاقی (روز)', 'مرخصی ساعتی استحقاقی (ساعت)', 'مرخصی استعلاجی (روز)', 'مرخصی ساعتی استعلاجی (ساعت)', 'مأموریت روزانه (روز)', 'مأموریت ساعتی (ساعت)', 'تعداد موارد', 'معادل کل (روز)']
      : ['کد پرسنلی', 'نام و نام خانوادگی', 'واحد / گروه کاری', 'نوع', 'از تاریخ (شمسی)', 'تا تاریخ (شمسی)', 'مدت کل (روز)', 'مدت در بازه (روز)', 'ساعت', 'توضیحات / مقصد / شماره نامه'];

  const exportRows: Array<Array<string | number>> =
    viewMode === 'by_employee'
      ? byEmployee.map((r) => [r.emp_id, r.emp_name, r.group_name, r.earned_days, r.earned_hourly_hours, r.sick_days, r.sick_hourly_hours, r.mission_days, r.mission_timed_hours, r.total_records, r.total_equiv_days])
      : items.map((it) => [
          it.emp_id, it.emp_name, it.group_name, it.category_label, it.jalali_from, it.jalali_to,
          it.leave_type === 'مرخصی ساعتی' ? 0 : it.total_days,
          it.leave_type === 'مرخصی ساعتی' || it.mission_timed_hours > 0 ? 0 : it.overlap_days,
          it.leave_type === 'مرخصی ساعتی' ? it.hours : it.mission_timed_hours || 0,
          it.note || '—',
        ]);

  const handleExportXlsx = async () => {
    setExporting(true);
    try {
      await downloadRowsAsXlsx(`leaves-missions-${dateFrom}-to-${dateTo}.xlsx`, 'مرخصی و مأموریت', exportHeaders, exportRows);
    } finally {
      setExporting(false);
    }
  };

  const categoryBadgeClass = (item: typeof items[number]) => {
    if (item.leave_type === 'مأموریت') return 'bg-violet-50 text-violet-800 border-violet-200';
    if (item.leave_subtype === 'استعلاجی') return 'bg-rose-50 text-rose-800 border-rose-200';
    if (item.leave_type === 'مرخصی ساعتی') return 'bg-teal-50 text-teal-800 border-teal-200';
    return 'bg-sky-50 text-sky-800 border-sky-200';
  };

  return (
    <div className="p-4 sm:p-5 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            گزارش جامع مرخصی‌ها و مأموریت‌ها در بازه انتخابی
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            بازه بررسی: {toPersianDigits(gregorianToJalali(dateFrom))} تا{' '}
            {toPersianDigits(gregorianToJalali(dateTo))} · شامل تمام موارد دارای هم‌پوشانی با این بازه
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onDateRangeChange && (
            <button
              type="button"
              onClick={() => onDateRangeChange(yearRange.from, yearRange.to)}
              className="px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
            >
              کل سال {toPersianDigits(yearRange.year)}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportXlsx}
            disabled={items.length === 0 || exporting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'در حال ساخت اکسل...' : 'خروجی اکسل (.xlsx)'}
          </button>
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            پیش‌نمایش و چاپ A4
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Users className="h-4 w-4 text-blue-700" />
            نفرات دارای مرخصی / مأموریت
          </div>
          <div className="text-xl font-bold text-slate-900 tabular-nums">
            {toPersianDigits(summary.uniqueEmployees)}{' '}
            <span className="text-xs font-medium text-slate-500">نفر</span>
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            در مجموع {toPersianDigits(summary.totalRecords)} رکورد ثبت‌شده
          </div>
        </div>

        <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/50 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-sky-800">
            <CalendarDays className="h-4 w-4 text-sky-700" />
            مرخصی استحقاقی
          </div>
          <div className="text-xl font-bold text-sky-950 tabular-nums">
            {toPersianDigits(summary.earnedDays)}{' '}
            <span className="text-xs font-medium text-sky-700">روز</span>
            {summary.earnedHourlyHours > 0 && (
              <span className="text-xs font-semibold text-sky-700 mr-1.5">
                + {toPersianDigits(summary.earnedHourlyHours)} ساعت
              </span>
            )}
          </div>
          <div className="text-[11px] text-sky-700 tabular-nums">
            مجموع موارد مرخصی: {toPersianDigits(summary.leaveCount)}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-rose-800">
            <HeartPulse className="h-4 w-4 text-rose-700" />
            مرخصی استعلاجی
          </div>
          <div className="text-xl font-bold text-rose-950 tabular-nums">
            {toPersianDigits(summary.sickDays)}{' '}
            <span className="text-xs font-medium text-rose-700">روز</span>
            {summary.sickHourlyHours > 0 && (
              <span className="text-xs font-semibold text-rose-700 mr-1.5">
                + {toPersianDigits(summary.sickHourlyHours)} ساعت
              </span>
            )}
          </div>
          <div className="text-[11px] text-rose-700">وابسته به طول درمان</div>
        </div>

        <div className="p-4 rounded-xl border border-violet-200 bg-violet-50/50 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-violet-800">
            <Briefcase className="h-4 w-4 text-violet-700" />
            مأموریت‌های بازه
          </div>
          <div className="text-xl font-bold text-violet-950 tabular-nums">
            {toPersianDigits(summary.missionFullDays)}{' '}
            <span className="text-xs font-medium text-violet-700">روز</span>
            {summary.missionTimedHours > 0 && (
              <span className="text-xs font-semibold text-violet-700 mr-1.5">
                + {toPersianDigits(summary.missionTimedHours)} ساعت
              </span>
            )}
          </div>
          <div className="text-[11px] text-violet-700 tabular-nums">
            تعداد مأموریت: {toPersianDigits(summary.missionCount)}
          </div>
        </div>
      </div>

      {/* Category Filter + View Mode + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'همه موارد' },
              { id: 'leave_all', label: 'فقط مرخصی‌ها' },
              { id: 'earned', label: 'استحقاقی' },
              { id: 'sick', label: 'استعلاجی' },
              { id: 'hourly', label: 'ساعتی' },
              { id: 'mission', label: 'فقط مأموریت‌ها' },
            ] as Array<{ id: LeaveReportCategory; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setCategory(f.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                category === f.id
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setViewMode('details')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'details'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              لیست دقیق ({toPersianDigits(items.length)})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('by_employee')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'by_employee'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              خلاصه به تفکیک نفر ({toPersianDigits(byEmployee.length)})
            </button>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="نام، کد، مقصد یا شماره نامه..."
              aria-label="جستجو در گزارش مرخصی و مأموریت"
              className="pr-8 pl-3 py-1.5 text-xs w-56 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      {items.length === 0 ? (
        <div className="border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          در این بازه زمانی و با فیلترهای انتخاب‌شده، هیچ مرخصی یا مأموریتی ثبت نشده است.
        </div>
      ) : viewMode === 'details' ? (
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="px-4 py-2.5 text-right font-semibold">پرسنل</th>
                  <th className="px-3 py-2.5 text-right font-semibold">واحد</th>
                  <th className="px-3 py-2.5 text-center font-semibold">نوع</th>
                  <th className="px-3 py-2.5 text-center font-semibold">بازه تاریخ</th>
                  <th className="px-3 py-2.5 text-center font-semibold">مدت در بازه</th>
                  <th className="px-4 py-2.5 text-right font-semibold">مقصد / شماره نامه / توضیحات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenEmployeeDetail?.(it.emp_id)}
                        className="flex items-center gap-2 text-right hover:text-blue-700"
                      >
                        <Avatar name={it.emp_name} src={it.photo_url} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900">{it.emp_name}</div>
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            کد {toPersianDigits(it.emp_id)}
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{it.group_name}</td>
                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${categoryBadgeClass(it)}`}
                      >
                        {it.category_label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums whitespace-nowrap text-slate-700">
                      {it.date_from === it.date_to ? (
                        <span title={formatJalaliVerbose(it.date_from)}>
                          {toPersianDigits(it.jalali_from)}
                        </span>
                      ) : (
                        <span>
                          {toPersianDigits(it.jalali_from)} تا {toPersianDigits(it.jalali_to)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums whitespace-nowrap font-semibold text-slate-900">
                      {it.leave_type === 'مرخصی ساعتی' ? (
                        `${toPersianDigits(it.hours)} ساعت`
                      ) : it.mission_timed_hours > 0 ? (
                        `${toPersianDigits(it.mission_timed_hours)} ساعت`
                      ) : it.overlap_days !== it.total_days ? (
                        <span>
                          {toPersianDigits(it.overlap_days)} روز{' '}
                          <span className="text-[10px] font-normal text-slate-500">
                            (از {toPersianDigits(it.total_days)} روز)
                          </span>
                        </span>
                      ) : (
                        `${toPersianDigits(it.total_days)} روز`
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-xs">
                      {it.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="px-4 py-2.5 text-right font-semibold">پرسنل</th>
                  <th className="px-3 py-2.5 text-right font-semibold">واحد</th>
                  <th className="px-3 py-2.5 text-center font-semibold">استحقاقی</th>
                  <th className="px-3 py-2.5 text-center font-semibold">استعلاجی</th>
                  <th className="px-3 py-2.5 text-center font-semibold">مأموریت</th>
                  <th className="px-3 py-2.5 text-center font-semibold">تعداد موارد</th>
                  <th className="px-3 py-2.5 text-center font-semibold">مجموع معادل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byEmployee.map((r) => (
                  <tr key={r.emp_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenEmployeeDetail?.(r.emp_id)}
                        className="flex items-center gap-2 text-right hover:text-blue-700"
                      >
                        <Avatar name={r.emp_name} src={r.photo_url} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900">{r.emp_name}</div>
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            کد {toPersianDigits(r.emp_id)}
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{r.group_name}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-sky-800 font-medium">
                      {r.earned_days > 0 ? `${toPersianDigits(r.earned_days)} روز` : ''}
                      {r.earned_days > 0 && r.earned_hourly_hours > 0 ? ' + ' : ''}
                      {r.earned_hourly_hours > 0 ? `${toPersianDigits(r.earned_hourly_hours)} ساعت` : ''}
                      {r.earned_days === 0 && r.earned_hourly_hours === 0 ? '—' : ''}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-rose-800 font-medium">
                      {r.sick_days > 0 ? `${toPersianDigits(r.sick_days)} روز` : ''}
                      {r.sick_days > 0 && r.sick_hourly_hours > 0 ? ' + ' : ''}
                      {r.sick_hourly_hours > 0 ? `${toPersianDigits(r.sick_hourly_hours)} ساعت` : ''}
                      {r.sick_days === 0 && r.sick_hourly_hours === 0 ? '—' : ''}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-violet-800 font-medium">
                      {r.mission_days > 0 ? `${toPersianDigits(r.mission_days)} روز` : ''}
                      {r.mission_days > 0 && r.mission_timed_hours > 0 ? ' + ' : ''}
                      {r.mission_timed_hours > 0 ? `${toPersianDigits(r.mission_timed_hours)} ساعت` : ''}
                      {r.mission_days === 0 && r.mission_timed_hours === 0 ? '—' : ''}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                      {toPersianDigits(r.total_records)}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums font-bold text-slate-900">
                      {toPersianDigits(r.total_equiv_days)} روز
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <A4PrintPreviewModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        title="پیش‌نمایش چاپ گزارش مرخصی‌ها و مأموریت‌ها"
        orientation={printOrient}
        onOrientationChange={setPrintOrient}
      >
        <div dir="rtl" className="space-y-3 text-slate-900">
          <div className="border-b-2 border-slate-800 pb-2 flex items-start justify-between">
            <div>
              <div className="text-xs text-slate-600">{companyName}</div>
              <h2 className="text-base font-bold mt-1">گزارش جامع مرخصی‌ها و مأموریت‌ها</h2>
              <p className="text-xs text-slate-600 mt-1">
                بازه بررسی: {toPersianDigits(gregorianToJalali(dateFrom))} تا {toPersianDigits(gregorianToJalali(dateTo))}
                {' · '}نوع نمایش: {viewMode === 'by_employee' ? 'خلاصه به تفکیک فرد' : 'جزئیات موردی'}
              </p>
            </div>
            <div className="text-xs text-left">
              <div>تعداد ردیف: {toPersianDigits(exportRows.length)}</div>
              <div>افراد دارای مورد: {toPersianDigits(summary.uniqueEmployees)} نفر</div>
            </div>
          </div>
          <div className="text-xs bg-slate-50 border border-slate-200 rounded p-2">
            مجموع استحقاقی: {toPersianDigits(summary.earnedDays)} روز ({toPersianDigits(summary.earnedHourlyHours)} ساعت ساعتی) · استعلاجی: {toPersianDigits(summary.sickDays)} روز · مأموریت: {toPersianDigits(summary.missionFullDays)} روز ({toPersianDigits(summary.missionTimedHours)} ساعت ساعتی)
          </div>
          <table>
            <thead>
              <tr>{exportHeaders.map((h) => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {exportRows.map((r, i) => (
                <tr key={i}>{r.map((c, j) => <td key={j} className="text-center">{String(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </A4PrintPreviewModal>
    </div>
  );
}
