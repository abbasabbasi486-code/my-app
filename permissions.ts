import { UserPermissions, UserRole } from './types';

export const ALL_PERMISSIONS: UserPermissions = {
  view_reports: true,
  manage_employees: true,
  manage_groups: true,
  manage_calendar: true,
  manage_alerts: true,
  manage_device: true,
  manage_settings: true,
  edit_punches: true,
  approve_requests: true,
  manage_supplies: true,
  manage_meals: true,
  manage_meetings: true,
  manage_vehicles: true,
};

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  view_reports: true,
  manage_employees: false,
  manage_groups: false,
  manage_calendar: false,
  manage_alerts: false,
  manage_device: false,
  manage_settings: false,
  edit_punches: false,
  approve_requests: false,
  manage_supplies: false,
  manage_meals: false,
  manage_meetings: false,
  manage_vehicles: false,
};

export const PERMISSION_ITEMS: Array<{
  key: keyof UserPermissions;
  label: string;
  desc: string;
}> = [
  {
    key: 'view_reports',
    label: 'گزارش جامع تردد و اکسل',
    desc: 'مشاهده داشبورد، ریز ترددها، تحلیل‌ها و خروجی اکسل',
  },
  {
    key: 'manage_employees',
    label: 'مدیریت پرسنل',
    desc: 'افزودن، ویرایش، فعال/غیرفعال و حذف پرسنل',
  },
  {
    key: 'manage_groups',
    label: 'گروه‌ها و ساعات کاری',
    desc: 'تعریف گروه‌ها، شیفت‌ها و بازه‌های زمانی فصلی',
  },
  {
    key: 'manage_calendar',
    label: 'تقویم شمسی و مرخصی',
    desc: 'ثبت تعطیلات، مرخصی/مأموریت و ورود اکسل مرخصی',
  },
  {
    key: 'manage_alerts',
    label: 'اطلاع‌رسانی و شاد وب',
    desc: 'ارسال فردی/گروهی/بازه‌ای پیام در شاد و مدیریت آیدی‌ها',
  },
  {
    key: 'manage_device',
    label: 'دستگاه و فایل فلش',
    desc: 'تنظیم IP، همگام‌سازی ST-Face 130 و ورود فایل فلش/بکاپ',
  },
  {
    key: 'manage_settings',
    label: 'پشتیبان‌گیری و تنظیمات',
    desc: 'ایجاد، بازیابی و مدیریت پوشه پشتیبان و لینک‌های پنل پرسنل',
  },
  {
    key: 'edit_punches',
    label: 'ثبت تردد دستی/اصلاحی',
    desc: 'افزودن ساعت ورود یا خروج جاافتاده پرسنل',
  },
  {
    key: 'approve_requests',
    label: 'تأیید مرخصی و مأموریت',
    desc: 'بررسی، تأیید، رد یا ارجاع درخواست‌های مرخصی و مأموریت (معاون / ریاست)',
  },
  {
    key: 'manage_supplies',
    label: 'کارشناس اقلام مصرفی',
    desc: 'مشاهده کارتابل، تأیید، ارجاع یا تحویل درخواست‌های اقلام مصرفی',
  },
  {
    key: 'manage_meals',
    label: 'کارشناس غذا و ناهار',
    desc: 'مشاهده کارتابل درخواست‌های غذا، آمار روزانه و تحویل ناهار',
  },
  {
    key: 'manage_meetings',
    label: 'کارشناس جلسات و سالن اجتماعات',
    desc: 'مدیریت رزرو سالن اجتماعات، پذیرایی و تجهیزات جلسات اداره',
  },
  {
    key: 'manage_vehicles',
    label: 'کارشناس وسیله نقلیه',
    desc: 'مشاهده و تأیید و مدیریت درخواست‌های خودرو و حمل‌ونقل (مبدأ، مقصد، ساعت و مسافران)',
  },
];

export function hasPermission(
  user: { role: UserRole; permissions: UserPermissions } | null | undefined,
  perm: keyof UserPermissions
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Boolean(user.permissions?.[perm]);
}
