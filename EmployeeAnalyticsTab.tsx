import {
  Activity,
  Award,
  Briefcase,
  CalendarCheck,
  Clock,
  HeartPulse,
  Lightbulb,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDurationFa } from '../lib/attendance';
import { toPersianDigits } from '../lib/jalali';
import { formatDaysAndHoursFa } from '../lib/leave-requests';
import { EmployeeYearlyAnalytics, LeaveRequestQuotaSummary } from '../lib/types';

interface EmployeeAnalyticsTabProps {
  quota: LeaveRequestQuotaSummary;
  analytics: EmployeeYearlyAnalytics;
}

const STATUS_COLORS: Record<string, string> = {
  عادی: 'bg-emerald-500',
  'تأخیر/تعجیل': 'bg-amber-500',
  'تردد ناقص': 'bg-rose-400',
  غیبت: 'bg-rose-600',
  'مرخصی روزانه': 'bg-blue-500',
  مأموریت: 'bg-violet-500',
  تعطیل‌کاری: 'bg-sky-500',
};

export function EmployeeAnalyticsTab({ quota, analytics }: EmployeeAnalyticsTabProps) {
  const hpd = quota.hoursPerDay || 8;
  const usedPct =
    quota.totalEarnedDays > 0
      ? Math.min(100, Math.max(0, Math.round((quota.usedEarnedTotalDays / quota.totalEarnedDays) * 100)))
      : 0;
  const isOver = quota.remainingEarnedDays < 0;

  return (
    <div className="space-y-5">
      {/* Annual Leave Balance Breakdown Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-blue-700" />
              تراز مرخصی استحقاقی، استعلاجی و مأموریت سال {toPersianDigits(quota.jalaliYear)}
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              محاسبه از اول فروردین تا پایان سال {toPersianDigits(quota.jalaliYear)} (هر روز کاری معادل {toPersianDigits(hpd)} ساعت)
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums ${
              isOver
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            {isOver
              ? `اضافه‌مصرف: ${formatDaysAndHoursFa(Math.abs(quota.remainingEarnedDays), hpd)}`
              : `مانده قابل استفاده: ${formatDaysAndHoursFa(quota.remainingEarnedDays, hpd)}`}
          </span>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
            <span>
              مصرف‌شده: <strong>{formatDaysAndHoursFa(quota.usedEarnedTotalDays, hpd)}</strong>
            </span>
            <span>
              سهمیه کل: <strong>{toPersianDigits(quota.totalEarnedDays)} روز</strong> ({toPersianDigits(usedPct)}٪ مصرف)
            </span>
          </div>
          <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden border border-slate-200/80">
            <div
              className={`h-full transition-all duration-300 ${
                isOver ? 'bg-rose-500' : usedPct >= 80 ? 'bg-amber-500' : 'bg-blue-600'
              }`}
              style={{ width: `${usedPct}%` }}
            />
          </div>
        </div>

        {/* 4-cell detailed breakdown */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">سهمیه پایه + هدیه</div>
            <div className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
              {toPersianDigits(quota.baseEarnedDays)} روز
              {quota.bonusEarnedDays > 0 && (
                <span className="text-emerald-700 font-semibold">
                  {' '}+ {toPersianDigits(quota.bonusEarnedDays)} هدیه
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              جمع کل: {toPersianDigits(quota.totalEarnedDays)} روز
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">استحقاقی مصرف‌شده</div>
            <div className="text-sm font-bold text-blue-800 mt-1 tabular-nums">
              {formatDaysAndHoursFa(quota.usedEarnedTotalDays, hpd)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {toPersianDigits(quota.usedEarnedDailyDays)} روزه · {toPersianDigits(quota.usedEarnedHourlyHours)} ساعتی
            </div>
          </div>

          <div className="p-3 rounded-lg bg-rose-50/50 border border-rose-200/80">
            <div className="text-rose-700 flex items-center gap-1">
              <HeartPulse className="h-3.5 w-3.5" />
              مرخصی استعلاجی
            </div>
            <div className="text-sm font-bold text-rose-800 mt-1 tabular-nums">
              {toPersianDigits(quota.sickLeaveDays)} روز
              {quota.sickLeaveHours > 0 ? ` و ${toPersianDigits(quota.sickLeaveHours)} ساعت` : ''}
            </div>
            <div className="text-[11px] text-rose-700/80 mt-0.5">
              متناسب با طول درمان (بدون سقف)
            </div>
          </div>

          <div className="p-3 rounded-lg bg-violet-50/50 border border-violet-200/80">
            <div className="text-violet-700 flex items-center gap-1">
              <Briefcase className="h-3.5 w-3.5" />
              مأموریت‌های سال
            </div>
            <div className="text-sm font-bold text-violet-900 mt-1 tabular-nums">
              {quota.missionFullDays > 0 && `${toPersianDigits(quota.missionFullDays)} روز`}
              {quota.missionFullDays > 0 && quota.missionTimedHours > 0 && ' و '}
              {quota.missionTimedHours > 0 && `${toPersianDigits(quota.missionTimedHours)} ساعت`}
              {quota.missionFullDays === 0 && quota.missionTimedHours === 0 && '۰ روز'}
            </div>
            <div className="text-[11px] text-violet-700/80 mt-0.5 tabular-nums">
              در قالب {toPersianDigits(quota.missionCount)} مأموریت
            </div>
          </div>
        </div>
      </div>

      {/* Yearly Performance KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500 flex items-center gap-1">
            <Activity className="h-3.5 w-3.5 text-emerald-600" />
            نرخ حضور
          </div>
          <div className="text-lg font-bold text-emerald-700 mt-1 tabular-nums">
            {toPersianDigits(analytics.attendanceRate)}٪
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500 flex items-center gap-1">
            <Award className="h-3.5 w-3.5 text-blue-600" />
            خوش‌وقتی
          </div>
          <div className="text-lg font-bold text-blue-700 mt-1 tabular-nums">
            {toPersianDigits(analytics.punctualityRate)}٪
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500 flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-slate-500" />
            کارکرد کل سال
          </div>
          <div className="text-sm font-bold text-slate-900 mt-1.5 tabular-nums">
            {formatDurationFa(analytics.totalWorkedMins, '۰')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500 flex items-center gap-1">
            <TrendingUp className="h-3.5 w-3.5 text-sky-600" />
            اضافه‌کاری سال
          </div>
          <div className="text-sm font-bold text-sky-700 mt-1.5 tabular-nums">
            {formatDurationFa(analytics.totalOvertimeMins, '۰')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500">میانگین ورود</div>
          <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
            {analytics.avgInTime !== '—' ? toPersianDigits(analytics.avgInTime) : '—'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="text-slate-500">میانگین خروج</div>
          <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
            {analytics.avgOutTime !== '—' ? toPersianDigits(analytics.avgOutTime) : '—'}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div>
            <h3 className="text-xs font-bold text-slate-900">کارکرد و اضافه‌کاری ماهانه (ساعت)</h3>
            <p className="text-[11px] text-slate-500">روند عملکرد شما از فروردین تا اسفند {toPersianDigits(analytics.jalaliYear)}</p>
          </div>
          <div className="h-60 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="monthName" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={32} tickFormatter={(v) => toPersianDigits(String(v))} />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `${toPersianDigits(String(value ?? 0))} ساعت`,
                    name === 'workedHours' ? 'کارکرد مفید' : 'اضافه‌کاری',
                  ]}
                  contentStyle={{ direction: 'rtl', fontSize: 12, borderRadius: 10 }}
                />
                <Legend
                  formatter={(v) => (v === 'workedHours' ? 'کارکرد مفید' : 'اضافه‌کاری')}
                  wrapperStyle={{ fontSize: 11 }}
                />
                <Bar dataKey="workedHours" fill="#1d4ed8" radius={[3, 3, 0, 0]} maxBarSize={22} />
                <Bar dataKey="overtimeHours" fill="#0d9488" radius={[3, 3, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div>
            <h3 className="text-xs font-bold text-slate-900">مرخصی و مأموریت ماهانه (روز)</h3>
            <p className="text-[11px] text-slate-500">تفکیک استحقاقی، استعلاجی و مأموریت در طول سال</p>
          </div>
          <div className="h-60 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="monthName" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={28} tickFormatter={(v) => toPersianDigits(String(v))} />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `${toPersianDigits(String(value ?? 0))} روز`,
                    name === 'earnedLeaveDays'
                      ? 'استحقاقی'
                      : name === 'sickLeaveDays'
                      ? 'استعلاجی'
                      : 'مأموریت',
                  ]}
                  contentStyle={{ direction: 'rtl', fontSize: 12, borderRadius: 10 }}
                />
                <Legend
                  formatter={(v) =>
                    v === 'earnedLeaveDays' ? 'استحقاقی' : v === 'sickLeaveDays' ? 'استعلاجی' : 'مأموریت'
                  }
                  wrapperStyle={{ fontSize: 11 }}
                />
                <Bar dataKey="earnedLeaveDays" fill="#2563eb" radius={[3, 3, 0, 0]} maxBarSize={16} />
                <Bar dataKey="sickLeaveDays" fill="#e11d48" radius={[3, 3, 0, 0]} maxBarSize={16} />
                <Bar dataKey="missionDays" fill="#7c3aed" radius={[3, 3, 0, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Insights & Status Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Lightbulb className="h-4 w-4 text-amber-500" />
            جمع‌بندی تحلیلی وضعیت شما
          </h3>
          {analytics.insights.length === 0 ? (
            <p className="text-xs text-slate-500">اطلاعات کافی برای تحلیل در سال جاری ثبت نشده است.</p>
          ) : (
            <ul className="space-y-2 text-xs text-slate-700 leading-6">
              {analytics.insights.map((line, i) => (
                <li key={i} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h3 className="text-xs font-bold text-slate-900">توزیع وضعیت‌های روز کاری</h3>
          {analytics.statusBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500">هنوز رکورد ترددی در سال جاری ثبت نشده است.</p>
          ) : (
            <div className="space-y-2.5">
              {analytics.statusBreakdown.map((item) => (
                <div key={item.status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-medium text-slate-800">{item.status}</span>
                    <span className="text-slate-600">
                      {toPersianDigits(item.count)} روز ({toPersianDigits(item.percent)}٪)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${STATUS_COLORS[item.status] || 'bg-slate-500'}`}
                      style={{ width: `${Math.min(100, Math.max(2, item.percent))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
