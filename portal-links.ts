import { DeviceSettings, EmployeePortalLinks, EssentialAppLink } from './types';

export const DEFAULT_OFFICE_AUTOMATION_URL = 'http://172.21.15.2';
export const DEFAULT_OFFICE_AUTOMATION_LABEL = 'اتوماسیون اداری';
export const DEFAULT_MY_MEDU_URL = 'https://my.medu.ir';

export const OFFICE_AUTOMATION_PRESETS = [
  { label: 'شبکه داخلی (172.21.15.2)', url: 'http://172.21.15.2' },
  { label: 'تحت وب (dabir.goledu.ir)', url: 'https://dabir.goledu.ir' },
] as const;

function looksLikeLocalOrIpHost(raw: string): boolean {
  const hostPart = raw.split('/')[0].split(':')[0].toLowerCase();
  if (hostPart === 'localhost') return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostPart)) return true;
  return false;
}

/**
 * Normalizes and validates an admin-configured external portal URL.
 * Returns '' for empty input, normalized http(s) URL when valid, or null when invalid/unsafe.
 */
export function normalizeSafeExternalUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Reject dangerous schemes explicitly
  if (/^(javascript|data|vbscript|file|blob):/i.test(trimmed)) {
    return null;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    // Reject any other unknown scheme like ftp:
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate) && !looksLikeLocalOrIpHost(candidate)) {
      return null;
    }
    candidate = looksLikeLocalOrIpHost(candidate)
      ? `http://${candidate}`
      : `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || parsed.hostname.length > 253) return null;
    return parsed.href.replace(/\/$/, '') === parsed.origin ? parsed.origin : parsed.href;
  } catch {
    return null;
  }
}

export function formatUrlDisplayHost(url: string): string {
  const normalized = normalizeSafeExternalUrl(url);
  if (!normalized) return '';
  try {
    const parsed = new URL(normalized);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}

export function sanitizeEssentialApps(raw: unknown): EssentialAppLink[] {
  if (!Array.isArray(raw)) return [];
  const out: EssentialAppLink[] = [];
  for (let i = 0; i < raw.length && out.length < 20; i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 60) : '';
    const url = normalizeSafeExternalUrl(item.url);
    const description =
      typeof item.description === 'string' ? item.description.trim().slice(0, 120) : '';
    if (!title || !url) continue;
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 40)
        : `app-${i + 1}-${Date.now()}`;
    out.push({ id, title, url, description });
  }
  return out;
}

export function resolvePortalLinks(
  settings?: Partial<DeviceSettings> | null
): EmployeePortalLinks {
  const officeNorm = normalizeSafeExternalUrl(settings?.office_automation_url);
  const myMeduNorm = normalizeSafeExternalUrl(settings?.my_medu_url);
  const label =
    typeof settings?.office_automation_label === 'string' &&
    settings.office_automation_label.trim()
      ? settings.office_automation_label.trim().slice(0, 50)
      : DEFAULT_OFFICE_AUTOMATION_LABEL;

  return {
    office_automation_url: officeNorm || DEFAULT_OFFICE_AUTOMATION_URL,
    office_automation_label: label,
    my_medu_url: myMeduNorm || DEFAULT_MY_MEDU_URL,
    essential_apps: sanitizeEssentialApps(settings?.essential_apps),
  };
}
