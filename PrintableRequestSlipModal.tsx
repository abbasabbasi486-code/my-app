import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { downloadAuthenticated } from '../lib/api';
import { FileSpreadsheet, Printer, X, CheckCircle2 } from 'lucide-react';
import { gregorianToJalali, toPersianDigits } from '../lib/jalali';
import type { LeaveRequest, OfficeRequest, OfficeRequestCategory } from '../lib/types';

export type PrintableSlipData =
  | { kind: 'leave'; request: LeaveRequest }
  | { kind: 'office'; request: OfficeRequest };

interface PrintableRequestSlipModalProps {
  data: PrintableSlipData | null;
  companyName?: string;
  onClose: () => void;
}

const OFFICE_CATEGORY_LABELS: Record<OfficeRequestCategory, string> = {
  supply: 'درخواست اقلام مصرفی',
  meal: 'درخواست غذای ناهار',
  meeting: 'رزرو جلسه در سالن اجتماعات',
  vehicle: 'درخواست وسیله نقلیه',
};

const OFFICE_STATUS_LABELS: Record<OfficeRequest['status'], string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأیید شده',
  fulfilled: 'تحویل / اجرا شده',
  rejected: 'رد شده',
  cancelled: 'لغو شده',
};

const LEAVE_STATUS_LABELS: Record<LeaveRequest['status'], string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأیید شده',
  rejected: 'رد شده',
  cancelled: 'لغو شده',
};

function formatIsoDateTimeFa(iso?: string): string {
  if (!iso) return '—';
  const datePart = iso.slice(0, 10);
  const timePart = iso.length >= 16 ? iso.slice(11, 16) : '';
  const jDate = /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? gregorianToJalali(datePart) : datePart;
  return timePart ? `${toPersianDigits(jDate)} ساعت ${toPersianDigits(timePart)}` : toPersianDigits(jDate);
}

export function PrintableRequestSlipModal({
  data,
  companyName = 'اداره آموزش و پرورش',
  onClose,
}: PrintableRequestSlipModalProps) {
  if (!data) return null;

  const isLeave = data.kind === 'leave';
  const reqId = data.request.id;
  const title = isLeave
    ? data.request.leave_type === 'مأموریت'
      ? 'برگه حکم / درخواست مأموریت اداری'
      : 'برگه درخواست مرخصی'
    : `برگه ${OFFICE_CATEGORY_LABELS[data.request.category]}`;

  const statusLabel = isLeave
    ? LEAVE_STATUS_LABELS[data.request.status]
    : data.request.status === 'pending' && data.request.approval_stage === 'deputy'
    ? 'در انتظار تأیید معاون'
    : OFFICE_STATUS_LABELS[data.request.status];

  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState('');

  // While preview modal is open, isolate ONLY this slip for browser printing (single A4 page)
  useEffect(() => {
    document.body.classList.add('slip-print-active');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('slip-print-active');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const handlePrint = () => {
    window.setTimeout(() => window.print(), 40);
  };

  const handleExcelExport = async () => {
    setExportErr('');
    setExporting(true);
    try {
      await downloadAuthenticated(
        `/api/export/request-slip.xlsx?kind=${data.kind}&id=${data.request.id}`,
        `official-request-${data.request.id}.xlsx`
      );
    } catch (err) {
      setExportErr(err instanceof Error ? err.message : 'دانلود فایل اکسل ناموفق بود.');
    } finally {
      setExporting(false);
    }
  };

  const slipCard = (
        <div className="slip-single-page bg-white text-slate-900" dir="rtl">
          <div className="border-2 border-slate-800 rounded-xl p-6 space-y-5">
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-4">
              <div>
                <div className="text-xs font-medium text-slate-600">{companyName || 'سازمان / اداره'}</div>
                <h2 className="text-lg font-extrabold text-slate-900 mt-1">{title}</h2>
              </div>
              <div className="text-left text-xs space-y-1 shrink-0">
                <div>
                  <span className="text-slate-500">شماره درخواست: </span>
                  <span className="font-bold font-mono">#{toPersianDigits(reqId)}</span>
                </div>
                <div>
                  <span className="text-slate-500">تاریخ ثبت: </span>
                  <span className="font-semibold">{formatIsoDateTimeFa(data.request.created_at)}</span>
                </div>
                <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-[11px]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {statusLabel}
                </div>
              </div>
            </div>

            {/* Requester Info */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs">
              <div>
                <span className="text-slate-500 block mb-0.5">نام و نام خانوادگی</span>
                <span className="font-bold text-slate-900">{data.request.emp_name}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-0.5">کد پرسنلی</span>
                <span className="font-bold font-mono text-slate-900">{toPersianDigits(data.request.emp_id)}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-0.5">بخش / گروه کاری</span>
                <span className="font-bold text-slate-900">{data.request.group_name || '—'}</span>
              </div>
            </div>

            {/* Request Details */}
            {isLeave ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border border-slate-200 rounded-lg p-3.5">
                  <div>
                    <span className="text-slate-500 block mb-0.5">نوع درخواست</span>
                    <span className="font-bold">
                      {data.request.leave_type}
                      {data.request.leave_subtype ? ` (${data.request.leave_subtype})` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-0.5">بازه تاریخ</span>
                    <span className="font-bold">
                      {data.request.date_from === data.request.date_to
                        ? toPersianDigits(gregorianToJalali(data.request.date_from))
                        : `${toPersianDigits(gregorianToJalali(data.request.date_from))} تا ${toPersianDigits(gregorianToJalali(data.request.date_to))}`}
                    </span>
                  </div>
                  {(data.request.hours > 0 || data.request.time_from) && (
                    <div>
                      <span className="text-slate-500 block mb-0.5">ساعت / مدت</span>
                      <span className="font-bold">
                        {data.request.time_from && data.request.time_to
                          ? `${toPersianDigits(data.request.time_from)} تا ${toPersianDigits(data.request.time_to)} `
                          : ''}
                        {data.request.hours > 0 ? `(${toPersianDigits(data.request.hours)} ساعت)` : ''}
                      </span>
                    </div>
                  )}
                  {data.request.leave_type === 'مأموریت' && (
                    <>
                      <div>
                        <span className="text-slate-500 block mb-0.5">مقصد مأموریت</span>
                        <span className="font-bold">
                          {[data.request.province, data.request.city, data.request.destination]
                            .filter(Boolean)
                            .join(' — ') || '—'}
                        </span>
                      </div>
                      {data.request.letter_number && (
                        <div>
                          <span className="text-slate-500 block mb-0.5">شماره نامه دعوت / ابلاغ</span>
                          <span className="font-bold font-mono">{toPersianDigits(data.request.letter_number)}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg p-3.5">
                  <span className="text-slate-500 block mb-1">شرح / علت درخواست</span>
                  <p className="font-medium text-slate-900 leading-6">{data.request.reason || '—'}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-slate-200 rounded-lg p-3.5 bg-emerald-50/40">
                  <div>
                    <span className="text-slate-500 block mb-0.5">تأییدکننده</span>
                    <span className="font-bold">{data.request.reviewed_by_name || data.request.assigned_approver_name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-0.5">تاریخ تأیید</span>
                    <span className="font-bold">{formatIsoDateTimeFa(data.request.reviewed_at)}</span>
                  </div>
                  {data.request.review_note && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 block mb-0.5">یادداشت تأییدکننده</span>
                      <span className="font-medium">{data.request.review_note}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3 border border-slate-200 rounded-lg p-3.5">
                  <div>
                    <span className="text-slate-500 block mb-0.5">نوع درخواست</span>
                    <span className="font-bold">{OFFICE_CATEGORY_LABELS[data.request.category]}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-0.5">تاریخ مورد نیاز</span>
                    <span className="font-bold">{toPersianDigits(gregorianToJalali(data.request.target_date))}</span>
                  </div>
                  {data.request.category === 'meal' && (
                    <>
                      <div>
                        <span className="text-slate-500 block mb-0.5">وعده</span>
                        <span className="font-bold">{data.request.meal_type || 'ناهار'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block mb-0.5">تعداد پرس</span>
                        <span className="font-bold">{toPersianDigits(data.request.meal_count || 1)} پرس</span>
                      </div>
                    </>
                  )}
                  {data.request.category === 'meeting' && (
                    <>
                      <div>
                        <span className="text-slate-500 block mb-0.5">موضوع جلسه</span>
                        <span className="font-bold">{data.request.meeting_title || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block mb-0.5">محل برگزاری</span>
                        <span className="font-bold">{data.request.meeting_hall || 'سالن اجتماعات اداره'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block mb-0.5">ساعت جلسه</span>
                        <span className="font-bold">
                          {data.request.meeting_time_from || '—'} تا {data.request.meeting_time_to || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block mb-0.5">تعداد شرکت‌کنندگان</span>
                        <span className="font-bold">{toPersianDigits(data.request.attendee_count || 0)} نفر</span>
                      </div>
                      {data.request.meeting_services && data.request.meeting_services.length > 0 && (
                        <div className="col-span-2">
                          <span className="text-slate-500 block mb-0.5">تدارکات و پذیرایی مورد نیاز</span>
                          <span className="font-bold">{data.request.meeting_services.join('، ')}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {data.request.category === 'supply' && data.request.items.length > 0 && (
                  <table className="w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 px-3 py-2 text-right font-bold">ردیف</th>
                        <th className="border border-slate-300 px-3 py-2 text-right font-bold">نام کالا / قلم</th>
                        <th className="border border-slate-300 px-3 py-2 text-center font-bold">تعداد</th>
                        <th className="border border-slate-300 px-3 py-2 text-center font-bold">واحد</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.request.items.map((item, idx) => (
                        <tr key={idx}>
                          <td className="border border-slate-300 px-3 py-1.5 text-center">{toPersianDigits(idx + 1)}</td>
                          <td className="border border-slate-300 px-3 py-1.5 font-medium">{item.name}</td>
                          <td className="border border-slate-300 px-3 py-1.5 text-center font-bold">{toPersianDigits(item.quantity)}</td>
                          <td className="border border-slate-300 px-3 py-1.5 text-center">{item.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {data.request.category === 'vehicle' && (
                  <div className="grid grid-cols-2 gap-3 border border-slate-200 rounded-lg p-3.5">
                    <div>
                      <span className="text-slate-500 block mb-0.5">نوع وسیله نقلیه</span>
                      <span className="font-bold">{data.request.vehicle_kind || 'خودروی اداری'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">تعداد مسافران</span>
                      <span className="font-bold">{toPersianDigits(data.request.passenger_count || 1)} نفر</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-500 block mb-0.5">مسیر حرکت (مبدأ به مقصد)</span>
                      <span className="font-bold">{data.request.vehicle_origin || 'محل اداره'} ← {data.request.vehicle_destination || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">ساعت حرکت</span>
                      <span className="font-bold tabular-nums">{toPersianDigits(data.request.vehicle_depart_time || '—')}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">ساعت بازگشت</span>
                      <span className="font-bold tabular-nums">{toPersianDigits(data.request.vehicle_return_time || '—')}</span>
                    </div>
                  </div>
                )}

                {data.request.note && (
                  <div className="border border-slate-200 rounded-lg p-3.5">
                    <span className="text-slate-500 block mb-1">توضیحات درخواست‌کننده</span>
                    <p className="font-medium text-slate-900 leading-6">{data.request.note}</p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-slate-200 rounded-lg p-3.5 bg-emerald-50/40">
                  <div>
                    <span className="text-slate-500 block mb-0.5">کارشناس اقدام‌کننده / تأییدکننده</span>
                    <span className="font-bold">{data.request.handled_by_name || data.request.deputy_approved_by_name || data.request.assigned_handler_name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-0.5">تاریخ اقدام</span>
                    <span className="font-bold">{formatIsoDateTimeFa(data.request.handled_at)}</span>
                  </div>
                  {data.request.handler_note && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 block mb-0.5">یادداشت کارشناس</span>
                      <span className="font-medium">{data.request.handler_note}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Signatures */}
            <div className="grid grid-cols-3 gap-6 pt-8 text-center text-xs text-slate-600">
              <div className="space-y-8">
                <div className="font-bold text-slate-800">امضای درخواست‌کننده</div>
                <div className="border-t border-dashed border-slate-400 pt-1">{data.request.emp_name}</div>
              </div>
              <div className="space-y-8">
                <div className="font-bold text-slate-800">
                  {isLeave ? 'امضای مقام تأییدکننده' : 'امضای کارشناس / تحویل‌دهنده'}
                </div>
                <div className="border-t border-dashed border-slate-400 pt-1">
                  {isLeave
                    ? data.request.reviewed_by_name || data.request.assigned_approver_name || '—'
                    : data.request.handled_by_name || data.request.assigned_handler_name || '—'}
                </div>
              </div>
              <div className="space-y-8">
                <div className="font-bold text-slate-800">مهر و بایگانی اداره</div>
                <div className="border-t border-dashed border-slate-400 pt-1">تاریخ: .... / .... / ....</div>
              </div>
            </div>
          </div>
        </div>
  );

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4 slip-preview-screen"
          role="dialog"
          aria-modal="true"
          aria-label="چاپ برگه درخواست"
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-bold text-slate-800">
                پیش‌نمایش برگه رسمی درخواست (چاپ دقیقاً در یک صفحه A4)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExcelExport}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {exporting ? 'در حال ساخت اکسل...' : 'خروجی اکسل رسمی (.xlsx)'}
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  چاپ برگه در یک صفحه A4
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="بستن پیش‌نمایش چاپ"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            {exportErr && (
              <div className="px-5 py-2 bg-rose-50 text-rose-700 text-xs font-medium border-b border-rose-100">{exportErr}</div>
            )}
            <div className="p-4 sm:p-6 overflow-y-auto">{slipCard}</div>
          </div>
        </div>,
        document.body
      )}
      {createPortal(
        <div className="slip-print-portal" dir="rtl">
          {slipCard}
        </div>,
        document.body
      )}
    </>
  );
}
