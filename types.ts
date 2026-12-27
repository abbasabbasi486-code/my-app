export type ThursdayMode = 'work' | 'half' | 'off';

export type LeaveType = 'مرخصی روزانه' | 'مرخصی ساعتی' | 'مأموریت';

export type LeaveSubtype = 'استحقاقی' | 'استعلاجی';

export type HolidaySource = 'official' | 'custom' | 'api';

export type PunchSource = 'device' | 'usb' | 'manual';

export type DailyStatus =
  | 'عادی'
  | 'تأخیر/تعجیل'
  | 'تردد ناقص'
  | 'غیبت'
  | 'تعطیل'
  | 'تعطیل‌کاری'
  | 'مرخصی روزانه'
  | 'مأموریت';

export interface DevicePunchStateMap {
  leave_out_codes: number[];
  leave_in_codes: number[];
  mission_out_codes: number[];
  mission_in_codes: number[];
}

export interface EssentialAppLink {
  id: string;
  title: string;
  url: string;
  description?: string;
}

export interface EmployeePortalLinks {
  office_automation_url: string;
  office_automation_label: string;
  my_medu_url: string;
  essential_apps: EssentialAppLink[];
}

export interface SharedAppFileInfo {
  filename: string;
  sizeBytes: number;
  modifiedAt: string;
  ext: string;
}

export interface DeviceSettings {
  device_ip: string;
  device_port: number;
  comm_key: number;
  auto_sync_minutes: number;
  last_sync_at: string;
  last_sync_status: string;
  company_name: string;
  backup_dir?: string;
  auto_backup_enabled?: boolean;
  auto_backup_interval_mins?: number; // default 20 minutes
  last_auto_backup_at?: string;
  last_auto_backup_file?: string;
  device_punch_map?: DevicePunchStateMap;
  annual_earned_leave_days?: number; // default 30 days (1 month) from 1 Farvardin to end of year
  leave_hours_per_day?: number; // default 8 hours per day for hourly leave conversion
  office_automation_url?: string; // e.g. http://172.21.15.2 or https://dabir.goledu.ir
  office_automation_label?: string; // default اتوماسیون اداری
  my_medu_url?: string; // default https://my.medu.ir
  essential_apps?: EssentialAppLink[];
  shared_apps_dir?: string; // host folder containing installable apps served directly to employees
  request_routing?: RequestRoutingConfig;
  minutes_export_dir?: string;
}

export interface RequestRoutingConfig {
  default_approver_user_id?: number | null;
  supply_handler_user_ids: number[];
  meal_handler_user_ids: number[];
  meeting_handler_user_ids: number[];
  vehicle_handler_user_ids?: number[];
  /** معاونان تأییدکننده قبل از ارجاع به کارشناس (اگر خالی باشد درخواست مستقیم به کارشناس می‌رود) */
  deputy_approver_user_ids?: number[];
}

export interface ApproverDirectoryItem {
  id: number;
  display_name: string;
  role: UserRole;
  approver_group_ids: number[];
  delegate_approver_user_id?: number | null;
  can_approve_leaves: boolean;
  can_manage_supplies: boolean;
  can_manage_meals: boolean;
  can_manage_meetings: boolean;
  can_manage_vehicles?: boolean;
}

export interface BackupFileInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BackupStatusPayload {
  backup_dir: string;
  resolved_dir: string;
  auto_backup_enabled: boolean;
  auto_backup_interval_mins: number;
  last_auto_backup_at?: string;
  last_auto_backup_file?: string;
  is_writable: boolean;
  error?: string;
  backups: BackupFileInfo[];
}

export interface YearStatInfo {
  jalaliYear: number;
  dateFrom: string;
  dateTo: string;
  logCount: number;
  leaveCount: number;
  holidayCount: number;
  estBytes: number;
  isCurrentYear: boolean;
}

export interface ArchiveFileInfo {
  filename: string;
  jalaliYear: number;
  sizeBytes: number;
  createdAt: string;
}

export interface StorageStatsPayload {
  dbSizeBytes: number;
  employeeCount: number;
  activeEmployeeCount: number;
  logCount: number;
  leaveCount: number;
  holidayCount: number;
  userCount: number;
  estYearBytesFor120: number;
  currentJalaliYear: number;
  years: YearStatInfo[];
  archives: ArchiveFileInfo[];
}

export interface Shift {
  id: number;
  name: string;
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  grace_minutes: number;
  /** فرجه تعجیل: دقایقی که خروج پیش از پایان شیفت تا این حد مجاز است */
  early_grace_minutes?: number;
  min_overtime_minutes: number;
  break_minutes: number;
  thursday_mode: ThursdayMode;
  thursday_end_time: string; // used when thursday_mode === 'half'
  friday_off: boolean;
}

export interface WorkGroup {
  id: number;
  name: string;
  description: string;
  color: string;
  default_shift_id: number;
}

export interface Employee {
  emp_id: string;
  name: string;
  role_title: string;
  phone: string;
  department: string;
  group_id: number;
  shift_id: number;
  photo_url: string;
  active: boolean;
  hire_date: string; // YYYY-MM-DD
  messenger_chat_id?: string; // Bale/Telegram/Eitaa chat ID for reminders
  bonus_leave_by_year?: Record<string, number>; // e.g. { "1405": 2 } gift earned leave days (1-3 typical)
}

export type ScheduleOverrideScope = 'all' | 'group' | 'shift';

export interface ShiftScheduleOverride {
  id: number;
  title: string; // e.g. "ساعت کاری تابستانی"
  date_from: string; // YYYY-MM-DD inclusive
  date_to: string; // YYYY-MM-DD inclusive
  scope: ScheduleOverrideScope;
  target_id: number; // 0 when scope === 'all', else group_id or shift_id
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  grace_minutes: number;
  /** فرجه تعجیل: دقایقی که خروج پیش از پایان شیفت تا این حد مجاز است */
  early_grace_minutes?: number;
  min_overtime_minutes: number;
  break_minutes: number;
  thursday_mode: ThursdayMode;
  thursday_end_time: string;
  friday_off: boolean;
}

export type MessengerProvider = 'shad' | 'bale' | 'telegram' | 'eitaa' | 'webhook';

export interface MessengerSettings {
  provider: MessengerProvider;
  default_chat_id: string;
  group_name?: string;
  group_send_mode?: 'combined' | 'individual';
  notify_incomplete: boolean;
  notify_absent: boolean;
  notify_delay: boolean;
  message_template: string;
}

export interface MessengerLog {
  id: number;
  sent_at: string; // ISO-like timestamp YYYY-MM-DD HH:MM:SS
  emp_id: string;
  emp_name: string;
  date: string; // YYYY-MM-DD
  status: DailyStatus;
  provider: MessengerProvider;
  chat_id: string;
  message: string;
  ok: boolean;
  detail: string;
}

export interface MessengerProviderStatus {
  shad: boolean;
  bale: boolean;
  telegram: boolean;
  eitaa: boolean;
  webhook: boolean;
}

export type ConnectionCheckStatus = 'excellent' | 'good' | 'poor' | 'error' | 'unconfigured';

export interface ConnectionCheckItem {
  id: 'server' | 'device' | 'messenger' | 'holidays';
  title: string;
  target: string;
  status: ConnectionCheckStatus;
  latency_ms: number | null;
  min_ms?: number | null;
  max_ms?: number | null;
  jitter_ms?: number | null;
  success_rate?: number | null;
  summary: string;
  detail: string;
}

export interface ConnectionTestResult {
  tested_at: string;
  overall_status: ConnectionCheckStatus;
  overall_score: number; // 0..100
  checks: ConnectionCheckItem[];
}

export interface PunchLog {
  id: number;
  emp_id: string;
  punch_datetime: string; // YYYY-MM-DD HH:MM:SS
  punch_date: string; // YYYY-MM-DD
  punch_time: string; // HH:MM:SS
  source: PunchSource;
  verify_type?: number; // ZKTeco code: 15=face, 1=fingerprint, 0=password, 2/3/4=card, 25=palm
  punch_state?: number; // ZKTeco Status/In-Out: 0=in, 1=out, 2=leave/break out, 3=leave/break in, 4=mission/ot in, 5=mission/ot out
  work_code?: number; // ZKTeco optional WorkCode
}

export interface LeaveRecord {
  id: number;
  emp_id: string;
  date_from: string; // YYYY-MM-DD
  date_to: string; // YYYY-MM-DD
  leave_type: LeaveType;
  leave_subtype?: LeaveSubtype; // استحقاقی (default for leaves) | استعلاجی (unlimited treatment)
  hours: number;
  note: string;
}

export interface Holiday {
  h_date: string; // YYYY-MM-DD
  title: string;
  source: HolidaySource;
}

export type UserRole = 'admin' | 'user' | 'employee';

export type LeaveRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type MissionTransportMode = 'none' | 'government' | 'personal';

export interface AssignedVehicleSpec {
  type: string;
  plate: string;
  driver?: string;
}

export interface LeaveRequestVehicleSummary {
  id: number;
  status: OfficeRequestStatus;
  approval_stage?: 'deputy' | 'specialist';
  transport_mode?: 'government' | 'personal';
  vehicle_kind?: string;
  assigned_vehicle_type?: string;
  vehicle_plate?: string;
  vehicle_driver?: string;
  vehicle_origin?: string;
  vehicle_destination?: string;
  deputy_approved_by_user_id?: number;
  deputy_approved_by_name?: string;
  deputy_approved_at?: string;
  specialist_specs_by_name?: string;
  handler_note?: string;
  assigned_vehicles?: AssignedVehicleSpec[];
}

export interface LeaveRequestTimelineItem {
  action: 'created' | 'approved' | 'rejected' | 'cancelled' | 'referred';
  by_name: string;
  at: string; // ISO string
  note?: string;
}

export interface LeaveRequest {
  id: number;
  emp_id: string;
  emp_name: string;
  group_id: number;
  group_name: string;
  leave_type: LeaveType;
  leave_subtype?: LeaveSubtype;
  date_from: string; // YYYY-MM-DD
  date_to: string; // YYYY-MM-DD
  hours: number;
  time_from?: string; // HH:MM optional for hourly leave or mission
  time_to?: string; // HH:MM optional for hourly leave or mission
  province?: string; // optional Iran province for mission
  city?: string; // optional county/city for mission
  letter_number?: string; // optional invitation / mission letter number
  destination?: string; // optional for mission
  /** نحوه تأمین وسیله نقلیه در مأموریت: دولتی، شخصی یا بدون نیاز */
  transport_mode?: MissionTransportMode;
  /** شناسه درخواست وسیله نقلیه مرتبط (office_requests) */
  vehicle_request_id?: number;
  vehicle_request_summary?: LeaveRequestVehicleSummary;
  reason: string;
  status: LeaveRequestStatus;
  submitted_by_user_id: number;
  assigned_approver_user_id?: number;
  assigned_approver_name?: string;
  referred_from_user_id?: number;
  referred_from_name?: string;
  created_at: string;
  reviewed_by_user_id?: number;
  reviewed_by_name?: string;
  reviewed_at?: string;
  review_note?: string;
  approved_leave_id?: number;
  timeline: LeaveRequestTimelineItem[];
}

export interface LeaveRequestQuotaSummary {
  jalaliYear: number;
  // Legacy / quick totals (kept backward-compatible)
  dailyLeaveDays: number;
  hourlyLeaveHours: number;
  missionDays: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  // Detailed annual entitlement & balance breakdown (1 Farvardin to end of Jalali year)
  hoursPerDay: number;
  baseEarnedDays: number; // default 30 (1 month)
  bonusEarnedDays: number; // gift days allocated by manager (typically 1..3)
  totalEarnedDays: number; // baseEarnedDays + bonusEarnedDays
  usedEarnedDailyDays: number;
  usedEarnedHourlyHours: number;
  usedEarnedTotalDays: number; // daily + hourly / hoursPerDay
  remainingEarnedDays: number; // totalEarnedDays - usedEarnedTotalDays
  remainingEarnedWholeDays: number; // floor whole days (signed)
  remainingEarnedHoursPart: number; // leftover hours (0..hoursPerDay)
  pendingEarnedDays: number; // earned days currently waiting for approval
  // Sick leave (استعلاجی) — duration depends on treatment, no fixed cap
  sickLeaveDays: number;
  sickLeaveHours: number;
  sickLeaveCount: number;
  // Missions breakdown (days + hours)
  missionFullDays: number;
  missionTimedHours: number; // hours from timed/hourly missions
  missionHours: number; // total hours recorded on missions (legacy alias = missionTimedHours)
  missionCount: number;
}

export interface EmployeeMonthlyAnalyticsPoint {
  month: number; // 1..12
  monthName: string;
  presentDays: number;
  absentDays: number;
  incompleteDays: number;
  workedHours: number;
  overtimeHours: number;
  lateEarlyMins: number;
  earnedLeaveDays: number;
  sickLeaveDays: number;
  missionDays: number;
  missionHours: number;
}

export interface EmployeeYearlyAnalytics {
  jalaliYear: number;
  totalPresentDays: number;
  totalOnTimeDays: number;
  totalAbsentDays: number;
  totalIncompleteDays: number;
  totalWorkedMins: number;
  totalExpectedMins: number;
  totalOvertimeMins: number;
  totalLateMins: number;
  totalEarlyMins: number;
  attendanceRate: number;
  punctualityRate: number;
  avgInTime: string;
  avgOutTime: string;
  monthly: EmployeeMonthlyAnalyticsPoint[];
  statusBreakdown: StatusDistributionItem[];
  insights: string[];
}

export interface EmployeePortalPayload {
  company_name: string;
  app_version?: string;
  todayIso: string;
  employee: Employee;
  group: WorkGroup | null;
  shift: Shift | null;
  requests: LeaveRequest[];
  leaves: LeaveRecord[];
  holidays: Holiday[];
  quota: LeaveRequestQuotaSummary;
  yearAnalytics?: EmployeeYearlyAnalytics;
  portal_links?: EmployeePortalLinks;
  shared_app_files?: SharedAppFileInfo[];
  available_approvers?: ApproverDirectoryItem[];
  default_approver_user_id?: number | null;
  recentRows: DailyReportRow[];
  monthStats: {
    present_days: number;
    absent_days: number;
    late_mins: number;
    early_mins: number;
    overtime_mins: number;
    worked_mins: number;
    leave_days: number;
    mission_days: number;
    incomplete_days: number;
  };
}

export type OfficeRequestCategory = 'supply' | 'meal' | 'meeting' | 'vehicle';

export type OfficeRequestStatus = 'pending' | 'approved' | 'fulfilled' | 'rejected' | 'cancelled';

export interface OfficeRequestItem {
  name: string;
  quantity: number;
  unit: string;
}

export interface OfficeRequest {
  /** خلاصه مأموریت مرتبط که در پاسخ API تکمیل می‌شود */
  linked_mission?: {
    id: number;
    emp_id: string;
    emp_name: string;
    date_from: string;
    date_to: string;
    time_from?: string;
    time_to?: string;
    destination?: string;
    letter_number?: string;
    status: LeaveRequestStatus;
    transport_mode?: MissionTransportMode;
  };
  id: number;
  category: OfficeRequestCategory;
  emp_id: string;
  emp_name: string;
  group_id: number;
  group_name: string;
  target_date: string; // YYYY-MM-DD
  items: OfficeRequestItem[];
  meal_type?: string; // e.g. ناهار
  meal_count?: number; // number of servings
  meeting_title?: string; // for category === 'meeting'
  meeting_hall?: string; // default سالن اجتماعات اداره
  meeting_time_from?: string; // HH:MM
  meeting_time_to?: string; // HH:MM
  attendee_count?: number;
  meeting_services?: string[]; // e.g. پذیرایی، پروژکتور، میکروفون
  vehicle_kind?: string;
  vehicle_origin?: string;
  vehicle_destination?: string;
  vehicle_depart_time?: string;
  vehicle_return_time?: string;
  passenger_count?: number;
  /** مالکیت خودروی درخواستی مأموریت: دولتی یا شخصی */
  transport_mode?: 'government' | 'personal';
  /** شناسه درخواست مأموریت لینک‌شده (leave_requests) */
  mission_request_id?: number;
  /** مشخصات وسیله تعیین‌شده توسط کارشناس خدمات و کارپردازی */
  assigned_vehicle_type?: string;
  vehicle_plate?: string;
  vehicle_driver?: string;
  specialist_specs_by_name?: string;
  specialist_specs_at?: string;
  assigned_vehicles?: AssignedVehicleSpec[];
  /** مرحله تأیید: 'deputy' یعنی در انتظار تأیید معاون قبل از ارجاع به کارشناس */
  approval_stage?: 'deputy' | 'specialist';
  deputy_approved_by_user_id?: number;
  deputy_approved_by_name?: string;
  deputy_approved_at?: string;
  note: string;
  status: OfficeRequestStatus;
  submitted_by_user_id: number;
  assigned_handler_user_id?: number;
  assigned_handler_name?: string;
  referred_from_user_id?: number;
  referred_from_name?: string;
  created_at: string;
  handled_by_user_id?: number;
  handled_by_name?: string;
  handled_at?: string;
  handler_note?: string;
}

export interface UserPermissions {
  view_reports: boolean;
  manage_employees: boolean;
  manage_groups: boolean;
  manage_calendar: boolean;
  manage_alerts: boolean;
  manage_device: boolean;
  manage_settings: boolean;
  edit_punches: boolean;
  approve_requests: boolean;
  manage_supplies?: boolean;
  manage_meals?: boolean;
  manage_meetings?: boolean;
  manage_vehicles?: boolean;
}

export interface PublicUser {
  id: number;
  username: string;
  display_name: string;
  role: UserRole;
  active: boolean;
  permissions: UserPermissions;
  emp_id?: string; // Linked personnel record (required for 'employee', optional for 'user'/'admin' multi-role)
  approver_group_ids?: number[]; // Optional scope for approve_requests (empty/undefined = all groups)
  delegate_approver_user_id?: number | null; // Optional default substitute approver when absent
  created_at: string;
}

export interface StoredUser extends PublicUser {
  password_hash: string;
  signature_data_url?: string;
}

export interface AppDatabase {
  settings: DeviceSettings;
  shifts: Shift[];
  groups: WorkGroup[];
  employees: Employee[];
  logs: PunchLog[];
  leaves: LeaveRecord[];
  holidays: Holiday[];
  schedule_overrides?: ShiftScheduleOverride[];
  messenger?: MessengerSettings;
  messenger_logs?: MessengerLog[];
  users?: StoredUser[];
  leave_requests?: LeaveRequest[];
  office_requests?: OfficeRequest[];
  nextShiftId: number;
  nextGroupId: number;
  nextLogId: number;
  nextLeaveId: number;
  nextScheduleOverrideId?: number;
  nextMessengerLogId?: number;
  nextUserId?: number;
  nextLeaveRequestId?: number;
  nextOfficeRequestId?: number;
  minutes?: MinuteRecord[];
  minutes_next_num?: number;
}

export interface DailyReportRow {
  emp_id: string;
  name: string;
  role_title: string;
  photo_url: string;
  department: string;
  group_id: number;
  group_name: string;
  group_color: string;
  shift_name: string;
  shift_window: string;
  schedule_override_title?: string;
  active: boolean;
  date: string; // YYYY-MM-DD
  jalali_date: string; // YYYY/MM/DD
  weekday_name: string;
  in_time: string;
  out_time: string;
  in_verify_method: string;
  out_verify_method: string;
  all_punches: string;
  punch_count: number;
  verify_summary: string;
  punch_details?: Array<{
    time: string;
    method: string;
    punch_state?: number;
    work_code?: number;
    state_label?: string;
    state_kind?: 'in' | 'out' | 'leave_out' | 'leave_in' | 'mission_out' | 'mission_in' | 'other';
  }>;
  worked_mins: number;
  expected_mins: number;
  late_mins: number;
  early_mins: number;
  overtime_mins: number;
  balance_mins: number;
  status: DailyStatus;
  has_leave_conflict?: boolean;
  device_leave_mins?: number;
  device_mission_mins?: number;
  note: string;
}

export type LeaveConflictSeverity = 'blocking' | 'warning';

export interface LeaveConflictItem {
  date: string;
  jalali_date: string;
  severity: LeaveConflictSeverity;
  kind: 'present_full' | 'present_partial' | 'overlap_leave' | 'off_day';
  message: string;
  punches?: Array<{ time: string; method: string }>;
}

export interface LeaveConflictResult {
  hasBlockingConflict: boolean;
  hasWarning: boolean;
  conflicts: LeaveConflictItem[];
}

export interface MonthlySummaryRow {
  emp_id: string;
  name: string;
  role_title: string;
  photo_url: string;
  department: string;
  group_id: number;
  group_name: string;
  group_color: string;
  shift_name: string;
  shift_window: string;
  active: boolean;
  present_days: number;
  absent_days: number;
  leave_days: number;
  mission_days: number;
  incomplete_days: number;
  holiday_work_days: number;
  worked_mins: number;
  expected_mins: number;
  late_mins: number;
  early_mins: number;
  overtime_mins: number;
  balance_mins: number;
  attendance_rate: number;
}

export interface GroupSummaryRow {
  group_id: number;
  group_name: string;
  group_color: string;
  shift_name: string;
  employee_count: number;
  present_rows: number;
  absent_rows: number;
  leave_rows: number;
  incomplete_rows: number;
  worked_mins: number;
  late_mins: number;
  early_mins: number;
  overtime_mins: number;
  attendance_rate: number;
}

export interface DailyTrendPoint {
  date: string;
  jalali_short: string;
  present: number;
  late: number;
  absent: number;
  leave: number;
}

export interface ReportStats {
  total_employees: number;
  active_employees: number;
  present_rows: number;
  late_rows: number;
  incomplete_rows: number;
  absent_rows: number;
  leave_rows: number;
  total_worked_mins: number;
  total_overtime_mins: number;
  total_late_mins: number;
  total_early_mins: number;
}

export interface EmployeeRankingRow {
  rank: number;
  emp_id: string;
  name: string;
  group_name: string;
  photo_url: string;
  active: boolean;
  present_days: number;
  on_time_days: number;
  absent_days: number;
  incomplete_days: number;
  late_early_mins: number;
  worked_mins: number;
  overtime_mins: number;
  attendance_rate: number;
  punctuality_score: number; // 0..100
}

export interface VerifyMethodStat {
  method: string;
  count: number;
  percent: number;
}

export interface StatusDistributionItem {
  status: string;
  count: number;
  percent: number;
}

export interface WeekdayStat {
  weekday_index: number; // 0=شنبه .. 6=جمعه
  weekday_name: string;
  present_count: number;
  late_count: number;
  absent_count: number;
  leave_count: number;
  avg_late_mins: number;
  attendance_rate: number;
}

export interface LeaveBreakdownItem {
  leave_type: string;
  count: number;
  total_days: number;
  total_hours: number;
}

export interface DeviceStateStat {
  code: number;
  label: string;
  kind: 'in' | 'out' | 'leave_out' | 'leave_in' | 'mission_out' | 'mission_in' | 'other';
  count: number;
}

export interface DailyHoursTrendPoint {
  date: string;
  jalali_short: string;
  worked_hours: number;
  overtime_hours: number;
  late_mins: number;
}

export interface AnalyticsSummary {
  overall_attendance_rate: number;
  overall_punctuality_rate: number;
  avg_in_time: string;
  avg_out_time: string;
  avg_worked_mins_per_day: number;
  most_punctual: EmployeeRankingRow | null;
  top_worked: EmployeeRankingRow | null;
  top_overtime: EmployeeRankingRow | null;
  needs_attention: EmployeeRankingRow | null;
  rankings: EmployeeRankingRow[];
  top_late_list: EmployeeRankingRow[];
  top_overtime_list: EmployeeRankingRow[];
  top_leave_list: Array<{
    emp_id: string;
    name: string;
    daily_leave_days: number;
    mission_days: number;
    hourly_leave_hours: number;
    total_weight: number;
  }>;
  verify_breakdown: VerifyMethodStat[];
  status_breakdown: StatusDistributionItem[];
  weekday_stats: WeekdayStat[];
  leave_breakdown: LeaveBreakdownItem[];
  device_state_breakdown: DeviceStateStat[];
  hours_trend: DailyHoursTrendPoint[];
  total_punches: number;
  total_hourly_leave_hours: number;
  total_daily_leave_days: number;
  total_mission_days: number;
  total_device_leave_events: number;
  total_device_mission_events: number;
  insights: string[];
}

export interface ReportResult {
  daily: DailyReportRow[];
  monthly: MonthlySummaryRow[];
  groups: GroupSummaryRow[];
  trend: DailyTrendPoint[];
  stats: ReportStats;
  analytics: AnalyticsSummary;
  date_from: string;
  date_to: string;
  jalali_from: string;
  jalali_to: string;
}

export interface ReportFilter {
  dateFrom: string;
  dateTo: string;
  empId?: string;
  groupId?: number | 'all';
  includeInactive?: boolean;
  todayIso?: string;
}

export type MinuteStatus = 'draft' | 'pending_signatures' | 'approved' | 'rejected';

export interface MinuteMember {
  id: string;
  emp_id: string;
  name: string;
  role_title: string; // سمت — پیش‌فرض از role_title پرسنل
  status: 'pending' | 'approved' | 'rejected';
  signature_data_url?: string;
  signed_at?: string;
  comment?: string;
}

export interface MinuteActionItem {
  id: string;
  title: string;
  assignee_emp_id?: string;
  assignee_name: string;
  due_date?: string; // YYYY-MM-DD
  status: 'open' | 'in_progress' | 'done';
  note?: string;
}

export interface MinutePhoto {
  id: string;
  name: string;
  data_url: string; // data:image/jpeg;base64,...
}

export interface MinuteRecord {
  id: string;
  doc_number: string;
  title: string;
  meeting_date: string; // YYYY-MM-DD
  meeting_time: string; // HH:MM
  location: string;
  agenda: string;
  summary: string;
  status: MinuteStatus;
  created_by_user_id: number;
  created_by_name: string;
  created_by_emp_id?: string;
  created_at: string;
  updated_at: string;
  members: MinuteMember[];
  action_items: MinuteActionItem[];
  photos: MinutePhoto[];
}
