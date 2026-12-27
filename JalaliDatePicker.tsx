import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  JALALI_MONTH_NAMES,
  PERSIAN_WEEKDAYS_SHORT,
  getJalaliMonthDays,
  getLocalTodayIso,
  getPersianWeekdayIndex,
  gregorianToJalali,
  gregorianToJalaliParts,
  jalaliToGregorian,
  toPersianDigits,
} from '../lib/jalali';

interface JalaliDatePickerProps {
  label?: string;
  value: string; // ISO YYYY-MM-DD
  onChange: (isoDate: string) => void;
  id?: string;
  className?: string;
}

const POPOVER_EST_HEIGHT = 345;
const POPOVER_WIDTH_PX = 296;

export function JalaliDatePicker({
  label,
  value,
  onChange,
  id,
  className = '',
}: JalaliDatePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openAbove: boolean;
  }>({ top: 0, left: 0, width: POPOVER_WIDTH_PX, openAbove: false });

  const todayIso = getLocalTodayIso();
  const safeIso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayIso;
  const [gy, gm, gd] = safeIso.split('-').map(Number);
  const initialJ = gregorianToJalaliParts(gy, gm, gd);

  const [viewYear, setViewYear] = useState(initialJ.jy);
  const [viewMonth, setViewMonth] = useState(initialJ.jm);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popWidth = Math.min(POPOVER_WIDTH_PX, Math.max(250, vw - 20));

    // Align right edge of popover with right edge of trigger (RTL friendly), clamped in viewport
    let left = rect.right - popWidth;
    if (left < 10) left = 10;
    if (left + popWidth > vw - 10) left = Math.max(10, vw - popWidth - 10);

    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const actualHeight = popoverRef.current?.offsetHeight || POPOVER_EST_HEIGHT;
    const openAbove = spaceBelow < actualHeight && spaceAbove > spaceBelow;

    let top = openAbove ? rect.top - actualHeight - 6 : rect.bottom + 6;
    if (top < 10) top = 10;
    if (top + actualHeight > vh - 10) {
      top = Math.max(10, vh - actualHeight - 10);
    }

    setCoords({ top, left, width: popWidth, openAbove });
  }, []);

  useEffect(() => {
    if (open) {
      const [y, m, d] = safeIso.split('-').map(Number);
      const j = gregorianToJalaliParts(y, m, d);
      setViewYear(j.jy);
      setViewMonth(j.jm);
    }
  }, [open, safeIso]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, viewYear, viewMonth, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePosition]);

  const monthDays = getJalaliMonthDays(viewYear, viewMonth);
  const firstDayIso = jalaliToGregorian(
    `${viewYear}/${String(viewMonth).padStart(2, '0')}/01`
  );
  const startOffset = getPersianWeekdayIndex(firstDayIso);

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

  const selectDay = (jd: number) => {
    const iso = jalaliToGregorian(
      `${viewYear}/${String(viewMonth).padStart(2, '0')}/${String(jd).padStart(2, '0')}`
    );
    onChange(iso);
    setOpen(false);
  };

  const goToday = () => {
    onChange(todayIso);
    setOpen(false);
  };

  const [ty, tm, td] = todayIso.split('-').map(Number);
  const currentJy = gregorianToJalaliParts(ty, tm, td).jy;
  const yearOptions = Array.from({ length: 21 }, (_, idx) => currentJy - 10 + idx);

  return (
    <div className={`relative ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-slate-600 mb-1.5"
        >
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-800 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 transition-colors whitespace-nowrap"
      >
        <span className="tabular-nums font-medium">
          {toPersianDigits(gregorianToJalali(safeIso))}
        </span>
        <CalendarIcon className="h-4 w-4 text-slate-500 shrink-0" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="انتخاب تاریخ شمسی"
            dir="rtl"
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: 'calc(100vh - 20px)',
              overflowY: 'auto',
              zIndex: 90,
            }}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl p-3"
          >
            <div className="flex items-center justify-between gap-1.5 mb-2.5">
              <button
                type="button"
                onClick={goPrevMonth}
                aria-label="ماه قبل"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors shrink-0"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-1 min-w-0 flex-1 justify-center">
                <select
                  aria-label="انتخاب ماه"
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  className="px-2 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {JALALI_MONTH_NAMES.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="انتخاب سال"
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  className="px-2 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {toPersianDigits(y)}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={goNextMonth}
                aria-label="ماه بعد"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors shrink-0"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 mb-1">
              {PERSIAN_WEEKDAYS_SHORT.map((wd, i) => (
                <div
                  key={wd}
                  className={`text-center text-xs font-semibold py-1 ${
                    i === 6 ? 'text-rose-600' : 'text-slate-500'
                  }`}
                >
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: startOffset }).map((_, idx) => (
                <div key={`empty-${idx}`} />
              ))}
              {Array.from({ length: monthDays }).map((_, idx) => {
                const jd = idx + 1;
                const iso = jalaliToGregorian(
                  `${viewYear}/${String(viewMonth).padStart(2, '0')}/${String(jd).padStart(2, '0')}`
                );
                const isSelected = iso === safeIso;
                const isToday = iso === todayIso;
                const isFriday = getPersianWeekdayIndex(iso) === 6;
                return (
                  <button
                    key={jd}
                    type="button"
                    onClick={() => selectDay(jd)}
                    className={`h-8 w-full rounded-lg text-xs font-medium tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-blue-700 text-white font-bold shadow-sm'
                        : isToday
                        ? 'border border-blue-600 text-blue-700 font-bold hover:bg-blue-50'
                        : isFriday
                        ? 'text-rose-600 hover:bg-rose-50'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {toPersianDigits(jd)}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={goToday}
                className="text-xs font-semibold text-blue-700 hover:underline px-1.5 py-0.5"
              >
                امروز ({toPersianDigits(gregorianToJalali(todayIso))})
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-800 px-1.5 py-0.5"
              >
                بستن
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
