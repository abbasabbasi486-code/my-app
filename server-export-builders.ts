import ExcelJS from 'exceljs';
import { gregorianToJalali, toPersianDigits } from './src/lib/jalali';
import type { LeaveRequest, MinuteRecord, OfficeRequest } from './src/lib/types';
import { formatOfficeRequestDetails, officeRequestStatusLabel } from './src/lib/office-requests';

export const OFFICE_CATEGORY_LABELS: Record<string, string> = {
  supply: 'درخواست اقلام مصرفی',
  meal: 'درخواست غذای ناهار',
  meeting: 'رزرو جلسه در سالن اجتماعات',
  vehicle: 'درخواست وسیله نقلیه',
};

export const OFFICE_STATUS_LABELS: Record<string, string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأیید شده',
  fulfilled: 'تحویل / اجرا شده',
  rejected: 'رد شده',
  cancelled: 'لغو شده',
};

export const LEAVE_STATUS_LABELS: Record<string, string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأیید شده',
  rejected: 'رد شده',
  cancelled: 'لغو شده',
};

export const MINUTE_STATUS_LABELS: Record<string, string> = {
  draft: 'پیش‌نویس',
  pending_signatures: 'در انتظار تأیید و امضای اعضا',
  approved: 'تأیید و امضا شده',
  rejected: 'نیازمند اصلاح (رد شده)',
};

export const MINUTE_ACTION_STATUS_LABELS: Record<string, string> = {
  open: 'در انتظار اقدام',
  in_progress: 'در حال انجام',
  done: 'انجام شده',
};

export function formatDateTimeFa(iso?: string): string {
  if (!iso) return '—';
  try {
    let d: Date;
    if (iso.endsWith('Z') || iso.includes('T')) {
      d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
    } else {
      d = new Date(iso.replace(' ', 'T'));
      if (Number.isNaN(d.getTime())) return iso;
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const isoDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return `${toPersianDigits(gregorianToJalali(isoDate))} ساعت ${toPersianDigits(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}`;
  } catch {
    return iso;
  }
}

export function formatJalaliDateFa(iso?: string): string {
  if (!iso) return '—';
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? toPersianDigits(gregorianToJalali(iso)) : iso;
}

function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeImgSrc(dataUrl?: string): string {
  if (typeof dataUrl !== 'string') return '';
  if (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return dataUrl;
  return dataUrl.startsWith('data:image/svg+xml;utf8,') ? dataUrl : '';
}

/** Self-contained HTML minutes document (preserves embedded photos & signature images offline). */
export function buildMinuteHtmlDoc(m: MinuteRecord, companyName: string): string {
  const memberRows = m.members
    .map((mb, idx) => {
      const sigSrc = safeImgSrc(mb.signature_data_url);
      const sigBlock = sigSrc
        ? `<img src="${sigSrc}" alt="امضا" style="max-height:52px;max-width:130px;object-fit:contain;display:block;margin:4px auto;" />`
        : mb.status === 'approved'
        ? `<div style="font-family:'Segoe Script','Mistral',cursive;color:#1d4ed8;font-size:15px;padding:6px 0;">${escapeHtml(mb.name)}</div>`
        : `<div style="color:#94a3b8;font-size:11px;padding:10px 0;">منتظر امضا</div>`;
      return `<tr>
        <td style="text-align:center;">${toPersianDigits(idx + 1)}</td>
        <td>${escapeHtml(mb.name)}</td>
        <td>${escapeHtml(mb.role_title || '—')}</td>
        <td style="text-align:center;">${
          mb.status === 'approved' ? 'تأیید و امضا' : mb.status === 'rejected' ? 'رد / نیازمند اصلاح' : 'در انتظار'
        }</td>
        <td style="text-align:center;">${sigBlock}</td>
        <td style="text-align:center;font-size:10px;">${mb.signed_at ? formatDateTimeFa(mb.signed_at) : '—'}${
          mb.comment ? `<br/><span style="color:#475569;">${escapeHtml(mb.comment)}</span>` : ''
        }</td>
      </tr>`;
    })
    .join('');

  const actionRows =
    m.action_items.length > 0
      ? m.action_items
          .map(
            (a, idx) => `<tr>
          <td style="text-align:center;">${toPersianDigits(idx + 1)}</td>
          <td>${escapeHtml(a.title)}${a.note ? `<br/><small style="color:#475569;">${escapeHtml(a.note)}</small>` : ''}</td>
          <td style="text-align:center;">${escapeHtml(a.assignee_name || '—')}</td>
          <td style="text-align:center;">${a.due_date ? formatJalaliDateFa(a.due_date) : '—'}</td>
          <td style="text-align:center;">${MINUTE_ACTION_STATUS_LABELS[a.status] || a.status}</td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="5" style="text-align:center;color:#64748b;">موردی ثبت نشده است</td></tr>`;

  const photosHtml =
    m.photos.length > 0
      ? `<h3 style="margin-top:18px;">تصاویر و عکس‌های جلسه (${toPersianDigits(m.photos.length)})</h3>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">${m.photos
          .map((p) => {
            const src = safeImgSrc(p.data_url);
            return src
              ? `<div style="width:31%;border:1px solid #cbd5e1;border-radius:6px;padding:4px;break-inside:avoid;"><img src="${src}" style="width:100%;max-height:150px;object-fit:cover;" alt="${escapeHtml(p.name)}"/></div>`
              : '';
          })
          .join('')}</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>صورتجلسه ${escapeHtml(m.doc_number)} - ${escapeHtml(m.title)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: 'Vazirmatn', 'Tahoma', sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 16px; font-size: 12px; line-height: 1.65; }
  .frame { border: 2px solid #1e293b; border-radius: 10px; padding: 16px; max-width: 820px; margin: 0 auto; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; }
  th { background: #f1f5f9; font-weight: 700; }
  h2, h3 { margin: 0; }
  h3 { font-size: 13px; margin-top: 14px; color: #1e3a8a; }
  pre { font-family: inherit; white-space: pre-wrap; margin: 4px 0 0; font-size: 12px; }
</style>
</head>
<body>
<div class="frame">
  <div style="display:flex;justify-content:space-between;border-bottom:2px solid #1e293b;padding-bottom:8px;gap:12px;">
    <div>
      <div style="font-size:11px;color:#475569;">${escapeHtml(companyName || 'سازمان')}</div>
      <h2 style="font-size:17px;margin-top:4px;">صورتجلسه — ${escapeHtml(m.title)}</h2>
    </div>
    <div style="font-size:11px;text-align:left;">
      <div>شماره: <b>${escapeHtml(m.doc_number)}</b></div>
      <div>وضعیت: <b>${MINUTE_STATUS_LABELS[m.status] || m.status}</b></div>
    </div>
  </div>
  <table>
    <tr><th>تاریخ جلسه</th><th>ساعت</th><th>محل برگزاری</th><th>تهیه‌کننده</th></tr>
    <tr><td style="text-align:center;">${formatJalaliDateFa(m.meeting_date)}</td><td style="text-align:center;">${toPersianDigits(m.meeting_time || '—')}</td><td>${escapeHtml(m.location || '—')}</td><td>${escapeHtml(m.created_by_name)}</td></tr>
  </table>
  ${m.agenda ? `<h3>دستور جلسه / محورها</h3><pre>${escapeHtml(m.agenda)}</pre>` : ''}
  <h3>خلاصه مباحث و مصوبات</h3>
  <div style="border:1px solid #cbd5e1;border-radius:6px;padding:8px;min-height:50px;"><pre>${escapeHtml(m.summary || '—')}</pre></div>
  <h3>جدول گزارش اقدامات و مأموریت‌ها</h3>
  <table>
    <thead><tr><th>ردیف</th><th>شرح اقدام</th><th>مسئول اقدام</th><th>مهلت انجام</th><th>وضعیت</th></tr></thead>
    <tbody>${actionRows}</tbody>
  </table>
  <h3>اعضا، سمت‌ها و امضاها</h3>
  <table>
    <thead><tr><th>ردیف</th><th>نام و نام خانوادگی</th><th>سمت</th><th>وضعیت تأیید</th><th>امضا</th><th>تاریخ امضا / یادداشت</th></tr></thead>
    <tbody>${memberRows}</tbody>
  </table>
  ${photosHtml}
  <div style="margin-top:12px;font-size:10px;color:#64748b;">تهیه‌شده توسط سامانه حضور و غیاب ST-Face 130 — تاریخ تولید فایل: ${formatDateTimeFa(new Date().toISOString())}</div>
</div>
</body>
</html>`;
}

function applyA4WorkbookBase(_wb: ExcelJS.Workbook) {}

function styleSheetHeaderAndPrint(
  ws: ExcelJS.Worksheet,
  colWidths: number[],
  landscape = true
) {
  ws.views = [{ state: 'frozen', ySplit: 5, rightToLeft: true } as ExcelJS.WorksheetView];
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w || 14;
  });
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: landscape ? 0 : 1,
    margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
  } as ExcelJS.PageSetup;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

function buildListTitleRows(ws: ExcelJS.Worksheet, colCount: number, title: string, companyName: string) {
  ws.mergeCells(1, 1, 1, colCount);
  const r1 = ws.getRow(1);
  r1.getCell(1).value = `${companyName ? companyName + ' — ' : ''}${title}`;
  r1.height = 28;
  r1.getCell(1).font = { name: 'Vazirmatn', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  r1.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(2, 1, 2, colCount);
  const r2 = ws.getRow(2);
  r2.getCell(1).value = `تاریخ تهیه فایل: ${formatDateTimeFa(new Date().toISOString())} — سند رسمی خروجی سامانه`;
  r2.height = 20;
  r2.getCell(1).font = { name: 'Vazirmatn', size: 10, color: { argb: 'FF475569' } };
  r2.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

  const headerRow = ws.getRow(5);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Vazirmatn', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER as ExcelJS.Borders;
  });
}

function styleDataRows(ws: ExcelJS.Worksheet, startRow: number, colCount: number) {
  for (let r = startRow; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    row.height = 30;
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Vazirmatn', size: 10 };
      cell.alignment = { horizontal: c === 1 || c === colCount ? 'center' : 'right', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER as ExcelJS.Borders;
    }
    if (r % 2 === 1) {
      for (let c = 1; c <= colCount; c++) {
        ws.getRow(r).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    }
  }
}

export async function buildOfficeRequestsListWorkbook(
  rows: OfficeRequest[],
  companyName: string
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  applyA4WorkbookBase(wb);
  const ws = wb.addWorksheet('گزارش رسمی خدمات داخلی');
  ws.getRow(1).values = [];
  buildListTitleRows(ws, 14, 'گزارش رسمی درخواست‌های اقلام، غذا و جلسات', companyName);
  ws.getRow(5).values = [
    'ردیف',
    'شماره درخواست',
    'تاریخ ثبت',
    'نام متقاضی',
    'کد پرسنلی',
    'واحد',
    'نوع درخواست',
    'تاریخ مورد نیاز',
    'اقلام / موارد / جزئیات',
    'وضعیت',
    'نام تأییدکننده / کارشناس',
    'تاریخ تأیید و اقدام',
    'یادداشت کارشناس',
    'توضیحات متقاضی',
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const details = formatOfficeRequestDetails(r);
    ws.addRow([
      i + 1,
      r.id,
      formatDateTimeFa(r.created_at),
      r.emp_name,
      r.emp_id,
      r.group_name || '—',
      OFFICE_CATEGORY_LABELS[r.category] || r.category,
      formatJalaliDateFa(r.target_date),
      details,
      officeRequestStatusLabel(r),
      r.handled_by_name || r.assigned_handler_name || '—',
      formatDateTimeFa(r.handled_at),
      r.handler_note || '',
      r.note || '',
    ]);
  }
  styleSheetHeaderAndPrint(ws, [6, 11, 20, 20, 10, 14, 18, 14, 42, 16, 22, 20, 26, 24], true);
  ws.getRow(5).eachCell((cell) => {
    cell.font = { name: 'Vazirmatn', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
    cell.border = THIN_BORDER as ExcelJS.Borders;
  });
  styleDataRows(ws, 6, 14);
  const wsSum = wb.addWorksheet('خلاصه تحلیلی برای کارشناس', { properties: { tabColor: { argb: 'FF1E40AF' } } });
  wsSum.views = [{ rightToLeft: true } as ExcelJS.WorksheetView];
  const sumRows = rows.filter((r) => r.status !== 'cancelled' && r.status !== 'rejected');
  wsSum.addRow(['عنوان خلاصه', 'شرح', 'تعداد / مقدار', 'واحد']);
  wsSum.getRow(1).height = 24;
  for (let c = 1; c <= 4; c++) {
    const cell = wsSum.getRow(1).getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
    cell.font = { name: 'Vazirmatn', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  }
  const supplyTotals = new Map<string, { qty: number; unit: string; count: number }>();
  let mealTotal = 0, mealCount = 0, meetCount = 0, vehCount = 0, passSum = 0;
  for (const r of sumRows) {
    if (r.category === 'supply') {
      for (const it of r.items || []) {
        const k = `${it.name}||${it.unit}`;
        const cur = supplyTotals.get(k) || { qty: 0, unit: it.unit, count: 0 };
        cur.qty += Number(it.quantity) || 0;
        cur.count += 1;
        supplyTotals.set(k, cur);
      }
    } else if (r.category === 'meal') { mealTotal += Number(r.meal_count) || 1; mealCount += 1; }
    else if (r.category === 'meeting') meetCount += 1;
    else if (r.category === 'vehicle') { vehCount += 1; passSum += Number(r.passenger_count) || 1; }
  }
  supplyTotals.forEach((v, k) => {
    wsSum.addRow(['اقلام مصرفی', k.split('||')[0], toPersianDigits(v.qty), `${v.unit} (${toPersianDigits(v.count)} درخواست)`]);
  });
  if (mealCount) wsSum.addRow(['غذا و ناهار', 'جمع کل پرس غذایی در بازه فیلتر', toPersianDigits(mealTotal), `${toPersianDigits(mealCount)} درخواست`]);
  if (meetCount) wsSum.addRow(['جلسات و سالن', 'تعداد جلسات فعال در بازه فیلتر', toPersianDigits(meetCount), 'جلسه']);
  if (vehCount) wsSum.addRow(['وسیله نقلیه', 'تعداد سفرهای درخواستی / جمع مسافران', `${toPersianDigits(vehCount)} سفر / ${toPersianDigits(passSum)} نفر`, 'مورد']);
  [24, 36, 20, 26].forEach((w, i) => { wsSum.getColumn(i + 1).width = w; });
  wsSum.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1 } as ExcelJS.PageSetup;
  return wb;
}

export async function buildLeaveRequestsListWorkbook(
  rows: LeaveRequest[],
  companyName: string
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  applyA4WorkbookBase(wb);
  const ws = wb.addWorksheet('گزارش رسمی مرخصی و مأموریت');
  buildListTitleRows(ws, 14, 'گزارش رسمی درخواست‌های مرخصی و مأموریت', companyName);
  ws.getRow(5).values = [
    'ردیف',
    'شماره',
    'تاریخ ثبت',
    'نام متقاضی',
    'کد پرسنلی',
    'واحد',
    'نوع درخواست',
    'از تاریخ تا تاریخ',
    'ساعت / مدت',
    'مقصد / شماره نامه',
    'شرح و دلیل',
    'وضعیت',
    'نام تأییدکننده',
    'تاریخ تأیید / یادداشت',
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    ws.addRow([
      i + 1,
      r.id,
      formatDateTimeFa(r.created_at),
      r.emp_name,
      r.emp_id,
      r.group_name || '—',
      `${r.leave_type}${r.leave_subtype ? ` (${r.leave_subtype})` : ''}`,
      r.date_from === r.date_to
        ? formatJalaliDateFa(r.date_from)
        : `${formatJalaliDateFa(r.date_from)} تا ${formatJalaliDateFa(r.date_to)}`,
      r.hours ? `${toPersianDigits(r.hours)} ساعت` : r.time_from ? `${r.time_from} تا ${r.time_to || ''}` : '—',
      [r.destination, r.letter_number ? `نامه ${r.letter_number}` : ''].filter(Boolean).join(' - ') || '—',
      r.reason || '—',
      LEAVE_STATUS_LABELS[r.status] || r.status,
      r.reviewed_by_name || r.assigned_approver_name || '—',
      `${formatDateTimeFa(r.reviewed_at)}${r.review_note ? '\n' + r.review_note : ''}`,
    ]);
  }
  styleSheetHeaderAndPrint(ws, [6, 8, 20, 20, 10, 14, 20, 24, 14, 22, 28, 16, 22, 24], true);
  ws.getRow(5).eachCell((cell) => {
    cell.font = { name: 'Vazirmatn', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
    cell.border = THIN_BORDER as ExcelJS.Borders;
  });
  styleDataRows(ws, 6, 14);
  return wb;
}

export async function buildOfficialSlipWorkbook(
  data: { kind: 'leave'; request: LeaveRequest } | { kind: 'office'; request: OfficeRequest },
  companyName: string
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  applyA4WorkbookBase(wb);
  const ws = wb.addWorksheet('فرم رسمی درخواست');
  ws.views = [{ state: 'frozen', rightToLeft: true } as ExcelJS.WorksheetView];
  [8, 24, 22, 24].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1,
  } as ExcelJS.PageSetup;

  const mergeRow = (rowNum: number, text: string, opts?: { fill?: string; fontSize?: number; bold?: boolean; height?: number; align?: ExcelJS.Alignment['horizontal'] }) => {
    ws.mergeCells(rowNum, 1, rowNum, 4);
    const row = ws.getRow(rowNum);
    row.height = opts?.height || 24;
    for (let c = 1; c <= 4; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER as ExcelJS.Borders;
      if (opts?.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } };
    }
    const c1 = row.getCell(1);
    c1.value = text;
    c1.font = { name: 'Vazirmatn', size: opts?.fontSize || 11, bold: opts?.bold ?? true, color: { argb: opts?.fill === 'FF1E40AF' ? 'FFFFFFFF' : 'FF0F172A' } };
    c1.alignment = { horizontal: opts?.align || 'right', vertical: 'middle', wrapText: true };
  };

  mergeRow(1, companyName || 'سازمان', { fontSize: 11, fill: 'FFF1F5F9', align: 'center', height: 22 });
  const isLeave = data.kind === 'leave';
  const title = isLeave
    ? data.request.leave_type === 'مأموریت' ? 'فرم رسمی حکم / درخواست مأموریت اداری' : 'فرم رسمی درخواست مرخصی'
    : `فرم رسمی ${OFFICE_CATEGORY_LABELS[data.request.category]}`;
  mergeRow(2, title, { fontSize: 14, bold: true, align: 'center', height: 30 });

  if (isLeave) {
    const r = data.request;
    mergeRow(4, `شماره درخواست: #${r.id}    |    تاریخ ثبت: ${formatDateTimeFa(r.created_at)}`, { height: 22 });
    mergeRow(5, `نام و نام خانوادگی متقاضی: ${r.emp_name}    |    کد پرسنلی: ${toPersianDigits(r.emp_id)}    |    واحد: ${r.group_name || '—'}`, { height: 24 });
    mergeRow(6, `نوع درخواست: ${r.leave_type}${r.leave_subtype ? ` (${r.leave_subtype})` : ''}    |    بازه: ${formatJalaliDateFa(r.date_from)} تا ${formatJalaliDateFa(r.date_to)}    |    مدت: ${r.hours ? toPersianDigits(r.hours) + ' ساعت' : '—'}`, { height: 24 });
    if (r.leave_type === 'مأموریت') {
      mergeRow(7, `مقصد: ${[r.province, r.city, r.destination].filter(Boolean).join(' — ') || '—'}    |    شماره نامه: ${r.letter_number || '—'}`, { height: 24 });
    }
    mergeRow(9, `شرح و علت درخواست:\n${r.reason || '—'}`, { bold: false, height: 56 });
    mergeRow(11, 'وضعیت و مشخصات تأییدکننده', { fill: 'FF1E40AF', align: 'center', height: 24 });
    mergeRow(12, `وضعیت درخواست: ${LEAVE_STATUS_LABELS[r.status] || r.status}`, { height: 24 });
    mergeRow(13, `نام تأییدکننده / اقدام‌کننده: ${r.reviewed_by_name || r.assigned_approver_name || '—'}`, { height: 26 });
    mergeRow(14, `تاریخ تأیید / بررسی: ${formatDateTimeFa(r.reviewed_at)}`, { height: 24 });
    mergeRow(15, `یادداشت تأییدکننده: ${r.review_note || '—'}`, { bold: false, height: 36 });
  } else {
    const r = data.request;
    mergeRow(4, `شماره درخواست: #${r.id}    |    تاریخ ثبت: ${formatDateTimeFa(r.created_at)}    |    وضعیت: ${OFFICE_STATUS_LABELS[r.status] || r.status}`, { height: 24 });
    mergeRow(5, `نام و نام خانوادگی متقاضی: ${r.emp_name}    |    کد پرسنلی: ${toPersianDigits(r.emp_id)}    |    واحد: ${r.group_name || '—'}`, { height: 26 });
    mergeRow(6, `نوع درخواست: ${OFFICE_CATEGORY_LABELS[r.category]}    |    تاریخ مورد نیاز: ${formatJalaliDateFa(r.target_date)}`, { height: 24 });
    if (r.category === 'supply') {
      ws.getRow(8).values = ['ردیف', 'نام کالا / قلم', 'تعداد', 'واحد'];
      for (let c = 1; c <= 4; c++) {
        const cell = ws.getRow(8).getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        cell.font = { name: 'Vazirmatn', size: 11, bold: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = THIN_BORDER as ExcelJS.Borders;
      }
      ws.getRow(8).height = 24;
      (r.items || []).forEach((it, idx) => {
        const row = ws.addRow([idx + 1, it.name, toPersianDigits(it.quantity), it.unit]);
        row.height = 24;
        for (let c = 1; c <= 4; c++) {
          row.getCell(c).border = THIN_BORDER as ExcelJS.Borders;
          row.getCell(c).font = { name: 'Vazirmatn', size: 11 };
          row.getCell(c).alignment = { horizontal: c === 2 ? 'right' : 'center', vertical: 'middle' };
        }
      });
    } else if (r.category === 'meal') {
      mergeRow(8, `وعده غذایی: ${r.meal_type || 'ناهار'}    |    تعداد پرس: ${toPersianDigits(r.meal_count || 1)} پرس`, { height: 26 });
    } else if (r.category === 'vehicle') {
      mergeRow(8, `نوع خودرو: ${r.vehicle_kind || 'خودروی اداری'}    |    مسیر حرکت: از ${r.vehicle_origin || 'محل اداره'} به ${r.vehicle_destination || '—'}`, { height: 26 });
      mergeRow(9, `ساعت حرکت: ${r.vehicle_depart_time || '—'}    |    ساعت بازگشت: ${r.vehicle_return_time || '—'}    |    تعداد مسافران: ${toPersianDigits(r.passenger_count || 1)} نفر`, { height: 24 });
    } else {
      mergeRow(8, `موضوع جلسه: ${r.meeting_title || '—'}    |    محل: ${r.meeting_hall || '—'}`, { height: 24 });
      mergeRow(9, `ساعت جلسه: ${r.meeting_time_from || '—'} تا ${r.meeting_time_to || '—'}    |    تعداد شرکت‌کنندگان: ${toPersianDigits(r.attendee_count || 0)} نفر`, { height: 24 });
    }
    const next = ws.rowCount + 2;
    mergeRow(next, `توضیحات درخواست‌کننده: ${r.note || '—'}`, { bold: false, height: 34 });
    mergeRow(next + 2, 'وضعیت و مشخصات تأییدکننده', { fill: 'FF1E40AF', align: 'center', height: 24 });
    mergeRow(next + 3, `نام تأییدکننده / کارشناس اقدام‌کننده: ${r.handled_by_name || r.assigned_handler_name || '—'}`, { height: 26 });
    mergeRow(next + 4, `تاریخ اقدام و تأیید: ${formatDateTimeFa(r.handled_at)}`, { height: 24 });
    mergeRow(next + 5, `یادداشت کارشناس: ${r.handler_note || '—'}`, { bold: false, height: 36 });
  }

  const sigStart = ws.rowCount + 2;
  const reqName = data.request.emp_name;
  const appName = isLeave
    ? data.request.reviewed_by_name || data.request.assigned_approver_name || '—'
    : data.request.handled_by_name || data.request.assigned_handler_name || '—';
  for (let c = 1; c <= 4; c++) {
    ws.getRow(sigStart).getCell(c).border = THIN_BORDER as ExcelJS.Borders;
    ws.getRow(sigStart + 1).getCell(c).border = THIN_BORDER as ExcelJS.Borders;
  }
  ws.mergeCells(sigStart, 1, sigStart, 2);
  ws.mergeCells(sigStart, 3, sigStart, 4);
  ws.getRow(sigStart).getCell(1).value = `امضای درخواست‌کننده: ${reqName}`;
  ws.getRow(sigStart).getCell(3).value = `امضای مقام تأییدکننده: ${appName}`;
  ws.mergeCells(sigStart + 1, 1, sigStart + 1, 2);
  ws.mergeCells(sigStart + 1, 3, sigStart + 1, 4);
  ws.getRow(sigStart + 1).getCell(1).value = 'تاریخ: .... / .... / ....';
  ws.getRow(sigStart + 1).getCell(3).value = `تاریخ تأیید: ${isLeave ? formatDateTimeFa(data.request.reviewed_at) : formatDateTimeFa(data.request.handled_at)}`;
  for (const rn of [sigStart, sigStart + 1]) {
    const r = ws.getRow(rn);
    r.height = rn === sigStart ? 48 : 22;
    for (const cn of [1, 3]) {
      r.getCell(cn).font = { name: 'Vazirmatn', size: 10, bold: rn === sigStart };
      r.getCell(cn).alignment = { horizontal: 'center', vertical: 'middle' };
    }
  }
  return wb;
}
