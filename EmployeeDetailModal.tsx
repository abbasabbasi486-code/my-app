import { AlertTriangle, Briefcase, FileSpreadsheet, Plus, X } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDurationFa } from '../lib/attendance';
import { formatJalaliShort, toPersianDigits } from '../lib/jalali';
import { DailyReportRow, Employee, MonthlySummaryRow } from '../lib/types';
import { Avatar } from './Avatar';
import { VerifyBadge } from './VerifyBadge';

interface EmployeeDetailModalProps {
  employee: Employee | null;
  summary: MonthlySummaryRow | null;
  dailyRows: DailyReportRow[];
  jalaliFrom: string;
  jalaliTo: string;
  excelUrl: string;
  canEditPunches?: boolean;
  onDownloadExcel?: (url: string, fallbackName?: string) => void;
  onClose: () => void;
  onQuickFix: (empId: string, date: string, empName: string) => void;
  onQuickLeave: (empId: string, date: string, empName: string) => void;
}

const STATUS_STYLE: Record<string, string> = {
  'عادی': 'text-emerald-700 bg-emerald-50 border-emerald-200',
  'تعطیل‌کاری': 'text-emerald-700 bg-emerald-50 border-emerald-200',
  'تأخیر/تعجیل': 'text-amber-700 bg-amber-50 border-amber-200',
  'تردد ناقص': 'text-rose-700 bg-rose-50 border-rose-200',
  'غیبت': 'text-rose-700 bg-rose-50 border-rose-200',
  'مرخصی روزانه': 'text-sky-700 bg-sky-50 border-sky-200',
  'مأموریت': 'text-sky-700 bg-sky-50 border-sky-200',
  'تعطیل': 'text-slate-600 bg-slate-100 border-slate-200',
};

export function EmployeeDetailModal({
  employee,
  summary,
  dailyRows,
  jalaliFrom,
  jalaliTo,
  excelUrl,
  canEditPunches = true,
  onDownloadExcel,
  onClose,
  onQuickFix,
  onQuickLeave,
}: EmployeeDetailModalProps) {
  if (!employee || !summary) return null;

  const chartData = [...dailyRows]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => ({
      day: formatJalaliShort(r.date),
      workedHours: Number((r.worked_mins / 60).toFixed(1)),
      overtimeHours: Number((r.overtime_mins / 60).toFixed(1)),
      status: r.status,
    }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-4 min-w-0">
            <Avatar name={employee.name} src={employee.photo_url} size="lg" dimmed={!employee.active} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="detail-modal-title" className="text-lg font-bold text-slate-900">
                  {toPersianDigits(employee.name)}
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  کد {toPersianDigits(employee.emp_id)}
                </span>
                {!employee.active && (
                  <span className="text-xs font-medium text-rose-700">· غیرفعال</span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1.5 flex-wrap">
                <span>{employee.role_title}</span>
                <span>·</span>
                <span>{toPersianDigits(summary.group_name)}</span>
                <span>·</span>
                <span className="tabular-nums">
                  {toPersianDigits(summary.shift_name)} ({toPersianDigits(summary.shift_window)})
                </span>
                <span>·</span>
                <span className="tabular-nums">
                  بازه {toPersianDigits(jalaliFrom)} تا {toPersianDigits(jalaliTo)}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDownloadExcel?.(excelUrl, `attendance-${employee.emp_id}.xlsx`)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4" />
              خروجی اکسل این فرد
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن گزارش فردی"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">روز حضور</div>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {toPersianDigits(summary.present_days)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">غیبت / ناقص</div>
              <div className="mt-1 text-xl font-bold text-rose-700 tabular-nums">
                {toPersianDigits(summary.absent_days)} / {toPersianDigits(summary.incomplete_days)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">مرخصی / مأموریت</div>
              <div className="mt-1 text-xl font-bold text-sky-700 tabular-nums">
                {toPersianDigits(summary.leave_days + summary.mission_days)} روز
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">مجموع کارکرد</div>
              <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                {formatDurationFa(summary.worked_mins, '۰')}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">مجموع اضافه‌کاری</div>
              <div className="mt-1 text-base font-bold text-emerald-700 tabular-nums">
                {formatDurationFa(summary.overtime_mins, '۰')}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">مجموع تأخیر / تعجیل</div>
              <div className="mt-1 text-base font-bold text-amber-700 tabular-nums">
                {formatDurationFa(summary.late_mins + summary.early_mins, '۰')}
              </div>
            </div>
          </div>

          {/* Chart */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900">نمودار ساعات کارکرد روزانه</h3>
              <span className="text-xs text-slate-500 tabular-nums">
                نرخ حضور: {toPersianDigits(summary.attendance_rate)}٪
              </span>
            </div>
            <div className="h-52 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => toPersianDigits(String(v))}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => toPersianDigits(String(v))}
                    width={34}
                  />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => [
                      `${toPersianDigits(String(val ?? 0))} ساعت`,
                      name === 'workedHours' ? 'کارکرد مفید' : 'اضافه‌کاری',
                    ]}
                    labelFormatter={(l) => toPersianDigits(String(l ?? ''))}
                    contentStyle={{
                      direction: 'rtl',
                      fontSize: 12,
                      borderRadius: 10,
                      borderColor: '#e2e8f0',
                    }}
                  />
                  <Bar dataKey="workedHours" fill="#1d4ed8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="overtimeHours" fill="#15803d" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Detailed Daily Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-sm font-bold text-slate-800">
              ریز ترددهای روزانه ({toPersianDigits(dailyRows.length)} روز)
            </div>
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/70 text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-2.5 text-right font-medium">تاریخ شمسی</th>
                    <th className="px-3 py-2.5 text-right font-medium">روز</th>
                    <th className="px-3 py-2.5 text-center font-medium">ورود</th>
                    <th className="px-3 py-2.5 text-center font-medium">خروج</th>
                    <th className="px-3 py-2.5 text-center font-medium">کل ترددها</th>
                    <th className="px-3 py-2.5 text-center font-medium">احراز هویت</th>
                    <th className="px-3 py-2.5 text-center font-medium">کارکرد</th>
                    <th className="px-3 py-2.5 text-center font-medium">تأخیر</th>
                    <th className="px-3 py-2.5 text-center font-medium">اضافه‌کاری</th>
                    <th className="px-3 py-2.5 text-center font-medium">وضعیت</th>
                    <th className="px-3 py-2.5 text-right font-medium">توضیحات / اصلاح</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dailyRows.map((r) => (
                    <tr key={r.date} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2.5 tabular-nums font-medium text-slate-800 whitespace-nowrap">
                        {toPersianDigits(r.jalali_date)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{r.weekday_name}</td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="tabular-nums font-medium text-slate-800">{toPersianDigits(r.in_time)}</div>
                        {r.in_verify_method && (
                          <div className="mt-0.5 flex justify-center">
                            <VerifyBadge method={r.in_verify_method} compact />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="tabular-nums font-medium text-slate-800">{toPersianDigits(r.out_time)}</div>
                        {r.out_verify_method && (
                          <div className="mt-0.5 flex justify-center">
                            <VerifyBadge method={r.out_verify_method} compact />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {r.punch_details && r.punch_details.length > 0 ? (
                          <div className="flex flex-wrap items-center justify-center gap-1">
                            {r.punch_details.map((p, idx) => (
                              <span
                                key={`${p.time}-${idx}`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px]"
                              >
                                <span className="tabular-nums font-semibold text-slate-800">
                                  {toPersianDigits(p.time)}
                                </span>
                                <VerifyBadge method={p.method} compact />
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">{toPersianDigits(r.all_punches)}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center text-slate-700 whitespace-nowrap">
                        {r.verify_summary}
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatDurationFa(r.worked_mins, '—')}
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums text-amber-700 whitespace-nowrap">
                        {formatDurationFa(r.late_mins, '—')}
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatDurationFa(r.overtime_mins, '—')}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${
                              STATUS_STYLE[r.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {r.status}
                          </span>
                          {r.has_leave_conflict && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              تداخل
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="max-w-[180px] truncate" title={r.note}>
                            {r.note || '—'}
                          </span>
                          {canEditPunches && (r.status === 'تردد ناقص' || r.status === 'غیبت') && (
                            <button
                              type="button"
                              onClick={() => onQuickFix(r.emp_id, r.date, r.name)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 transition-colors"
                            >
                              <Plus className="h-3 w-3" />
                              ثبت ساعت
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onQuickLeave(r.emp_id, r.date, r.name)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded hover:bg-sky-100 transition-colors"
                          >
                            <Briefcase className="h-3 w-3" />
                            مرخصی/مأموریت
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
