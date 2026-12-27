export type ThemeMode = 'light' | 'dark';
export type FontSizeScale = 'sm' | 'md' | 'lg' | 'xl';

export interface UiPreferences {
  theme: ThemeMode;
  fontSize: FontSizeScale;
  fontSizePx: number;
  sidebarWidthPx: number;
}

const STORAGE_KEY = 'attendance_ui_preferences_v1';

export const FONT_SIZE_MIN = 12;
export const FONT_SIZE_MAX = 22;

export const SIDEBAR_WIDTH_MIN = 210;
export const SIDEBAR_WIDTH_MAX = 420;
export const SIDEBAR_WIDTH_DEFAULT = 256;

export const FONT_SIZE_OPTIONS: Array<{
  id: FontSizeScale;
  label: string;
  px: number;
  desc: string;
}> = [
  { id: 'sm', label: 'کوچک', px: 13.5, desc: 'مناسب نمایش ردیف‌ها و ستون‌های بیشتر در یک صفحه' },
  { id: 'md', label: 'معمولی', px: 15, desc: 'اندازه استاندارد و متعادل (پیشنهادی)' },
  { id: 'lg', label: 'بزرگ', px: 16.5, desc: 'خوانایی بالاتر برای نمایشگرهای بزرگ' },
  { id: 'xl', label: 'خیلی بزرگ', px: 18.5, desc: 'بیشترین وضوح متن و اعداد جداول' },
];

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  theme: 'light',
  fontSize: 'md',
  fontSizePx: 15,
  sidebarWidthPx: SIDEBAR_WIDTH_DEFAULT,
};

export function clampFontSizePx(px: number): number {
  if (!Number.isFinite(px)) return DEFAULT_UI_PREFERENCES.fontSizePx;
  return Math.round(Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, px)) * 2) / 2;
}

export function clampSidebarWidthPx(px: number): number {
  if (!Number.isFinite(px)) return SIDEBAR_WIDTH_DEFAULT;
  return Math.round(Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, px)));
}

export function inferFontSizeScale(px: number): FontSizeScale {
  let closest = FONT_SIZE_OPTIONS[1];
  let bestDist = Infinity;
  for (const opt of FONT_SIZE_OPTIONS) {
    const d = Math.abs(opt.px - px);
    if (d < bestDist) {
      bestDist = d;
      closest = opt;
    }
  }
  return closest.id;
}

export function loadUiPreferences(): UiPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_UI_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    const theme: ThemeMode = parsed.theme === 'dark' ? 'dark' : 'light';
    const validSizes: FontSizeScale[] = ['sm', 'md', 'lg', 'xl'];
    const fallbackScale: FontSizeScale = validSizes.includes(parsed.fontSize as FontSizeScale)
      ? (parsed.fontSize as FontSizeScale)
      : 'md';
    const fallbackPx =
      FONT_SIZE_OPTIONS.find((o) => o.id === fallbackScale)?.px ??
      DEFAULT_UI_PREFERENCES.fontSizePx;
    const fontSizePx =
      typeof parsed.fontSizePx === 'number'
        ? clampFontSizePx(parsed.fontSizePx)
        : fallbackPx;
    const sidebarWidthPx =
      typeof parsed.sidebarWidthPx === 'number'
        ? clampSidebarWidthPx(parsed.sidebarWidthPx)
        : SIDEBAR_WIDTH_DEFAULT;
    return {
      theme,
      fontSize: inferFontSizeScale(fontSizePx),
      fontSizePx,
      sidebarWidthPx,
    };
  } catch {
    return DEFAULT_UI_PREFERENCES;
  }
}

export function saveUiPreferences(prefs: UiPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function applyUiPreferences(prefs: UiPreferences): void {
  const root = document.documentElement;
  if (prefs.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const px = clampFontSizePx(prefs.fontSizePx);
  root.style.fontSize = `${px}px`;
  root.style.setProperty('--font-scale', String(px / 15));
  root.dataset.fontSize = prefs.fontSize;
}
