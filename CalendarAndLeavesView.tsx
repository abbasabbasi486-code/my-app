import {
  AlertTriangle,
  Briefcase,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  DownloadCloud,
  FileSpreadsheet,
  Gift,
  HeartPulse,
  Info,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { detectLeaveConflicts } from '../lib/attendance';
import {
  JALALI_MONTH_NAMES,
  PERSIAN_WEEKDAYS,
  formatJalaliVerbose,
  getJalaliMonthDays,
  getPersianWeekdayIndex,
  gregorianToJalali,
  gregorianToJalaliParts,
  jalaliToGregorian,
  toEnglishDigits,
  toPersianDigits,
} from '../lib/jalali';
import { api, LeaveExcelCommitResponse } from '../lib/api';
import {
  DEFAULT_ANNUAL_EARNED_LEAVE_DAYS,
  DEFAULT_LEAVE_HOURS_PER_DAY,
  extractMissionHoursFromNote,
  getEmployeeBonusLeaveForYear,
  inferLeaveSubtype,
} from '../lib/leave-requests';
import {
  DeviceSettings,
  Employee,
  Holiday,
  LeaveRecord,
  LeaveSubtype,
  LeaveType,
  PunchLog,
  Shift,
  WorkGroup,
} from '../lib/types';
import { JalaliDatePicker } from './JalaliDatePicker';
import { LeaveExcelImportModal } from './LeaveExcelImportModal';

export interface CalendarAndLeavesViewProps {
  todayIso: string;
  holidays: Holiday[];
  leaves: LeaveRecord[];
  employees: Employee[];
  groups: WorkGroup[];
  shifts: Shift[];
  logs: PunchLog[];
  settings?: DeviceSettings;
  onSaveHoliday: (h: Holiday) => Promise<void>;
  onDeleteHoliday: (hDate: string) => Promise<void>;
  onFetchHolidays: (year: number, month?: number) => Promise<string>;
  onAddLeave: (payload: Omit<LeaveRecord, 'id'> & { confirm_override?: boolean }) => Promise<void>;
  onDeleteLeave: (id: number) => void;
  onLeavesImported?: (res: LeaveExcelCommitResponse) => Promise<void>;
  onDataChanged?: () => Promise<void>;
  onNotify?: (msg: string, tone?: 'ok' | 'err') => void;
  /** Determines which sub-panels render: calendar (default), leave registration form, or quota/bonus */
  mode?: 'calendar' | 'leaveForm' | 'leaveQuota';
}

export function CalendarAndLeavesView({
  todayIso,
  holidays,
  leaves,
  employees,
  groups,
  shifts,
  logs,
  settings,
  onSaveHoliday,
  onDeleteHoliday,
  onFetchHolidays,
  onAddLeave,
  onDeleteLeave,
  onLeavesImported,
  onDataChanged,
  onNotify,
  mode = 'calendar',
}: CalendarAndLeavesViewProps) {
  const [gy, gm, gd] = todayIso.split('-').map(Number);
  const todayJ = gregorianToJalaliParts(gy, gm, gd);

  const [viewYear, setViewYear] = useState(todayJ.jy);
  const [viewMonth, setViewMonth] = useState(todayJ.jm);
  const [selectedIso, setSelectedIso] = useState(todayIso);
  const [customTitle, setCustomTitle] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchFeedback, setFetchFeedback] = useState('');

  // Annual leave policy & bonus (gift) leave state
  const [annualDaysInput, setAnnualDaysInput] = useState(
    settings?.annual_earned_leave_days ?? DEFAULT_ANNUAL_EARNED_LEAVE_DAYS
  );
  const [hoursPerDayInput, setHoursPerDayInput] = useState(
    settings?.leave_hours_per_day ?? DEFAULT_LEAVE_HOURS_PER_DAY
  );
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [bonusMode, setBonusMode] = useState<'all_active' | 'single'>('single');
  const [bonusEmpId, setBonusEmpId] = useState(employees[0]?.emp_id || '');
  const [bonusYear, setBonusYear] = useState(todayJ.jy);
  const [bonusDays, setBonusDays] = useState(1);
  const [savingBonus, setSavingBonus] = useState(false);
  const [bonusSavedMsg, setBonusSavedMsg] = useState('');
  const [bonusErrMsg, setBonusErrMsg] = useState('');
  const [showBonusSummary, setShowBonusSummary] = useState(false);

  useEffect(() => {
    setAnnualDaysInput(settings?.annual_earned_leave_days ?? DEFAULT_ANNUAL_EARNED_LEAVE_DAYS);
    setHoursPerDayInput(settings?.leave_hours_per_day ?? DEFAULT_LEAVE_HOURS_PER_DAY);
  }, [settings?.annual_earned_leave_days, settings?.leave_hours_per_day]);

  useEffect(() => {
    if (!bonusEmpId && employees.length > 0) {
      setBonusEmpId(employees[0].emp_id);
    }
  }, [bonusEmpId, employees]);

  // Leaves form
  const [lvEmp, setLvEmp] = useState(employees[0]?.emp_id || '');
  const [lvType, setLvType] = useState<LeaveType>('مرخصی روزانه');
  const [lvSubtype, setLvSubtype] = useState<LeaveSubtype>('استحقاقی');
  const [lvFrom, setLvFrom] = useState(todayIso);
  const [lvTo, setLvTo] = useState(todayIso);
  const [lvHours, setLvHours] = useState(2);
  const [lvMissionHours, setLvMissionHours] = useState(0);
  const [lvNote, setLvNote] = useState('');
  const [lvError, setLvError] = useState('');
  const [lvConfirmOverride, setLvConfirmOverride] = useState(false);
  const [excelImportOpen, setExcelImportOpen] = useState(false);

  const holidayMap = useMemo(() => new Map(holidays.map((h) => [h.h_date, h])), [holidays]);
  const empMap = useMemo(() => new Map(employees.map((e) => [e.emp_id, e])), [employees]);

  const activeLvEmp = lvEmp || employees[0]?.emp_id || '';
  const lvConflictCheck = useMemo(() => {
    if (!activeLvEmp || !lvFrom || !lvTo) {
      return { hasBlockingConflict: false, hasWarning: false, conflicts: [] };
    }
    return detectLeaveConflicts(
      { employees, groups, shifts, logs, leaves, holidays },
      {
        emp_id: activeLvEmp,
        date_from: lvFrom,
        date_to: lvTo,
        leave_type: lvType,
      }
    );
  }, [employees, groups, shifts, logs, leaves, holidays, activeLvEmp, lvFrom, lvTo, lvType]);

  useEffect(() => {
    setLvConfirmOverride(false);
    setLvError('');
  }, [activeLvEmp, lvFrom, lvTo, lvType]);

  const monthDays = getJalaliMonthDays(viewYear, viewMonth);
  const firstDayIso = jalaliToGregorian(
    `${viewYear}/${String(viewMonth).padStart(2, '0')}/01`
  );
  const startOffset = getPersianWeekdayIndex(firstDayIso);

  const monthHolidays = useMemo(() => {
    const prefix = `${viewYear}/${String(viewMonth).padStart(2, '0')}/`;
    return holidays
      .filter((h) => gregorianToJalali(h.h_date).startsWith(prefix))
      .sort((a, b) => a.h_date.localeCompare(b.h_date));
  }, [holidays, viewYear, viewMonth]);

  const selectedHoliday = holidayMap.get(selectedIso);

  const goPrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleFetchYear = async () => {
    setFetching(true);
    setFetchFeedback('');
    try {
      const msg = await onFetchHolidays(viewYear);
      setFetchFeedback(msg);
    } catch (err) {
      setFetchFeedback(err instanceof Error ? err.message : 'خطا در دریافت تعطیلات');
    } finally {
      setFetching(false);
    }
  };

  const handleSaveSelectedHoliday = async (e: FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    await onSaveHoliday({
      h_date: selectedIso,
      title: customTitle.trim(),
      source: 'custom',
    });
    setCustomTitle('');
  };

  const handleSavePolicy = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const res = await api.saveLeavePolicy({
        annual_earned_leave_days: Number(annualDaysInput),
        leave_hours_per_day: Number(hoursPerDayInput),
      });
      if (onDataChanged) await onDataChanged();
      onNotify?.(res.message, 'ok');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'خطا در ذخیره سهمیه سالانه', 'err');
    } finally {
      setSavingPolicy(false);
    }
  };

  const bonusYearNum = Number(toEnglishDigits(String(bonusYear))) || todayJ.jy;
  const activeEmployeesWithBonus = useMemo(() => {
    const activeList = employees.filter((e) => e.active);
    const withGift = activeList.filter(
      (e) => getEmployeeBonusLeaveForYear(e.bonus_leave_by_year, bonusYearNum) > 0
    );
    return { activeList, withGift };
  }, [employees, bonusYearNum]);

  const handleSaveBonus = async (e: FormEvent) => {
    e.preventDefault();
    setBonusSavedMsg('');
    setBonusErrMsg('');
    const yearNum = Number(toEnglishDigits(String(bonusYear)));
    const daysNum = Number(toEnglishDigits(String(bonusDays)));
    if (!Number.isFinite(yearNum) || yearNum < 1395 || yearNum > 1450) {
      const msg = 'سال شمسی واردشده معتبر نیست.';
      setBonusErrMsg(msg);
      onNotify?.(msg, 'err');
      return;
    }
    if (!Number.isFinite(daysNum) || daysNum < 0 || daysNum > 30) {
      const msg = 'تعداد روز هدیه باید بین ۰ تا ۳۰ باشد.';
      setBonusErrMsg(msg);
      onNotify?.(msg, 'err');
      return;
    }
    if (bonusMode === 'single' && !(bonusEmpId || employees[0]?.emp_id)) {
      const msg = 'ابتدا یک پرسنل انتخاب کنید.';
      setBonusErrMsg(msg);
      onNotify?.(msg, 'err');
      return;
    }
    setSavingBonus(true);
    try {
      const res = await api.saveBonusLeave({
        mode: bonusMode,
        emp_id: bonusMode === 'single' ? bonusEmpId || employees[0]?.emp_id : undefined,
        jalaliYear: yearNum,
        days: daysNum,
      });
      if (onDataChanged) await onDataChanged();
      setBonusSavedMsg(res.message);
      onNotify?.(res.message, 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در تخصیص مرخصی هدیه';
      setBonusErrMsg(msg);
      onNotify?.(msg, 'err');
    } finally {
      setSavingBonus(false);
    }
  };

  const handleAddLeave = async (e: FormEvent) => {
    e.preventDefault();
    const targetEmp = lvEmp || employees[0]?.emp_id;
    if (!targetEmp) {
      setLvError('ابتدا حداقل یک پرسنل ثبت کنید.');
      return;
    }
    if (lvTo < lvFrom) {
      setLvError('تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.');
      return;
    }
    if (lvConflictCheck.hasBlockingConflict && !lvConfirmOverride) {
      setLvError(
        'برای ثبت این مورد با وجود تداخل حضور یا مرخصی، ابتدا گزینه تأیید تداخل را علامت بزنید یا نوع را به مرخصی ساعتی تغییر دهید.'
      );
      return;
    }
    const hoursValue =
      lvType === 'مرخصی ساعتی'
        ? lvHours
        : lvType === 'مأموریت' && lvMissionHours > 0
        ? lvMissionHours
        : 0;
    setLvError('');
    try {
      await onAddLeave({
        emp_id: targetEmp,
        leave_type: lvType,
        leave_subtype: lvType === 'مأموریت' ? undefined : lvSubtype,
        date_from: lvFrom,
        date_to: lvTo,
        hours: hoursValue,
        note: lvNote.trim(),
        confirm_override: lvConfirmOverride,
      });
      setLvNote('');
      setLvMissionHours(0);
      setLvConfirmOverride(false);
    } catch (err) {
      setLvError(err instanceof Error ? err.message : 'خطا در ثبت مرخصی');
    }
  };

  return (
    <div className="space-y-6">
{mode === 'calendar' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Calendar className="h-5 w-5 text-blue-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                تقویم شمسی و تعطیلات رسمی سال {toPersianDigits(viewYear)}
              </h2>
              <p className="text-xs text-slate-500">
                برای تعریف یا حذف تعطیلی شرکتی، روی هر روز از تقویم کلیک کنید.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={fetching}
            onClick={handleFetchYear}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {fetching ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <DownloadCloud className="h-4 w-4" />
            )}
            دریافت تعطیلات رسمی از تقویم به‌روز ({toPersianDigits(viewYear)})
          </button>
        </div>

        {fetchFeedback && (
          <div className="mx-6 mt-4 px-4 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 font-medium">
            {fetchFeedback}
          </div>
        )}

        <div className="p-6 grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Calendar Grid */}
          <div className="xl:col-span-8">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={goPrevMonth}
                  aria-label="ماه قبل"
                  className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <span className="text-base font-bold text-slate-900 min-w-[120px] text-center tabular-nums">
                  {JALALI_MONTH_NAMES[viewMonth - 1]} {toPersianDigits(viewYear)}
                </span>
                <button
                  type="button"
                  onClick={goNextMonth}
                  aria-label="ماه بعد"
                  className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setViewYear(todayJ.jy);
                  setViewMonth(todayJ.jm);
                  setSelectedIso(todayIso);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
              >
                امروز ({toPersianDigits(gregorianToJalali(todayIso))})
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5">
              {PERSIAN_WEEKDAYS.map((wd, idx) => (
                <div
                  key={wd}
                  className={`text-center text-xs font-semibold py-1.5 truncate ${
                    idx === 6 ? 'text-rose-600' : 'text-slate-500'
                  }`}
                >
                  <span className="hidden sm:inline">{wd}</span>
                  <span className="sm:hidden">{wd.slice(0, 1)}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {Array.from({ length: startOffset }).map((_, i) => (
                <div key={`pad-${i}`} className="h-14 sm:h-16 md:h-20 rounded-lg bg-slate-50/40" />
              ))}
              {Array.from({ length: monthDays }).map((_, i) => {
                const jd = i + 1;
                const iso = jalaliToGregorian(
                  `${viewYear}/${String(viewMonth).padStart(2, '0')}/${String(jd).padStart(2, '0')}`
                );
                const hol = holidayMap.get(iso);
                const isFriday = getPersianWeekdayIndex(iso) === 6;
                const isToday = iso === todayIso;
                const isSelected = iso === selectedIso;
                const dayLeaveCount = leaves.filter(
                  (lv) => lv.date_from <= iso && lv.date_to >= iso
                ).length;

                return (
                  <button
                    key={jd}
                    type="button"
                    onClick={() => {
                      setSelectedIso(iso);
                      setCustomTitle(hol?.title || '');
                    }}
                    className={`h-14 sm:h-16 md:h-20 p-1.5 sm:p-2 rounded-xl border text-right flex flex-col justify-between transition-colors ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                        : hol
                        ? 'border-rose-200 bg-rose-50/70 hover:bg-rose-50'
                        : isFriday
                        ? 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`text-xs sm:text-sm font-bold tabular-nums ${
                          hol || isFriday
                            ? 'text-rose-700'
                            : isToday
                            ? 'text-blue-700'
                            : 'text-slate-800'
                        }`}
                      >
                        {toPersianDigits(jd)}
                      </span>
                      {isToday && (
                        <span className="hidden sm:inline text-[10px] font-semibold text-blue-700">امروز</span>
                      )}
                    </div>
                    <div className="space-y-0.5 w-full overflow-hidden">
                      {hol && (
                        <div className="text-[10px] font-medium text-rose-700 truncate">
                          {hol.title}
                        </div>
                      )}
                      {dayLeaveCount > 0 && (
                        <div className="text-[10px] text-sky-700 tabular-nums truncate">
                          {toPersianDigits(dayLeaveCount)} مرخصی
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Editor & Month Holidays List */}
          <div className="xl:col-span-4 space-y-5">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="text-xs font-medium text-slate-500">روز انتخاب‌شده</div>
              <div className="text-sm font-bold text-slate-900 tabular-nums">
                {toPersianDigits(formatJalaliVerbose(selectedIso))}
              </div>
              <div className="text-[11px] text-slate-500">
                معادل میلادی:{' '}
                <span dir="ltr" className="inline-block font-mono tabular-nums">
                  {toPersianDigits(selectedIso)}
                </span>
              </div>

              {selectedHoliday && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-rose-800">
                      {selectedHoliday.title}
                    </div>
                    <div className="text-[11px] text-rose-600 mt-0.5">
                      {selectedHoliday.source === 'api'
                        ? 'دریافت‌شده از تقویم آنلاین'
                        : selectedHoliday.source === 'official'
                        ? 'تعطیل رسمی تقویم'
                        : 'تعطیلی اختصاصی شرکت'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteHoliday(selectedHoliday.h_date)}
                    aria-label="حذف تعطیلی این روز"
                    className="p-1.5 rounded text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}

              <form onSubmit={handleSaveSelectedHoliday} className="space-y-2.5 pt-2">
                <label htmlFor="holiday-title-input" className="block text-xs font-medium text-slate-700">
                  {selectedHoliday ? 'ویرایش عنوان تعطیلی' : 'ثبت تعطیلی جدید در این تاریخ'}
                </label>
                <input
                  id="holiday-title-input"
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="مثلاً تعطیلی داخلی شرکت"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  {selectedHoliday ? 'به‌روزرسانی تعطیلی' : 'ثبت به‌عنوان روز تعطیل'}
                </button>
              </form>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                تعطیلات {JALALI_MONTH_NAMES[viewMonth - 1]} {toPersianDigits(viewYear)} ({toPersianDigits(monthHolidays.length)})
              </div>
              <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {monthHolidays.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">
                    مناسبت تعطیلی در این ماه ثبت نشده است.
                  </div>
                ) : (
                  monthHolidays.map((h) => (
                    <div
                      key={h.h_date}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 truncate">{h.title}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {toPersianDigits(gregorianToJalali(h.h_date))}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteHoliday(h.h_date)}
                        aria-label={`حذف ${h.title}`}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* Annual Earned Leave Policy & Bonus (Gift) Leave Allocation */}

{mode === 'leaveQuota' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Gift className="h-5 w-5 text-emerald-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                سهمیه سالانه مرخصی استحقاقی و تخصیص مرخصی هدیه
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                سهمیه پیش‌فرض از اول فروردین تا پایان سال ۳۰ روز (۱ ماه) است. مرخصی استعلاجی بر اساس طول درمان و جدا از سهمیه محاسبه می‌شود.
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Policy settings */}
          <form
            onSubmit={handleSavePolicy}
            className="xl:col-span-5 p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <SlidersHorizontal className="h-4 w-4 text-blue-700" />
              تنظیمات سهمیه پایه سالانه
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="policy-annual-days" className="block text-[11px] font-medium text-slate-700 mb-1">
                  سهمیه پایه (روز در سال)
                </label>
                <input
                  id="policy-annual-days"
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  value={annualDaysInput}
                  onChange={(e) => setAnnualDaysInput(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="policy-hours-per-day" className="block text-[11px] font-medium text-slate-700 mb-1">
                  ساعت کاری معادل هر روز مرخصی
                </label>
                <input
                  id="policy-hours-per-day"
                  type="number"
                  min={1}
                  max={16}
                  step={0.5}
                  value={hoursPerDayInput}
                  onChange={(e) => setHoursPerDayInput(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingPolicy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors"
            >
              <Save className="h-3.5 w-3.5" />
              {savingPolicy ? 'در حال ذخیره...' : 'ذخیره سیاست مرخصی'}
            </button>
          </form>

          {/* Gift/bonus leave allocation */}
          <form
            onSubmit={handleSaveBonus}
            className="xl:col-span-7 p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                <Gift className="h-4 w-4 text-emerald-700" />
                تخصیص مرخصی استحقاقی هدیه (معمولاً ۱ تا ۳ روز ابتدای سال)
              </div>
              <div className="inline-flex rounded-lg border border-emerald-200 bg-white p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setBonusMode('single')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    bonusMode === 'single'
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  یک پرسنل
                </button>
                <button
                  type="button"
                  onClick={() => setBonusMode('all_active')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    bonusMode === 'all_active'
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  همه پرسنل فعال
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="bonus-year-input" className="block text-[11px] font-medium text-slate-700 mb-1">
                  سال شمسی
                </label>
                <input
                  id="bonus-year-input"
                  type="number"
                  min={1395}
                  max={1450}
                  value={bonusYear}
                  onChange={(e) => setBonusYear(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {bonusMode === 'single' ? (
                <div>
                  <label htmlFor="bonus-emp-select" className="block text-[11px] font-medium text-slate-700 mb-1">
                    پرسنل
                  </label>
                  <select
                    id="bonus-emp-select"
                    value={bonusEmpId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setBonusEmpId(nextId);
                      const emp = empMap.get(nextId);
                      if (emp) {
                        setBonusDays(getEmployeeBonusLeaveForYear(emp.bonus_leave_by_year, bonusYear));
                      }
                    }}
                    disabled={employees.length === 0}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
                  >
                    {employees.length === 0 ? (
                      <option value="">ابتدا پرسنل ثبت کنید</option>
                    ) : (
                      employees.map((e) => {
                        const existing = getEmployeeBonusLeaveForYear(e.bonus_leave_by_year, bonusYear);
                        return (
                          <option key={e.emp_id} value={e.emp_id}>
                            {toPersianDigits(
                              `${e.name} (${existing > 0 ? `${existing} روز هدیه` : 'بدون هدیه'})`
                            )}
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>
              ) : (
                <div className="flex items-end pb-2 text-[11px] text-emerald-900 font-medium">
                  اعمال روی {toPersianDigits(employees.filter((e) => e.active).length)} نفر پرسنل فعال
                </div>
              )}

              <div>
                <label htmlFor="bonus-days-input" className="block text-[11px] font-medium text-slate-700 mb-1">
                  تعداد روز هدیه
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="bonus-days-input"
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={bonusDays}
                    onChange={(e) => setBonusDays(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-600">انتخاب سریع:</span>
                {[0, 1, 2, 3].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setBonusDays(d)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors tabular-nums ${
                      Number(bonusDays) === d
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50'
                    }`}
                  >
                    {d === 0 ? '۰ (حذف)' : `${toPersianDigits(d)} روز`}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={savingBonus || employees.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Gift className="h-3.5 w-3.5" />
                {savingBonus
                  ? 'در حال ثبت...'
                  : bonusMode === 'all_active'
                  ? 'ثبت هدیه برای همه فعال‌ها'
                  : 'ثبت مرخصی هدیه'}
              </button>
            </div>

            {bonusSavedMsg && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-100 border border-emerald-300 text-xs font-semibold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>{bonusSavedMsg}</span>
              </div>
            )}

            {bonusErrMsg && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{bonusErrMsg}</span>
              </div>
            )}

            {/* Persistent saved status summary for active employees */}
            <div className="pt-2 border-t border-emerald-200/80 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-emerald-900 font-medium">
                  وضعیت ذخیره‌شده سال {toPersianDigits(bonusYearNum)}:{' '}
                  <strong className="font-bold">
                    {toPersianDigits(activeEmployeesWithBonus.withGift.length)} از{' '}
                    {toPersianDigits(activeEmployeesWithBonus.activeList.length)}
                  </strong>{' '}
                  پرسنل فعال دارای مرخصی هدیه هستند.
                </span>
                {activeEmployeesWithBonus.withGift.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowBonusSummary((v) => !v)}
                    className="text-emerald-800 font-semibold underline hover:text-emerald-950 cursor-pointer"
                  >
                    {showBonusSummary ? 'بستن لیست' : 'مشاهده لیست نفرات'}
                  </button>
                )}
              </div>
              {showBonusSummary && activeEmployeesWithBonus.withGift.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-lg border border-emerald-200 bg-white divide-y divide-slate-100 text-[11px]">
                  {activeEmployeesWithBonus.withGift.map((e) => (
                    <div key={e.emp_id} className="px-3 py-1.5 flex items-center justify-between">
                      <span className="text-slate-800 font-medium">
                        {toPersianDigits(e.name)} ({toPersianDigits(e.emp_id)})
                      </span>
                      <span className="font-bold text-emerald-700 tabular-nums">
                        {toPersianDigits(getEmployeeBonusLeaveForYear(e.bonus_leave_by_year, bonusYearNum))} روز هدیه
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </form>
        </div>
      </section>
      )}

      {/* Leaves & Missions */}

{mode === 'leaveForm' && (
        <section className="bg-white border border-slate-200 rounded-xl">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 rounded-t-xl flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">ثبت مرخصی و مأموریت</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              مرخصی ساعتی به‌صورت خودکار از تأخیر یا تعجیل همان روز کسر می‌شود. برای مأموریت ساعتی می‌توانید تعداد ساعت را وارد کنید.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setExcelImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            ورود گروهی مرخصی / مأموریت از اکسل (.xls / .xlsx)
          </button>
        </div>

        <form onSubmit={handleAddLeave} className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50/50 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
            <div>
              <label htmlFor="lv-emp-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                پرسنل
              </label>
              <select
                id="lv-emp-select"
                value={lvEmp}
                onChange={(e) => setLvEmp(e.target.value)}
                disabled={employees.length === 0}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {employees.length === 0 ? (
                  <option value="">ابتدا پرسنل ثبت کنید</option>
                ) : (
                  employees.map((e) => (
                    <option key={e.emp_id} value={e.emp_id}>
                      {toPersianDigits(`${e.name} (${e.emp_id})`)}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label htmlFor="lv-type-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                نوع
              </label>
              <select
                id="lv-type-select"
                value={lvType}
                onChange={(e) => setLvType(e.target.value as LeaveType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="مرخصی روزانه">مرخصی روزانه</option>
                <option value="مرخصی ساعتی">مرخصی ساعتی</option>
                <option value="مأموریت">مأموریت</option>
              </select>
            </div>
            <div>
              <JalaliDatePicker
                id="lv-from-picker"
                label="از تاریخ (شمسی)"
                value={lvFrom}
                onChange={setLvFrom}
              />
            </div>
            <div>
              <JalaliDatePicker
                id="lv-to-picker"
                label="تا تاریخ (شمسی)"
                value={lvTo}
                onChange={setLvTo}
              />
            </div>
            <div>
              <label htmlFor="lv-hours-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                {lvType === 'مأموریت' ? 'ساعت مأموریت (۰=روزانه)' : 'مدت (ساعت)'}
              </label>
              <input
                id="lv-hours-input"
                type="number"
                step={0.5}
                min={lvType === 'مأموریت' ? 0 : 0.5}
                max={24}
                disabled={lvType === 'مرخصی روزانه'}
                value={
                  lvType === 'مرخصی ساعتی'
                    ? lvHours
                    : lvType === 'مأموریت'
                    ? lvMissionHours
                    : 0
                }
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (lvType === 'مأموریت') setLvMissionHours(v);
                  else setLvHours(v);
                }}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>
            <div>
              <label htmlFor="lv-note-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                توضیحات
              </label>
              <input
                id="lv-note-input"
                type="text"
                value={lvNote}
                onChange={(e) => setLvNote(e.target.value)}
                placeholder={lvType === 'مأموریت' ? 'مثلاً جلسه در اداره کل' : 'توضیحات تکمیلی'}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {lvType !== 'مأموریت' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-700">ماهیت مرخصی:</span>
              <button
                type="button"
                onClick={() => setLvSubtype('استحقاقی')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  lvSubtype === 'استحقاقی'
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Briefcase className="h-3.5 w-3.5" />
                استحقاقی (کسر از سهمیه سالانه)
              </button>
              <button
                type="button"
                onClick={() => setLvSubtype('استعلاجی')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  lvSubtype === 'استعلاجی'
                    ? 'bg-rose-700 text-white border-rose-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <HeartPulse className="h-3.5 w-3.5" />
                استعلاجی (طبق طول درمان، بدون کسر از سهمیه)
              </button>
            </div>
          )}

          {lvConflictCheck.conflicts.length > 0 && (
            <div
              role="alert"
              className={`rounded-xl border p-3.5 space-y-2.5 ${
                lvConflictCheck.hasBlockingConflict
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-sky-50 border-sky-200 text-sky-950'
              }`}
            >
              <div className="flex items-start gap-2">
                {lvConflictCheck.hasBlockingConflict ? (
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                ) : (
                  <Info className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1.5 text-xs leading-5">
                  <div className="font-bold">
                    {lvConflictCheck.hasBlockingConflict
                      ? 'هشدار تداخل: وضعیت فرد در این تاریخ با درخواست هم‌خوانی ندارد'
                      : 'اطلاعیه وضعیت تاریخ انتخاب‌شده'}
                  </div>
                  <ul className="space-y-1 list-disc pr-4">
                    {lvConflictCheck.conflicts.map((c, idx) => (
                      <li key={`${c.date}-${c.kind}-${idx}`}>{c.message}</li>
                    ))}
                  </ul>
                </div>
              </div>
              {lvConflictCheck.conflicts.some(
                (c) => (c.kind === 'present_full' || c.kind === 'present_partial') && c.severity === 'blocking'
              ) && (
                <button
                  type="button"
                  onClick={() => setLvType('مرخصی ساعتی')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  تبدیل به مرخصی ساعتی
                </button>
              )}
              {lvConflictCheck.hasBlockingConflict && (
                <label className="flex items-center gap-2 pt-1.5 border-t border-amber-200/80 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={lvConfirmOverride}
                    onChange={(e) => setLvConfirmOverride(e.target.checked)}
                    className="h-4 w-4 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                  />
                  از تداخل اطلاع دارم و با آگاهی می‌خواهم ثبت انجام شود
                </label>
              )}
            </div>
          )}

          {lvError && <p className="text-xs text-rose-700 font-medium">{lvError}</p>}

          <button
            type="submit"
            disabled={lvConflictCheck.hasBlockingConflict && !lvConfirmOverride}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors disabled:opacity-50 ${
              lvConflictCheck.hasBlockingConflict
                ? 'bg-amber-700 hover:bg-amber-800'
                : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            <Plus className="h-4 w-4" />
            {lvConflictCheck.hasBlockingConflict ? 'ثبت با وجود تداخل' : 'ثبت مرخصی / مأموریت'}
          </button>
        </form>

        <div className="overflow-x-auto table-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="px-6 py-3 text-right font-semibold">پرسنل</th>
                <th className="px-4 py-3 text-center font-semibold">نوع</th>
                <th className="px-4 py-3 text-center font-semibold">از (شمسی)</th>
                <th className="px-4 py-3 text-center font-semibold">تا (شمسی)</th>
                <th className="px-4 py-3 text-center font-semibold">ساعت</th>
                <th className="px-4 py-3 text-right font-semibold">توضیحات</th>
                <th className="px-6 py-3 text-center font-semibold">حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leaves.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    هنوز مرخصی یا مأموریتی ثبت نشده است.
                  </td>
                </tr>
              ) : (
                [...leaves]
                  .sort((a, b) => b.date_from.localeCompare(a.date_from))
                  .map((lv) => {
                    const isMission = lv.leave_type === 'مأموریت';
                    const subtype = isMission ? null : inferLeaveSubtype(lv);
                    const displayHours = isMission
                      ? lv.hours > 0
                        ? lv.hours
                        : extractMissionHoursFromNote(lv.note)
                      : lv.hours;
                    return (
                      <tr key={lv.id} className="hover:bg-slate-50/80">
                        <td className="px-4 sm:px-6 py-3 font-semibold text-slate-900">
                          {toPersianDigits(empMap.get(lv.emp_id)?.name || lv.emp_id)}
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <span>{lv.leave_type}</span>
                          {subtype && (
                            <span
                              className={`mr-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                subtype === 'استعلاجی'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-blue-50 text-blue-700 border-blue-200'
                              }`}
                            >
                              {subtype}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          {toPersianDigits(gregorianToJalali(lv.date_from))}
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          {toPersianDigits(gregorianToJalali(lv.date_to))}
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          {displayHours > 0 ? `${toPersianDigits(displayHours)} ساعت` : '—'}
                        </td>
                        <td className="px-3 py-3 text-slate-600">{toPersianDigits(lv.note || '—')}</td>
                        <td className="px-4 sm:px-6 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => onDeleteLeave(lv.id)}
                            aria-label={`حذف مرخصی ${empMap.get(lv.emp_id)?.name || lv.emp_id}`}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      <LeaveExcelImportModal
        open={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        onImported={async (res) => {
          if (onLeavesImported) {
            await onLeavesImported(res);
          }
        }}
      />
    </div>
  );
}
