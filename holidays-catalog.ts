import { jalaliToGregorian } from './jalali';
import { Holiday } from './types';

interface OfficialHolidayEntry {
  jm: number;
  jd: number;
  title: string;
}

/**
 * Fixed solar holidays observed annually in Iran's official Jalali calendar
 */
const FIXED_SOLAR_HOLIDAYS: OfficialHolidayEntry[] = [
  { jm: 1, jd: 1, title: 'جشن نوروز (آغاز سال نو)' },
  { jm: 1, jd: 2, title: 'عید نوروز' },
  { jm: 1, jd: 3, title: 'عید نوروز' },
  { jm: 1, jd: 4, title: 'عید نوروز' },
  { jm: 1, jd: 12, title: 'روز جمهوری اسلامی' },
  { jm: 1, jd: 13, title: 'روز طبیعت (سیزده‌بدر)' },
  { jm: 3, jd: 14, title: 'رحلت حضرت امام خمینی' },
  { jm: 3, jd: 15, title: 'قیام ۱۵ خرداد' },
  { jm: 11, jd: 22, title: 'پیروزی انقلاب اسلامی' },
  { jm: 12, jd: 29, title: 'روز ملی شدن صنعت نفت ایران' },
];

/**
 * Curated lunar-based official Iranian holidays for years 1404 and 1405
 * (supplementing fixed solar holidays when live calendar API is unavailable)
 */
const LUNAR_HOLIDAYS_BY_YEAR: Record<number, OfficialHolidayEntry[]> = {
  1404: [
    { jm: 1, jd: 11, title: 'عید سعید فطر' },
    { jm: 1, jd: 12, title: 'تعطیلات عید سعید فطر' },
    { jm: 2, jd: 4, title: 'شهادت امام جعفر صادق (ع)' },
    { jm: 3, jd: 16, title: 'عید سعید قربان' },
    { jm: 3, jd: 24, title: 'عید سعید غدیر خم' },
    { jm: 4, jd: 14, title: 'تاسوعای حسینی' },
    { jm: 4, jd: 15, title: 'عاشورای حسینی' },
    { jm: 5, jd: 23, title: 'اربعین حسینی' },
    { jm: 5, jd: 31, title: 'رحلت رسول اکرم و شهادت امام حسن مجتبی (ع)' },
    { jm: 6, jd: 2, title: 'شهادت امام رضا (ع)' },
    { jm: 6, jd: 10, title: 'شهادت امام حسن عسکری (ع)' },
    { jm: 6, jd: 19, title: 'میلاد رسول اکرم و امام جعفر صادق (ع)' },
    { jm: 9, jd: 3, title: 'شهادت حضرت فاطمه زهرا (س)' },
    { jm: 10, jd: 13, title: 'ولادت امام علی (ع) و روز پدر' },
    { jm: 10, jd: 27, title: 'مبعث رسول اکرم (ص)' },
    { jm: 11, jd: 15, title: 'ولادت حضرت قائم (عج)' },
    { jm: 12, jd: 20, title: 'شهادت حضرت علی (ع)' },
    { jm: 12, jd: 29, title: 'روز ملی شدن صنعت نفت و عید سعید فطر' },
  ],
  1405: [
    { jm: 1, jd: 1, title: 'عید سعید فطر و جشن نوروز' },
    { jm: 1, jd: 2, title: 'عید نوروز و تعطیلات عید فطر' },
    { jm: 1, jd: 24, title: 'شهادت امام جعفر صادق (ع)' },
    { jm: 3, jd: 6, title: 'عید سعید قربان' },
    { jm: 3, jd: 14, title: 'عید سعید غدیر خم و رحلت امام خمینی' },
    { jm: 4, jd: 3, title: 'تاسوعای حسینی' },
    { jm: 4, jd: 4, title: 'عاشورای حسینی' },
    { jm: 5, jd: 12, title: 'اربعین حسینی' },
    { jm: 5, jd: 20, title: 'رحلت رسول اکرم و شهادت امام حسن مجتبی (ع)' },
    { jm: 5, jd: 22, title: 'شهادت امام رضا (ع)' },
    { jm: 5, jd: 30, title: 'شهادت امام حسن عسکری (ع)' },
    { jm: 6, jd: 8, title: 'میلاد رسول اکرم و امام جعفر صادق (ع)' },
    { jm: 8, jd: 22, title: 'شهادت حضرت فاطمه زهرا (س)' },
    { jm: 10, jd: 2, title: 'ولادت حضرت امام علی (ع) و روز پدر' },
    { jm: 10, jd: 16, title: 'مبعث رسول اکرم (ص)' },
    { jm: 11, jd: 4, title: 'ولادت حضرت قائم (عج)' },
    { jm: 12, jd: 9, title: 'شهادت حضرت علی (ع)' },
    { jm: 12, jd: 19, title: 'عید سعید فطر' },
    { jm: 12, jd: 20, title: 'تعطیلات عید سعید فطر' },
  ],
  1406: [
    { jm: 1, jd: 13, title: 'روز طبیعت و شهادت امام جعفر صادق (ع)' },
    { jm: 2, jd: 26, title: 'عید سعید قربان' },
    { jm: 3, jd: 4, title: 'عید سعید غدیر خم' },
    { jm: 3, jd: 24, title: 'تاسوعای حسینی' },
    { jm: 3, jd: 25, title: 'عاشورای حسینی' },
    { jm: 5, jd: 2, title: 'اربعین حسینی' },
    { jm: 5, jd: 10, title: 'رحلت رسول اکرم (ص)' },
    { jm: 5, jd: 12, title: 'شهادت امام رضا (ع)' },
    { jm: 5, jd: 20, title: 'شهادت امام حسن عسکری (ع)' },
    { jm: 5, jd: 29, title: 'میلاد رسول اکرم (ص)' },
    { jm: 8, jd: 12, title: 'شهادت حضرت فاطمه زهرا (س)' },
    { jm: 9, jd: 21, title: 'ولادت حضرت امام علی (ع)' },
    { jm: 10, jd: 5, title: 'مبعث رسول اکرم (ص)' },
    { jm: 10, jd: 23, title: 'ولادت حضرت قائم (عج)' },
    { jm: 11, jd: 28, title: 'شهادت حضرت علی (ع)' },
    { jm: 12, jd: 8, title: 'عید سعید فطر' },
    { jm: 12, jd: 9, title: 'تعطیلات عید سعید فطر' },
  ],
};

export function getOfficialHolidaysForJalaliYear(jy: number, jmFilter?: number): Holiday[] {
  const byDate = new Map<string, string>();
  const combined = [...FIXED_SOLAR_HOLIDAYS, ...(LUNAR_HOLIDAYS_BY_YEAR[jy] || [])];

  for (const item of combined) {
    if (jmFilter && item.jm !== jmFilter) continue;
    const jStr = `${jy}/${String(item.jm).padStart(2, '0')}/${String(item.jd).padStart(2, '0')}`;
    const gStr = jalaliToGregorian(jStr);
    const existing = byDate.get(gStr);
    if (existing && !existing.includes(item.title)) {
      byDate.set(gStr, `${existing} / ${item.title}`);
    } else if (!existing) {
      byDate.set(gStr, item.title);
    }
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([h_date, title]) => ({
      h_date,
      title,
      source: 'official' as const,
    }));
}
