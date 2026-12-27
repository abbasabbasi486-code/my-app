import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDaysIso,
  diffDaysIso,
  getJalaliMonthDays,
  getPersianWeekdayIndex,
  gregorianToJalali,
  isJalaliLeapYear,
  jalaliToGregorian,
  toEnglishDigits,
} from './jalali';
import { getOfficialHolidaysForJalaliYear } from './holidays-catalog';

test('gregorianToJalali and jalaliToGregorian round-trip accurately for 1404 and 1405', () => {
  assert.equal(gregorianToJalali('2025-03-21'), '1404/01/01');
  assert.equal(jalaliToGregorian('1404/01/01'), '2025-03-21');

  assert.equal(gregorianToJalali('2026-03-21'), '1405/01/01');
  assert.equal(jalaliToGregorian('1405/01/01'), '2026-03-21');

  assert.equal(gregorianToJalali('2026-12-23'), '1405/10/02');
  assert.equal(jalaliToGregorian('1405/10/02'), '2026-12-23');
});

test('handles leap year Esfand days properly', () => {
  // 1403 was a leap year (30 Esfand = 2025-03-20)
  assert.equal(isJalaliLeapYear(1403), true);
  assert.equal(getJalaliMonthDays(1403, 12), 30);
  assert.equal(jalaliToGregorian('1403/12/30'), '2025-03-20');

  // 1404 and 1405 are normal 29-day Esfand years
  assert.equal(isJalaliLeapYear(1404), false);
  assert.equal(getJalaliMonthDays(1404, 12), 29);
  assert.equal(isJalaliLeapYear(1405), false);
  assert.equal(getJalaliMonthDays(1405, 12), 29);

  // First 6 months have 31 days, months 7-11 have 30 days
  assert.equal(getJalaliMonthDays(1405, 1), 31);
  assert.equal(getJalaliMonthDays(1405, 6), 31);
  assert.equal(getJalaliMonthDays(1405, 7), 30);
  assert.equal(getJalaliMonthDays(1405, 11), 30);
});

test('Persian weekday index aligns Saturday=0 and Friday=6', () => {
  // 2026-12-23 is Wednesday (چهارشنبه = 4)
  assert.equal(getPersianWeekdayIndex('2026-12-23'), 4);
  assert.equal(getPersianWeekdayIndex('2026-12-25'), 6); // Friday
  assert.equal(getPersianWeekdayIndex('2026-12-26'), 0); // Saturday
});

test('date arithmetic helpers and digit normalization work', () => {
  assert.equal(addDaysIso('2026-12-23', 10), '2027-01-02');
  assert.equal(diffDaysIso('2026-12-20', '2026-12-23'), 3);
  assert.equal(toEnglishDigits('۱۴۰۵/۱۰/۰۲'), '1405/10/02');
});

test('official Iranian holiday catalog returns valid sorted Gregorian dates', () => {
  const hols1405 = getOfficialHolidaysForJalaliYear(1405);
  assert.ok(hols1405.length >= 20);
  assert.equal(hols1405[0].h_date, '2026-03-21');
  const bahman22 = hols1405.find((h) => gregorianToJalali(h.h_date) === '1405/11/22');
  assert.ok(bahman22);
});
