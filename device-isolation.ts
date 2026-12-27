import type { DeviceSettings, UserPermissions, UserRole } from './types';
import { hasPermission } from './permissions';

export interface NetworkAddressInfo {
  interfaceName: string;
  ip: string;
  url: string;
}

/**
 * Returns true only when the user is allowed to directly query or probe the ST-Face 130 device.
 * Regular LAN users without `manage_device` must only exchange data with the admin server.
 */
export function shouldProbeDeviceForUser(
  user: { role: UserRole; permissions: UserPermissions } | null | undefined
): boolean {
  return hasPermission(user, 'manage_device');
}

/**
 * Strips sensitive device connection credentials (IP, port, comm_key) when returning
 * bootstrap settings to users who do not have `manage_device` permission.
 */
export function sanitizeSettingsForUser(
  settings: DeviceSettings,
  canManageDevice: boolean
): DeviceSettings {
  if (canManageDevice) return settings;
  return {
    ...settings,
    device_ip: '',
    device_port: 0,
    comm_key: 0,
    auto_sync_minutes: 0,
  };
}

/**
 * Extracts non-internal IPv4 LAN URLs from os.networkInterfaces() output.
 */
export function extractLanUrls(
  interfaces: Record<
    string,
    Array<{ address: string; family: string | number; internal: boolean }> | undefined
  >,
  port: number
): NetworkAddressInfo[] {
  const results: NetworkAddressInfo[] = [];
  const seen = new Set<string>();
  const safePort = Number.isInteger(port) && port > 0 ? port : 3000;

  for (const [interfaceName, entries] of Object.entries(interfaces || {})) {
    if (!entries) continue;
    for (const entry of entries) {
      const isIpv4 = entry.family === 'IPv4' || entry.family === 4;
      if (!isIpv4 || entry.internal) continue;
      const ip = String(entry.address || '').trim();
      if (!ip || ip.startsWith('169.254.') || seen.has(ip)) continue;
      seen.add(ip);
      results.push({
        interfaceName,
        ip,
        url: `http://${ip}:${safePort}`,
      });
    }
  }

  // Prefer common private LAN ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x) first
  const rankIp = (ip: string) => {
    if (ip.startsWith('192.168.')) return 0;
    if (ip.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };

  return results.sort((a, b) => rankIp(a.ip) - rankIp(b.ip) || a.ip.localeCompare(b.ip));
}
