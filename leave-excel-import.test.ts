import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {
  isApprovedLeaveStatus,
  isExistingLeaveDuplicate,
  parseDurationHours,
  parseHourlyLeaveExcel,
  parseTimeCell,
} from './leave-excel-import';

test('parseTimeCell handles Excel fractions, Persian digits, and AM/PM suffixes', () => {
  assert.equal(parseTimeCell(11 / 24), '11:00');
  assert.equal(parseTimeCell(12.5 / 24), '12:30');
  assert.equal(parseTimeCell('۱۲:۱۰'), '12:10');
  assert.equal(parseTimeCell('9:00'), '09:00');
  assert.equal(parseTimeCell('11:00:00 ق.ظ'), '11:00');
  assert.equal(parseTimeCell('1:30:00 ب.ظ'), '13:30');
});

test('parseDurationHours prefers duration column and falls back to start/end diff', () => {
  assert.deepEqual(parseDurationHours('0:50', '12:10', '13:00'), { hours: 0.83, text: '0:50' });
  assert.deepEqual(parseDurationHours('۱:۳۰', '09:00', '10:30'), { hours: 1.5, text: '1:30' });
  assert.deepEqual(parseDurationHours(2.5 / 24, '09:30', '12:00'), { hours: 2.5, text: '2:30' });
  assert.deepEqual(parseDurationHours('', '09:40', '12:20'), { hours: 2.67, text: '2:40' });
});

test('isApprovedLeaveStatus distinguishes final approvals from pending requests', () => {
  assert.equal(isApprovedLeaveStatus('تایید نهایی'), true);
  assert.equal(isApprovedLeaveStatus('تأیید نهایی'), true);
  assert.equal(
    isApprovedLeaveStatus('در حال بررسی نزد ابراهیم طالع زاری سرپرست معاونت پرورشی و تربیت بدنی'),
    false
  );
  assert.equal(isApprovedLeaveStatus('رد شده'), false);
});

test('parseHourlyLeaveExcel parses binary .xls (BIFF8) matching 114054.xls layout', () => {
  const aoa = [
    ['گزارش فرم فرم مرخصی کمتر از یک روز'],
    ['ردیف', 'کد پرسنلی', 'درخواست کننده', 'تاریخ ثبت درخواست', 'ازساعت', 'تا ساعت', 'جمع', 'تاریخ استفاده', 'وضعیت'],
    [1, '2799309', 'علیرضا روحانی', '۱۴۰۵/۰۹/۳۰', 12 / 24 + 10 / 1440, 13 / 24, '0:50', '۱۴۰۵/۰۹/۳۰', 'در حال بررسی نزد ابراهیم طالع زاری'],
    [4, '27010469', 'منیره نوری صادق', '1405/09/24', '12:00', 13 / 24, '1:00', '1405/09/24', 'تایید نهایی'],
    // Duplicate row like rows 16 & 17 in the screenshot
    [14, '41821629', 'یوسف نامی', '1405/08/24', '9:00', '13:00', '4:00', '1405/08/24', 'تایید نهایی'],
    [15, '41821629', 'یوسف نامی', '1405/08/24', '9:00', '13:00', '4:00', '1405/08/24', 'تایید نهایی'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '114054');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }) as Buffer;

  const parsed = parseHourlyLeaveExcel(buf, '114054.xls');
  assert.equal(parsed.totalParsed, 3);
  assert.equal(parsed.approvedCount, 2);
  assert.equal(parsed.pendingCount, 1);
  assert.equal(parsed.duplicateInFileCount, 1);

  assert.equal(parsed.rows[0].emp_id, '2799309');
  assert.equal(parsed.rows[0].requester_name, 'علیرضا روحانی');
  assert.equal(parsed.rows[0].from_time, '12:10');
  assert.equal(parsed.rows[0].to_time, '13:00');
  assert.equal(parsed.rows[0].hours, 0.83);
  assert.equal(parsed.rows[0].is_approved, false);

  assert.equal(parsed.rows[1].emp_id, '27010469');
  assert.equal(parsed.rows[1].hours, 1);
  assert.equal(parsed.rows[1].is_approved, true);

  assert.equal(parsed.rows[2].emp_id, '41821629');
  assert.equal(parsed.rows[2].hours, 4);

  // Deduplication check against existing DB leave
  const dup = isExistingLeaveDuplicate(
    {
      id: 1,
      emp_id: '41821629',
      leave_type: 'مرخصی ساعتی',
      date_from: parsed.rows[2].use_date_iso,
      date_to: parsed.rows[2].use_date_iso,
      hours: 4,
      note: 'از 09:00 تا 13:00 (4:00) — تایید نهایی',
    },
    parsed.rows[2]
  );
  assert.equal(dup, true);
});

test('parseHourlyLeaveExcel parses HTML-table-disguised-as-.xls export', () => {
  const html = `
    <html dir="rtl"><body>
      <table>
        <tr><td colspan="9">گزارش فرم مرخصی کمتر از یک روز</td></tr>
        <tr>
          <th>ردیف</th><th>کد پرسنلی</th><th>درخواست کننده</th>
          <th>تاریخ ثبت درخواست</th><th>ازساعت</th><th>تا ساعت</th>
          <th>جمع</th><th>تاریخ استفاده</th><th>وضعیت</th>
        </tr>
        <tr>
          <td>1</td><td>10859913</td><td>حمید سرگزایی دوست</td>
          <td>1405/09/22</td><td>9:00</td><td>11:00</td>
          <td>2:00</td><td>1405/09/22</td><td>تایید نهایی</td>
        </tr>
      </table>
    </body></html>
  `;
  const parsed = parseHourlyLeaveExcel(Buffer.from(html, 'utf-8'), 'export.xls');
  assert.equal(parsed.totalParsed, 1);
  assert.equal(parsed.rows[0].emp_id, '10859913');
  assert.equal(parsed.rows[0].requester_name, 'حمید سرگزایی دوست');
  assert.equal(parsed.rows[0].hours, 2);
  assert.equal(parsed.rows[0].from_time, '09:00');
  assert.equal(parsed.rows[0].to_time, '11:00');
  assert.equal(parsed.rows[0].is_approved, true);
});

test('isApprovedLeaveStatus explicitly rejects عدم تایید', () => {
  assert.equal(isApprovedLeaveStatus('عدم تایید'), false);
  assert.equal(isApprovedLeaveStatus('عدم تأیید'), false);
});

test('parseHourlyLeaveExcel auto-detects daily leave report matching image_6d8620d7.png', () => {
  const aoa = [
    ['گزارش فرم فرم مرخصی روزانه'],
    ['ردیف', 'کد پرسنلی', 'درخواست کننده', 'تاریخ ثبت درخواست', 'از تاریخ', 'تا تاریخ', 'تعداد روز', 'نوع', 'وضعیت'],
    [1, '93989036', 'عبدالمجید آق ارکاکلی', '۱۴۰۵/۰۹/۲۴', '۱۴۰۵/۰۹/۲۳', '۱۴۰۵/۰۹/۲۳', 1, 'استحقاقی', 'تایید نهایی'],
    [2, '27990199', 'محمدمهدی شیخ نیا', '۱۴۰۵/۰۹/۲۴', '۱۴۰۵/۰۹/۲۴', '۱۴۰۵/۰۹/۲۵', 2, 'استحقاقی', 'در حال بررسی نزد غلام محمد پقه'],
    [6, '27020572', 'محسن میرشکار مطلق', '۱۴۰۵/۰۹/۱۵', '۱۴۰۵/۰۹/۲۱', '۱۴۰۵/۰۹/۲۲', 2, 'استعلاجی', 'عدم تایید'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Daily');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }) as Buffer;

  const parsed = parseHourlyLeaveExcel(buf, 'daily-export.xls');
  assert.equal(parsed.detectedCategory, 'daily');
  assert.equal(parsed.detectedLabel, 'مرخصی روزانه');
  assert.equal(parsed.dailyCount, 3);
  assert.equal(parsed.totalParsed, 3);
  assert.equal(parsed.approvedCount, 1);
  assert.equal(parsed.pendingCount, 2);

  assert.equal(parsed.rows[0].leave_type, 'مرخصی روزانه');
  assert.equal(parsed.rows[0].sub_type, 'استحقاقی');
  assert.equal(parsed.rows[0].days_count, 1);
  assert.equal(parsed.rows[0].is_approved, true);

  assert.equal(parsed.rows[2].sub_type, 'استعلاجی');
  assert.equal(parsed.rows[2].days_count, 2);
  assert.equal(parsed.rows[2].is_approved, false);

  // Deduplication check for daily range
  const dup = isExistingLeaveDuplicate(
    {
      id: 10,
      emp_id: '93989036',
      leave_type: 'مرخصی روزانه',
      date_from: parsed.rows[0].use_date_iso,
      date_to: parsed.rows[0].date_to_iso,
      hours: 0,
      note: 'استحقاقی',
    },
    parsed.rows[0]
  );
  assert.equal(dup, true);

  // Manual overrideType should switch category to مأموریت
  const overridden = parseHourlyLeaveExcel(buf, 'daily-export.xls', 'مأموریت');
  assert.equal(overridden.detectedCategory, 'mission');
  assert.equal(overridden.missionCount, 3);
  assert.equal(overridden.rows[0].leave_type, 'مأموریت');
});

test('parseHourlyLeaveExcel auto-detects mission report by title and row type', () => {
  const aoa = [
    ['گزارش فرم مأموریت'],
    ['ردیف', 'کد پرسنلی', 'درخواست کننده', 'از تاریخ', 'تا تاریخ', 'تعداد روز', 'نوع', 'وضعیت'],
    [1, '1001', 'زهرا احمدی', '1405/09/10', '1405/09/11', 2, 'مأموریت اداری', 'تایید نهایی'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Mission');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  const parsed = parseHourlyLeaveExcel(buf, 'missions.xlsx');
  assert.equal(parsed.detectedCategory, 'mission');
  assert.equal(parsed.detectedLabel, 'مأموریت');
  assert.equal(parsed.missionCount, 1);
  assert.equal(parsed.rows[0].leave_type, 'مأموریت');
  assert.equal(parsed.rows[0].days_count, 2);
  assert.equal(parsed.rows[0].is_approved, true);
});
