import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { ChangeEvent, useRef, useState } from 'react';
import { api, LeaveExcelCommitResponse, LeaveExcelPreviewResponse } from '../lib/api';
import { gregorianToJalali, toPersianDigits } from '../lib/jalali';
import { LeaveType } from '../lib/types';

interface LeaveExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (result: LeaveExcelCommitResponse) => Promise<void>;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('خواندن فایل اکسل با خطا مواجه شد.'));
    reader.readAsDataURL(file);
  });
}

function categoryBadgeClasses(cat: LeaveExcelPreviewResponse['detectedCategory']): string {
  if (cat === 'mission') return 'bg-violet-50 border-violet-200 text-violet-800';
  if (cat === 'daily') return 'bg-sky-50 border-sky-200 text-sky-800';
  if (cat === 'mixed') return 'bg-amber-50 border-amber-200 text-amber-800';
  return 'bg-emerald-50 border-emerald-200 text-emerald-800';
}

function rowTypeBadgeClasses(type: LeaveType): string {
  if (type === 'مأموریت') return 'bg-violet-50 border-violet-200 text-violet-700';
  if (type === 'مرخصی روزانه') return 'bg-sky-50 border-sky-200 text-sky-700';
  return 'bg-emerald-50 border-emerald-200 text-emerald-700';
}

export function LeaveExcelImportModal({ open, onClose, onImported }: LeaveExcelImportModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileBase64, setFileBase64] = useState('');
  const [approvedOnly, setApprovedOnly] = useState(true);
  const [createMissingEmployees, setCreateMissingEmployees] = useState(true);
  const [overrideType, setOverrideType] = useState<'' | LeaveType>('');
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<LeaveExcelPreviewResponse | null>(null);

  if (!open) return null;

  const loadPreview = async (
    base64: string,
    name: string,
    onlyApproved: boolean,
    createMissing: boolean,
    override: '' | LeaveType
  ) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.importLeavesExcelPreview({
        fileBase64: base64,
        fileName: name,
        approvedOnly: onlyApproved,
        createMissingEmployees: createMissing,
        overrideType: override || undefined,
      });
      setPreview(res);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : 'خطا در تحلیل فایل اکسل.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const b64 = await fileToBase64(file);
      setFileName(file.name);
      setFileBase64(b64);
      await loadPreview(b64, file.name, approvedOnly, createMissingEmployees, overrideType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خواندن فایل ممکن نشد.');
    }
  };

  const handleToggleApprovedOnly = async (next: boolean) => {
    setApprovedOnly(next);
    if (fileBase64) {
      await loadPreview(fileBase64, fileName, next, createMissingEmployees, overrideType);
    }
  };

  const handleToggleCreateMissing = async (next: boolean) => {
    setCreateMissingEmployees(next);
    if (fileBase64) {
      await loadPreview(fileBase64, fileName, approvedOnly, next, overrideType);
    }
  };

  const handleChangeOverride = async (next: '' | LeaveType) => {
    setOverrideType(next);
    if (fileBase64) {
      await loadPreview(fileBase64, fileName, approvedOnly, createMissingEmployees, next);
    }
  };

  const handleCommit = async () => {
    if (!fileBase64 || !preview || preview.readyCount === 0) return;
    setCommitting(true);
    setError('');
    try {
      const res = await api.importLeavesExcelCommit({
        fileBase64,
        fileName,
        approvedOnly,
        createMissingEmployees,
        overrideType: overrideType || undefined,
      });
      await onImported(res);
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت مرخصی‌ها و مأموریت‌ها انجام نشد.');
    } finally {
      setCommitting(false);
    }
  };

  const resetAndClose = () => {
    setFileName('');
    setFileBase64('');
    setOverrideType('');
    setPreview(null);
    setError('');
    onClose();
  };

  const isHourlyOnly = preview?.detectedCategory === 'hourly';
  const isRangeOnly =
    preview?.detectedCategory === 'daily' || preview?.detectedCategory === 'mission';
  const colSpanCount = isHourlyOnly || isRangeOnly ? 9 : 8;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-excel-import-title"
    >
      <div className="w-full max-w-5xl max-h-[90vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="h-5 w-5 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <h3 id="leave-excel-import-title" className="text-sm font-bold text-slate-900 truncate">
                ورود گروهی مرخصی ساعتی، روزانه و مأموریت از فایل اکسل (xls / xlsx / csv)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                تشخیص خودکار نوع گزارش (مرخصی کمتر از یک روز، مرخصی روزانه، مأموریت) و تطبیق وضعیت تأیید / عدم تأیید
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="بستن"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* File picker & options */}
          <div className="flex flex-col gap-3 p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xls,.xlsx,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={loading || committing}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {loading ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {fileName ? 'انتخاب فایل دیگر' : 'انتخاب فایل اکسل (.xls / .xlsx)'}
                </button>
                {fileName ? (
                  <span className="text-xs font-medium text-slate-700 truncate" dir="ltr">
                    {fileName}
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">
                    فایل را انتخاب کنید تا نوع آن به‌صورت خودکار تشخیص داده شده و پیش‌نمایش نمایش داده شود.
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <label htmlFor="excel-override-type" className="text-slate-600 whitespace-nowrap">
                  نوع ثبت:
                </label>
                <select
                  id="excel-override-type"
                  value={overrideType}
                  onChange={(e) => handleChangeOverride(e.target.value as '' | LeaveType)}
                  disabled={loading || committing}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="">تشخیص خودکار</option>
                  <option value="مرخصی ساعتی">مرخصی ساعتی</option>
                  <option value="مرخصی روزانه">مرخصی روزانه</option>
                  <option value="مأموریت">مأموریت</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 pt-2 border-t border-slate-200/70">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={approvedOnly}
                  onChange={(e) => handleToggleApprovedOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                فقط موارد «تایید نهایی» (ردیف‌های «عدم تایید» و «در حال بررسی» رد می‌شوند)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={createMissingEmployees}
                  onChange={(e) => handleToggleCreateMissing(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                ایجاد خودکار پرسنل جدید (در صورت نبود کد پرسنلی)
              </label>
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {preview && (
            <>
              {/* Auto-detected Report Type Banner */}
              <div
                className={`px-4 py-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${categoryBadgeClasses(
                  preview.detectedCategory
                )}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">
                    نوع گزارش {overrideType ? 'انتخاب‌شده' : 'تشخیص‌داده‌شده'}: {preview.detectedLabel}
                  </span>
                  {preview.title && (
                    <span className="text-[11px] opacity-80 truncate max-w-md">
                      ({toPersianDigits(preview.title)})
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 tabular-nums text-[11px]">
                  {preview.hourlyCount > 0 && (
                    <span>ساعتی: {toPersianDigits(preview.hourlyCount)}</span>
                  )}
                  {preview.dailyCount > 0 && (
                    <span>روزانه: {toPersianDigits(preview.dailyCount)}</span>
                  )}
                  {preview.missionCount > 0 && (
                    <span>مأموریت: {toPersianDigits(preview.missionCount)}</span>
                  )}
                </div>
              </div>

              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                <div className="p-3 rounded-xl border border-slate-200 bg-white">
                  <div className="text-[11px] text-slate-500">کل ردیف‌های یکتا</div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {toPersianDigits(preview.totalParsed)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/70">
                  <div className="text-[11px] text-emerald-700">آماده ثبت</div>
                  <div className="text-base font-bold text-emerald-800 tabular-nums mt-0.5">
                    {toPersianDigits(preview.readyCount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/70">
                  <div className="text-[11px] text-sky-700">تایید نهایی</div>
                  <div className="text-base font-bold text-sky-800 tabular-nums mt-0.5">
                    {toPersianDigits(preview.approvedCount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70">
                  <div className="text-[11px] text-amber-700">در حال بررسی / عدم تایید</div>
                  <div className="text-base font-bold text-amber-800 tabular-nums mt-0.5">
                    {toPersianDigits(preview.pendingCount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">تکراری (ردشده)</div>
                  <div className="text-base font-bold text-slate-700 tabular-nums mt-0.5">
                    {toPersianDigits(preview.duplicateDbCount + preview.duplicateInFileCount)}
                  </div>
                </div>
              </div>

              {preview.missingEmployeesCount > 0 && createMissingEmployees && (
                <div className="px-3.5 py-2.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900">
                  {toPersianDigits(preview.missingEmployeesCount)} کد پرسنلی جدید در فایل وجود دارد که هنگام ثبت، با نام «درخواست‌کننده» به‌صورت خودکار به لیست پرسنل اضافه می‌شوند.
                </div>
              )}

              {preview.warnings.length > 0 && (
                <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                  <div className="font-bold">هشدارهای خواندن فایل:</div>
                  <ul className="list-disc pr-4 space-y-0.5">
                    {preview.warnings.slice(0, 6).map((w, idx) => (
                      <li key={idx}>{toPersianDigits(w)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-[38vh] table-scroll">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-600">
                      {isHourlyOnly ? (
                        <tr>
                          <th className="px-3 py-2.5 text-center font-semibold">ردیف</th>
                          <th className="px-3 py-2.5 text-right font-semibold">کد پرسنلی</th>
                          <th className="px-3 py-2.5 text-right font-semibold">درخواست‌کننده</th>
                          <th className="px-3 py-2.5 text-center font-semibold">تاریخ استفاده</th>
                          <th className="px-3 py-2.5 text-center font-semibold">از ساعت</th>
                          <th className="px-3 py-2.5 text-center font-semibold">تا ساعت</th>
                          <th className="px-3 py-2.5 text-center font-semibold">مدت</th>
                          <th className="px-3 py-2.5 text-right font-semibold">وضعیت فایل</th>
                          <th className="px-3 py-2.5 text-center font-semibold">نتیجه</th>
                        </tr>
                      ) : isRangeOnly ? (
                        <tr>
                          <th className="px-3 py-2.5 text-center font-semibold">ردیف</th>
                          <th className="px-3 py-2.5 text-right font-semibold">کد پرسنلی</th>
                          <th className="px-3 py-2.5 text-right font-semibold">درخواست‌کننده</th>
                          <th className="px-3 py-2.5 text-center font-semibold">نوع</th>
                          <th className="px-3 py-2.5 text-center font-semibold">از تاریخ</th>
                          <th className="px-3 py-2.5 text-center font-semibold">تا تاریخ</th>
                          <th className="px-3 py-2.5 text-center font-semibold">تعداد روز</th>
                          <th className="px-3 py-2.5 text-right font-semibold">وضعیت فایل</th>
                          <th className="px-3 py-2.5 text-center font-semibold">نتیجه</th>
                        </tr>
                      ) : (
                        <tr>
                          <th className="px-3 py-2.5 text-center font-semibold">ردیف</th>
                          <th className="px-3 py-2.5 text-right font-semibold">کد پرسنلی</th>
                          <th className="px-3 py-2.5 text-right font-semibold">درخواست‌کننده</th>
                          <th className="px-3 py-2.5 text-center font-semibold">نوع ثبت</th>
                          <th className="px-3 py-2.5 text-center font-semibold">تاریخ / بازه</th>
                          <th className="px-3 py-2.5 text-center font-semibold">مدت</th>
                          <th className="px-3 py-2.5 text-right font-semibold">وضعیت فایل</th>
                          <th className="px-3 py-2.5 text-center font-semibold">نتیجه</th>
                        </tr>
                      )}
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.rows.length === 0 ? (
                        <tr>
                          <td colSpan={colSpanCount} className="px-4 py-8 text-center text-slate-500">
                            ردیف قابل ثبتی در فایل پیدا نشد.
                          </td>
                        </tr>
                      ) : (
                        preview.rows.map((r, idx) => {
                          const startJalali =
                            r.use_date_jalali || gregorianToJalali(r.use_date_iso);
                          const endJalali =
                            r.date_to_jalali ||
                            (r.date_to_iso ? gregorianToJalali(r.date_to_iso) : startJalali);
                          const isRejected =
                            /عدم\s*تایید|عدم\s*تأیید|رد\s*شده|لغو/.test(r.status || '');

                          return (
                            <tr
                              key={`${r.emp_id}-${r.use_date_iso}-${r.date_to_iso}-${r.from_time}-${idx}`}
                              className={
                                r.will_import
                                  ? 'bg-white hover:bg-emerald-50/30'
                                  : 'bg-slate-50/80 text-slate-500'
                              }
                            >
                              <td className="px-3 py-2 text-center tabular-nums">
                                {toPersianDigits(r.rowNumber)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {toPersianDigits(r.emp_id)}
                                {!r.employee_exists && r.will_import && (
                                  <span className="mr-1.5 text-[10px] font-sans text-sky-700">
                                    (جدید)
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-medium">
                                {r.requester_name}
                              </td>

                              {isHourlyOnly ? (
                                <>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                                    {toPersianDigits(startJalali)}
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                                    {r.from_time ? toPersianDigits(r.from_time) : '—'}
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                                    {r.to_time ? toPersianDigits(r.to_time) : '—'}
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap font-semibold">
                                    {toPersianDigits(r.duration_text || `${r.hours} ساعت`)}
                                  </td>
                                </>
                              ) : isRangeOnly ? (
                                <>
                                  <td className="px-3 py-2 text-center whitespace-nowrap">
                                    <span
                                      className={`inline-block px-1.5 py-0.5 border rounded text-[11px] font-medium ${rowTypeBadgeClasses(
                                        r.leave_type
                                      )}`}
                                    >
                                      {r.sub_type || r.leave_type}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                                    {toPersianDigits(startJalali)}
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                                    {toPersianDigits(endJalali)}
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap font-semibold">
                                    {toPersianDigits(r.days_count || 1)} روز
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="px-3 py-2 text-center whitespace-nowrap">
                                    <span
                                      className={`inline-block px-1.5 py-0.5 border rounded text-[11px] font-medium ${rowTypeBadgeClasses(
                                        r.leave_type
                                      )}`}
                                    >
                                      {r.leave_type}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                                    {r.leave_type === 'مرخصی ساعتی' || startJalali === endJalali
                                      ? toPersianDigits(startJalali)
                                      : `${toPersianDigits(startJalali)} تا ${toPersianDigits(
                                          endJalali
                                        )}`}
                                  </td>
                                  <td className="px-3 py-2 text-center tabular-nums whitespace-nowrap font-semibold">
                                    {r.leave_type === 'مرخصی ساعتی'
                                      ? toPersianDigits(r.duration_text || `${r.hours} ساعت`)
                                      : `${toPersianDigits(r.days_count || 1)} روز`}
                                  </td>
                                </>
                              )}

                              <td
                                className="px-3 py-2 text-right max-w-[200px] truncate"
                                title={r.status}
                              >
                                {toPersianDigits(r.status)}
                              </td>
                              <td className="px-3 py-2 text-center whitespace-nowrap">
                                {r.will_import ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    آماده ثبت
                                  </span>
                                ) : r.skip_reason === 'duplicate' ? (
                                  <span className="text-[11px] text-slate-500">تکراری</span>
                                ) : isRejected ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-rose-700">
                                    <AlertTriangle className="h-3.5 w-3.5" />
                                    عدم تایید
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                                    <Clock className="h-3.5 w-3.5" />
                                    در حال بررسی
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={resetAndClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            بستن
          </button>
          <button
            type="button"
            disabled={!preview || preview.readyCount === 0 || committing || loading}
            onClick={handleCommit}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 transition-colors"
          >
            {committing && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
            {preview
              ? `ثبت ${toPersianDigits(preview.readyCount)} مورد (${preview.detectedLabel}) در سامانه`
              : 'ثبت مرخصی / مأموریت'}
          </button>
        </div>
      </div>
    </div>
  );
}
