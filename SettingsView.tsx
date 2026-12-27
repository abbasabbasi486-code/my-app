import {
  Archive,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  KeyRound,
  Moon,
  Network,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sun,
  Trash2,
  Type,
  UserPlus,
  Users,
  AlertTriangle,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, downloadAuthenticated, NetworkInfoPayload } from '../lib/api';
import { gregorianToJalali, toPersianDigits } from '../lib/jalali';
import { ALL_PERMISSIONS, DEFAULT_USER_PERMISSIONS, PERMISSION_ITEMS } from '../lib/permissions';
import {
  clampFontSizePx,
  DEFAULT_UI_PREFERENCES,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  FONT_SIZE_OPTIONS,
  FontSizeScale,
  inferFontSizeScale,
  ThemeMode,
  UiPreferences,
} from '../lib/preferences';
import {
  DEFAULT_MY_MEDU_URL,
  DEFAULT_OFFICE_AUTOMATION_LABEL,
  DEFAULT_OFFICE_AUTOMATION_URL,
  OFFICE_AUTOMATION_PRESETS,
  resolvePortalLinks,
} from '../lib/portal-links';
import {
  BackupStatusPayload,
  ConnectionTestResult,
  DeviceSettings,
  Employee,
  EssentialAppLink,
  PublicUser,
  RequestRoutingConfig,
  SharedAppFileInfo,
  StorageStatsPayload,
  UserPermissions,
  UserRole,
  WorkGroup,
} from '../lib/types';
import { APP_RELEASE_NAME, APP_VERSION, APP_VERSION_FA, APP_VERSION_LABEL } from '../lib/version';
import { DeviceView } from './DeviceView';
import { VerifyBadge } from './VerifyBadge';

interface SettingsViewProps {
  currentUser: PublicUser;
  canManageBackups: boolean;
  canManageDevice?: boolean;
  settings?: DeviceSettings;
  employees?: Employee[];
  groups?: WorkGroup[];
  preferences: UiPreferences;
  onChange: (next: UiPreferences) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onRequestConfirm: (opts: {
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  }) => void;
  onDataRestored: () => Promise<void>;
  onSaveAndExit?: () => Promise<void>;
  savingAndExiting?: boolean;
  onSaveSettings?: (payload: Partial<DeviceSettings>) => Promise<void>;
  onSyncDevice?: () => Promise<{ ok: boolean; message: string }>;
  onTestDeviceConnection?: () => Promise<ConnectionTestResult>;
  onImportUsbContent?: (content: string) => Promise<string>;
  onImportBackupFile?: (contentBase64: string, includeDeleted: boolean) => Promise<string>;
  onRequestReset?: () => void;
}

function formatBytesFa(bytes: number): string {
  if (!bytes || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toPersianDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

function formatIsoDateTimeFa(iso: string): string {
  if (!iso || iso.length < 16) return '—';
  const datePart = iso.slice(0, 10);
  const timePart = iso.slice(11, 16);
  return `${toPersianDigits(gregorianToJalali(datePart))} — ${toPersianDigits(timePart)}`;
}

const USER_PERMISSION_PRESETS: Array<{
  id: string;
  label: string;
  desc: string;
  perms: Partial<UserPermissions>;
  portal?: boolean;
}> = [
  {
    id: 'approver',
    label: 'معاون تأییدکننده',
    desc: 'گزارش تردد + تأیید و رد درخواست‌های مرخصی و مأموریت',
    perms: { view_reports: true, approve_requests: true },
  },
  {
    id: 'hr_leave',
    label: 'مسئول پرسنل و مرخصی',
    desc: 'مدیریت پرسنل، گروه/ساعات کاری، ثبت مرخصی و گزارش',
    perms: { view_reports: true, manage_employees: true, manage_groups: true, manage_calendar: true },
  },
  {
    id: 'device_operator',
    label: 'اپراتور دستگاه و تردد',
    desc: 'مشاهده گزارش، همگام‌سازی دستگاه و ویرایش/ثبت تردد دستی',
    perms: { view_reports: true, manage_device: true, edit_punches: true },
  },
  {
    id: 'office_services',
    label: 'کارشناس خدمات داخلی',
    desc: 'کارتابل اقلام مصرفی، غذا و جلسات',
    perms: { manage_supplies: true, manage_meals: true, manage_meetings: true },
  },
  {
    id: 'full_ops',
    label: 'اپراتور کامل (غیرمدیر)',
    desc: 'همه دسترسی‌های عملیاتی بدون نقش مدیر سیستم',
    perms: { ...ALL_PERMISSIONS },
  },
  {
    id: 'vehicle_officer',
    label: 'کارشناس وسیله نقلیه',
    desc: 'کارتابل و مدیریت درخواست‌های خودرو و حمل‌ونقل',
    perms: { manage_vehicles: true },
  },
  {
    id: 'portal_only',
    label: 'فقط پنل پرسنلی شخصی',
    desc: 'ثبت درخواست و مشاهده کارکرد خودش (بدون دسترسی مدیریتی)',
    perms: {},
    portal: true,
  },
];

export function SettingsView({
  currentUser,
  canManageBackups,
  canManageDevice = false,
  settings,
  employees = [],
  groups = [],
  preferences,
  onChange,
  onNotify,
  onRequestConfirm,
  onDataRestored,
  onSaveAndExit,
  savingAndExiting = false,
  onSaveSettings,
  onSyncDevice,
  onTestDeviceConnection,
  onImportUsbContent,
  onImportBackupFile,
  onRequestReset,
}: SettingsViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const canManagePortalLinks = isAdmin || Boolean(currentUser.permissions?.manage_settings);
  const hasDeviceTab = Boolean(
    canManageDevice &&
      settings &&
      onSaveSettings &&
      onSyncDevice &&
      onTestDeviceConnection &&
      onImportUsbContent &&
      onImportBackupFile &&
      onRequestReset
  );
  const [settingsSection, setSettingsSection] = useState<'general' | 'users' | 'device'>('general');

  // Employee Portal links configuration state
  const [officeUrl, setOfficeUrl] = useState(
    settings?.office_automation_url || DEFAULT_OFFICE_AUTOMATION_URL
  );
  const [officeLabel, setOfficeLabel] = useState(
    settings?.office_automation_label || DEFAULT_OFFICE_AUTOMATION_LABEL
  );
  const [myMeduUrl, setMyMeduUrl] = useState(settings?.my_medu_url || DEFAULT_MY_MEDU_URL);
  const [essentialApps, setEssentialApps] = useState<EssentialAppLink[]>(
    settings?.essential_apps || []
  );
  const [newAppTitle, setNewAppTitle] = useState('');
  const [newAppUrl, setNewAppUrl] = useState('');
  const [newAppDesc, setNewAppDesc] = useState('');
  const [savingPortalLinks, setSavingPortalLinks] = useState(false);

  useEffect(() => {
    const resolved = resolvePortalLinks(settings);
    setOfficeUrl(resolved.office_automation_url);
    setOfficeLabel(resolved.office_automation_label);
    setMyMeduUrl(resolved.my_medu_url);
    setEssentialApps(resolved.essential_apps);
  }, [
    settings?.office_automation_url,
    settings?.office_automation_label,
    settings?.my_medu_url,
    settings?.essential_apps,
  ]);

  const handleAddEssentialApp = () => {
    const title = newAppTitle.trim();
    const url = newAppUrl.trim();
    if (!title || !url) {
      onNotify('نام و آدرس نرم‌افزار ضروری را وارد کنید.', 'err');
      return;
    }
    setEssentialApps((prev) => [
      ...prev,
      {
        id: `app-${Date.now()}`,
        title,
        url,
        description: newAppDesc.trim(),
      },
    ]);
    setNewAppTitle('');
    setNewAppUrl('');
    setNewAppDesc('');
  };

  const handleSavePortalLinks = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPortalLinks(true);
    try {
      const res = await api.savePortalLinks({
        office_automation_url: officeUrl.trim(),
        office_automation_label: officeLabel.trim() || DEFAULT_OFFICE_AUTOMATION_LABEL,
        my_medu_url: myMeduUrl.trim(),
        essential_apps: essentialApps,
      });
      setOfficeUrl(res.portal_links.office_automation_url);
      setOfficeLabel(res.portal_links.office_automation_label);
      setMyMeduUrl(res.portal_links.my_medu_url);
      setEssentialApps(res.portal_links.essential_apps);
      await onDataRestored();
      onNotify(res.message, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ذخیره لینک‌های پنل پرسنل', 'err');
    } finally {
      setSavingPortalLinks(false);
    }
  };

  // Shared host software folder (LAN direct download center for employees)
  const [sharedAppsDir, setSharedAppsDir] = useState(settings?.shared_apps_dir || '');
  const [sharedAppFiles, setSharedAppFiles] = useState<SharedAppFileInfo[]>([]);
  const [sharedAppsError, setSharedAppsError] = useState('');
  const [savingSharedApps, setSavingSharedApps] = useState(false);

  const loadSharedApps = useCallback(async () => {
    if (!canManagePortalLinks) return;
    try {
      const res = await api.getSharedAppFiles();
      setSharedAppFiles(res.files || []);
      setSharedAppsError(res.ok ? '' : res.error || '');
    } catch {
      // silent
    }
  }, [canManagePortalLinks]);

  useEffect(() => {
    setSharedAppsDir(settings?.shared_apps_dir || '');
    loadSharedApps();
  }, [settings?.shared_apps_dir, loadSharedApps]);

  const handleSaveSharedAppsDir = async () => {
    setSavingSharedApps(true);
    try {
      const res = await api.saveSharedAppsConfig(sharedAppsDir.trim());
      setSharedAppFiles(res.shared_apps.files || []);
      setSharedAppsError(res.shared_apps.ok ? '' : res.shared_apps.error || '');
      await onDataRestored();
      onNotify(res.message, res.shared_apps.ok ? 'ok' : 'err');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ذخیره مسیر پوشه نرم‌افزارها', 'err');
    } finally {
      setSavingSharedApps(false);
    }
  };

  // Desktop Electron version & auto-start on boot
  const [desktopInfo, setDesktopInfo] = useState<{
    isElectron: boolean;
    version: string;
    platform: string;
    isPackaged: boolean;
    autoStart: boolean;
    userDataDir: string;
  } | null>(null);
  const [togglingAutoStart, setTogglingAutoStart] = useState(false);

  useEffect(() => {
    let active = true;
    const apiDesktop = window.electronAPI;
    if (apiDesktop?.getAppInfo) {
      apiDesktop
        .getAppInfo()
        .then((info) => {
          if (active) setDesktopInfo(info);
        })
        .catch(() => {
          if (active) setDesktopInfo(null);
        });
    }
    return () => {
      active = false;
    };
  }, []);

  const handleToggleAutoStart = async () => {
    if (!window.electronAPI?.setAutoStart || !desktopInfo) return;
    const next = !desktopInfo.autoStart;
    setTogglingAutoStart(true);
    try {
      const res = await window.electronAPI.setAutoStart(next);
      setDesktopInfo((prev) => (prev ? { ...prev, autoStart: res.autoStart } : prev));
      onNotify(res.detail, res.ok ? 'ok' : 'err');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در تغییر تنظیم اجرای خودکار', 'err');
    } finally {
      setTogglingAutoStart(false);
    }
  };

  const [backupStatus, setBackupStatus] = useState<BackupStatusPayload | null>(null);
  const [backupDirInput, setBackupDirInput] = useState('data/backups');
  const [autoBackup, setAutoBackup] = useState(false);
  const [autoBackupInterval, setAutoBackupInterval] = useState(20);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [savingDir, setSavingDir] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [storageStats, setStorageStats] = useState<StorageStatsPayload | null>(null);
  const [archivingYear, setArchivingYear] = useState<number | null>(null);

  // Self password change state
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // Admin user management state
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [showUserForm, setShowUserForm] = useState(false);
  const [uUsername, setUUsername] = useState('');
  const [uDisplayName, setUDisplayName] = useState('');
  const [uIsAdmin, setUIsAdmin] = useState(false);
  const [uHasPersonalPortal, setUHasPersonalPortal] = useState(false);
  const [uActive, setUActive] = useState(true);
  const [uPassword, setUPassword] = useState('');
  const [uPerms, setUPerms] = useState<UserPermissions>({ ...DEFAULT_USER_PERMISSIONS });
  const [uEmpId, setUEmpId] = useState('');
  const [uApproverGroupIds, setUApproverGroupIds] = useState<number[]>([]);
  const [uDelegateApproverId, setUDelegateApproverId] = useState<number | ''>('');
  const [quickEmpId, setQuickEmpId] = useState('');
  const [quickPresetId, setQuickPresetId] = useState('portal_only');
  const [quickPassword, setQuickPassword] = useState('123456');
  const [quickBusy, setQuickBusy] = useState(false);

  const [savingUser, setSavingUser] = useState(false);

  // Admin request routing config
  const [routing, setRouting] = useState<RequestRoutingConfig>({
    default_approver_user_id: null,
    supply_handler_user_ids: [],
    meal_handler_user_ids: [],
    meeting_handler_user_ids: [],
    vehicle_handler_user_ids: [],
    deputy_approver_user_ids: [],
  });
  const [savingRouting, setSavingRouting] = useState(false);

  // Admin LAN / multi-PC isolation info
  const [networkInfo, setNetworkInfo] = useState<NetworkInfoPayload | null>(null);
  const [loadingNetwork, setLoadingNetwork] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState('');

  const loadBackups = useCallback(async () => {
    if (!canManageBackups) return;
    setLoadingBackups(true);
    try {
      const [res, stats] = await Promise.all([
        api.getBackups(),
        api.getYearStats().catch(() => null),
      ]);
      setBackupStatus(res);
      setBackupDirInput(res.backup_dir);
      setAutoBackup(res.auto_backup_enabled);
      setAutoBackupInterval(Number(res.auto_backup_interval_mins) || 20);
      if (stats) setStorageStats(stats);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در دریافت وضعیت پشتیبان‌گیری', 'err');
    } finally {
      setLoadingBackups(false);
    }
  }, [canManageBackups, onNotify]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const res = await api.getUsers();
      setUsers(res.users);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در دریافت لیست کاربران', 'err');
    } finally {
      setLoadingUsers(false);
    }
  }, [isAdmin, onNotify]);

  const loadRouting = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await api.getApprovers();
      if (res.routing) {
        setRouting({
          default_approver_user_id: res.routing.default_approver_user_id ?? null,
          supply_handler_user_ids: Array.isArray(res.routing.supply_handler_user_ids)
            ? res.routing.supply_handler_user_ids
            : [],
          meal_handler_user_ids: Array.isArray(res.routing.meal_handler_user_ids)
            ? res.routing.meal_handler_user_ids
            : [],
          meeting_handler_user_ids: Array.isArray(res.routing.meeting_handler_user_ids)
            ? res.routing.meeting_handler_user_ids
            : [],
          vehicle_handler_user_ids: Array.isArray(res.routing.vehicle_handler_user_ids)
            ? res.routing.vehicle_handler_user_ids
            : [],
          deputy_approver_user_ids: Array.isArray(res.routing.deputy_approver_user_ids)
            ? res.routing.deputy_approver_user_ids
            : [],
        });
      }
    } catch {
      // silent fallback
    }
  }, [isAdmin]);

  const loadNetworkInfo = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingNetwork(true);
    try {
      const info = await api.getNetworkInfo();
      setNetworkInfo(info);
    } catch {
      // silent fallback
    } finally {
      setLoadingNetwork(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    loadRouting();
  }, [loadRouting]);

  useEffect(() => {
    loadNetworkInfo();
  }, [loadNetworkInfo]);

  const handleCopyLanUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      onNotify('آدرس شبکه کپی شد.');
      window.setTimeout(() => {
        setCopiedUrl((curr) => (curr === url ? '' : curr));
      }, 2200);
    } catch {
      onNotify('کپی خودکار انجام نشد؛ آدرس را به‌صورت دستی انتخاب و کپی کنید.', 'err');
    }
  };

  const handleChangeMyPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!curPwd || !newPwd) {
      onNotify('رمز عبور فعلی و رمز جدید را وارد کنید.', 'err');
      return;
    }
    if (newPwd.length < 6) {
      onNotify('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.', 'err');
      return;
    }
    if (newPwd !== confirmNewPwd) {
      onNotify('تکرار رمز عبور جدید با رمز جدید مطابقت ندارد.', 'err');
      return;
    }
    setChangingPwd(true);
    try {
      const res = await api.changePassword({ currentPassword: curPwd, newPassword: newPwd });
      setCurPwd('');
      setNewPwd('');
      setConfirmNewPwd('');
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تغییر رمز عبور انجام نشد.', 'err');
    } finally {
      setChangingPwd(false);
    }
  };

  const openCreateUser = () => {
    setEditingUserId(null);
    setUUsername('');
    setUDisplayName('');
    setUIsAdmin(false);
    setUHasPersonalPortal(false);
    setUActive(true);
    setUPassword('');
    setUPerms({ ...DEFAULT_USER_PERMISSIONS });
    setUEmpId('');
    setUApproverGroupIds([]);
    setUDelegateApproverId('');
    setShowUserForm(true);
  };

  const openEditUser = (u: PublicUser) => {
    setEditingUserId(u.id);
    setUUsername(u.username);
    setUDisplayName(u.display_name);
    setUIsAdmin(u.role === 'admin');
    setUHasPersonalPortal(u.role === 'employee' || Boolean(u.emp_id));
    setUActive(u.active);
    setUPassword('');
    setUPerms(
      u.role === 'admin'
        ? { ...ALL_PERMISSIONS }
        : u.role === 'employee'
        ? { ...DEFAULT_USER_PERMISSIONS }
        : { ...DEFAULT_USER_PERMISSIONS, ...u.permissions }
    );
    setUEmpId(u.emp_id || '');
    setUApproverGroupIds(Array.isArray(u.approver_group_ids) ? u.approver_group_ids : []);
    setUDelegateApproverId(u.delegate_approver_user_id ? u.delegate_approver_user_id : '');
    setShowUserForm(true);
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    const cleanUser = uUsername.trim().toLowerCase();
    if (!cleanUser) {
      onNotify('نام کاربری را وارد کنید.', 'err');
      return;
    }
    const hasAnyStaffPerm = Object.values(uPerms).some(Boolean);
    if (!uIsAdmin && !uHasPersonalPortal && !hasAnyStaffPerm) {
      onNotify('حداقل یک دسترسی (مانند کاربر عادی، معاون، کارشناس یا مدیر سیستم) انتخاب کنید.', 'err');
      return;
    }
    if (uHasPersonalPortal && !uEmpId) {
      onNotify('برای دسترسی «کاربر عادی / پنل پرسنلی»، انتخاب پرونده پرسنلی متصل الزامی است.', 'err');
      return;
    }
    if (!editingUserId && uPassword.length < 6) {
      onNotify('برای کاربر جدید رمز عبور حداقل ۶ کاراکتر الزامی است.', 'err');
      return;
    }
    if (editingUserId && uPassword && uPassword.length < 6) {
      onNotify('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.', 'err');
      return;
    }
    const effectiveRole: UserRole = uIsAdmin
      ? 'admin'
      : uHasPersonalPortal && !hasAnyStaffPerm
      ? 'employee'
      : 'user';
    setSavingUser(true);
    try {
      await api.saveUser({
        id: editingUserId ?? undefined,
        username: cleanUser,
        display_name: uDisplayName.trim() || cleanUser,
        role: effectiveRole,
        active: uActive,
        password: uPassword || undefined,
        permissions: uIsAdmin
          ? { ...ALL_PERMISSIONS }
          : effectiveRole === 'employee'
          ? { ...DEFAULT_USER_PERMISSIONS }
          : uPerms,
        emp_id: uHasPersonalPortal ? uEmpId : '',
        approver_group_ids:
          effectiveRole === 'user' && uPerms.approve_requests ? uApproverGroupIds : undefined,
        delegate_approver_user_id:
          uIsAdmin || (effectiveRole === 'user' && uPerms.approve_requests)
            ? uDelegateApproverId === ''
              ? null
              : uDelegateApproverId
            : null,
      });
      setShowUserForm(false);
      await Promise.all([loadUsers(), loadRouting()]);
      onNotify(editingUserId ? 'اطلاعات کاربر به‌روزرسانی شد.' : 'کاربر جدید با موفقیت ایجاد شد.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات کاربر', 'err');
    } finally {
      setSavingUser(false);
    }
  };

  const buildPresetPerms = (presetId: string): { perms: UserPermissions; portalOnly: boolean } => {
    const preset = USER_PERMISSION_PRESETS.find((x) => x.id === presetId) || USER_PERMISSION_PRESETS[0];
    if (preset.portal) return { perms: { ...DEFAULT_USER_PERMISSIONS }, portalOnly: true };
    return { perms: { ...DEFAULT_USER_PERMISSIONS, ...preset.perms }, portalOnly: false };
  };

  const suggestUsername = (empId: string, takenExtra: Set<string> = new Set()): string => {
    const taken = new Set(users.map((u) => u.username.toLowerCase()));
    takenExtra.forEach((t) => taken.add(t));
    const clean = empId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'u';
    let base = `p${clean}`;
    let i = 2;
    while (taken.has(base)) {
      base = `p${clean}_${i++}`;
    }
    return base;
  };

  const openQuickFormForEmployee = () => {
    const emp = employees.find((e) => e.emp_id === quickEmpId);
    if (!emp) {
      onNotify('ابتدا یک پرسنل را از فهرست انتخاب کنید.', 'err');
      return;
    }
    const { perms, portalOnly } = buildPresetPerms(quickPresetId);
    openCreateUser();
    setUHasPersonalPortal(true);
    setUEmpId(emp.emp_id);
    setUDisplayName(emp.name);
    setUUsername(suggestUsername(emp.emp_id));
    setUPassword(quickPassword);
    setUPerms(perms);
    if (portalOnly) {
      // keep default portal permissions
      setUPerms({ ...DEFAULT_USER_PERMISSIONS });
    }
  };

  const quickCreateSingle = async () => {
    const emp = employees.find((e) => e.emp_id === quickEmpId);
    if (!emp) {
      onNotify('ابتدا یک پرسنل را انتخاب کنید.', 'err');
      return;
    }
    if (users.some((u) => u.emp_id === emp.emp_id)) {
      onNotify(`برای ${emp.name} قبلاً حساب کاربری ثبت شده است.`, 'err');
      return;
    }
    if (quickPassword.length < 6) {
      onNotify('رمز عبور پیش‌فرض باید حداقل ۶ کاراکتر باشد.', 'err');
      return;
    }
    const { perms, portalOnly } = buildPresetPerms(quickPresetId);
    setQuickBusy(true);
    try {
      await api.saveUser({
        username: suggestUsername(emp.emp_id),
        display_name: emp.name,
        role: portalOnly ? 'employee' : 'user',
        active: true,
        permissions: perms,
        emp_id: emp.emp_id,
        password: quickPassword,
      });
      setQuickEmpId('');
      setShowUserForm(false);
      await loadUsers();
      onNotify(`حساب «${emp.name}» با دسترسی انتخاب‌شده ساخته شد.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ساخت حساب سریع ناموفق بود.', 'err');
    } finally {
      setQuickBusy(false);
    }
  };

  const bulkCreateAccounts = async () => {
    if (quickPassword.length < 6) {
      onNotify('رمز عبور پیش‌فرض باید حداقل ۶ کاراکتر باشد.', 'err');
      return;
    }
    const targets = employees.filter(
      (e) => e.active && !users.some((u) => u.emp_id === e.emp_id)
    );
    if (targets.length === 0) {
      onNotify('همه پرسنل فعال قبلاً حساب کاربری دارند.', 'err');
      return;
    }
    const { perms, portalOnly } = buildPresetPerms(quickPresetId);
    setQuickBusy(true);
    let okCount = 0;
    let failCount = 0;
    const taken = new Set<string>();
    try {
      for (const emp of targets) {
        const uname = suggestUsername(emp.emp_id, taken);
        taken.add(uname.toLowerCase());
        try {
          await api.saveUser({
            username: uname,
            display_name: emp.name,
            role: portalOnly ? 'employee' : 'user',
            active: true,
            permissions: perms,
            emp_id: emp.emp_id,
            password: quickPassword,
          });
          okCount++;
        } catch {
          failCount++;
        }
      }
      await loadUsers();
      onNotify(
        `${okCount} حساب کاربری جدید با دسترسی یکسان ساخته شد${
          failCount > 0 ? ` و ${failCount} مورد ناموفق بود` : ''
        }. رمز پیش‌فرض همه: ${quickPassword}`,
        failCount > 0 ? 'err' : 'ok'
      );
    } finally {
      setQuickBusy(false);
    }
  };

  const toggleRoutingList = (
    key: 'supply_handler_user_ids' | 'meal_handler_user_ids' | 'meeting_handler_user_ids' | 'vehicle_handler_user_ids' | 'deputy_approver_user_ids',
    userId: number
  ) => {
    setRouting((prev) => {
      const curr = prev[key] || [];
      const next = curr.includes(userId) ? curr.filter((id) => id !== userId) : [...curr, userId];
      return { ...prev, [key]: next };
    });
  };

  const handleSaveRouting = async () => {
    setSavingRouting(true);
    try {
      const res = await api.saveRoutingConfig(routing);
      setRouting(res.routing);
      await Promise.all([loadUsers(), onDataRestored()]);
      onNotify(res.message || 'تنظیمات مسیریابی درخواست‌ها با موفقیت ذخیره شد.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات مسیریابی', 'err');
    } finally {
      setSavingRouting(false);
    }
  };

  const handleDeleteUser = (u: PublicUser) => {
    onRequestConfirm({
      title: `حذف کاربر «${u.display_name}»`,
      description: `آیا از حذف دائمی حساب کاربری «${u.username}» اطمینان دارید؟`,
      confirmLabel: 'حذف کاربر',
      destructive: true,
      onConfirm: async () => {
        await api.deleteUser(u.id);
        await loadUsers();
        onNotify(`حساب کاربری «${u.username}» حذف شد.`);
      },
    });
  };

  const handleDownloadBackup = async (filename: string) => {
    try {
      await downloadAuthenticated(
        `/api/backups/download/${encodeURIComponent(filename)}`,
        filename
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در دانلود فایل پشتیبان', 'err');
    }
  };

  const setTheme = (theme: ThemeMode) => onChange({ ...preferences, theme });
  const setFontSizePreset = (fontSize: FontSizeScale) => {
    const px =
      FONT_SIZE_OPTIONS.find((o) => o.id === fontSize)?.px ?? DEFAULT_UI_PREFERENCES.fontSizePx;
    onChange({ ...preferences, fontSize, fontSizePx: px });
  };
  const setFontSizePx = (px: number) => {
    const clamped = clampFontSizePx(px);
    onChange({
      ...preferences,
      fontSizePx: clamped,
      fontSize: inferFontSizeScale(clamped),
    });
  };

  const handleSaveBackupConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingDir(true);
    try {
      const res = await api.saveBackupConfig({
        backup_dir: backupDirInput.trim(),
        auto_backup_enabled: autoBackup,
        auto_backup_interval_mins: Math.max(5, Math.min(1440, Number(autoBackupInterval) || 20)),
      });
      setBackupStatus(res);
      setBackupDirInput(res.backup_dir);
      setAutoBackupInterval(Number(res.auto_backup_interval_mins) || 20);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ذخیره مسیر پوشه پشتیبان', 'err');
    } finally {
      setSavingDir(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      const res = await api.createBackup();
      setBackupStatus(res.status);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ایجاد فایل پشتیبان', 'err');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRestore = (filename: string) => {
    onRequestConfirm({
      title: 'بازیابی اطلاعات از فایل پشتیبان',
      description: `آیا مطمئن هستید که می‌خواهید اطلاعات فعلی سامانه را با نسخه «${filename}» جایگزین کنید؟ (قبل از بازیابی، یک نسخه ایمنی خودکار از وضعیت فعلی ذخیره می‌شود.)`,
      confirmLabel: 'تأیید و بازیابی',
      destructive: true,
      onConfirm: async () => {
        const res = await api.restoreBackup(filename);
        await onDataRestored();
        await loadBackups();
        onNotify(res.message);
      },
    });
  };

  const handleDelete = (filename: string) => {
    onRequestConfirm({
      title: 'حذف فایل پشتیبان',
      description: `آیا از حذف دائمی فایل پشتیبان «${filename}» از پوشه پشتیبان اطمینان دارید؟`,
      confirmLabel: 'حذف فایل',
      destructive: true,
      onConfirm: async () => {
        const res = await api.deleteBackup(filename);
        await loadBackups();
        onNotify(res.message);
      },
    });
  };

  const handleArchiveYear = (jalaliYear: number, pruneActive: boolean) => {
    onRequestConfirm({
      title: pruneActive
        ? `آرشیو و سبک‌سازی سال ${toPersianDigits(jalaliYear)}`
        : `ایجاد کپی آرشیو از سال ${toPersianDigits(jalaliYear)}`,
      description: pruneActive
        ? `ابتدا یک بکاپ ایمنی کامل ذخیره می‌شود، سپس داده‌های سال ${toPersianDigits(jalaliYear)} در فایل ZIP فشرده آرشیو شده و ترددها و مرخصی‌های آن سال از پایگاه فعال حذف می‌شوند تا برنامه سریع بماند. هر زمان نیاز داشتید می‌توانید این آرشیو را دوباره به برنامه بازگردانید.`
        : `یک فایل ZIP مستقل شامل ترددها، مرخصی‌ها و تعطیلات سال ${toPersianDigits(jalaliYear)} در پوشه پشتیبان ساخته می‌شود و داده‌های فعلی دست‌نخورده باقی می‌مانند.`,
      confirmLabel: pruneActive ? 'آرشیو و سبک‌سازی' : 'ایجاد کپی آرشیو',
      destructive: pruneActive,
      onConfirm: async () => {
        setArchivingYear(jalaliYear);
        try {
          const res = await api.archiveYear({ jalaliYear, pruneActive });
          setStorageStats(res.stats);
          await onDataRestored();
          await loadBackups();
          onNotify(res.message);
        } finally {
          setArchivingYear(null);
        }
      },
    });
  };

  const handleRestoreArchive = (filename: string) => {
    onRequestConfirm({
      title: 'بازگردانی و ادغام آرشیو سالانه',
      description: `آیا می‌خواهید داده‌های فایل «${filename}» با اطلاعات فعلی برنامه ادغام شوند؟ هیچ‌یک از اطلاعات سال‌های دیگر یا حساب‌های کاربری حذف نمی‌شوند.`,
      confirmLabel: 'تأیید و ادغام',
      onConfirm: async () => {
        const res = await api.restoreArchive(filename);
        setStorageStats(res.stats);
        await onDataRestored();
        await loadBackups();
        onNotify(res.message);
      },
    });
  };

  return (
    <div className="space-y-6 w-full max-w-6xl">
      {/* Sub-navigation between General/Backup settings and Device & USB import */}
      <div role="tablist" aria-label="بخش‌های تنظیمات" className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap items-center gap-1 shadow-xs">
        <button
          type="button"
          role="tab"
          aria-selected={settingsSection === 'general'}
          onClick={() => setSettingsSection('general')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            settingsSection === 'general' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          تنظیمات و پشتیبان‌گیری
        </button>
        {isAdmin && (
          <button
            type="button"
            role="tab"
            aria-selected={settingsSection === 'users'}
            onClick={() => setSettingsSection('users')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              settingsSection === 'users' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="h-4 w-4" />
            کاربران و سطح دسترسی
          </button>
        )}
        {hasDeviceTab && (
          <button
            type="button"
            role="tab"
            aria-selected={settingsSection === 'device'}
            onClick={() => setSettingsSection('device')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              settingsSection === 'device' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <HardDrive className="h-4 w-4" />
            دستگاه ST-Face 130 و فایل فلش
          </button>
        )}
      </div>

      {hasDeviceTab && settingsSection === 'device' && (
        <DeviceView
          settings={settings!}
          onSaveSettings={onSaveSettings!}
          onSyncDevice={onSyncDevice!}
          onTestDeviceConnection={onTestDeviceConnection!}
          onImportUsbContent={onImportUsbContent!}
          onImportBackupFile={onImportBackupFile!}
          onRequestReset={onRequestReset!}
        />
      )}

      {settingsSection !== 'device' && (
        <div className="space-y-6">
      {settingsSection === 'general' && (
      <>
      {/* Theme Mode Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">حالت نمایش (نور روز / شب)</h2>
            <p className="text-xs text-slate-500 mt-1">
              نور صفحه را متناسب با محیط کاری خود انتخاب کنید. تغییر فوراً روی کل برنامه اعمال می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange(DEFAULT_UI_PREFERENCES)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            بازگشت به پیش‌فرض
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`p-4 rounded-xl border-2 text-right transition-all flex items-start gap-3.5 ${
              preferences.theme === 'light'
                ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="p-2.5 rounded-lg bg-amber-100 text-amber-700 shrink-0">
              <Sun className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">حالت روز (روشن)</div>
              <div className="text-xs text-slate-500 mt-1 leading-5">
                پس‌زمینه روشن و کنتراست بالا، مناسب استفاده در فضاهای پرنور اداری.
              </div>
              {preferences.theme === 'light' && (
                <div className="mt-2 inline-block text-[11px] font-semibold text-blue-700">
                  ● فعال
                </div>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`p-4 rounded-xl border-2 text-right transition-all flex items-start gap-3.5 ${
              preferences.theme === 'dark'
                ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="p-2.5 rounded-lg bg-slate-800 text-sky-300 shrink-0">
              <Moon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">حالت شب (تاریک)</div>
              <div className="text-xs text-slate-500 mt-1 leading-5">
                کاهش خستگی چشم در محیط‌های کم‌نور و استفاده طولانی‌مدت از سامانه.
              </div>
              {preferences.theme === 'dark' && (
                <div className="mt-2 inline-block text-[11px] font-semibold text-blue-700">
                  ● فعال
                </div>
              )}
            </div>
          </button>
        </div>
      </section>

      {/* Font Size Section — Slider + Presets */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Type className="h-5 w-5 text-blue-700 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">اندازه فونت‌ها (کل برنامه)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                با تغییر این مقدار، اندازه تمام متون، اعداد فارسی، جداول، دکمه‌ها، منوها و پنجره‌های سامانه به‌صورت یکنواخت تنظیم می‌شود.
              </p>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-bold text-blue-800 tabular-nums">
            اندازه فعلی: {toPersianDigits(preferences.fontSizePx)} پیکسل
          </div>
        </div>

        {/* Continuous Slider */}
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
            <span>کوچک ({toPersianDigits(FONT_SIZE_MIN)})</span>
            <span className="font-semibold text-slate-900">
              تنظیم دقیق: {toPersianDigits(preferences.fontSizePx)} پیکسل
            </span>
            <span>بزرگ ({toPersianDigits(FONT_SIZE_MAX)})</span>
          </div>
          <input
            type="range"
            aria-label="تنظیم دقیق اندازه فونت"
            min={FONT_SIZE_MIN}
            max={FONT_SIZE_MAX}
            step={0.5}
            value={preferences.fontSizePx}
            onChange={(e) => setFontSizePx(Number(e.target.value))}
            className="w-full accent-blue-700 cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FONT_SIZE_OPTIONS.map((opt) => {
            const active = Math.abs(preferences.fontSizePx - opt.px) < 0.3;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFontSizePreset(opt.id)}
                className={`p-3.5 rounded-xl border-2 text-right transition-all space-y-1.5 ${
                  active
                    ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{opt.label}</span>
                  <span className="text-[11px] tabular-nums text-slate-500">
                    {toPersianDigits(opt.px)} پیکسل
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 leading-5">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Live Preview */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-500">
            پیش‌نمایش زنده فونت و اعداد فارسی در جداول
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-200">
                  <th className="py-2 px-3 text-right font-semibold">نام پرسنل</th>
                  <th className="py-2 px-3 text-center font-semibold">تاریخ</th>
                  <th className="py-2 px-3 text-center font-semibold">ورود</th>
                  <th className="py-2 px-3 text-center font-semibold">خروج</th>
                  <th className="py-2 px-3 text-center font-semibold">کارکرد</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-2.5 px-3 font-semibold text-slate-900">علی رضایی (کد ۱۰۱)</td>
                  <td className="py-2.5 px-3 text-center tabular-nums text-slate-700">
                    ۱۴۰۵/۱۰/۰۲
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <div className="tabular-nums text-slate-800">۰۸:۰۳</div>
                    <div className="mt-1 flex justify-center">
                      <VerifyBadge method="چهره" compact />
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <div className="tabular-nums text-slate-800">۱۶:۱۵</div>
                    <div className="mt-1 flex justify-center">
                      <VerifyBadge method="اثر انگشت" compact />
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-center tabular-nums font-medium text-emerald-700">
                    ۸:۱۲ ساعت
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            همچنین می‌توانید از دکمه‌های «الف- / الف+» در نوار بالای صفحه در هر لحظه اندازه فونت را سریع تغییر دهید.
          </p>
        </div>
      </section>

      {/* Change My Password (visible to all authenticated users) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-blue-700 shrink-0" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">تغییر رمز عبور حساب من</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              حساب فعال: <span className="font-semibold text-slate-800">{currentUser.display_name}</span>{' '}
              (<span className="font-mono" dir="ltr">{currentUser.username}</span>) · سطح دسترسی:{' '}
              <span className="font-semibold text-blue-700">
                {currentUser.role === 'admin' ? 'مدیر سیستم (ادمین)' : 'کاربر عادی'}
              </span>
            </p>
          </div>
        </div>
        <form onSubmit={handleChangeMyPassword} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="self-cur-pwd" className="block text-xs font-medium text-slate-700 mb-1.5">
              رمز عبور فعلی
            </label>
            <input
              id="self-cur-pwd"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={curPwd}
              onChange={(e) => setCurPwd(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 text-sm text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label htmlFor="self-new-pwd" className="block text-xs font-medium text-slate-700 mb-1.5">
              رمز عبور جدید
            </label>
            <input
              id="self-new-pwd"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="حداقل ۶ کاراکتر"
              className="w-full px-3 py-2 text-sm text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label htmlFor="self-confirm-pwd" className="block text-xs font-medium text-slate-700 mb-1.5">
              تکرار رمز جدید
            </label>
            <input
              id="self-confirm-pwd"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              value={confirmNewPwd}
              onChange={(e) => setConfirmNewPwd(e.target.value)}
              placeholder="تکرار رمز جدید"
              className="w-full px-3 py-2 text-sm text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <button
              type="submit"
              disabled={changingPwd}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
            >
              <Save className="h-4 w-4" />
              {changingPwd ? 'در حال ذخیره...' : 'تغییر رمز عبور'}
            </button>
          </div>
        </form>
      </section>

      {/* Admin-only LAN Multi-PC Access & ST-Face 130 Isolation */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Network className="h-5 w-5 text-emerald-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  اتصال سیستم دوم در شبکه و ایزوله‌سازی دستگاه ST-Face 130
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  فقط سیستم ادمین با دستگاه ST-Face 130 ارتباط می‌گیرد؛ سیستم دوم تنها از طریق مرورگر با سرور ادمین تبادل داده دارد.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadNetworkInfo}
              disabled={loadingNetwork}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingNetwork ? 'animate-spin' : ''}`} />
              بروزرسانی آدرس‌ها
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
              <div className="text-xs font-bold text-slate-800">آدرس اتصال برای سیستم دوم (در مرورگر):</div>
              {networkInfo && networkInfo.urls.length > 0 ? (
                <div className="space-y-2">
                  {networkInfo.urls.map((item) => (
                    <div
                      key={item.url}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono font-semibold text-slate-900 truncate" dir="ltr">
                          {item.url}
                        </div>
                        <div className="text-[10px] text-slate-500" dir="ltr">
                          {item.interfaceName}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyLanUrl(item.url)}
                        aria-label={`کپی آدرس ${item.url}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 shrink-0"
                      >
                        {copiedUrl === item.url ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            کپی شد
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            کپی
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="px-3 py-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-600 leading-5">
                  آدرس شبکه محلی (IP سیستم ادمین) روی پورت{' '}
                  <span className="font-mono font-semibold" dir="ltr">
                    {networkInfo?.port || 3000}
                  </span>{' '}
                  در دسترس است؛ آدرس را به‌صورت{' '}
                  <span className="font-mono font-semibold" dir="ltr">
                    http://ADMIN-IP:{networkInfo?.port || 3000}
                  </span>{' '}
                  در مرورگر سیستم دوم باز کنید.
                </div>
              )}
              <div className="text-[11px] text-slate-500">
                نکته: روی سیستم دوم <span className="font-semibold text-slate-700">هیچ نسخه جداگانه‌ای</span> از برنامه نصب یا اجرا نکنید.
              </div>
            </div>

            <div className="lg:col-span-7 p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2 text-xs text-emerald-950 leading-6">
              <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                تضمین عدم تداخل با دستگاه ST-Face 130
              </div>
              <ul className="list-disc pr-5 space-y-1 text-[11px]">
                <li>
                  برای کاربر دوم از بخش پایین یک حساب «کاربر عادی» بسازید و تیک{' '}
                  <span className="font-bold">«دستگاه و فایل فلش»</span> را خاموش بگذارید.
                </li>
                <li>
                  سرور مرکزی برای این کاربر آی‌پی، پورت و Comm Key دستگاه را ارسال نمی‌کند و تمام درخواست‌های مستقیم یا تست اتصال به ST-Face 130 را مسدود می‌کند.
                </li>
                <li>
                  مرورگر کاربر دوم هیچ استعلام خودکاری به دستگاه نمی‌زند و تمام گزارش‌ها و تغییرات خود را فقط با سرور ادمین همگام می‌کند.
                </li>
                <li>
                  حتی برای مدیر سیستم نیز قفل هم‌زمانی فعال است تا دو عملیات همگام‌سازی هم‌زمان به دستگاه ارسال نشود.
                </li>
              </ul>
            </div>
          </div>
        </section>
      )}

      </>
      )}

      {isAdmin && settingsSection === 'users' && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Users className="h-5 w-5 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">مدیریت کاربران و سطح دسترسی</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  برای سامانه حساب مدیر (ادمین) و کاربر عادی تعریف کنید و دقیقاً مشخص کنید هر کاربر عادی به کدام بخش‌ها دسترسی داشته باشد.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openCreateUser}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4" />
              افزودن کاربر جدید
            </button>
          </div>

      {settingsSection === 'users' && !showUserForm && (
        <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-3">
          <div>
            <div className="text-xs font-bold text-emerald-900">ساخت سریع حساب برای پرسنل (بدون تعریف تکراری و دستی)</div>
            <p className="text-[11px] text-slate-600 mt-0.5">
              پرسنل را انتخاب کنید، الگوی دسترسی را مشخص کنید؛ نام، نام کاربری و اتصال پرونده پرسنلی به‌صورت خودکار تنظیم می‌شوند.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div>
              <label htmlFor="quick-emp-select" className="block text-[11px] font-medium text-slate-700 mb-1">انتخاب پرسنل</label>
              <select
                id="quick-emp-select"
                value={quickEmpId}
                onChange={(e) => setQuickEmpId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="">-- انتخاب پرسنل فعال --</option>
                {employees
                  .filter((e) => e.active)
                  .map((e) => {
                    const hasAcc = users.some((u) => u.emp_id === e.emp_id);
                    return (
                      <option key={e.emp_id} value={e.emp_id} disabled={hasAcc}>
                        {toPersianDigits(`${e.name} (کد ${e.emp_id})`)} {hasAcc ? '— دارای حساب' : ''}
                      </option>
                    );
                  })}
              </select>
            </div>
            <div>
              <label htmlFor="quick-preset-select" className="block text-[11px] font-medium text-slate-700 mb-1">الگوی دسترسی آماده</label>
              <select
                id="quick-preset-select"
                value={quickPresetId}
                onChange={(e) => setQuickPresetId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {USER_PERMISSION_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="quick-default-pwd" className="block text-[11px] font-medium text-slate-700 mb-1">رمز عبور اولیه (حداقل ۶ حرف)</label>
              <input
                id="quick-default-pwd"
                type="text"
                dir="ltr"
                value={quickPassword}
                onChange={(e) => setQuickPassword(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono text-left bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-end gap-2 flex-wrap">
              <button
                type="button"
                disabled={quickBusy}
                onClick={quickCreateSingle}
                className="px-3 py-2 text-xs font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                ساخت فوری این پرسنل
              </button>
              <button
                type="button"
                disabled={quickBusy}
                onClick={openQuickFormForEmployee}
                className="px-3 py-2 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-50 disabled:opacity-60 cursor-pointer"
              >
                در فرم ویرایش کن
              </button>
            </div>
          </div>
          <div className="pt-2 border-t border-emerald-200/70 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-600">
              راهنما: ساخت یکجا فقط برای پرسنل فعالی که هنوز حساب ندارند انجام می‌شود (پیش‌فرض الگوی «فقط پنل پرسنلی شخصی» برای پرسنل ایده‌آل است).
            </p>
            <button
              type="button"
              disabled={quickBusy}
              onClick={bulkCreateAccounts}
              className="px-3.5 py-2 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              {quickBusy ? 'در حال ساخت حساب‌ها...' : 'ساخت یکجای حساب برای همه پرسنل فاقد حساب با این الگو'}
            </button>
          </div>
        </div>
      )}

          {showUserForm && (
            <form onSubmit={handleSaveUser} className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900">
                  {editingUserId ? `ویرایش کاربر «${uUsername}»` : 'تعریف کاربر جدید'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowUserForm(false)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  بستن فرم
                </button>
              </div>
              <div className="p-3 rounded-xl bg-white border border-blue-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-blue-900">الگوهای آماده دسترسی (با یک کلیک اعمال می‌شوند):</span>
                  <div className="flex items-center gap-2">
                    <label htmlFor="copy-perm-user" className="text-[11px] text-slate-600">کپی دسترسی از کاربر:</label>
                    <select
                      id="copy-perm-user"
                      value=""
                      onChange={(e) => {
                        const uid = Number(e.target.value);
                        const src = users.find((u) => u.id === uid);
                        if (!src) return;
                        if (src.role === 'admin') {
                          setUIsAdmin(true);
                          setUPerms({ ...ALL_PERMISSIONS });
                        } else {
                          setUIsAdmin(false);
                          setUPerms({ ...DEFAULT_USER_PERMISSIONS, ...src.permissions });
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="">-- انتخاب --</option>
                      {users
                        .filter((u) => !editingUserId || u.id !== editingUserId)
                        .map((u) => (
                          <option key={u.id} value={u.id}>{u.display_name} ({u.username})</option>
                        ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {USER_PERMISSION_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      title={p.desc}
                      onClick={() => {
                        const { perms, portalOnly } = buildPresetPerms(p.id);
                        setUIsAdmin(false);
                        setUPerms(perms);
                        if (portalOnly) {
                          setUHasPersonalPortal(true);
                        }
                        onNotify(`الگوی «${p.label}» اعمال شد.`);
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="u-username" className="block text-xs font-medium text-slate-700 mb-1">
                    نام کاربری (انگلیسی)
                  </label>
                  <input
                    id="u-username"
                    type="text"
                    dir="ltr"
                    required
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    placeholder="operator1"
                    className="w-full px-3 py-2 text-xs font-mono text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="u-display" className="block text-xs font-medium text-slate-700 mb-1">
                    نام نمایشی
                  </label>
                  <input
                    id="u-display"
                    type="text"
                    required
                    value={uDisplayName}
                    onChange={(e) => setUDisplayName(e.target.value)}
                    placeholder="مثلاً: عباس عباسی"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="u-pwd" className="block text-xs font-medium text-slate-700 mb-1">
                    {editingUserId ? 'رمز عبور جدید (اختیاری)' : 'رمز عبور (حداقل ۶ کاراکتر)'}
                  </label>
                  <input
                    id="u-pwd"
                    type="password"
                    dir="ltr"
                    required={!editingUserId}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder={editingUserId ? 'بدون تغییر خالی بگذارید' : '••••••••'}
                    className="w-full px-3 py-2 text-xs text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={uActive}
                  onChange={(e) => setUActive(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                حساب کاربری فعال باشد (در صورت غیرفعال شدن، نشست‌های باز کاربر فوراً قطع می‌شوند)
              </label>

              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-blue-700" />
                    نقش‌ها و دسترسی‌های مجاز برای این کاربر (می‌توانید چند مورد را هم‌زمان انتخاب کنید):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {/* Admin full-access role */}
                    <label
                      className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 select-none cursor-pointer ${
                        uIsAdmin
                          ? 'bg-blue-50 border-blue-500 text-blue-950 ring-1 ring-blue-400'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={uIsAdmin}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setUIsAdmin(next);
                          if (next) setUPerms({ ...ALL_PERMISSIONS });
                        }}
                        className="h-3.5 w-3.5 mt-0.5 rounded border-slate-300 text-blue-700 shrink-0"
                      />
                      <div>
                        <div className="font-bold leading-snug">مدیر سیستم (ادمین — دسترسی کامل)</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 leading-4">
                          اختیار کامل مدیریت کاربران، مسیریابی، تنظیمات سیستم، پشتیبان و خروج امن
                        </div>
                      </div>
                    </label>

                    {/* Regular user / Personal Portal role */}
                    <label
                      className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 select-none cursor-pointer ${
                        uHasPersonalPortal
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950 ring-1 ring-emerald-400'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={uHasPersonalPortal}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setUHasPersonalPortal(next);
                          if (!next) setUEmpId('');
                        }}
                        className="h-3.5 w-3.5 mt-0.5 rounded border-slate-300 text-emerald-700 shrink-0"
                      />
                      <div>
                        <div className="font-bold leading-snug">کاربر عادی (پنل پرسنلی شخصی)</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 leading-4">
                          ثبت مرخصی، مأموریت، اقلام مصرفی، غذا و رزرو سالن و مشاهده کارکرد شخصی
                        </div>
                      </div>
                    </label>

                    {/* All staff permissions */}
                    {PERMISSION_ITEMS.map((item) => {
                      const checked = uIsAdmin ? true : Boolean(uPerms[item.key]);
                      return (
                        <label
                          key={item.key}
                          className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 select-none ${
                            uIsAdmin
                              ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                              : checked
                              ? 'bg-white border-blue-400 text-slate-900 cursor-pointer'
                              : 'bg-white border-slate-200 text-slate-600 cursor-pointer hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={uIsAdmin}
                            checked={checked}
                            onChange={(e) =>
                              setUPerms((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="h-3.5 w-3.5 mt-0.5 rounded border-slate-300 text-blue-700 shrink-0"
                          />
                          <div>
                            <div className="font-semibold leading-snug">{item.label}</div>
                            <div className="text-[10px] text-slate-500 mt-0.5 leading-4">{item.desc}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {uHasPersonalPortal && (
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2">
                    <label htmlFor="u-emp-multi" className="block text-xs font-bold text-emerald-900">
                      پرونده پرسنلی متصل به این کاربر (الزامی برای کاربر عادی / پنل شخصی)
                    </label>
                    <select
                      id="u-emp-multi"
                      required
                      value={uEmpId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setUEmpId(val);
                        const emp = employees.find((x) => x.emp_id === val);
                        if (emp && !editingUserId) {
                          if (!uDisplayName) setUDisplayName(emp.name);
                          if (!uUsername) setUUsername(`p${emp.emp_id.replace(/[^a-zA-Z0-9]/g, '')}`.toLowerCase());
                        }
                      }}
                      className="w-full max-w-md px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="">-- انتخاب پرسنل --</option>
                      {employees.map((emp) => (
                        <option key={emp.emp_id} value={emp.emp_id}>
                          {emp.name} (کد {toPersianDigits(emp.emp_id)})
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-emerald-800 leading-5">
                      اگر فقط تیک «کاربر عادی» فعال باشد، حساب کاملاً ایزوله بوده و تنها پنل شخصی باز می‌شود. اگر هم‌زمان دسترسی معاون یا کارشناس هم داده شود، دکمه «پنل پرسنلی من» در نوار کنار اضافه می‌گردد.
                    </p>
                  </div>
                )}

                {!uIsAdmin && uPerms.approve_requests && groups.length > 0 && (
                  <div className="p-3 rounded-xl bg-white border border-blue-200 space-y-2">
                    <div className="text-xs font-bold text-slate-800">
                      محدوده واحدهای مجاز برای تأیید مرخصی و مأموریت:
                    </div>
                    <p className="text-[11px] text-slate-500">
                      اگر هیچ واحدی انتخاب نشود، این کاربر (مثلاً ریاست) می‌تواند درخواست <strong>همه واحدها</strong> را تأیید کند. در غیر این صورت فقط واحدهای انتخاب‌شده (معاون بخش) در کارتابل او نمایش داده می‌شوند.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {groups.map((g) => {
                        const selected = uApproverGroupIds.includes(g.id);
                        return (
                          <label
                            key={g.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer select-none ${
                              selected
                                ? 'bg-blue-50 border-blue-400 text-blue-800'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={(e) =>
                                setUApproverGroupIds((prev) =>
                                  e.target.checked ? [...prev, g.id] : prev.filter((id) => id !== g.id)
                                )
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                            />
                            {g.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(uIsAdmin || uPerms.approve_requests) && (
                  <div className="p-3 rounded-xl bg-white border border-violet-200 space-y-2">
                    <label htmlFor="u-delegate" className="block text-xs font-bold text-violet-900">
                      جانشین پیش‌فرض (در زمان عدم حضور این معاون / تأییدکننده)
                    </label>
                    <select
                      id="u-delegate"
                      value={uDelegateApproverId}
                      onChange={(e) =>
                        setUDelegateApproverId(e.target.value ? Number(e.target.value) : '')
                      }
                      className="w-full max-w-md px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="">-- بدون جانشین پیش‌فرض --</option>
                      {users
                        .filter((x) => x.active && x.role !== 'employee' && x.id !== editingUserId)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.display_name} ({x.username})
                          </option>
                        ))}
                    </select>
                    <p className="text-[11px] text-slate-500">
                      هنگام ارجاع درخواست از کارتابل این معاون، جانشین انتخاب‌شده به‌صورت پیش‌فرض پیشنهاد می‌شود تا در غیاب او کار متوقف نماند.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowUserForm(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingUser ? 'در حال ذخیره...' : editingUserId ? 'ذخیره تغییرات' : 'ایجاد کاربر'}
                </button>
              </div>
            </form>
          )}

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="px-4 py-2.5 text-right font-semibold">کاربر</th>
                    <th className="px-3 py-2.5 text-center font-semibold">نقش</th>
                    <th className="px-3 py-2.5 text-center font-semibold">وضعیت</th>
                    <th className="px-3 py-2.5 text-right font-semibold">دسترسی‌ها</th>
                    <th className="px-4 py-2.5 text-center font-semibold">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingUsers ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        در حال بارگذاری لیست کاربران...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        کاربری یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const permCount =
                        u.role === 'admin'
                          ? PERMISSION_ITEMS.length
                          : PERMISSION_ITEMS.filter((p) => u.permissions?.[p.key]).length;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">
                              {u.display_name}
                              {u.id === currentUser.id && (
                                <span className="mr-1.5 text-[10px] font-medium text-blue-700">(شما)</span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                              {u.username}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                  u.role === 'admin'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : u.role === 'employee'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : u.permissions?.approve_requests
                                    ? 'bg-violet-50 text-violet-700 border-violet-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {u.role === 'admin'
                                  ? 'ادمین'
                                  : u.role === 'employee'
                                  ? 'پرسنل'
                                  : u.permissions?.approve_requests
                                  ? 'معاون / تأییدکننده'
                                  : 'کاربر عادی'}
                              </span>
                              {u.role !== 'admin' && u.role !== 'employee' && u.permissions?.manage_supplies && (
                                <span className="inline-block px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[10px] font-medium">
                                  اقلام
                                </span>
                              )}
                              {u.role !== 'admin' && u.role !== 'employee' && u.permissions?.manage_meals && (
                                <span className="inline-block px-1.5 py-0.5 rounded border border-teal-200 bg-teal-50 text-teal-800 text-[10px] font-medium">
                                  غذا
                                </span>
                              )}
                              {u.role !== 'admin' && u.role !== 'employee' && u.permissions?.manage_meetings && (
                                <span className="inline-block px-1.5 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-800 text-[10px] font-medium">
                                  جلسات
                                </span>
                              )}
                              {u.role !== 'employee' && u.emp_id && (
                                <span className="inline-block px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] font-medium">
                                  پنل شخصی
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${
                                u.active
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {u.active ? 'فعال' : 'غیرفعال'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                            {u.role === 'admin'
                              ? `دسترسی کامل${u.emp_id ? ` • پنل شخصی (${toPersianDigits(u.emp_id)})` : ''}`
                              : u.role === 'employee'
                              ? `پنل اختصاصی • کد ${toPersianDigits(u.emp_id || '—')}`
                              : `${toPersianDigits(permCount)} از ${toPersianDigits(PERMISSION_ITEMS.length)} دسترسی فعال${
                                  u.permissions?.approve_requests
                                    ? u.approver_group_ids && u.approver_group_ids.length > 0
                                      ? ` • تأیید ${toPersianDigits(u.approver_group_ids.length)} واحد`
                                      : ' • تأیید همه واحدها'
                                    : ''
                                }${u.emp_id ? ` • کد پرسنلی ${toPersianDigits(u.emp_id)}` : ''}`}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                              >
                                <Edit3 className="h-3 w-3" />
                                ویرایش
                              </button>
                              {u.id !== currentUser.id && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  حذف
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Request Routing Card */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  مسیریابی درخواست‌ها به معاونان و کارشناسان
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  دقیقاً تعیین کنید کدام درخواست‌ها به‌صورت پیش‌فرض به کارتابل کدام معاون یا کارشناس ارسال شوند. اگر برای یک دسته هیچ کاربری انتخاب نشود، همه دارندگان مجوز مربوطه آن را می‌بینند.
                </p>
              </div>
              <button
                type="button"
                disabled={savingRouting}
                onClick={handleSaveRouting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="h-4 w-4" />
                {savingRouting ? 'در حال ذخیره...' : 'ذخیره مسیریابی'}
              </button>
            </div>

            {(() => {
              const staffUsers = users.filter((u) => u.active && u.role !== 'employee');
              const approverCandidates = staffUsers.filter(
                (u) => u.role === 'admin' || u.permissions?.approve_requests
              );
              const routingGroups: Array<{
                key: 'supply_handler_user_ids' | 'meal_handler_user_ids' | 'meeting_handler_user_ids' | 'vehicle_handler_user_ids';
                title: string;
                hint: string;
              }> = [
                {
                  key: 'supply_handler_user_ids',
                  title: 'کارشناس اقلام مصرفی',
                  hint: 'دریافت‌کننده درخواست‌های نوشت‌افزار، کاغذ و ملزومات اداری',
                },
                {
                  key: 'meal_handler_user_ids',
                  title: 'کارشناس غذا و ناهار',
                  hint: 'دریافت‌کننده درخواست‌های ناهار و تغذیه پرسنل',
                },
                {
                  key: 'meeting_handler_user_ids',
                  title: 'کارشناس جلسات و سالن اجتماعات',
                  hint: 'دریافت‌کننده رزرو سالن اجتماعات، پذیرایی و تجهیزات جلسه',
                },
                {
                  key: 'vehicle_handler_user_ids',
                  title: 'کارشناس وسیله نقلیه',
                  hint: 'دریافت‌کننده درخواست‌های خودرو و حمل‌ونقل پس از تأییدهای لازم',
                },
              ];
              return (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <label
                      htmlFor="routing-default-approver"
                      className="block text-xs font-bold text-slate-800"
                    >
                      تأییدکننده پیش‌فرض مرخصی و مأموریت (وقتی کاربر معاون خاصی انتخاب نکند و واحدش معاون اختصاصی نداشته باشد)
                    </label>
                    <select
                      id="routing-default-approver"
                      value={routing.default_approver_user_id ?? ''}
                      onChange={(e) =>
                        setRouting((prev) => ({
                          ...prev,
                          default_approver_user_id: e.target.value ? Number(e.target.value) : null,
                        }))
                      }
                      className="w-full max-w-md px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="">-- نمایش برای همه معاونان/ادمین (بدون پیش‌فرض) --</option>
                      {approverCandidates.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.display_name} ({u.role === 'admin' ? 'ادمین' : 'معاون / تأییدکننده'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-2.5">
                    <div>
                      <div className="text-xs font-bold text-indigo-950">مرحله تأیید معاون قبل از ارجاع به کارشناس (برای اقلام، غذا، جلسات و وسیله نقلیه)</div>
                      <p className="text-[11px] text-indigo-800/80 mt-1 leading-5">
                        اگر حداقل یک معاون انتخاب کنید، همه درخواست‌های اقلام مصرفی، غذا، جلسات و وسیله نقلیه ابتدا به «کارتابل اقلام، غذا و جلسات» معاونان می‌روند؛ پس از کلیک معاون روی «تأیید معاون و ارجاع به کارشناس»، درخواست به کارتابل کارشناس مربوطه ارجاع می‌شود. اگر هیچ معاونی انتخاب نشود، درخواست‌ها مستقیماً برای کارشناسان ارسال می‌شوند.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto">
                      {staffUsers.map((u) => {
                        const depIds = routing.deputy_approver_user_ids || [];
                        const checked = depIds.includes(u.id);
                        return (
                          <label key={`dep-${u.id}`} className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${checked ? 'bg-indigo-100 border-indigo-400 text-indigo-950 font-bold' : 'bg-white border-slate-200 text-slate-700'}`}>
                            <input type="checkbox" checked={checked} onChange={() => toggleRoutingList('deputy_approver_user_ids', u.id)} className="h-3.5 w-3.5 rounded text-indigo-700" />
                            <span className="truncate">{u.display_name}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="text-[10px] text-indigo-900 font-semibold">
                      {((routing.deputy_approver_user_ids || []).length === 0)
                        ? 'وضعیت فعلی: غیرفعال — درخواست‌ها مستقیماً به کارتابل کارشناس می‌روند'
                        : `وضعیت فعلی: فعال با ${toPersianDigits((routing.deputy_approver_user_ids || []).length)} معاون`}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-3">
                    {routingGroups.map((grp) => {
                      const selectedIds = routing[grp.key] || [];
                      return (
                        <div
                          key={grp.key}
                          className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-2.5"
                        >
                          <div>
                            <div className="text-xs font-bold text-slate-900">{grp.title}</div>
                            <div className="text-[10px] text-slate-500 mt-0.5">{grp.hint}</div>
                          </div>
                          {staffUsers.length === 0 ? (
                            <div className="text-[11px] text-slate-400">کاربر فعالی یافت نشد.</div>
                          ) : (
                            <div className="space-y-1.5 max-h-48 overflow-y-auto pl-1">
                              {staffUsers.map((u) => {
                                const checked = selectedIds.includes(u.id);
                                return (
                                  <label
                                    key={u.id}
                                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer select-none ${
                                      checked
                                        ? 'bg-blue-50 border-blue-300 text-blue-900 font-semibold'
                                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleRoutingList(grp.key, u.id)}
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 shrink-0"
                                    />
                                    <span className="truncate">{u.display_name}</span>
                                    <span className="text-[10px] text-slate-400 font-mono mr-auto" dir="ltr">
                                      {u.username}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            {selectedIds.length === 0
                              ? 'حالت آزاد: همه دارندگان مجوز مربوطه دسترسی دارند'
                              : `${toPersianDigits(selectedIds.length)} کارشناس مشخص شده`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {settingsSection === 'general' && (
      <>
      {/* Backup Folder & Full Backup Manager */}
      {canManageBackups && (
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Archive className="h-5 w-5 text-blue-700 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                تعریف پوشه پشتیبان و بکاپ‌گیری کامل از برنامه
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                مسیر ذخیره فایل‌های پشتیبان را مشخص کنید؛ بکاپ‌ها شامل تمام پرسنل، گروه‌ها، شیفت‌ها، ترددها، مرخصی‌ها، تعطیلات، پیام‌ها و تصاویر هستند.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/export/project-zip?v=${APP_VERSION}`}
              download={`st-face-130-attendance-v${APP_VERSION}.zip`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
            >
              <Download className="h-4 w-4 text-blue-700" />
              دانلود فایل زیپ کامل برنامه
            </a>
            <button
              type="button"
              disabled={creatingBackup}
              onClick={handleCreateBackup}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {creatingBackup ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Archive className="h-4 w-4" />
              )}
              ایجاد بکاپ کامل الان
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveBackupConfig} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3.5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-9">
              <label
                htmlFor="backup-dir-input"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                مسیر پوشه پشتیبان (نسبی مانند data/backups یا مسیر کامل روی سرور)
              </label>
              <div className="relative">
                <FolderOpen className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="backup-dir-input"
                  type="text"
                  dir="ltr"
                  value={backupDirInput}
                  onChange={(e) => setBackupDirInput(e.target.value)}
                  placeholder="data/backups"
                  className="w-full pr-9 pl-3 py-2 text-sm text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
            <div className="lg:col-span-3">
              <button
                type="submit"
                disabled={savingDir}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors"
              >
                <Save className="h-4 w-4" />
                {savingDir ? 'در حال بررسی...' : 'ذخیره و بررسی پوشه'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoBackup}
                  onChange={(e) => setAutoBackup(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                ذخیره و پشتیبان‌گیری خودکار در پوشه مربوطه
              </label>

              <div className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <label htmlFor="auto-backup-interval" className="text-slate-600">
                  بازه زمانی:
                </label>
                <input
                  id="auto-backup-interval"
                  type="number"
                  min={5}
                  max={1440}
                  value={autoBackupInterval}
                  onChange={(e) => setAutoBackupInterval(Number(e.target.value))}
                  className="w-16 px-2 py-1 text-xs font-mono text-center bg-white border border-slate-300 rounded-md"
                />
                <span>دقیقه</span>
              </div>
            </div>

            {backupStatus && (
              <div
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded border ${
                  backupStatus.is_writable
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {backupStatus.is_writable ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    پوشه آماده و قابل نوشتن است
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {backupStatus.error || 'خطا در دسترسی به پوشه'}
                  </>
                )}
              </div>
            )}
          </div>

          {backupStatus?.last_auto_backup_at && (
            <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
              آخرین ذخیره خودکار: <strong>{formatIsoDateTimeFa(backupStatus.last_auto_backup_at)}</strong>
              {backupStatus.last_auto_backup_file ? ` — فایل: ${backupStatus.last_auto_backup_file}` : ''}
            </div>
          )}

          {backupStatus?.resolved_dir && (
            <div className="text-[11px] text-slate-500 break-all">
              مسیر واقعی روی سرور:{' '}
              <span dir="ltr" className="inline-block text-slate-700 font-medium">
                {backupStatus.resolved_dir}
              </span>
            </div>
          )}
        </form>

        {/* List of Backups */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">
              فایل‌های پشتیبان موجود ({toPersianDigits(backupStatus?.backups.length || 0)})
            </span>
            <button
              type="button"
              onClick={loadBackups}
              disabled={loadingBackups}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loadingBackups ? 'animate-spin' : ''}`} />
              بروزرسانی لیست
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50/60 text-slate-500 border-b border-slate-200">
                  <th className="px-4 py-2.5 text-right font-semibold">نام فایل پشتیبان</th>
                  <th className="px-3 py-2.5 text-center font-semibold">تاریخ ایجاد</th>
                  <th className="px-3 py-2.5 text-center font-semibold">حجم</th>
                  <th className="px-4 py-2.5 text-center font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!backupStatus || backupStatus.backups.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                      هنوز فایل پشتیبانی در این پوشه ایجاد نشده است. با دکمه «ایجاد بکاپ کامل الان» اولین نسخه را ذخیره کنید.
                    </td>
                  </tr>
                ) : (
                  backupStatus.backups.map((bk) => (
                    <tr key={bk.filename} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-medium text-slate-900 break-all" dir="ltr">
                        {bk.filename}
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums text-slate-600 whitespace-nowrap">
                        {formatIsoDateTimeFa(bk.createdAt)}
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums text-slate-700 whitespace-nowrap">
                        {formatBytesFa(bk.sizeBytes)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleDownloadBackup(bk.filename)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                          >
                            <Download className="h-3 w-3" />
                            دانلود
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRestore(bk.filename)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                          >
                            <RotateCcw className="h-3 w-3" />
                            بازیابی
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(bk.filename)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            حذف
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Multi-year Storage Health & Yearly Archive Manager */}
        {storageStats && (
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-5 w-5 text-indigo-700 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    آرشیو سالانه و پایش حجم پایگاه داده (مناسب ۱۲۰+ پرسنل)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    سال‌های گذشته را در یک فایل فشرده آرشیو و از پایگاه فعال سبک‌سازی کنید و هر زمان لازم بود دوباره با اطلاعات فعلی ادغام نمایید.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-slate-500">
                  <HardDrive className="h-3.5 w-3.5" />
                  حجم پایگاه فعال
                </div>
                <div className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                  {formatBytesFa(storageStats.dbSizeBytes)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-slate-500">
                  <Users className="h-3.5 w-3.5" />
                  تعداد پرسنل
                </div>
                <div className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                  {toPersianDigits(storageStats.activeEmployeeCount)} فعال / {toPersianDigits(storageStats.employeeCount)} کل
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-slate-500">
                  <CalendarClock className="h-3.5 w-3.5" />
                  کل رکوردهای تردد فعال
                </div>
                <div className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                  {toPersianDigits(storageStats.logCount)} تردد
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-slate-500">
                  <Archive className="h-3.5 w-3.5" />
                  تخمین سالانه (۱۲۰ نفر)
                </div>
                <div className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                  حدود {formatBytesFa(storageStats.estYearBytesFor120)}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                تفکیک سال‌های موجود در پایگاه داده فعال
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50/60 text-slate-500 border-b border-slate-200">
                      <th className="px-4 py-2.5 text-right font-semibold">سال شمسی</th>
                      <th className="px-3 py-2.5 text-center font-semibold">تعداد تردد</th>
                      <th className="px-3 py-2.5 text-center font-semibold">مرخصی / مأموریت</th>
                      <th className="px-3 py-2.5 text-center font-semibold">حجم تقریبی</th>
                      <th className="px-4 py-2.5 text-center font-semibold">عملیات آرشیو</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {storageStats.years.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          هنوز تردد یا مرخصی ثبت نشده است.
                        </td>
                      </tr>
                    ) : (
                      storageStats.years.map((yr) => (
                        <tr key={yr.jalaliYear} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            سال {toPersianDigits(yr.jalaliYear)}
                            {yr.isCurrentYear && (
                              <span className="mr-2 text-[11px] font-medium text-blue-700">
                                (سال جاری)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                            {toPersianDigits(yr.logCount)}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                            {toPersianDigits(yr.leaveCount)}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700 whitespace-nowrap">
                            {formatBytesFa(yr.estBytes)}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center justify-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                disabled={archivingYear === yr.jalaliYear}
                                onClick={() => handleArchiveYear(yr.jalaliYear, false)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 disabled:opacity-50"
                              >
                                <Archive className="h-3 w-3" />
                                کپی آرشیو
                              </button>
                              {!yr.isCurrentYear && (
                                <button
                                  type="button"
                                  disabled={archivingYear === yr.jalaliYear}
                                  onClick={() => handleArchiveYear(yr.jalaliYear, true)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-300 rounded hover:bg-amber-100 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  آرشیو و سبک‌سازی
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {storageStats.archives.length > 0 && (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                  آرشیوهای سالانه ذخیره‌شده ({toPersianDigits(storageStats.archives.length)})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50/60 text-slate-500 border-b border-slate-200">
                        <th className="px-4 py-2.5 text-right font-semibold">نام فایل آرشیو</th>
                        <th className="px-3 py-2.5 text-center font-semibold">سال</th>
                        <th className="px-3 py-2.5 text-center font-semibold">حجم</th>
                        <th className="px-4 py-2.5 text-center font-semibold">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {storageStats.archives.map((ar) => (
                        <tr key={ar.filename} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-medium text-slate-900 break-all" dir="ltr">
                            {ar.filename}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                            {toPersianDigits(ar.jalaliYear)}
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700 whitespace-nowrap">
                            {formatBytesFa(ar.sizeBytes)}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center justify-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleDownloadBackup(ar.filename)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                              >
                                <Download className="h-3 w-3" />
                                دانلود
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRestoreArchive(ar.filename)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                              >
                                <RotateCcw className="h-3 w-3" />
                                بازگردانی و ادغام
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(ar.filename)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100"
                              >
                                <Trash2 className="h-3 w-3" />
                                حذف
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="px-4 py-3 rounded-xl bg-blue-50 border border-blue-200 text-[11px] leading-6 text-blue-900">
              <span className="font-bold">کاربری هم‌زمان در شبکه (سرور ادمین + کاربر دوم):</span>{' '}
              سرور فقط روی سیستم ادمین اجرا می‌شود و کاربر دوم بدون هیچ ارتباطی با دستگاه ST-Face 130 فقط به همین سرور متصل می‌گردد. ذخیره‌سازی پایگاه داده به‌صورت اتمی انجام می‌شود و تغییرات هر کاربر به‌صورت خودکار برای کاربر دیگر همگام می‌گردد.
            </div>
          </div>
        )}
      </section>
      )}

      {/* Employee Portal Quick Links: Office Automation, My Medu & Essential Software */}
      {canManagePortalLinks && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Globe className="h-5 w-5 text-blue-700" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  تنظیم لینک‌های صفحه اصلی پنل پرسنل
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  آدرس اتوماسیون اداری، مای مدیو و لیست نرم‌افزارهای ضروری که پس از ورود هر فرد در پنل خودش نمایش داده می‌شود.
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSavePortalLinks} className="p-4 sm:p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="office-label-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                  عنوان گزینه اتوماسیون
                </label>
                <input
                  id="office-label-input"
                  type="text"
                  value={officeLabel}
                  onChange={(e) => setOfficeLabel(e.target.value)}
                  placeholder="اتوماسیون اداری"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="office-url-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                  آدرس اتوماسیون اداری
                </label>
                <input
                  id="office-url-input"
                  type="text"
                  dir="ltr"
                  value={officeUrl}
                  onChange={(e) => setOfficeUrl(e.target.value)}
                  placeholder="172.21.15.2 یا dabir.goledu.ir"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  {OFFICE_AUTOMATION_PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setOfficeUrl(preset.url)}
                      className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                        officeUrl === preset.url
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="mymedu-url-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                  آدرس مای مدیو
                </label>
                <input
                  id="mymedu-url-input"
                  type="text"
                  dir="ltr"
                  value={myMeduUrl}
                  onChange={(e) => setMyMeduUrl(e.target.value)}
                  placeholder="https://my.medu.ir"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="text-xs font-bold text-slate-800">نرم‌افزارهای ضروری</div>

              {essentialApps.length > 0 && (
                <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg overflow-hidden">
                  {essentialApps.map((app) => (
                    <div key={app.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{app.title}</div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                          <span className="font-mono text-blue-700" dir="ltr">
                            {app.url}
                          </span>
                          {app.description && <span>• {app.description}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <a
                          href={app.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`باز کردن ${app.title}`}
                          className="p-1.5 rounded text-blue-700 hover:bg-blue-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            setEssentialApps((prev) => prev.filter((item) => item.id !== app.id))
                          }
                          aria-label={`حذف ${app.title}`}
                          className="p-1.5 rounded text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-3">
                  <label htmlFor="new-app-title" className="block text-[11px] font-medium text-slate-600 mb-1">
                    نام نرم‌افزار
                  </label>
                  <input
                    id="new-app-title"
                    type="text"
                    value={newAppTitle}
                    onChange={(e) => setNewAppTitle(e.target.value)}
                    placeholder="مثلاً سیدا یا شاد"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="new-app-url" className="block text-[11px] font-medium text-slate-600 mb-1">
                    آدرس اینترنتی یا داخلی
                  </label>
                  <input
                    id="new-app-url"
                    type="text"
                    dir="ltr"
                    value={newAppUrl}
                    onChange={(e) => setNewAppUrl(e.target.value)}
                    placeholder="sida.medu.ir"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="new-app-desc" className="block text-[11px] font-medium text-slate-600 mb-1">
                    توضیح کوتاه (اختیاری)
                  </label>
                  <input
                    id="new-app-desc"
                    type="text"
                    value={newAppDesc}
                    onChange={(e) => setNewAppDesc(e.target.value)}
                    placeholder="کاربرد سامانه"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddEssentialApp}
                    className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    افزودن
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPortalLinks}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 transition-colors"
              >
                <Save className="h-4 w-4" />
                {savingPortalLinks ? 'در حال ذخیره...' : 'ذخیره لینک‌های پنل پرسنل'}
              </button>
            </div>
          </form>

          {/* Shared Host Software Distribution Folder */}
          <div className="px-4 sm:px-6 pb-6 pt-2 border-t border-slate-100 space-y-3">
            <div className="flex items-start gap-2 pt-3">
              <FolderOpen className="h-4 w-4 text-emerald-700 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  پوشه نرم‌افزارهای اشتراکی روی سیستم مرکزی (توزیع داخلی بدون دانلود دوباره)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  فایل‌های نصبی یا راهنما (مثل `.exe`، `.msi`، `.zip`، `.pdf`) را یک‌بار داخل یک پوشه روی سیستم اصلی قرار دهید و مسیر آن را اینجا تعریف کنید؛ پرسنل مستقیماً از پنل خودشان دریافت می‌کنند.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={sharedAppsDir}
                onChange={(e) => setSharedAppsDir(e.target.value)}
                placeholder="مثال: D:\SharedApps یا data/shared-apps"
                className="flex-1 min-w-[220px] px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                disabled={savingSharedApps}
                onClick={handleSaveSharedAppsDir}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {savingSharedApps ? 'در حال بررسی...' : 'ذخیره و شناسایی فایل‌ها'}
              </button>
            </div>
            {sharedAppsError && (
              <div className="text-[11px] text-rose-700 font-medium">{sharedAppsError}</div>
            )}
            {sharedAppFiles.length > 0 && (
              <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200 space-y-1.5">
                <div className="text-[11px] font-bold text-emerald-900 tabular-nums">
                  {toPersianDigits(sharedAppFiles.length)} فایل آماده دریافت توسط پرسنل:
                </div>
                <div className="flex flex-wrap gap-2">
                  {sharedAppFiles.map((f) => (
                    <span
                      key={f.filename}
                      className="px-2.5 py-1 rounded bg-white border border-emerald-200 text-[11px] text-slate-800 font-mono"
                      dir="ltr"
                    >
                      {f.filename} ({formatBytesFa(f.sizeBytes)})
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Software Version, Always-on PC Auto-Start & Save and Exit (Admin Only) */}
      {isAdmin && (
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Power className="h-5 w-5 text-blue-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                نسخه نرم‌افزار، اجرای خودکار هنگام روشن شدن سیستم و خروج امن
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {APP_RELEASE_NAME}
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-lg bg-blue-50 border border-blue-200 text-xs font-bold text-blue-800 tabular-nums">
            {APP_VERSION_LABEL}
          </span>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-slate-500">شماره نسخه نصب‌شده</div>
              <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                {APP_VERSION_FA}
              </div>
              {desktopInfo?.version && desktopInfo.version !== '' && (
                <div className="mt-0.5 text-[11px] text-slate-500 font-mono" dir="ltr">
                  Desktop v{desktopInfo.version}
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-slate-500">حالت اجرا</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {desktopInfo?.isElectron ? 'نسخه دسکتاپ (Electron)' : 'نسخه تحت وب (مرورگر)'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {desktopInfo?.isElectron
                  ? desktopInfo.isPackaged
                    ? 'نسخه نصبی آماده کار دائم'
                    : 'حالت توسعه دسکتاپ'
                  : 'برای اجرای خودکار با ویندوز از نسخه دسکتاپ استفاده کنید'}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-slate-500">اجرای خودکار بعد از روشن شدن سیستم</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {desktopInfo?.isElectron
                      ? desktopInfo.autoStart
                        ? 'فعال'
                        : 'غیرفعال'
                      : 'پیش‌فرض فعال در نسخه نصبی'}
                  </div>
                </div>
                {desktopInfo?.isElectron && (
                  <button
                    type="button"
                    disabled={togglingAutoStart}
                    onClick={handleToggleAutoStart}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-60 ${
                      desktopInfo.autoStart
                        ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                        : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                    }`}
                  >
                    {togglingAutoStart
                      ? '...'
                      : desktopInfo.autoStart
                      ? 'غیرفعال کردن'
                      : 'فعال کردن'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="px-4 py-3 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] leading-6 text-amber-950">
            <span className="font-bold">توصیه برای سیستم همیشه روشن:</span>{' '}
            در نسخه دسکتاپ، برنامه به‌صورت پیش‌فرض در startup سیستم‌عامل ثبت می‌شود تا بعد از خاموش و روشن شدن دوباره خودکار اجرا گردد. برای راه‌اندازی کامل بعد از قطع برق، گزینه{' '}
            <span className="font-mono font-semibold" dir="ltr">Restore on AC Power Loss = Power On</span>{' '}
            را در BIOS و ورود خودکار ویندوز (<span className="font-mono" dir="ltr">netplwiz</span>) را فعال کنید.
          </div>

          {onSaveAndExit && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="text-xs text-slate-600">
                با زدن دکمه «ذخیره کامل و خروج امن»، پایگاه داده به‌صورت اتمی ذخیره می‌شود و (در صورت فعال بودن پشتیبان خودکار برای مدیر) یک نسخه پشتیبان ایمن نیز ساخته می‌شود، سپس از حساب کاربری خارج می‌شوید.
              </div>
              <button
                type="button"
                disabled={savingAndExiting}
                onClick={() => onSaveAndExit()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-rose-700 hover:bg-rose-800 rounded-lg disabled:opacity-60 transition-colors shrink-0"
              >
                <Save className="h-4 w-4" />
                {savingAndExiting ? 'در حال ذخیره و خروج...' : 'ذخیره کامل و خروج امن'}
              </button>
            </div>
          )}
        </div>
      </section>
      )}
      </>
      )}
        </div>
      )}
    </div>
  );
}
