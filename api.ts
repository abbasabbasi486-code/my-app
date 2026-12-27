import type { DetectedExcelCategory, HourlyLeavePreviewRow } from './leave-excel-import';
import type { NetworkAddressInfo } from './device-isolation';
import {
  AppDatabase,
  ApproverDirectoryItem,
  BackupStatusPayload,
  ConnectionTestResult,
  DailyStatus,
  DeviceSettings,
  Employee,
  EmployeePortalLinks,
  EmployeePortalPayload,
  EssentialAppLink,
  Holiday,
  LeaveConflictItem,
  LeaveRecord,
  LeaveRequest,
  LeaveRequestQuotaSummary,
  LeaveSubtype,
  LeaveType,
  MissionTransportMode,
  MessengerLog,
  MessengerProvider,
  MessengerProviderStatus,
  MessengerSettings,
  OfficeRequest,
  OfficeRequestCategory,
  OfficeRequestItem,
  PublicUser,
  RequestRoutingConfig,
  SharedAppFileInfo,
  Shift,
  ShiftScheduleOverride,
  StorageStatsPayload,
  UserPermissions,
  UserRole,
  WorkGroup,
} from './types';

export interface NetworkInfoPayload {
  port: number;
  hostname: string;
  urls: NetworkAddressInfo[];
  deviceSyncInProgress: boolean;
  dbVersion: number;
  dbUpdatedAt: string;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  envPasscodeEnabled: boolean;
  authenticated: boolean;
  user: PublicUser | null;
  appVersion?: string;
}

export interface AuthLoginResponse {
  ok: boolean;
  token: string;
  user: PublicUser;
}

// Keep opaque auth token strictly in JS memory (never in localStorage or sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export interface LeaveExcelPreviewResponse {
  ok: boolean;
  mode: 'preview';
  title: string;
  sheetName: string;
  detectedCategory: DetectedExcelCategory;
  detectedLabel: string;
  hourlyCount: number;
  dailyCount: number;
  missionCount: number;
  totalParsed: number;
  approvedCount: number;
  pendingCount: number;
  duplicateInFileCount: number;
  duplicateDbCount: number;
  unapprovedSkipCount: number;
  readyCount: number;
  missingEmployeesCount: number;
  warnings: string[];
  rows: HourlyLeavePreviewRow[];
}

export interface LeaveExcelCommitResponse {
  ok: boolean;
  mode: 'commit';
  detectedCategory: DetectedExcelCategory;
  detectedLabel: string;
  addedLeaves: number;
  addedEmployees: number;
  updatedNames: number;
  skippedDuplicates: number;
  skippedUnapproved: number;
  minDate: string;
  maxDate: string;
  warnings: string[];
  message: string;
}

export interface BootstrapPayload {
  settings: DeviceSettings;
  shifts: Shift[];
  groups: WorkGroup[];
  employees: Employee[];
  logs: AppDatabase['logs'];
  leaves: LeaveRecord[];
  holidays: Holiday[];
  schedule_overrides: ShiftScheduleOverride[];
  messenger: MessengerSettings;
  messenger_logs: MessengerLog[];
  messenger_status: MessengerProviderStatus;
  todayIso: string;
  pending_requests_count?: number;
  pending_minutes_count?: number;
  db_version?: number;
  app_version?: string;
}

export interface EnrichedLeaveRequest extends LeaveRequest {
  quota: LeaveRequestQuotaSummary;
  conflicts: LeaveConflictItem[];
  hasBlockingConflict: boolean;
}

export interface LeaveRequestsListResponse {
  requests: EnrichedLeaveRequest[];
  stats: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    cancelled: number;
  };
  groups: WorkGroup[];
}

export class ApiRequestError extends Error {
  status: number;
  conflicts?: LeaveConflictItem[];
  requiresOverride?: boolean;

  constructor(
    message: string,
    status: number,
    conflicts?: LeaveConflictItem[],
    requiresOverride?: boolean
  ) {
    super(message);
    this.status = status;
    this.conflicts = conflicts;
    this.requiresOverride = requiresOverride;
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(url, {
    ...options,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    conflicts?: LeaveConflictItem[];
    requiresOverride?: boolean;
  };
  if (!res.ok) {
    throw new ApiRequestError(
      data.error || 'خطای ارتباط با سرور',
      res.status,
      data.conflicts,
      data.requiresOverride
    );
  }
  return data as T;
}

export async function downloadAuthenticated(url: string, fallbackName: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || 'خطا در دانلود فایل');
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackName;
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}

export async function fetchAuthenticatedBase64(
  url: string,
  fallbackName: string
): Promise<{ base64: string; filename: string }> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || 'خطا در دریافت فایل اکسل از سرور');
  }
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackName;
  const bytes = new Uint8Array(await res.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return { base64: btoa(binary), filename };
}

export const api = {
  authStatus: () => requestJson<AuthStatusResponse>('/api/auth/status'),

  authSetup: (payload: { username: string; display_name: string; password: string }) =>
    requestJson<AuthLoginResponse>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  authLogin: (payload: { username: string; password: string }) =>
    requestJson<AuthLoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  authLogout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    requestJson<{ ok: boolean; message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getUsers: () => requestJson<{ users: PublicUser[] }>('/api/users'),

  saveUser: (payload: {
    id?: number;
    username: string;
    display_name: string;
    role: UserRole;
    active: boolean;
    permissions: UserPermissions;
    emp_id?: string;
    approver_group_ids?: number[];
    delegate_approver_user_id?: number | null;
    password?: string;
  }) =>
    requestJson<{ ok: boolean; user: PublicUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteUser: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),

  bootstrap: () => requestJson<BootstrapPayload>('/api/bootstrap'),

  saveSettings: (payload: Partial<DeviceSettings>) =>
    requestJson<{ ok: boolean; settings: DeviceSettings }>('/api/settings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncDevice: () =>
    requestJson<{
      ok: boolean;
      message: string;
      addedLogs?: number;
      addedUsers?: number;
      minDate?: string;
      maxDate?: string;
      settings: DeviceSettings;
    }>('/api/device/sync', {
      method: 'POST',
    }),

  resetDatabase: () =>
    requestJson<{ ok: boolean; message: string }>('/api/reset', {
      method: 'POST',
    }),

  saveEmployee: (payload: Partial<Employee> & { emp_id: string; name: string }) =>
    requestJson<{ ok: boolean; employee: Employee }>('/api/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleEmployeeStatus: (empId: string, active: boolean) =>
    requestJson<{ ok: boolean; employee: Employee }>(
      `/api/employees/${encodeURIComponent(empId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      }
    ),

  deleteEmployee: (empId: string) =>
    requestJson<{ ok: boolean }>(`/api/employees/${encodeURIComponent(empId)}`, {
      method: 'DELETE',
    }),

  bulkSaveShadIds: (items: Array<{ emp_id: string; messenger_chat_id: string }>) =>
    requestJson<{ ok: boolean; updatedCount: number; message: string }>(
      '/api/employees/bulk-shad-ids',
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      }
    ),

  saveGroup: (payload: Partial<WorkGroup> & { name: string }) =>
    requestJson<{ ok: boolean; group: WorkGroup }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteGroup: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/groups/${id}`, { method: 'DELETE' }),

  saveShift: (payload: Partial<Shift> & { name: string; start_time: string; end_time: string }) =>
    requestJson<{ ok: boolean; shift: Shift }>('/api/shifts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteShift: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/shifts/${id}`, { method: 'DELETE' }),

  saveScheduleOverride: (
    payload: Omit<ShiftScheduleOverride, 'id'> & { id?: number }
  ) =>
    requestJson<{ ok: boolean; override: ShiftScheduleOverride }>('/api/schedule-overrides', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteScheduleOverride: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/schedule-overrides/${id}`, { method: 'DELETE' }),

  saveMessengerSettings: (payload: Partial<MessengerSettings>) =>
    requestJson<{ ok: boolean; messenger: MessengerSettings }>('/api/messenger/settings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendMessengerAlerts: (payload: {
    provider?: MessengerProvider;
    items: Array<{
      emp_id: string;
      emp_name: string;
      date: string;
      status: DailyStatus;
      chat_id?: string;
      message: string;
    }>;
  }) =>
    requestJson<{
      ok: boolean;
      sentCount: number;
      failedCount: number;
      results: Array<{
        emp_id: string;
        emp_name: string;
        ok: boolean;
        detail: string;
      }>;
      message: string;
    }>('/api/messenger/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  clearMessengerLogs: () =>
    requestJson<{ ok: boolean }>('/api/messenger/logs', { method: 'DELETE' }),

  recordMessengerResults: (payload: {
    provider: MessengerProvider;
    items: Array<{
      emp_id: string;
      emp_name: string;
      date: string;
      status: DailyStatus;
      chat_id?: string;
      message: string;
      ok: boolean;
      detail: string;
    }>;
  }) =>
    requestJson<{ ok: boolean; recordedCount: number; message: string }>(
      '/api/messenger/record-results',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  runConnectionTest: (scope: 'all' | 'device' = 'all') =>
    requestJson<ConnectionTestResult>(`/api/diagnostics/connection?scope=${scope}`, {
      method: 'POST',
    }),

  addLeave: (payload: Omit<LeaveRecord, 'id'> & { confirm_override?: boolean }) =>
    requestJson<{ ok: boolean; leave: LeaveRecord; warnings?: LeaveConflictItem[] }>('/api/leaves', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteLeave: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/leaves/${id}`, { method: 'DELETE' }),

  getPortalMe: () => requestJson<EmployeePortalPayload>('/api/portal/me'),

  getLeaveRequests: () => requestJson<LeaveRequestsListResponse>('/api/leave-requests'),

  submitLeaveRequest: (payload: {
    emp_id?: string;
    leave_type: LeaveType;
    leave_subtype?: LeaveSubtype;
    date_from: string;
    date_to: string;
    hours?: number;
    time_from?: string;
    time_to?: string;
    province?: string;
    city?: string;
    letter_number?: string;
    destination?: string;
    transport_mode?: MissionTransportMode;
    vehicle_preferences?: {
      vehicle_kind?: string;
      vehicle_origin?: string;
      vehicle_depart_time?: string;
      vehicle_return_time?: string;
      passenger_count?: number;
      note?: string;
    };
    assigned_approver_user_id?: number;
    reason: string;
  }) =>
    requestJson<{ ok: boolean; request: LeaveRequest; vehicle_request?: OfficeRequest; warnings?: LeaveConflictItem[] }>(
      '/api/leave-requests',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  saveBonusLeave: (payload: {
    mode: 'single' | 'all_active';
    emp_id?: string;
    jalaliYear: number;
    days: number;
  }) =>
    requestJson<{
      ok: boolean;
      updatedCount: number;
      jalaliYear: number;
      days: number;
      message: string;
    }>('/api/employees/bonus-leave', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveLeavePolicy: (payload: { annual_earned_leave_days: number; leave_hours_per_day: number }) =>
    requestJson<{ ok: boolean; settings: DeviceSettings; message: string }>(
      '/api/settings/leave-policy',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  savePortalLinks: (payload: {
    office_automation_url: string;
    office_automation_label?: string;
    my_medu_url: string;
    essential_apps: EssentialAppLink[];
  }) =>
    requestJson<{
      ok: boolean;
      settings: DeviceSettings;
      portal_links: EmployeePortalLinks;
      message: string;
    }>('/api/settings/portal-links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveSharedAppsConfig: (shared_apps_dir: string) =>
    requestJson<{
      ok: boolean;
      settings: DeviceSettings;
      shared_apps: {
        ok: boolean;
        configured: string;
        resolved: string;
        error?: string;
        files: SharedAppFileInfo[];
      };
      message: string;
    }>('/api/settings/shared-apps-config', {
      method: 'POST',
      body: JSON.stringify({ shared_apps_dir }),
    }),

  getSharedAppFiles: () =>
    requestJson<{
      ok: boolean;
      configured: string;
      resolved: string;
      error?: string;
      files: SharedAppFileInfo[];
    }>('/api/shared-apps/files'),

  getApprovers: () =>
    requestJson<{ approvers: ApproverDirectoryItem[]; routing: RequestRoutingConfig }>(
      '/api/approvers'
    ),

  saveRoutingConfig: (payload: RequestRoutingConfig) =>
    requestJson<{ ok: boolean; routing: RequestRoutingConfig; message: string }>(
      '/api/settings/routing',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  getOfficeRequests: (scope?: 'mine') =>
    requestJson<{
      todayIso: string;
      requests: OfficeRequest[];
      stats: {
        supplyPending: number;
        mealPending: number;
        meetingPending: number;
        vehiclePending: number;
        todayMealCount: number;
        todayMealRequests: number;
        todayMeetingCount: number;
        totalPending: number;
      };
    }>(scope === 'mine' ? '/api/office-requests?scope=mine' : '/api/office-requests'),

  submitOfficeRequest: (payload: {
    emp_id?: string;
    category: OfficeRequestCategory;
    target_date: string;
    items?: OfficeRequestItem[];
    meal_type?: string;
    meal_count?: number;
    meeting_title?: string;
    meeting_hall?: string;
    meeting_time_from?: string;
    meeting_time_to?: string;
    attendee_count?: number;
    meeting_services?: string[];
    vehicle_kind?: string;
    vehicle_origin?: string;
    vehicle_destination?: string;
    vehicle_depart_time?: string;
    vehicle_return_time?: string;
    passenger_count?: number;
    assigned_handler_user_id?: number;
    note?: string;
  }) =>
    requestJson<{ ok: boolean; request: OfficeRequest; warning?: string }>('/api/office-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelOfficeRequest: (id: number) =>
    requestJson<{ ok: boolean; request: OfficeRequest }>(`/api/office-requests/${id}/cancel`, {
      method: 'POST',
    }),

  referOfficeRequest: (id: number, payload: { to_user_id: number; note?: string }) =>
    requestJson<{ ok: boolean; request: OfficeRequest }>(`/api/office-requests/${id}/refer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewOfficeRequest: (
    id: number,
    payload: {
      decision: 'approve' | 'fulfill' | 'reject';
      handler_note?: string;
      assign_specialist_user_id?: number;
      assigned_vehicle_type?: string;
      vehicle_plate?: string;
      vehicle_driver?: string;
      assigned_vehicles?: { type: string; plate: string; driver?: string }[];
    }
  ) =>
    requestJson<{ ok: boolean; request: OfficeRequest; message?: string; missionFinalized?: boolean }>(`/api/office-requests/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveAndExit: (payload?: { createBackup?: boolean }) =>
    requestJson<{
      ok: boolean;
      savedAt: string;
      appVersion?: string;
      backupFilename?: string;
      message: string;
    }>('/api/system/save-and-exit', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  cancelLeaveRequest: (id: number) =>
    requestJson<{ ok: boolean; request: LeaveRequest }>(`/api/leave-requests/${id}/cancel`, {
      method: 'POST',
    }),

  referLeaveRequest: (id: number, payload: { to_user_id: number; note?: string }) =>
    requestJson<{ ok: boolean; request: LeaveRequest }>(`/api/leave-requests/${id}/refer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewLeaveRequest: (
    id: number,
    payload: { decision: 'approve' | 'reject'; review_note?: string; confirm_override?: boolean }
  ) =>
    requestJson<{
      ok: boolean;
      request: LeaveRequest;
      leave?: LeaveRecord;
      warnings?: LeaveConflictItem[];
    }>(`/api/leave-requests/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importLeavesExcelPreview: (payload: {
    fileBase64: string;
    fileName: string;
    approvedOnly: boolean;
    createMissingEmployees: boolean;
    overrideType?: LeaveType;
  }) =>
    requestJson<LeaveExcelPreviewResponse>('/api/leaves/import-excel', {
      method: 'POST',
      body: JSON.stringify({ ...payload, mode: 'preview' }),
    }),

  importLeavesExcelCommit: (payload: {
    fileBase64: string;
    fileName: string;
    approvedOnly: boolean;
    createMissingEmployees: boolean;
    overrideType?: LeaveType;
  }) =>
    requestJson<LeaveExcelCommitResponse>('/api/leaves/import-excel', {
      method: 'POST',
      body: JSON.stringify({ ...payload, mode: 'commit' }),
    }),

  saveHoliday: (payload: Holiday) =>
    requestJson<{ ok: boolean; holiday: Holiday }>('/api/holidays', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteHoliday: (hDate: string) =>
    requestJson<{ ok: boolean }>(`/api/holidays/${encodeURIComponent(hDate)}`, {
      method: 'DELETE',
    }),

  fetchHolidays: (year: number, month?: number) =>
    requestJson<{
      ok: boolean;
      source: 'api' | 'official';
      addedCount: number;
      updatedCount: number;
      totalFetched: number;
      message: string;
      holidays: Holiday[];
    }>('/api/holidays/fetch', {
      method: 'POST',
      body: JSON.stringify({ year, month }),
    }),

  getLogsForDay: (empId: string, date: string) =>
    requestJson<{ ok: boolean; logs: AppDatabase['logs'] }>(
      `/api/logs/day?emp_id=${encodeURIComponent(empId)}&date=${encodeURIComponent(date)}`
    ),

  addManualPunch: (payload: {
    emp_id: string;
    date: string;
    time: string;
    punch_state?: number;
    verify_type?: number;
  }) =>
    requestJson<{ ok: boolean; message: string; log?: AppDatabase['logs'][number] }>(
      '/api/logs/manual',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  updateManualPunch: (
    id: number,
    payload: { time: string; punch_state?: number; verify_type?: number }
  ) =>
    requestJson<{ ok: boolean; message: string; log?: AppDatabase['logs'][number] }>(
      `/api/logs/${id}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  deleteManualPunch: (id: number) =>
    requestJson<{ ok: boolean; message: string }>(`/api/logs/${id}`, {
      method: 'DELETE',
    }),

  importUsbFile: (content: string) =>
    requestJson<{
      ok: boolean;
      addedLogs: number;
      addedEmployees: number;
      parsedCount: number;
      minDate?: string;
      maxDate?: string;
      message: string;
    }>('/api/import-file', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  importBackupFile: (contentBase64: string, includeDeleted: boolean) =>
    requestJson<{
      ok: boolean;
      deviceSerial: string;
      backupTimestamp: string;
      liveCount: number;
      deletedCount: number;
      addedLogs: number;
      addedEmployees: number;
      minDate?: string;
      maxDate?: string;
      message: string;
    }>('/api/import-backup', {
      method: 'POST',
      body: JSON.stringify({ contentBase64, includeDeleted }),
    }),

  getBackups: () => requestJson<BackupStatusPayload>('/api/backups'),

  saveBackupConfig: (payload: {
    backup_dir: string;
    auto_backup_enabled?: boolean;
    auto_backup_interval_mins?: number;
  }) =>
    requestJson<BackupStatusPayload & { ok: boolean; message: string }>('/api/backups/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createBackup: () =>
    requestJson<{
      ok: boolean;
      filename: string;
      sizeBytes: number;
      message: string;
      status: BackupStatusPayload;
    }>('/api/backups/create', {
      method: 'POST',
    }),

  restoreBackup: (filename: string) =>
    requestJson<{ ok: boolean; message: string }>(
      `/api/backups/restore/${encodeURIComponent(filename)}`,
      { method: 'POST' }
    ),

  deleteBackup: (filename: string) =>
    requestJson<{ ok: boolean; message: string }>(
      `/api/backups/${encodeURIComponent(filename)}`,
      { method: 'DELETE' }
    ),

  getVersion: () =>
    requestJson<{ version: number; updatedAt: string; appVersion?: string }>('/api/version'),

  getNetworkInfo: () =>
    requestJson<NetworkInfoPayload & { appVersion?: string }>('/api/network-info'),

  getYearStats: () =>
    requestJson<StorageStatsPayload>('/api/backups/year-stats'),

  archiveYear: (payload: { jalaliYear: number; pruneActive: boolean }) =>
    requestJson<{
      ok: boolean;
      filename: string;
      sizeBytes: number;
      archivedLogs: number;
      archivedLeaves: number;
      prunedLogs: number;
      prunedLeaves: number;
      message: string;
      stats: StorageStatsPayload;
    }>('/api/backups/archive-year', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  restoreArchive: (filename: string) =>
    requestJson<{
      ok: boolean;
      addedLogs: number;
      addedLeaves: number;
      addedHolidays: number;
      message: string;
      stats: StorageStatsPayload;
    }>(`/api/backups/restore-archive/${encodeURIComponent(filename)}`, {
      method: 'POST',
    }),
};

export function buildExcelExportUrl(params: {
  dateFrom: string;
  dateTo: string;
  empId?: string;
  groupId?: number | 'all';
  includeInactive?: boolean;
}): string {
  const qs = new URLSearchParams({
    date_from: params.dateFrom,
    date_to: params.dateTo,
  });
  if (params.empId) qs.set('emp_id', params.empId);
  if (params.groupId && params.groupId !== 'all') qs.set('group_id', String(params.groupId));
  if (params.includeInactive) qs.set('include_inactive', '1');
  return `/api/export/excel?${qs.toString()}`;
}
