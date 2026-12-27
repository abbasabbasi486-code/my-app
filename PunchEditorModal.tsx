import React, { useEffect, useState } from 'react';
import { Clock, Edit3, Plus, Save, Trash2, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../lib/api';
import { toPersianDigits } from '../lib/jalali';
import type { PunchLog } from '../lib/types';

export interface PunchEditorTarget {
  emp_id: string;
  emp_name: string;
  date: string; // YYYY-MM-DD
  jalali_date: string;
}

interface PunchEditorModalProps {
  target: PunchEditorTarget | null;
  onClose: () => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}

const PUNCH_STATE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'ورود (۰)' },
  { value: 1, label: 'خروج (۱)' },
  { value: 2, label: 'خروج مرخصی (۲)' },
  { value: 3, label: 'ورود مرخصی (۳)' },
  { value: 4, label: 'خروج مأموریت (۴)' },
  { value: 5, label: 'بازگشت مأموریت (۵)' },
  { value: 255, label: 'نامشخص / وضعیت ۲۵۵' },
];

const SOURCE_LABELS: Record<PunchLog['source'], string> = {
  device: 'دستگاه',
  usb: 'فایل فلش',
  manual: 'ویرایش/دستی',
};

function getStateLabel(code?: number): string {
  if (code === undefined || code === null) return 'خودکار';
  return PUNCH_STATE_OPTIONS.find((o) => o.value === code)?.label || `کد ${toPersianDigits(code)}`;
}

export function PunchEditorModal({ target, onClose, onChanged, onError }: PunchEditorModalProps) {
  const [logs, setLogs] = useState<PunchLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTime, setEditTime] = useState('');
  const [editState, setEditState] = useState<string>('0');

  const [newTime, setNewTime] = useState('08:00');
  const [newState, setNewState] = useState<string>('0');
  const [adding, setAdding] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadDayLogs = async (empId: string, date: string) => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await api.getLogsForDay(empId, date);
      setLogs(res.logs || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در دریافت ترددهای روز';
      setStatusMsg({ kind: 'err', text: msg });
      onError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!target) return;
    setEditingId(null);
    setConfirmDeleteId(null);
    setStatusMsg(null);
    void loadDayLogs(target.emp_id, target.date);
  }, [target?.emp_id, target?.date]);

  if (!target) return null;

  const startEdit = (log: PunchLog) => {
    setEditingId(log.id);
    setConfirmDeleteId(null);
    setEditTime((log.punch_time || '').slice(0, 5));
    setEditState(log.punch_state !== undefined && log.punch_state !== null ? String(log.punch_state) : '0');
  };

  const handleSaveEdit = async (logId: number) => {
    if (!/^\d{2}:\d{2}(:\d{2})?$/.test(editTime.trim())) {
      setStatusMsg({ kind: 'err', text: 'فرمت ساعت معتبر نیست (مثال: ۰۸:۱۵).' });
      return;
    }
    setSavingId(logId);
    setStatusMsg(null);
    try {
      const res = await api.updateManualPunch(logId, {
        time: editTime.trim(),
        punch_state: Number(editState),
      });
      setEditingId(null);
      await loadDayLogs(target.emp_id, target.date);
      setStatusMsg({ kind: 'ok', text: res.message || 'تردد با موفقیت ویرایش شد.' });
      onChanged(res.message || 'تردد با موفقیت ویرایش شد.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ویرایش تردد';
      setStatusMsg({ kind: 'err', text: msg });
      onError(msg);
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (logId: number) => {
    setDeletingId(logId);
    setStatusMsg(null);
    try {
      const res = await api.deleteManualPunch(logId);
      setConfirmDeleteId(null);
      if (editingId === logId) setEditingId(null);
      await loadDayLogs(target.emp_id, target.date);
      setStatusMsg({ kind: 'ok', text: res.message || 'تردد حذف شد.' });
      onChanged(res.message || 'تردد حذف شد.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در حذف تردد';
      setStatusMsg({ kind: 'err', text: msg });
      onError(msg);
    } finally {
      setDeletingId(null);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{2}:\d{2}(:\d{2})?$/.test(newTime.trim())) {
      setStatusMsg({ kind: 'err', text: 'فرمت ساعت معتبر نیست.' });
      return;
    }
    setAdding(true);
    setStatusMsg(null);
    try {
      const res = await api.addManualPunch({
        emp_id: target.emp_id,
        date: target.date,
        time: newTime.trim(),
        punch_state: Number(newState),
      });
      await loadDayLogs(target.emp_id, target.date);
      setStatusMsg({ kind: 'ok', text: res.message || 'تردد جدید ثبت شد.' });
      onChanged(res.message || 'تردد جدید ثبت شد.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ثبت تردد جدید';
      setStatusMsg({ kind: 'err', text: msg });
      onError(msg);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ویرایش دستی تردد"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in-95">
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-sm truncate">
                ویرایش دستی تردد — {target.emp_name} ({toPersianDigits(target.emp_id)})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                تاریخ: <span className="font-semibold text-slate-700">{toPersianDigits(target.jalali_date)}</span>
                {' · '}امکان اصلاح ساعت، تغییر نوع (ورود/خروج)، حذف تردد تکراری یا افزودن ساعت جاافتاده
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره ویرایش تردد"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {statusMsg && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 border ${
                statusMsg.kind === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {statusMsg.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Existing punches */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-700">
                ترددهای ثبت‌شده در این روز ({toPersianDigits(logs.length)})
              </h4>
            </div>

            {loading ? (
              <div className="py-8 text-center text-xs text-slate-400">در حال بارگذاری ترددها...</div>
            ) : logs.length === 0 ? (
              <div className="py-6 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                هیچ ترددی در این تاریخ ثبت نشده است. می‌توانید از بخش پایین ساعت ورود یا خروج را دستی ثبت کنید.
              </div>
            ) : (
              <div className="space-y-2">
                {logs.map((log) => {
                  const isEditing = editingId === log.id;
                  const isConfirmDelete = confirmDeleteId === log.id;
                  return (
                    <div
                      key={log.id}
                      className={`rounded-xl border p-3 transition ${
                        isEditing ? 'border-blue-300 bg-blue-50/50' : 'border-slate-200 bg-white'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex flex-wrap items-end gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">ساعت</label>
                            <input
                              type="time"
                              value={editTime}
                              onChange={(e) => setEditTime(e.target.value)}
                              className="px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                          </div>
                          <div className="flex-1 min-w-[160px]">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">نوع / وضعیت</label>
                            <select
                              value={editState}
                              onChange={(e) => setEditState(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            >
                              {PUNCH_STATE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(log.id)}
                              disabled={savingId === log.id}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                              {savingId === log.id ? 'ذخیره...' : 'ذخیره'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200 cursor-pointer"
                            >
                              انصراف
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-sm font-bold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-lg">
                              {toPersianDigits((log.punch_time || '').slice(0, 5))}
                            </span>
                            <div className="text-xs space-x-2 space-x-reverse">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md font-medium border ${
                                  log.punch_state === 0
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : log.punch_state === 1
                                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                                      : log.punch_state === 255
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : 'bg-slate-50 text-slate-700 border-slate-200'
                                }`}
                              >
                                {getStateLabel(log.punch_state)}
                              </span>
                              <span className="text-slate-400">
                                منبع: {SOURCE_LABELS[log.source] || log.source}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {isConfirmDelete ? (
                              <>
                                <span className="text-[11px] text-rose-700 font-medium ml-1">حذف شود؟</span>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(log.id)}
                                  disabled={deletingId === log.id}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-medium hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                                >
                                  {deletingId === log.id ? '...' : 'بله، حذف'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] hover:bg-slate-200 cursor-pointer"
                                >
                                  خیر
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEdit(log)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-medium hover:bg-blue-100 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  اصلاح
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(log.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  حذف
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add new manual punch */}
          <form
            onSubmit={handleAdd}
            className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3"
          >
            <h4 className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4" />
              افزودن ساعت تردد جدید (فراموش‌شده)
            </h4>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">ساعت تردد</label>
                <input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  required
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <div className="flex-1 min-w-[180px]">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">نوع تردد</label>
                <select
                  value={newState}
                  onChange={(e) => setNewState(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  {PUNCH_STATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={adding}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {adding ? 'در حال ثبت...' : 'افزودن تردد'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
