import { AlertTriangle, Briefcase, CalendarClock, Info, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ApiRequestError } from '../lib/api';
import { detectLeaveConflicts } from '../lib/attendance';
import { gregorianToJalali } from '../lib/jalali';
import { AppDatabase, LeaveRecord, LeaveSubtype, LeaveType } from '../lib/types';
import { JalaliDatePicker } from './JalaliDatePicker';

interface QuickLeaveModalProps {
  open: boolean;
  target: {
    empId: string;
    empName: string;
    date: string;
  } | null;
  dbSnapshot: Pick<AppDatabase, 'employees' | 'groups' | 'shifts' | 'logs' | 'leaves' | 'holidays'>;
  onClose: () => void;
  onSave: (payload: Omit<LeaveRecord, 'id'> & { confirm_override?: boolean }) => Promise<void>;
}

export function QuickLeaveModal({
  open,
  target,
  dbSnapshot,
  onClose,
  onSave,
}: QuickLeaveModalProps) {
  const [leaveType, setLeaveType] = useState<LeaveType>('مرخصی روزانه');
  const [leaveSubtype, setLeaveSubtype] = useState<LeaveSubtype>('استحقاقی');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [hours, setHours] = useState(2);
  const [note, setNote] = useState('');
  const [confirmOverride, setConfirmOverride] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && target) {
      setLeaveType('مرخصی روزانه');
      setLeaveSubtype('استحقاقی');
      setDateFrom(target.date);
      setDateTo(target.date);
      setHours(2);
      setNote('');
      setConfirmOverride(false);
      setError('');
    }
  }, [open, target]);

  const conflictCheck = useMemo(() => {
    if (!target || !dateFrom || !dateTo) {
      return { hasBlockingConflict: false, hasWarning: false, conflicts: [] };
    }
    return detectLeaveConflicts(dbSnapshot, {
      emp_id: target.empId,
      date_from: dateFrom,
      date_to: dateTo,
      leave_type: leaveType,
    });
  }, [dbSnapshot, target, dateFrom, dateTo, leaveType]);

  // Reset override checkbox when dates/type change so user must re-acknowledge new conflicts
  useEffect(() => {
    setConfirmOverride(false);
    setError('');
  }, [dateFrom, dateTo, leaveType]);

  if (!open || !target) return null;

  const hasPresentConflict = conflictCheck.conflicts.some(
    (c) => (c.kind === 'present_full' || c.kind === 'present_partial') && c.severity === 'blocking'
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (dateTo < dateFrom) {
      setError('تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.');
      return;
    }
    if (conflictCheck.hasBlockingConflict && !confirmOverride) {
      setError('برای ثبت این رکورد با وجود تداخل، ابتدا گزینه تأیید تداخل را فعال کنید یا نوع را به مرخصی ساعتی تغییر دهید.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await onSave({
        emp_id: target.empId,
        leave_type: leaveType,
        ...(leaveType !== 'مأموریت' ? { leave_subtype: leaveSubtype } : {}),
        date_from: dateFrom,
        date_to: dateTo,
        hours: leaveType === 'مرخصی ساعتی' ? hours : 0,
        note: note.trim(),
        confirm_override: confirmOverride,
      });
      onClose();
    } catch (err) {
      if (err instanceof ApiRequestError && err.requiresOverride) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'خطا در ثبت مرخصی یا مأموریت');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-leave-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <Briefcase className="h-5 w-5 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <h3 id="quick-leave-title" className="text-sm font-bold text-slate-900 truncate">
                ثبت سریع مرخصی / مأموریت
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                {target.empName} (کد {target.empId}) · {gregorianToJalali(target.date)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Type selector buttons */}
          <div className="grid grid-cols-3 gap-2">
            {(['مرخصی روزانه', 'مرخصی ساعتی', 'مأموریت'] as LeaveType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setLeaveType(t)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  leaveType === t
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {leaveType !== 'مأموریت' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-600 font-medium">نوع مرخصی:</span>
              {(['استحقاقی', 'استعلاجی'] as LeaveSubtype[]).map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setLeaveSubtype(sub)}
                  className={`px-3 py-1 rounded-md border font-semibold transition-colors ${
                    leaveSubtype === sub
                      ? sub === 'استعلاجی'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-blue-700 text-white border-blue-700'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <JalaliDatePicker
              id="ql-date-from"
              label="از تاریخ (شمسی)"
              value={dateFrom}
              onChange={(v) => {
                setDateFrom(v);
                if (v > dateTo) setDateTo(v);
              }}
            />
            <JalaliDatePicker
              id="ql-date-to"
              label="تا تاریخ (شمسی)"
              value={dateTo}
              onChange={setDateTo}
            />
          </div>

          {leaveType === 'مرخصی ساعتی' && (
            <div>
              <label htmlFor="ql-hours" className="block text-xs font-medium text-slate-700 mb-1.5">
                مدت مرخصی (ساعت)
              </label>
              <input
                id="ql-hours"
                type="number"
                min={0.5}
                max={12}
                step={0.5}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                این مقدار به‌صورت خودکار از تأخیر یا تعجیل همان روز کسر می‌شود.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="ql-note" className="block text-xs font-medium text-slate-700 mb-1.5">
              توضیحات / علت
            </label>
            <input
              id="ql-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={leaveType === 'مأموریت' ? 'مثلاً بازدید از پروژه' : 'مثلاً استحقاقی یا استعلاجی'}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* Live Smart Conflict Detection Banner */}
          {conflictCheck.conflicts.length > 0 && (
            <div
              role="alert"
              className={`rounded-xl border p-3.5 space-y-2.5 ${
                conflictCheck.hasBlockingConflict
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-sky-50 border-sky-200 text-sky-950'
              }`}
            >
              <div className="flex items-start gap-2">
                {conflictCheck.hasBlockingConflict ? (
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                ) : (
                  <Info className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1.5 text-xs leading-5 min-w-0">
                  <div className="font-bold">
                    {conflictCheck.hasBlockingConflict
                      ? 'هشدار تداخل با وضعیت واقعی فرد'
                      : 'اطلاعیه وضعیت روز انتخاب‌شده'}
                  </div>
                  <ul className="space-y-1 list-disc pr-4">
                    {conflictCheck.conflicts.map((c, idx) => (
                      <li key={`${c.date}-${c.kind}-${idx}`}>{c.message}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {hasPresentConflict && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setLeaveType('مرخصی ساعتی')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    تبدیل به مرخصی ساعتی
                  </button>
                </div>
              )}

              {conflictCheck.hasBlockingConflict && (
                <label className="flex items-center gap-2 pt-1.5 border-t border-amber-200/80 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={confirmOverride}
                    onChange={(e) => setConfirmOverride(e.target.checked)}
                    className="h-4 w-4 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                  />
                  از تداخل اطلاع دارم و می‌خواهم ثبت انجام شود
                </label>
              )}
            </div>
          )}

          {error && (
            <div className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            انصراف
          </button>
          <button
            type="submit"
            disabled={submitting || (conflictCheck.hasBlockingConflict && !confirmOverride)}
            className={`px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors disabled:opacity-50 ${
              conflictCheck.hasBlockingConflict
                ? 'bg-amber-700 hover:bg-amber-800'
                : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {submitting
              ? 'در حال ثبت...'
              : conflictCheck.hasBlockingConflict
              ? 'ثبت با وجود تداخل'
              : `ثبت ${leaveType}`}
          </button>
        </div>
      </form>
    </div>
  );
}
