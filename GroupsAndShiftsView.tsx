import { CalendarRange, Clock, Edit3, Plus, Trash2, Users } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { gregorianToJalali } from '../lib/jalali';
import {
  Employee,
  ScheduleOverrideScope,
  Shift,
  ShiftScheduleOverride,
  ThursdayMode,
  WorkGroup,
} from '../lib/types';
import { JalaliDatePicker } from './JalaliDatePicker';

interface GroupsAndShiftsViewProps {
  groups: WorkGroup[];
  shifts: Shift[];
  employees: Employee[];
  scheduleOverrides: ShiftScheduleOverride[];
  todayIso: string;
  onSaveGroup: (payload: Partial<WorkGroup> & { name: string }) => Promise<void>;
  onDeleteGroup: (grp: WorkGroup) => void;
  onSaveShift: (payload: Partial<Shift> & { name: string; start_time: string; end_time: string }) => Promise<void>;
  onDeleteShift: (sh: Shift) => void;
  onSaveScheduleOverride: (payload: Omit<ShiftScheduleOverride, 'id'> & { id?: number }) => Promise<void>;
  onDeleteScheduleOverride: (ov: ShiftScheduleOverride) => void;
}

const COLOR_OPTIONS = ['#1d4ed8', '#0f766e', '#b45309', '#4338ca', '#be123c', '#334155'];

export function GroupsAndShiftsView({
  groups,
  shifts,
  employees,
  scheduleOverrides,
  todayIso,
  onSaveGroup,
  onDeleteGroup,
  onSaveShift,
  onDeleteShift,
  onSaveScheduleOverride,
  onDeleteScheduleOverride,
}: GroupsAndShiftsViewProps) {
  // Work group form state
  const [editGroupId, setEditGroupId] = useState<number | null>(null);
  const [gName, setGName] = useState('');
  const [gDesc, setGDesc] = useState('');
  const [gColor, setGColor] = useState(COLOR_OPTIONS[0]);
  const [gShiftId, setGShiftId] = useState<number>(shifts[0]?.id || 0);
  const [gError, setGError] = useState('');

  // Shift form state
  const [editShiftId, setEditShiftId] = useState<number | null>(null);
  const [sName, setSName] = useState('');
  const [sStart, setSStart] = useState('08:00');
  const [sEnd, setSEnd] = useState('17:00');
  const [sGrace, setSGrace] = useState(15);
  const [sEarlyGrace, setSEarlyGrace] = useState(0);
  const [sOt, setSOt] = useState(30);
  const [sBreak, setSBreak] = useState(30);
  const [sThuMode, setSThuMode] = useState<ThursdayMode>('half');
  const [sThuEnd, setSThuEnd] = useState('13:00');
  const [sFridayOff, setSFridayOff] = useState(true);
  const [sError, setSError] = useState('');

  // Effective-dated / Seasonal schedule override form state
  const [editOvId, setEditOvId] = useState<number | null>(null);
  const [ovTitle, setOvTitle] = useState('');
  const [ovFrom, setOvFrom] = useState(todayIso);
  const [ovTo, setOvTo] = useState(todayIso);
  const [ovScope, setOvScope] = useState<ScheduleOverrideScope>('all');
  const [ovTargetId, setOvTargetId] = useState<number>(0);
  const [ovStart, setOvStart] = useState('08:00');
  const [ovEnd, setOvEnd] = useState('13:00');
  const [ovGrace, setOvGrace] = useState(15);
  const [ovEarlyGrace, setOvEarlyGrace] = useState(0);
  const [ovOt, setOvOt] = useState(30);
  const [ovBreak, setOvBreak] = useState(0);
  const [ovThuMode, setOvThuMode] = useState<ThursdayMode>('half');
  const [ovThuEnd, setOvThuEnd] = useState('12:00');
  const [ovFridayOff, setOvFridayOff] = useState(true);
  const [ovError, setOvError] = useState('');

  const resetGroupForm = () => {
    setEditGroupId(null);
    setGName('');
    setGDesc('');
    setGColor(COLOR_OPTIONS[0]);
    setGShiftId(shifts[0]?.id || 0);
    setGError('');
  };

  const startEditGroup = (g: WorkGroup) => {
    setEditGroupId(g.id);
    setGName(g.name);
    setGDesc(g.description);
    setGColor(g.color);
    setGShiftId(g.default_shift_id);
    setGError('');
  };

  const submitGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!gName.trim()) {
      setGError('نام گروه کاری را وارد کنید.');
      return;
    }
    setGError('');
    try {
      await onSaveGroup({
        id: editGroupId || undefined,
        name: gName.trim(),
        description: gDesc.trim(),
        color: gColor,
        default_shift_id: gShiftId,
      });
      resetGroupForm();
    } catch (err) {
      setGError(err instanceof Error ? err.message : 'خطا در ذخیره گروه کاری');
    }
  };

  const resetShiftForm = () => {
    setEditShiftId(null);
    setSName('');
    setSStart('08:00');
    setSEnd('17:00');
    setSGrace(15);
    setSEarlyGrace(0);
    setSOt(30);
    setSBreak(30);
    setSThuMode('half');
    setSThuEnd('13:00');
    setSFridayOff(true);
    setSError('');
  };

  const startEditShift = (sh: Shift) => {
    setEditShiftId(sh.id);
    setSName(sh.name);
    setSStart(sh.start_time);
    setSEnd(sh.end_time);
    setSGrace(sh.grace_minutes);
    setSEarlyGrace(sh.early_grace_minutes ?? 0);
    setSOt(sh.min_overtime_minutes);
    setSBreak(sh.break_minutes);
    setSThuMode(sh.thursday_mode);
    setSThuEnd(sh.thursday_end_time);
    setSFridayOff(sh.friday_off);
    setSError('');
  };

  const submitShift = async (e: FormEvent) => {
    e.preventDefault();
    if (!sName.trim()) {
      setSError('نام شیفت کاری را وارد کنید.');
      return;
    }
    setSError('');
    try {
      await onSaveShift({
        id: editShiftId || undefined,
        name: sName.trim(),
        start_time: sStart,
        end_time: sEnd,
        grace_minutes: sGrace,
        early_grace_minutes: sEarlyGrace,
        min_overtime_minutes: sOt,
        break_minutes: sBreak,
        thursday_mode: sThuMode,
        thursday_end_time: sThuEnd,
        friday_off: sFridayOff,
      });
      resetShiftForm();
    } catch (err) {
      setSError(err instanceof Error ? err.message : 'خطا در ذخیره شیفت کاری');
    }
  };

  const resetOvForm = () => {
    setEditOvId(null);
    setOvTitle('');
    setOvFrom(todayIso);
    setOvTo(todayIso);
    setOvScope('all');
    setOvTargetId(0);
    setOvStart('08:00');
    setOvEnd('13:00');
    setOvGrace(15);
    setOvEarlyGrace(0);
    setOvOt(30);
    setOvBreak(0);
    setOvThuMode('half');
    setOvThuEnd('12:00');
    setOvFridayOff(true);
    setOvError('');
  };

  const startEditOv = (ov: ShiftScheduleOverride) => {
    setEditOvId(ov.id);
    setOvTitle(ov.title);
    setOvFrom(ov.date_from);
    setOvTo(ov.date_to);
    setOvScope(ov.scope);
    setOvTargetId(ov.target_id);
    setOvStart(ov.start_time);
    setOvEnd(ov.end_time);
    setOvGrace(ov.grace_minutes);
    setOvEarlyGrace(ov.early_grace_minutes ?? 0);
    setOvOt(ov.min_overtime_minutes);
    setOvBreak(ov.break_minutes);
    setOvThuMode(ov.thursday_mode);
    setOvThuEnd(ov.thursday_end_time);
    setOvFridayOff(ov.friday_off);
    setOvError('');
  };

  const submitOv = async (e: FormEvent) => {
    e.preventDefault();
    if (!ovTitle.trim()) {
      setOvError('عنوان بازه ساعت کاری را وارد کنید (مثلاً ساعت کاری تابستانی).');
      return;
    }
    if (ovTo < ovFrom) {
      setOvError('تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.');
      return;
    }
    if (ovScope !== 'all' && !ovTargetId) {
      setOvError(ovScope === 'group' ? 'گروه کاری هدف را انتخاب کنید.' : 'شیفت هدف را انتخاب کنید.');
      return;
    }
    setOvError('');
    try {
      await onSaveScheduleOverride({
        id: editOvId || undefined,
        title: ovTitle.trim(),
        date_from: ovFrom,
        date_to: ovTo,
        scope: ovScope,
        target_id: ovScope === 'all' ? 0 : ovTargetId,
        start_time: ovStart,
        end_time: ovEnd,
        grace_minutes: ovGrace,
        early_grace_minutes: ovEarlyGrace,
        min_overtime_minutes: ovOt,
        break_minutes: ovBreak,
        thursday_mode: ovThuMode,
        thursday_end_time: ovThuEnd,
        friday_off: ovFridayOff,
      });
      resetOvForm();
    } catch (err) {
      setOvError(err instanceof Error ? err.message : 'خطا در ذخیره بازه ساعت کاری');
    }
  };

  const shiftMap = new Map(shifts.map((s) => [s.id, s]));
  const groupMap = new Map(groups.map((g) => [g.id, g]));

  return (
    <div className="space-y-6">
      {/* Work Groups Section */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <Users className="h-5 w-5 text-blue-700" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">مدیریت گروه‌های کاری</h2>
            <p className="text-xs text-slate-500">
              دسته‌بندی پرسنل و تخصیص شیفت کاری پیش‌فرض به هر گروه
            </p>
          </div>
        </div>

        <form onSubmit={submitGroup} className="p-6 border-b border-slate-100 bg-slate-50/50 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="group-name-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                نام گروه کاری *
              </label>
              <input
                id="group-name-input"
                type="text"
                value={gName}
                onChange={(e) => setGName(e.target.value)}
                placeholder="مثلاً انبار و لجستیک"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="group-shift-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                شیفت کاری پیش‌فرض
              </label>
              <select
                id="group-shift-select"
                value={gShiftId}
                onChange={(e) => setGShiftId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value={0}>بدون شیفت پیش‌فرض</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.start_time} تا {s.end_time})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="group-desc-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                توضیحات
              </label>
              <input
                id="group-desc-input"
                type="text"
                value={gDesc}
                onChange={(e) => setGDesc(e.target.value)}
                placeholder="واحدها یا وظایف گروه"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">رنگ مشخصه نمودار</span>
              <div className="flex items-center gap-2 pt-1">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`انتخاب رنگ ${c}`}
                    onClick={() => setGColor(c)}
                    style={{ backgroundColor: c }}
                    className={`h-7 w-7 rounded-lg transition-transform ${
                      gColor === c ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : 'opacity-80 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {gError && <p className="text-xs text-rose-700 font-medium">{gError}</p>}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              {editGroupId ? 'ذخیره ویرایش گروه' : 'افزودن گروه کاری'}
            </button>
            {editGroupId && (
              <button
                type="button"
                onClick={resetGroupForm}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                انصراف
              </button>
            )}
          </div>
        </form>

        <div className="overflow-x-auto table-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="px-6 py-3 text-right font-semibold">نام گروه</th>
                <th className="px-4 py-3 text-right font-semibold">شیفت پیش‌فرض</th>
                <th className="px-4 py-3 text-center font-semibold">تعداد اعضا</th>
                <th className="px-4 py-3 text-right font-semibold">توضیحات</th>
                <th className="px-6 py-3 text-center font-semibold">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {groups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-slate-500">
                    هنوز گروه کاری تعریف نشده است. از فرم بالا اولین گروه را ایجاد کنید.
                  </td>
                </tr>
              ) : (
                groups.map((g) => {
                  const count = employees.filter((e) => e.group_id === g.id).length;
                  const sh = shiftMap.get(g.default_shift_id);
                  return (
                    <tr key={g.id} className="hover:bg-slate-50/80">
                      <td className="px-6 py-3 font-semibold text-slate-900 whitespace-nowrap">
                        {g.name}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                        {sh ? (
                          <span>
                            {sh.name}{' '}
                            <span className="text-slate-500 tabular-nums">
                              ({sh.start_time} تا {sh.end_time})
                            </span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums font-medium">{count} نفر</td>
                      <td className="px-4 py-3 text-slate-600">{g.description || '—'}</td>
                      <td className="px-6 py-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditGroup(g)}
                            aria-label={`ویرایش گروه ${g.name}`}
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGroup(g)}
                            aria-label={`حذف گروه ${g.name}`}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Shifts & Workday Start/End Hours */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <Clock className="h-5 w-5 text-blue-700" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">تنظیم شیفت‌ها و ساعت شروع و پایان روز کاری</h2>
            <p className="text-xs text-slate-500">
              تعریف ساعت ورود، ساعت خروج، فرجه تأخیر، حداقل اضافه‌کاری و وضعیت پنج‌شنبه و جمعه
            </p>
          </div>
        </div>

        <form onSubmit={submitShift} className="p-6 border-b border-slate-100 bg-slate-50/50 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="shift-name-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                نام شیفت *
              </label>
              <input
                id="shift-name-input"
                type="text"
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder="مثلاً شیفت صبح کارگاه"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="shift-start-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                ساعت شروع روز کاری *
              </label>
              <input
                id="shift-start-input"
                type="time"
                value={sStart}
                onChange={(e) => setSStart(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="shift-end-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                ساعت پایان روز کاری *
              </label>
              <input
                id="shift-end-input"
                type="time"
                value={sEnd}
                onChange={(e) => setSEnd(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="shift-grace-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                فرجه تأخیر (دقیقه)
              </label>
              <input
                id="shift-grace-input"
                type="number"
                min={0}
                max={180}
                value={sGrace}
                onChange={(e) => setSGrace(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="shift-early-grace-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                فرجه تعجیل (دقیقه)
              </label>
              <input
                id="shift-early-grace-input"
                type="number"
                min={0}
                max={180}
                value={sEarlyGrace}
                onChange={(e) => setSEarlyGrace(Math.max(0, Number(e.target.value)))}
                title="خروج از ساعت پایان شیفت تا این تعداد دقیقه به‌عنوان تعجیل محساب نمی‌شود"
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="shift-ot-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                حداقل اضافه‌کاری (دقیقه)
              </label>
              <input
                id="shift-ot-input"
                type="number"
                min={0}
                max={240}
                value={sOt}
                onChange={(e) => setSOt(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="shift-break-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                کسر استراحت ناهار (دقیقه)
              </label>
              <input
                id="shift-break-input"
                type="number"
                min={0}
                max={180}
                value={sBreak}
                onChange={(e) => setSBreak(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="shift-thu-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                وضعیت پنج‌شنبه
              </label>
              <select
                id="shift-thu-select"
                value={sThuMode}
                onChange={(e) => setSThuMode(e.target.value as ThursdayMode)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="work">روز کاری کامل</option>
                <option value="half">نیمه‌وقت</option>
                <option value="off">تعطیل</option>
              </select>
            </div>

            {sThuMode === 'half' ? (
              <div>
                <label htmlFor="shift-thu-end-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                  ساعت پایان پنج‌شنبه
                </label>
                <input
                  id="shift-thu-end-input"
                  type="time"
                  value={sThuEnd}
                  onChange={(e) => setSThuEnd(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            ) : (
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sFridayOff}
                    onChange={(e) => setSFridayOff(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span className="text-sm text-slate-700 font-medium">جمعه تعطیل است</span>
                </label>
              </div>
            )}
          </div>

          {sThuMode === 'half' && (
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sFridayOff}
                onChange={(e) => setSFridayOff(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span className="text-xs text-slate-700 font-medium">جمعه تعطیل هفتگی است</span>
            </label>
          )}

          {sError && <p className="text-xs text-rose-700 font-medium">{sError}</p>}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              {editShiftId ? 'ذخیره ویرایش شیفت' : 'افزودن شیفت کاری'}
            </button>
            {editShiftId && (
              <button
                type="button"
                onClick={resetShiftForm}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                انصراف
              </button>
            )}
          </div>
        </form>

        <div className="overflow-x-auto table-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="px-6 py-3 text-right font-semibold">نام شیفت</th>
                <th className="px-4 py-3 text-center font-semibold">شروع تا پایان</th>
                <th className="px-4 py-3 text-center font-semibold">فرجه تأخیر</th>
                <th className="px-4 py-3 text-center font-semibold">فرجه تعجیل</th>
                <th className="px-4 py-3 text-center font-semibold">حداقل اضافه‌کاری</th>
                <th className="px-4 py-3 text-center font-semibold">کسر استراحت</th>
                <th className="px-4 py-3 text-center font-semibold">پنج‌شنبه</th>
                <th className="px-4 py-3 text-center font-semibold">جمعه</th>
                <th className="px-6 py-3 text-center font-semibold">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shifts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-10 text-center text-slate-500">
                    هنوز شیفت کاری تعریف نشده است. از فرم بالا ساعت شروع و پایان روز کاری را ثبت کنید.
                  </td>
                </tr>
              ) : (
                shifts.map((sh) => (
                  <tr key={sh.id} className="hover:bg-slate-50/80">
                    <td className="px-6 py-3 font-semibold text-slate-900 whitespace-nowrap">
                      {sh.name}
                    </td>
                    <td className="px-4 py-3 text-center font-mono tabular-nums font-medium text-slate-800 whitespace-nowrap">
                      {sh.start_time} تا {sh.end_time}
                    </td>
                    <td className="px-4 py-3 text-center tabular-nums">{sh.grace_minutes} دقیقه</td>
                    <td className="px-4 py-3 text-center tabular-nums">{sh.early_grace_minutes ?? 0} دقیقه</td>
                    <td className="px-4 py-3 text-center tabular-nums">
                      {sh.min_overtime_minutes} دقیقه
                    </td>
                    <td className="px-4 py-3 text-center tabular-nums">{sh.break_minutes} دقیقه</td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      {sh.thursday_mode === 'off'
                        ? 'تعطیل'
                        : sh.thursday_mode === 'half'
                        ? `نیمه‌وقت (تا ${sh.thursday_end_time})`
                        : 'کاری کامل'}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      {sh.friday_off ? 'تعطیل' : 'کاری'}
                    </td>
                    <td className="px-6 py-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditShift(sh)}
                          aria-label={`ویرایش شیفت ${sh.name}`}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteShift(sh)}
                          aria-label={`حذف شیفت ${sh.name}`}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Effective-Dated / Seasonal Schedule Overrides */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <CalendarRange className="h-5 w-5 text-blue-700" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              تقویم تغییر ساعت کاری (فصلی یا بازه زمانی موقت)
            </h2>
            <p className="text-xs text-slate-500">
              برای مثال تعریف ساعت ۸ تا ۱۳ در یک بازه سه‌ماهه و ساعت ۷ تا ۱۴ در بازه بعدی — گزارش‌ها به‌صورت خودکار برای هر تاریخ از ساعت کاری همان بازه استفاده می‌کنند.
            </p>
          </div>
        </div>

        <form onSubmit={submitOv} className="p-6 border-b border-slate-100 bg-slate-50/50 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="lg:col-span-2">
              <label htmlFor="ov-title-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                عنوان بازه *
              </label>
              <input
                id="ov-title-input"
                type="text"
                value={ovTitle}
                onChange={(e) => setOvTitle(e.target.value)}
                placeholder="مثلاً ساعت کاری سه‌ماهه اول (۸ تا ۱۳)"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <JalaliDatePicker
              id="ov-date-from"
              label="از تاریخ (شمسی) *"
              value={ovFrom}
              onChange={setOvFrom}
            />

            <JalaliDatePicker
              id="ov-date-to"
              label="تا تاریخ (شمسی) *"
              value={ovTo}
              onChange={setOvTo}
            />

            <div>
              <label htmlFor="ov-scope-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                محدوده اعمال
              </label>
              <select
                id="ov-scope-select"
                value={ovScope}
                onChange={(e) => {
                  const next = e.target.value as ScheduleOverrideScope;
                  setOvScope(next);
                  if (next === 'group') setOvTargetId(groups[0]?.id || 0);
                  else if (next === 'shift') setOvTargetId(shifts[0]?.id || 0);
                  else setOvTargetId(0);
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">همه پرسنل و شیفت‌ها</option>
                <option value="group">یک گروه کاری خاص</option>
                <option value="shift">یک شیفت خاص</option>
              </select>
            </div>

            {ovScope === 'group' && (
              <div>
                <label htmlFor="ov-target-group" className="block text-xs font-medium text-slate-700 mb-1.5">
                  گروه کاری هدف
                </label>
                <select
                  id="ov-target-group"
                  value={ovTargetId}
                  onChange={(e) => setOvTargetId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {groups.length === 0 ? (
                    <option value={0}>ابتدا گروه تعریف کنید</option>
                  ) : (
                    groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {ovScope === 'shift' && (
              <div>
                <label htmlFor="ov-target-shift" className="block text-xs font-medium text-slate-700 mb-1.5">
                  شیفت هدف
                </label>
                <select
                  id="ov-target-shift"
                  value={ovTargetId}
                  onChange={(e) => setOvTargetId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {shifts.length === 0 ? (
                    <option value={0}>ابتدا شیفت تعریف کنید</option>
                  ) : (
                    shifts.map((sh) => (
                      <option key={sh.id} value={sh.id}>
                        {sh.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="ov-start-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                ساعت شروع در این بازه *
              </label>
              <input
                id="ov-start-input"
                type="time"
                value={ovStart}
                onChange={(e) => setOvStart(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="ov-end-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                ساعت پایان در این بازه *
              </label>
              <input
                id="ov-end-input"
                type="time"
                value={ovEnd}
                onChange={(e) => setOvEnd(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="ov-grace-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                فرجه تأخیر (دقیقه)
              </label>
              <input
                id="ov-grace-input"
                type="number"
                min={0}
                max={180}
                value={ovGrace}
                onChange={(e) => setOvGrace(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="ov-early-grace-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                فرجه تعجیل (دقیقه)
              </label>
              <input
                id="ov-early-grace-input"
                type="number"
                min={0}
                max={180}
                value={ovEarlyGrace}
                onChange={(e) => setOvEarlyGrace(Math.max(0, Number(e.target.value)))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="ov-ot-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                حداقل اضافه‌کاری (دقیقه)
              </label>
              <input
                id="ov-ot-input"
                type="number"
                min={0}
                max={240}
                value={ovOt}
                onChange={(e) => setOvOt(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="ov-break-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                کسر استراحت (دقیقه)
              </label>
              <input
                id="ov-break-input"
                type="number"
                min={0}
                max={180}
                value={ovBreak}
                onChange={(e) => setOvBreak(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="ov-thu-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                وضعیت پنج‌شنبه
              </label>
              <select
                id="ov-thu-select"
                value={ovThuMode}
                onChange={(e) => setOvThuMode(e.target.value as ThursdayMode)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="work">روز کاری کامل</option>
                <option value="half">نیمه‌وقت</option>
                <option value="off">تعطیل</option>
              </select>
            </div>

            {ovThuMode === 'half' && (
              <div>
                <label htmlFor="ov-thu-end" className="block text-xs font-medium text-slate-700 mb-1.5">
                  ساعت پایان پنج‌شنبه
                </label>
                <input
                  id="ov-thu-end"
                  type="time"
                  value={ovThuEnd}
                  onChange={(e) => setOvThuEnd(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={ovFridayOff}
              onChange={(e) => setOvFridayOff(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span className="text-xs text-slate-700 font-medium">جمعه تعطیل هفتگی است</span>
          </label>

          {ovError && <p className="text-xs text-rose-700 font-medium">{ovError}</p>}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              {editOvId ? 'ذخیره ویرایش بازه' : 'ثبت بازه ساعت کاری'}
            </button>
            {editOvId && (
              <button
                type="button"
                onClick={resetOvForm}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                انصراف
              </button>
            )}
          </div>
        </form>

        <div className="overflow-x-auto table-scroll">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="px-6 py-3 text-right font-semibold">عنوان بازه</th>
                <th className="px-4 py-3 text-center font-semibold">بازه تاریخ شمسی</th>
                <th className="px-4 py-3 text-center font-semibold">محدوده اعمال</th>
                <th className="px-4 py-3 text-center font-semibold">ساعت کاری</th>
                <th className="px-4 py-3 text-center font-semibold">پنج‌شنبه</th>
                <th className="px-4 py-3 text-center font-semibold">وضعیت</th>
                <th className="px-6 py-3 text-center font-semibold">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scheduleOverrides.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-slate-500">
                    هنوز بازه ساعت کاری موقت یا فصلی تعریف نشده است. بدون تعریف بازه، ساعت پیش‌فرض هر شیفت اعمال می‌شود.
                  </td>
                </tr>
              ) : (
                [...scheduleOverrides]
                  .sort((a, b) => b.date_from.localeCompare(a.date_from))
                  .map((ov) => {
                    const scopeText =
                      ov.scope === 'all'
                        ? 'همه پرسنل'
                        : ov.scope === 'group'
                        ? `گروه: ${groupMap.get(ov.target_id)?.name || ov.target_id}`
                        : `شیفت: ${shiftMap.get(ov.target_id)?.name || ov.target_id}`;
                    const state =
                      todayIso >= ov.date_from && todayIso <= ov.date_to
                        ? 'active'
                        : todayIso < ov.date_from
                        ? 'upcoming'
                        : 'past';
                    return (
                      <tr key={ov.id} className="hover:bg-slate-50/80">
                        <td className="px-6 py-3 font-semibold text-slate-900 whitespace-nowrap">
                          {ov.title}
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums whitespace-nowrap text-slate-700">
                          {gregorianToJalali(ov.date_from)} تا {gregorianToJalali(ov.date_to)}
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap text-slate-700">
                          {scopeText}
                        </td>
                        <td className="px-4 py-3 text-center font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {ov.start_time} تا {ov.end_time}
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap text-slate-600">
                          {ov.thursday_mode === 'off'
                            ? 'تعطیل'
                            : ov.thursday_mode === 'half'
                            ? `نیمه‌وقت (تا ${ov.thursday_end_time})`
                            : 'کاری کامل'}
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 border rounded text-[11px] font-medium ${
                              state === 'active'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : state === 'upcoming'
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {state === 'active' ? 'فعال امروز' : state === 'upcoming' ? 'آینده' : 'گذشته'}
                          </span>
                        </td>
                        <td className="px-6 py-3">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditOv(ov)}
                              aria-label={`ویرایش بازه ${ov.title}`}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteScheduleOverride(ov)}
                              aria-label={`حذف بازه ${ov.title}`}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
