import {
  BarChart3,
  BellRing,
  CalendarDays,
  ClipboardCheck,
  Clock,
  FileText,
  HardDrive,
  LogOut,
  Menu,
  Moon,
  Package,
  RefreshCw,
  Save,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertsAndDiagnosticsView } from './components/AlertsAndDiagnosticsView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CalendarAndLeavesView } from './components/CalendarAndLeavesView';
import { EmployeeDetailModal } from './components/EmployeeDetailModal';
import { EmployeeModal } from './components/EmployeeModal';
import { EmployeePortalView } from './components/EmployeePortalView';
import { EmployeesView } from './components/EmployeesView';
import { MinutesView } from './components/MinutesView';
import { GroupsAndShiftsView } from './components/GroupsAndShiftsView';
import { LeaveRequestsView } from './components/LeaveRequestsView';
import { LoginView } from './components/LoginView';
import { OfficeRequestsView } from './components/OfficeRequestsView';
import { PunchEditorModal, PunchEditorTarget } from './components/PunchEditorModal';
import { QuickLeaveModal } from './components/QuickLeaveModal';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import {
  api,
  ApiRequestError,
  BootstrapPayload,
  buildExcelExportUrl,
  downloadAuthenticated,
  setAuthToken,
} from './lib/api';
import { calculateReport } from './lib/attendance';
import {
  addDaysIso,
  formatJalaliVerbose,
  getJalaliMonthRangeIso,
  getLocalTodayIso,
  gregorianToJalali,
  gregorianToJalaliParts,
  toPersianDigits,
} from './lib/jalali';
import {
  applyUiPreferences,
  clampFontSizePx,
  clampSidebarWidthPx,
  inferFontSizeScale,
  loadUiPreferences,
  saveUiPreferences,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  UiPreferences,
} from './lib/preferences';
import { hasPermission } from './lib/permissions';
import { shouldProbeDeviceForUser } from './lib/device-isolation';
import { APP_VERSION_LABEL } from './lib/version';
import {
  ConnectionCheckStatus,
  DailyStatus,
  DeviceSettings,
  Employee,
  Holiday,
  LeaveRecord,
  MessengerProvider,
  MessengerSettings,
  PublicUser,
  ReportResult,
  Shift,
  ShiftScheduleOverride,
  UserPermissions,
  WorkGroup,
} from './lib/types';

type NavTab = 'reports' | 'employees' | 'groups' | 'calendar' | 'requests' | 'office_requests' | 'minutes' | 'alerts' | 'settings';

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: typeof BarChart3;
  perm?: keyof UserPermissions;
  anyPerms?: Array<keyof UserPermissions>;
}[] = [
  { id: 'reports', label: 'گزارش جامع تردد', icon: BarChart3, perm: 'view_reports' },
  { id: 'employees', label: 'مدیریت پرسنل', icon: Users, perm: 'manage_employees' },
  { id: 'groups', label: 'گروه‌ها و ساعات کاری', icon: Clock, perm: 'manage_groups' },
  { id: 'calendar', label: 'تقویم شمسی', icon: CalendarDays, perm: 'manage_calendar' },
  { id: 'requests', label: 'کارتابل مرخصی و مأموریت', icon: ClipboardCheck, perm: 'approve_requests' },
  { id: 'office_requests', label: 'کارتابل اقلام، غذا و جلسات', icon: Package, anyPerms: ['manage_supplies', 'manage_meals', 'manage_meetings', 'manage_vehicles'] },
  { id: 'minutes', label: 'صورتجلسات', icon: FileText },
  { id: 'alerts', label: 'اطلاع‌رسانی و تست اتصال', icon: BellRing, perm: 'manage_alerts' },
  { id: 'settings', label: 'تنظیمات و پشتیبان‌گیری', icon: Settings },
];

type DeviceBadgeState = {
  status: ConnectionCheckStatus | 'checking';
  latency_ms: number | null;
  summary: string;
};

const DEVICE_BADGE_META: Record<
  ConnectionCheckStatus | 'checking',
  { dot: string; text: string; label: string }
> = {
  excellent: { dot: 'bg-emerald-400', text: 'text-emerald-300', label: 'متصل' },
  good: { dot: 'bg-emerald-400', text: 'text-emerald-300', label: 'متصل' },
  poor: { dot: 'bg-amber-400', text: 'text-amber-300', label: 'اتصال ناپایدار' },
  error: { dot: 'bg-rose-500', text: 'text-rose-300', label: 'قطع ارتباط' },
  unconfigured: { dot: 'bg-slate-500', text: 'text-slate-400', label: 'تنظیم نشده' },
  checking: { dot: 'bg-sky-400 animate-pulse', text: 'text-sky-300', label: 'در حال بررسی...' },
};

type NavItemDef = (typeof NAV_ITEMS)[number];

function isNavItemVisibleForUser(
  item: NavItemDef,
  user: PublicUser | null | undefined,
  routing?: {
    supply_handler_user_ids?: number[];
    meal_handler_user_ids?: number[];
    meeting_handler_user_ids?: number[];
    vehicle_handler_user_ids?: number[];
    deputy_approver_user_ids?: number[];
  } | null
): boolean {
  if (!user) return false;
  if (item.id === 'office_requests' && user.role !== 'admin') {
    const routedMatch =
      Boolean(routing?.supply_handler_user_ids?.includes(user.id)) ||
      Boolean(routing?.meal_handler_user_ids?.includes(user.id)) ||
      Boolean(routing?.meeting_handler_user_ids?.includes(user.id)) ||
      Boolean(routing?.vehicle_handler_user_ids?.includes(user.id)) ||
      Boolean(routing?.deputy_approver_user_ids?.includes(user.id));
    if (routedMatch || user.permissions?.approve_requests) return true;
  }
  if (item.anyPerms && item.anyPerms.length > 0) {
    return item.anyPerms.some((perm) => hasPermission(user, perm));
  }
  return !item.perm || hasPermission(user, item.perm);
}

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);

  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [activeTab, setActiveTab] = useState<NavTab>('reports');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [dbVersionTick, setDbVersionTick] = useState(0);
  const lastValidReportRef = useRef<ReportResult | null>(null);
  const lastDbVersionRef = useRef<number>(0);

  const [deviceConn, setDeviceConn] = useState<DeviceBadgeState>({
    status: 'unconfigured',
    latency_ms: null,
    summary: '',
  });
  const [checkingDevice, setCheckingDevice] = useState(false);

  // Report filters
  const [dateFrom, setDateFrom] = useState(() => addDaysIso(getLocalTodayIso(), -14));
  const [dateTo, setDateTo] = useState(() => getLocalTodayIso());
  const [selectedGroup, setSelectedGroup] = useState<number | 'all'>('all');
  const [selectedEmp, setSelectedEmp] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);

  // Modals
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [detailEmpId, setDetailEmpId] = useState<string | null>(null);

  // Quick-fix missing punch modal (replaces window.prompt)
  const [quickFixTarget, setQuickFixTarget] = useState<{
    empId: string;
    date: string;
    empName: string;
  } | null>(null);
  const [quickFixTime, setQuickFixTime] = useState('17:00');

  // Quick leave/mission modal launched directly from daily report rows
  const [quickLeaveTarget, setQuickLeaveTarget] = useState<{
    empId: string;
    date: string;
    empName: string;
  } | null>(null);

  // Inline manual punch editor modal launched from daily report action column
  const [punchEditorTarget, setPunchEditorTarget] = useState<PunchEditorTarget | null>(null);

  // UI Preferences (Light/Dark + Font Size + Resizable Sidebar Width)
  const [uiPrefs, setUiPrefs] = useState<UiPreferences>(() => loadUiPreferences());
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    applyUiPreferences(uiPrefs);
    saveUiPreferences(uiPrefs);
  }, [uiPrefs]);

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
    };
  }, []);

  const handleSidebarResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      resizeCleanupRef.current?.();
      const startX = e.clientX;
      const startWidth = uiPrefs.sidebarWidthPx;
      const prevUserSelect = document.body.style.userSelect;
      const prevCursor = document.body.style.cursor;
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
      setIsResizingSidebar(true);

      const handleMove = (ev: PointerEvent) => {
        // In RTL the sidebar sits on the right edge, so dragging left widens it
        const delta = startX - ev.clientX;
        const nextWidth = clampSidebarWidthPx(startWidth + delta);
        setUiPrefs((prev) =>
          prev.sidebarWidthPx === nextWidth ? prev : { ...prev, sidebarWidthPx: nextWidth }
        );
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        document.body.style.userSelect = prevUserSelect;
        document.body.style.cursor = prevCursor;
        setIsResizingSidebar(false);
        resizeCleanupRef.current = null;
      };

      resizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    [uiPrefs.sidebarWidthPx]
  );

  const handleResetSidebarWidth = useCallback(() => {
    setUiPrefs((prev) => ({ ...prev, sidebarWidthPx: SIDEBAR_WIDTH_DEFAULT }));
  }, []);

  // Save & Exit state
  const [savingAndExiting, setSavingAndExiting] = useState(false);
  const [pendingOfficeCount, setPendingOfficeCount] = useState(0);
  const [pendingMinutesCount, setPendingMinutesCount] = useState(0);
  const [portalMode, setPortalMode] = useState(false);

  // Confirm dialog state (replaces window.confirm)
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Toast
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  const showToast = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3600);
  }, []);

  const refreshSeqRef = useRef(0);

  const refreshData = useCallback(async (isInitial = false) => {
    const seq = ++refreshSeqRef.current;
    try {
      // Fetch the DB snapshot together with its atomic version stamp (avoids split-request race)
      const payload = await api.bootstrap();
      if (seq !== refreshSeqRef.current) return;
      const snapVersion = payload.db_version ?? 0;
      if (snapVersion > 0 && lastDbVersionRef.current > 0 && snapVersion < lastDbVersionRef.current) return;
      setData(payload);
      if (typeof payload.pending_requests_count === 'number') {
        setPendingRequestsCount(payload.pending_requests_count);
      }
      setPendingMinutesCount(typeof payload.pending_minutes_count === 'number' ? payload.pending_minutes_count : 0);
      if (snapVersion > 0) {
        lastDbVersionRef.current = snapVersion;
        setDbVersionTick(snapVersion);
      }
      setLoadError('');
      if (isInitial) {
        setDateTo(payload.todayIso);
        setDateFrom(addDaysIso(payload.todayIso, -14));
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        setAuthToken(null);
        setCurrentUser(null);
        setData(null);
        lastValidReportRef.current = null;
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'خطا در دریافت اطلاعات سامانه');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .authStatus()
      .then((st) => {
        if (!active) return;
        setNeedsSetup(st.needsSetup);
        if (st.authenticated && st.user) {
          setCurrentUser(st.user);
          if (st.user.role !== 'employee') {
            setLoading(true);
            refreshData(true);
          }
        } else {
          setCurrentUser(null);
        }
      })
      .catch(() => {
        if (!active) return;
        setNeedsSetup(false);
        setCurrentUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshData]);

  const handleAuthenticated = useCallback(
    (token: string, user: PublicUser) => {
      setAuthToken(token);
      setNeedsSetup(false);
      setCurrentUser(user);
      if (user.role === 'employee') {
        setData(null);
        setLoading(false);
        return;
      }
      const allowed = NAV_ITEMS.filter((it) => isNavItemVisibleForUser(it, user));
      if (allowed.length > 0 && !allowed.some((it) => it.id === activeTab)) {
        setActiveTab(allowed[0].id);
      }
      setLoading(true);
      refreshData(true);
    },
    [activeTab, refreshData]
  );

  const handleLogout = useCallback(async () => {
    try {
      await api.authLogout();
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setCurrentUser(null);
    setPortalMode(false);
    setData(null);
    lastValidReportRef.current = null;
    setDetailEmpId(null);
    setEmpModalOpen(false);
    setQuickFixTarget(null);
    setQuickLeaveTarget(null);
    setConfirmState(null);
    setMobileMenuOpen(false);
    setDeviceConn({ status: 'unconfigured', latency_ms: null, summary: '' });
    try {
      const st = await api.authStatus();
      setNeedsSetup(st.needsSetup);
    } catch {
      // leave needsSetup unchanged
    }
  }, []);

  const handleSaveAndExit = useCallback(async () => {
    setSavingAndExiting(true);
    try {
      const res = await api.saveAndExit();
      showToast(res.message, 'ok');
      await handleLogout();
      if (window.electronAPI?.saveAndExit) {
        await window.electronAPI.saveAndExit();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در ذخیره و خروج ایمن', 'err');
    } finally {
      setSavingAndExiting(false);
    }
  }, [handleLogout, showToast]);

  const visibleNavItems = useMemo(() => {
    if (!currentUser) return [];
    return NAV_ITEMS.filter((item) =>
      isNavItemVisibleForUser(item, currentUser, data?.settings?.request_routing)
    );
  }, [currentUser, data?.settings?.request_routing]);

  useEffect(() => {
    if (!currentUser || visibleNavItems.length === 0) return;
    if (!visibleNavItems.some((item) => item.id === activeTab)) {
      setActiveTab(visibleNavItems[0].id);
    }
  }, [currentUser, visibleNavItems, activeTab]);

  const probeDeviceStatus = useCallback(async () => {
    if (!currentUser || !data || !shouldProbeDeviceForUser(currentUser)) return;
    if (!data.settings.device_ip?.trim()) {
      setDeviceConn({ status: 'unconfigured', latency_ms: null, summary: 'آی‌پی تنظیم نشده' });
      return;
    }
    setCheckingDevice(true);
    setDeviceConn((prev) => ({
      ...prev,
      status: prev.status === 'unconfigured' ? 'checking' : prev.status,
    }));
    try {
      const res = await api.runConnectionTest('device');
      const devCheck = res.checks.find((c) => c.id === 'device');
      if (devCheck) {
        setDeviceConn({
          status: devCheck.status,
          latency_ms: devCheck.latency_ms,
          summary: devCheck.summary,
        });
      }
    } catch {
      setDeviceConn({ status: 'error', latency_ms: null, summary: 'خطا در بررسی اتصال دستگاه' });
    } finally {
      setCheckingDevice(false);
    }
  }, [currentUser, data]);

  const canManageDevice = shouldProbeDeviceForUser(currentUser);
  const configuredDeviceKey =
    data && canManageDevice ? `${data.settings.device_ip}:${data.settings.device_port}` : '';

  useEffect(() => {
    if (!currentUser || !data || !canManageDevice) return;
    probeDeviceStatus();
    if (!data.settings.device_ip?.trim()) return;
    const timer = window.setInterval(() => {
      probeDeviceStatus();
    }, 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, canManageDevice, configuredDeviceKey]);

  // Live freshness sync (keeps Admin, Approvers & Operators consistent after device syncs or peer edits)
  const lastVisRefreshRef = useRef(0);
  useEffect(() => {
    if (!currentUser || currentUser.role === 'employee') return;
    const anyModalOpen = Boolean(empModalOpen || quickFixTarget || quickLeaveTarget || confirmState);
    if (anyModalOpen) return;
    const checkFresh = async () => {
      try {
        const ver = await api.getVersion();
        if (lastDbVersionRef.current > 0 && ver.version > lastDbVersionRef.current) {
          await refreshData(false);
        } else if (lastDbVersionRef.current === 0) {
          lastDbVersionRef.current = ver.version;
        }
      } catch {
        // ignore transient poll errors
      }
    };
    const timer = window.setInterval(() => {
      if (!document.hidden) void checkFresh();
    }, 5_000);
    const onVisibleOrFocus = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastVisRefreshRef.current < 1200) return;
      lastVisRefreshRef.current = now;
      void checkFresh();
    };
    document.addEventListener('visibilitychange', onVisibleOrFocus);
    window.addEventListener('focus', onVisibleOrFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      window.removeEventListener('focus', onVisibleOrFocus);
    };
  }, [currentUser, empModalOpen, quickFixTarget, quickLeaveTarget, confirmState, refreshData]);

  const handleDownloadExcel = useCallback(
    async (url: string, fallbackName = 'attendance-report.xlsx') => {
      try {
        await downloadAuthenticated(url, fallbackName);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'خطا در دانلود فایل اکسل', 'err');
      }
    },
    [showToast]
  );

  const reportState = useMemo(() => {
    if (!data) return { report: null, reportError: '' };
    try {
      const calc = calculateReport(
        {
          ...data,
          nextGroupId: 100,
          nextShiftId: 100,
          nextLogId: 100,
          nextLeaveId: 100,
        },
        {
          dateFrom,
          dateTo,
          empId: selectedEmp || undefined,
          groupId: selectedGroup,
          includeInactive,
          todayIso: data.todayIso,
        }
      );
      return { report: calc, reportError: '' };
    } catch (err) {
      return {
        report: null,
        reportError: err instanceof Error ? err.message : 'بازه تاریخ انتخاب‌شده معتبر نیست.',
      };
    }
  }, [data, dateFrom, dateTo, selectedEmp, selectedGroup, includeInactive]);

  useEffect(() => {
    if (reportState.report) {
      lastValidReportRef.current = reportState.report;
    }
  }, [reportState.report]);

  const report = reportState.report || lastValidReportRef.current;
  const reportError = reportState.reportError;

  const detailEmployee = useMemo(
    () => (data && detailEmpId ? data.employees.find((e) => e.emp_id === detailEmpId) || null : null),
    [data, detailEmpId]
  );

  const detailReport = useMemo(() => {
    if (!data || !detailEmpId) return null;
    try {
      return calculateReport(
        { ...data, nextGroupId: 100, nextShiftId: 100, nextLogId: 100, nextLeaveId: 100 },
        { dateFrom, dateTo, empId: detailEmpId, includeInactive: true, todayIso: data.todayIso }
      );
    } catch {
      return null;
    }
  }, [data, detailEmpId, dateFrom, dateTo]);

  const excelUrl = useMemo(
    () =>
      buildExcelExportUrl({
        dateFrom,
        dateTo,
        empId: selectedEmp || undefined,
        groupId: selectedGroup,
        includeInactive,
      }),
    [dateFrom, dateTo, selectedEmp, selectedGroup, includeInactive]
  );

  const handleQuickPreset = (preset: 'today' | '7d' | '14d' | 'month') => {
    const today = data?.todayIso || getLocalTodayIso();
    if (preset === 'today') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7d') {
      setDateFrom(addDaysIso(today, -6));
      setDateTo(today);
    } else if (preset === '14d') {
      setDateFrom(addDaysIso(today, -13));
      setDateTo(today);
    } else {
      const [y, m, d] = today.split('-').map(Number);
      const j = gregorianToJalaliParts(y, m, d);
      const range = getJalaliMonthRangeIso(j.jy, j.jm);
      setDateFrom(range.from);
      setDateTo(range.to < today ? range.to : today);
    }
  };

  const handleSwapDates = () => {
    const prevFrom = dateFrom;
    setDateFrom(dateTo);
    setDateTo(prevFrom);
  };

  const handleResetDateRange = () => {
    const today = data?.todayIso || getLocalTodayIso();
    setDateTo(today);
    setDateFrom(addDaysIso(today, -14));
  };

  // CRUD handlers
  const handleSaveEmployee = async (
    payload: Partial<Employee> & { emp_id: string; name: string }
  ) => {
    await api.saveEmployee(payload);
    await refreshData();
    showToast(editingEmployee ? 'اطلاعات پرسنل ویرایش شد.' : 'پرسنل جدید با موفقیت ثبت شد.');
  };

  const handleToggleEmployeeActive = async (emp: Employee) => {
    await api.toggleEmployeeStatus(emp.emp_id, !emp.active);
    await refreshData();
    showToast(emp.active ? `${emp.name} غیرفعال شد.` : `${emp.name} مجدداً فعال شد.`);
  };

  const requestDeleteEmployee = (emp: Employee) => {
    setConfirmState({
      title: `حذف کامل ${emp.name}`,
      description: `آیا از حذف کامل «${emp.name}» (کد ${emp.emp_id}) همراه با سوابق تردد و مرخصی اطمینان دارید؟ اگر می‌خواهید سوابق حفظ شوند، می‌توانید از گزینه غیرفعال کردن استفاده کنید.`,
      confirmLabel: 'حذف کامل',
      destructive: true,
      onConfirm: async () => {
        await api.deleteEmployee(emp.emp_id);
        setConfirmState(null);
        if (detailEmpId === emp.emp_id) setDetailEmpId(null);
        await refreshData();
        showToast(`${emp.name} حذف شد.`);
      },
    });
  };

  const handleSaveGroup = async (payload: Partial<WorkGroup> & { name: string }) => {
    await api.saveGroup(payload);
    await refreshData();
    showToast(payload.id ? 'گروه کاری ویرایش شد.' : 'گروه کاری جدید ثبت شد.');
  };

  const requestDeleteGroup = (grp: WorkGroup) => {
    setConfirmState({
      title: `حذف گروه کاری «${grp.name}»`,
      description: 'اعضای این گروه به گروه دیگری منتقل می‌شوند. ادامه می‌دهید؟',
      confirmLabel: 'حذف گروه',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.deleteGroup(grp.id);
          setConfirmState(null);
          await refreshData();
          showToast('گروه کاری حذف شد.');
        } catch (err) {
          setConfirmState(null);
          showToast(err instanceof Error ? err.message : 'خطا در حذف گروه', 'err');
        }
      },
    });
  };

  const handleSaveShift = async (
    payload: Partial<Shift> & { name: string; start_time: string; end_time: string }
  ) => {
    await api.saveShift(payload);
    await refreshData();
    showToast(payload.id ? 'شیفت کاری به‌روزرسانی شد.' : 'شیفت کاری جدید ثبت شد.');
  };

  const requestDeleteShift = (sh: Shift) => {
    setConfirmState({
      title: `حذف شیفت «${sh.name}»`,
      description: 'افراد و گروه‌های متصل به این شیفت به شیفت پیش‌فرض منتقل می‌شوند. ادامه می‌دهید؟',
      confirmLabel: 'حذف شیفت',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.deleteShift(sh.id);
          setConfirmState(null);
          await refreshData();
          showToast('شیفت کاری حذف شد.');
        } catch (err) {
          setConfirmState(null);
          showToast(err instanceof Error ? err.message : 'خطا در حذف شیفت', 'err');
        }
      },
    });
  };

  const handleSaveScheduleOverride = async (
    payload: Omit<ShiftScheduleOverride, 'id'> & { id?: number }
  ) => {
    await api.saveScheduleOverride(payload);
    await refreshData();
    showToast(payload.id ? 'بازه ساعت کاری ویرایش شد.' : 'بازه ساعت کاری فصلی/موقت ثبت شد.');
  };

  const requestDeleteScheduleOverride = (ov: ShiftScheduleOverride) => {
    setConfirmState({
      title: `حذف بازه ساعت کاری «${ov.title}»`,
      description:
        'پس از حذف این بازه، محاسبات آن تاریخ‌ها بر اساس ساعت کاری پیش‌فرض شیفت انجام خواهد شد. ادامه می‌دهید؟',
      confirmLabel: 'حذف بازه',
      destructive: true,
      onConfirm: async () => {
        await api.deleteScheduleOverride(ov.id);
        setConfirmState(null);
        await refreshData();
        showToast('بازه ساعت کاری حذف شد.');
      },
    });
  };

  const handleSaveMessengerSettings = async (payload: Partial<MessengerSettings>) => {
    await api.saveMessengerSettings(payload);
    await refreshData();
    showToast('تنظیمات پیام‌رسان ذخیره شد.');
  };

  const handleSendMessengerAlerts = async (payload: {
    provider: MessengerProvider;
    items: Array<{
      emp_id: string;
      emp_name: string;
      date: string;
      status: DailyStatus;
      chat_id?: string;
      message: string;
    }>;
  }) => {
    const res = await api.sendMessengerAlerts(payload);
    await refreshData();
    return res;
  };

  const handleClearMessengerLogs = async () => {
    await api.clearMessengerLogs();
    await refreshData();
    showToast('تاریخچه ارسال پیام‌ها پاک شد.');
  };

  const handleRecordMessengerResults = async (payload: {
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
  }) => {
    const res = await api.recordMessengerResults(payload);
    await refreshData();
    return res;
  };

  const handleRunConnectionTest = async (scope: 'all' | 'device' = 'all') => {
    return await api.runConnectionTest(scope);
  };

  const handleBulkSaveShadIds = async (
    items: Array<{ emp_id: string; messenger_chat_id: string }>
  ) => {
    const res = await api.bulkSaveShadIds(items);
    await refreshData();
    showToast(res.message);
    return res;
  };

  const handleSaveHoliday = async (h: Holiday) => {
    await api.saveHoliday(h);
    await refreshData();
    showToast('تعطیلی در تقویم شمسی ثبت شد.');
  };

  const handleDeleteHoliday = async (hDate: string) => {
    await api.deleteHoliday(hDate);
    await refreshData();
    showToast('تعطیلی حذف شد.');
  };

  const handleFetchHolidays = async (year: number, month?: number): Promise<string> => {
    const res = await api.fetchHolidays(year, month);
    await refreshData();
    showToast(res.message);
    return res.message;
  };

  const handleAddLeave = async (
    payload: Omit<LeaveRecord, 'id'> & { confirm_override?: boolean }
  ) => {
    await api.addLeave(payload);
    await refreshData();
    showToast('مرخصی / مأموریت ثبت شد.');
  };

  const requestDeleteLeave = (id: number) => {
    setConfirmState({
      title: 'حذف مرخصی / مأموریت',
      description: 'آیا از حذف این رکورد مطمئن هستید؟ محاسبات گزارش بلافاصله به‌روزرسانی می‌شود.',
      confirmLabel: 'حذف',
      destructive: true,
      onConfirm: async () => {
        await api.deleteLeave(id);
        setConfirmState(null);
        await refreshData();
        showToast('رکورد حذف شد.');
      },
    });
  };

  const handleSaveSettings = async (payload: Partial<DeviceSettings>) => {
    await api.saveSettings(payload);
    await refreshData();
    showToast('تنظیمات ذخیره شد.');
  };

  const handleSyncDevice = async (): Promise<{ ok: boolean; message: string }> => {
    const res = await api.syncDevice();
    if (res.minDate && res.maxDate) {
      if (res.maxDate > dateTo) setDateTo(res.maxDate);
      if (res.minDate < dateFrom) {
        const clampedFrom = addDaysIso(res.maxDate, -92);
        setDateFrom(res.minDate > clampedFrom ? res.minDate : clampedFrom);
      }
    }
    await refreshData();
    showToast(res.message, res.ok ? 'ok' : 'err');
    return { ok: res.ok, message: res.message };
  };

  const requestResetDatabase = () => {
    setConfirmState({
      title: 'پاک‌سازی کامل اطلاعات سامانه',
      description:
        'آیا مطمئن هستید؟ تمام پرسنل، گروه‌های کاری، شیفت‌ها، ترددها، مرخصی‌ها و تعطیلات پاک می‌شوند و سامانه کاملاً به حالت خام برمی‌گردد.',
      confirmLabel: 'پاک‌سازی کامل',
      destructive: true,
      onConfirm: async () => {
        const res = await api.resetDatabase();
        setConfirmState(null);
        setSelectedEmp('');
        setSelectedGroup('all');
        setDetailEmpId(null);
        await refreshData();
        showToast(res.message);
      },
    });
  };

  const handleImportUsb = async (content: string): Promise<string> => {
    const res = await api.importUsbFile(content);
    if (res.minDate && res.maxDate) {
      if (res.maxDate > dateTo) setDateTo(res.maxDate);
      if (res.minDate < dateFrom) {
        const clampedFrom = addDaysIso(res.maxDate, -92);
        setDateFrom(res.minDate > clampedFrom ? res.minDate : clampedFrom);
      }
    }
    await refreshData();
    showToast(res.message);
    return res.message;
  };

  const handleImportBackup = async (
    contentBase64: string,
    includeDeleted: boolean
  ): Promise<string> => {
    const res = await api.importBackupFile(contentBase64, includeDeleted);
    if (res.minDate && res.maxDate) {
      if (res.maxDate > dateTo) setDateTo(res.maxDate);
      if (res.minDate < dateFrom) {
        const clampedFrom = addDaysIso(res.maxDate, -92);
        setDateFrom(res.minDate > clampedFrom ? res.minDate : clampedFrom);
      }
    }
    await refreshData();
    showToast(res.message);
    return res.message;
  };

  const handleAddManualPunch = async (payload: { emp_id: string; date: string; time: string }) => {
    const res = await api.addManualPunch(payload);
    await refreshData();
    showToast(res.message);
  };

  const submitQuickFix = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickFixTarget || !/^\d{2}:\d{2}$/.test(quickFixTime)) return;
    await handleAddManualPunch({
      emp_id: quickFixTarget.empId,
      date: quickFixTarget.date,
      time: quickFixTime,
    });
    setQuickFixTarget(null);
  };

  const currentNavLabel = visibleNavItems.find((n) => n.id === activeTab)?.label || '';
  const deviceMeta = DEVICE_BADGE_META[checkingDevice ? 'checking' : deviceConn.status];
  const canViewReports = hasPermission(currentUser, 'view_reports');
  const canEditPunches = hasPermission(currentUser, 'edit_punches');
  const canManageBackups = hasPermission(currentUser, 'manage_settings');

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="h-8 w-8 border-2 border-blue-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-200">در حال بررسی نشست کاربری...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginView needsSetup={needsSetup} onAuthenticated={handleAuthenticated} />;
  }

  if (currentUser.role === 'employee' || (portalMode && currentUser.emp_id)) {
    return (
      <>
        <EmployeePortalView
          currentUser={currentUser}
          uiPrefs={uiPrefs}
          onChangePrefs={setUiPrefs}
          onLogout={handleLogout}
          onSaveAndExit={currentUser.role === 'admin' ? handleSaveAndExit : undefined}
          savingAndExiting={savingAndExiting}
          onBackToAdmin={currentUser.role !== 'employee' ? () => setPortalMode(false) : undefined}
          onNotify={showToast}
        />
        {toast && (
          <div
            role="status"
            className={`fixed bottom-5 left-5 z-50 px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-lg ${
              toast.tone === 'err'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="h-8 w-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">در حال بارگذاری...</p>
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-xl p-6 text-center space-y-3">
          <h1 className="text-base font-bold text-rose-700">خطا در راه‌اندازی سامانه</h1>
          <p className="text-sm text-slate-600">{loadError || 'اطلاعات دریافت نشد.'}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              refreshData(true);
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
          >
            تلاش مجدد
          </button>
        </div>
      </div>
    );
  }

  const calendarLeaveSharedProps = {
    todayIso: data.todayIso,
    holidays: data.holidays,
    leaves: data.leaves,
    employees: data.employees,
    groups: data.groups,
    shifts: data.shifts,
    logs: data.logs,
    settings: data.settings,
    onSaveHoliday: handleSaveHoliday,
    onDeleteHoliday: handleDeleteHoliday,
    onFetchHolidays: handleFetchHolidays,
    onAddLeave: handleAddLeave,
    onDeleteLeave: requestDeleteLeave,
    onDataChanged: async () => {
      await refreshData(false);
    },
    onNotify: showToast,
    onLeavesImported: async (res: import('./lib/api').LeaveExcelCommitResponse) => {
      if (res.minDate && res.maxDate) {
        if (res.maxDate > dateTo) setDateTo(res.maxDate);
        if (res.minDate < dateFrom) {
          const clampedFrom = addDaysIso(res.maxDate, -92);
          setDateFrom(res.minDate > clampedFrom ? res.minDate : clampedFrom);
        }
      }
      await refreshData();
      showToast(res.message);
    },
  };

  return (
    <div className="app-shell-bg min-h-screen flex">
      {/* Desktop Sidebar (resizable from left edge in RTL) */}
      <aside
        style={{ width: `${uiPrefs.sidebarWidthPx}px` }}
        className="hidden lg:flex shrink-0 flex-col bg-slate-900 text-slate-100 sticky top-0 h-screen"
      >
        {data.settings.company_name && (
          <div className="px-4 py-4 border-b border-slate-800">
            <div className="text-sm font-semibold text-slate-200 truncate" title={data.settings.company_name}>
              {data.settings.company_name}
            </div>
          </div>
        )}

        {currentUser.emp_id && (
          <div className="px-2.5 pt-2.5 pb-1">
            <button
              type="button"
              onClick={() => setPortalMode(true)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition-all cursor-pointer"
            >
              <Users className="h-4 w-4 shrink-0" />
              <span className="truncate">پنل پرسنلی من</span>
            </button>
          </div>
        )}
        <nav className="flex-1 p-2.5 space-y-0.5 overflow-y-auto table-scroll" aria-label="منوی اصلی">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate text-right">{item.label}</span>
                {item.id === 'requests' && pendingRequestsCount > 0 && (
                  <span className="mr-auto px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500 text-white tabular-nums shrink-0">
                    {toPersianDigits(pendingRequestsCount)}
                  </span>
                )}
                {item.id === 'office_requests' && pendingOfficeCount > 0 && (
                  <span className="mr-auto px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-600 text-white tabular-nums shrink-0">
                    {toPersianDigits(pendingOfficeCount)}
                  </span>
                )}
                {item.id === 'minutes' && pendingMinutesCount > 0 && (
                  <span className="mr-auto px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-500 text-white tabular-nums shrink-0">
                    {toPersianDigits(pendingMinutesCount)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>



        <div className="p-3 border-t border-slate-800 text-xs text-slate-400 space-y-2.5">
          {/* Active User & Logout */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
            <div className="min-w-0">
              <div className="font-semibold text-slate-100 truncate">{currentUser.display_name}</div>
              <div className="text-[10px] text-slate-400">
                {currentUser.role === 'admin' ? 'مدیر سیستم (ادمین)' : 'کاربر عادی'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="خروج از حساب کاربری"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-rose-300 hover:bg-rose-950/60 hover:text-rose-200 transition-colors shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              خروج
            </button>
          </div>

          {/* Connection Status: ST-Face 130 (Device managers) OR Admin Server Only (Isolated LAN users) */}
          {canManageDevice ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-200">دستگاه ST-Face 130</span>
                <button
                  type="button"
                  disabled={checkingDevice}
                  onClick={probeDeviceStatus}
                  title="بررسی مجدد اتصال دستگاه"
                  aria-label="بررسی مجدد اتصال دستگاه"
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingDevice ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="font-mono tabular-nums text-[11px]" dir="ltr">
                {data.settings.device_ip
                  ? `${data.settings.device_ip}:${data.settings.device_port}`
                  : 'آی‌پی تنظیم نشده'}
              </div>
              <div className="flex items-center gap-1.5 pt-0.5 text-[11px]">
                <span className={`h-2 w-2 rounded-full shrink-0 ${deviceMeta.dot}`} />
                <span className={`font-semibold ${deviceMeta.text}`}>{deviceMeta.label}</span>
                {deviceConn.latency_ms !== null && deviceConn.status !== 'error' && !checkingDevice && (
                  <span className="text-slate-400 tabular-nums">
                    · {toPersianDigits(deviceConn.latency_ms)} میلی‌ثانیه
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-200">تبادل داده با سرور ادمین</span>
                <button
                  type="button"
                  onClick={() => refreshData(false)}
                  title="دریافت آخرین داده‌ها از سرور ادمین"
                  aria-label="دریافت آخرین داده‌ها از سرور ادمین"
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="h-2 w-2 rounded-full shrink-0 bg-emerald-400" />
                <span className="font-semibold text-emerald-300">ایزوله از دستگاه</span>
              </div>
              <div className="text-[10px] leading-4 text-slate-400">
                بدون ارتباط مستقیم با <span dir="ltr" className="inline-block">ST-Face 130</span>
              </div>
            </div>
          )}
          {/* Save & Exit (Admin only) + Version */}
          <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
            {currentUser.role === 'admin' && (
              <button
                type="button"
                disabled={savingAndExiting}
                onClick={handleSaveAndExit}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 transition-colors"
              >
                <Save className="h-3.5 w-3.5" />
                {savingAndExiting ? 'در حال ذخیره...' : 'ذخیره و خروج'}
              </button>
            )}
            <div className="text-center text-[10px] text-slate-500 tabular-nums">
              {APP_VERSION_LABEL}
            </div>
          </div>
        </div>
        {/* Drag handle on the left edge of the RTL sidebar to resize width */}
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="تغییر عرض نوار سمت راست"
          aria-valuemin={SIDEBAR_WIDTH_MIN}
          aria-valuemax={SIDEBAR_WIDTH_MAX}
          aria-valuenow={uiPrefs.sidebarWidthPx}
          title="برای تغییر عرض نوار کناری بکشید (دوبار کلیک برای بازنشانی)"
          onPointerDown={handleSidebarResizeStart}
          onDoubleClick={handleResetSidebarWidth}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setUiPrefs((prev) => ({
                ...prev,
                sidebarWidthPx: clampSidebarWidthPx(prev.sidebarWidthPx + 12),
              }));
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              setUiPrefs((prev) => ({
                ...prev,
                sidebarWidthPx: clampSidebarWidthPx(prev.sidebarWidthPx - 12),
              }));
            } else if (e.key === 'Home') {
              e.preventDefault();
              handleResetSidebarWidth();
            }
          }}
          className={`absolute top-0 bottom-0 left-0 w-2 -translate-x-1/2 z-40 cursor-col-resize flex items-center justify-center group focus:outline-none ${
            isResizingSidebar ? 'bg-blue-500/35' : 'hover:bg-blue-500/25'
          }`}
        >
          <span
            className={`w-1 h-12 rounded-full transition-colors ${
              isResizingSidebar
                ? 'bg-blue-400'
                : 'bg-slate-600/70 group-hover:bg-blue-400 group-focus:bg-blue-400'
            }`}
          />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-slate-900 text-slate-100 flex flex-col h-full">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-200 truncate">
                {data.settings.company_name || ''}
              </div>
              <button
                type="button"
                aria-label="بستن منو"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                    {item.id === 'requests' && pendingRequestsCount > 0 && (
                      <span className="mr-auto px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500 text-white tabular-nums">
                        {toPersianDigits(pendingRequestsCount)}
                      </span>
                    )}
                    {item.id === 'office_requests' && pendingOfficeCount > 0 && (
                      <span className="mr-auto px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-600 text-white tabular-nums">
                        {toPersianDigits(pendingOfficeCount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            {currentUser.emp_id && (
              <div className="px-3 pb-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPortalMode(true);
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white"
                >
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                  پنل پرسنلی من
                </button>
              </div>
            )}
            <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-100 truncate">{currentUser.display_name}</div>
                  <div className="text-[10px] text-slate-400">
                    {currentUser.role === 'admin' ? 'مدیر سیستم (ادمین)' : 'کاربر عادی'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-rose-300 hover:bg-rose-950/60"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  خروج
                </button>
              </div>
              {canManageDevice ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-200">دستگاه ST-Face 130</span>
                    <button
                      type="button"
                      disabled={checkingDevice}
                      onClick={probeDeviceStatus}
                      aria-label="بررسی مجدد اتصال دستگاه"
                      className="p-1 rounded text-slate-400 hover:text-white"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checkingDevice ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${deviceMeta.dot}`} />
                    <span className={`font-semibold ${deviceMeta.text}`}>{deviceMeta.label}</span>
                    {deviceConn.latency_ms !== null && deviceConn.status !== 'error' && !checkingDevice && (
                      <span className="text-slate-400 tabular-nums">
                        · {toPersianDigits(deviceConn.latency_ms)} میلی‌ثانیه
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-200">تبادل داده با سرور ادمین</span>
                    <button
                      type="button"
                      onClick={() => refreshData(false)}
                      aria-label="دریافت آخرین داده‌ها از سرور ادمین"
                      className="p-1 rounded text-slate-400 hover:text-white"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="h-2 w-2 rounded-full shrink-0 bg-emerald-400" />
                    <span className="font-semibold text-emerald-300">ایزوله از دستگاه</span>
                  </div>
                </div>
              )}
              <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
                {currentUser.role === 'admin' && (
                  <button
                    type="button"
                    disabled={savingAndExiting}
                    onClick={handleSaveAndExit}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 transition-colors"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingAndExiting ? 'در حال ذخیره...' : 'ذخیره و خروج'}
                  </button>
                )}
                <div className="text-center text-[10px] text-slate-500 tabular-nums">
                  {APP_VERSION_LABEL}
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="باز کردن منو"
              className="lg:hidden p-2 -mr-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-sm sm:text-base xl:text-lg font-bold text-slate-900 truncate whitespace-nowrap">
              {currentNavLabel}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <span className="hidden xl:inline text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {toPersianDigits(formatJalaliVerbose(data.todayIso))}
            </span>

            {/* Quick Global Font-Size Control */}
            <div
              className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg overflow-hidden shrink-0"
              title="تغییر سریع اندازه فونت کل برنامه"
            >
              <button
                type="button"
                aria-label="کوچک‌تر کردن فونت"
                onClick={() =>
                  setUiPrefs((prev) => {
                    const nextPx = clampFontSizePx(prev.fontSizePx - 1);
                    return { ...prev, fontSizePx: nextPx, fontSize: inferFontSizeScale(nextPx) };
                  })
                }
                className="px-2 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 transition-colors"
              >
                الف-
              </button>
              <span className="px-1.5 text-[11px] tabular-nums font-semibold text-slate-800 select-none">
                {toPersianDigits(uiPrefs.fontSizePx)}
              </span>
              <button
                type="button"
                aria-label="بزرگ‌تر کردن فونت"
                onClick={() =>
                  setUiPrefs((prev) => {
                    const nextPx = clampFontSizePx(prev.fontSizePx + 1);
                    return { ...prev, fontSizePx: nextPx, fontSize: inferFontSizeScale(nextPx) };
                  })
                }
                className="px-2 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 transition-colors"
              >
                الف+
              </button>
            </div>

            {currentUser.emp_id && (
              <button
                type="button"
                onClick={() => setPortalMode(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm transition-colors shrink-0 cursor-pointer whitespace-nowrap"
              >
                <Users className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">پنل پرسنلی من</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setUiPrefs((prev) => ({
                  ...prev,
                  theme: prev.theme === 'dark' ? 'light' : 'dark',
                }))
              }
              aria-label={uiPrefs.theme === 'dark' ? 'تغییر به حالت روز' : 'تغییر به حالت شب'}
              title={uiPrefs.theme === 'dark' ? 'حالت روز' : 'حالت شب'}
              className="inline-flex items-center justify-center p-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors shrink-0"
            >
              {uiPrefs.theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-700" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-4 xl:p-5 2xl:p-7 w-full max-w-none">
          {activeTab === 'reports' && canViewReports && report && (
            <ReportsView
              report={report}
              reportError={reportError}
              canEditPunches={canEditPunches}
              onSwapDates={handleSwapDates}
              onResetDateRange={handleResetDateRange}
              onDownloadExcel={handleDownloadExcel}
              employees={data.employees}
              groups={data.groups}
              leaves={data.leaves}
              hoursPerDay={data.settings.leave_hours_per_day || 8}
              companyName={data.settings.company_name}
              dateFrom={dateFrom}
              dateTo={dateTo}
              selectedGroup={selectedGroup}
              selectedEmp={selectedEmp}
              includeInactive={includeInactive}
              excelUrl={excelUrl}
              onDateFromChange={setDateFrom}
              onDateToChange={setDateTo}
              onDateRangeChange={(from, to) => {
                setDateFrom(from);
                setDateTo(to);
              }}
              onGroupChange={setSelectedGroup}
              onEmpChange={setSelectedEmp}
              onIncludeInactiveChange={setIncludeInactive}
              onQuickPreset={handleQuickPreset}
              onOpenEmployeeDetail={(id) => setDetailEmpId(id)}
              onQuickFix={(empId, date, empName) => {
                setQuickFixTarget({ empId, date, empName });
                setQuickFixTime('17:00');
              }}
              onEditPunches={(empId, date, empName, jalaliDate) => {
                setPunchEditorTarget({
                  emp_id: empId,
                  emp_name: empName,
                  date,
                  jalali_date: jalaliDate,
                });
              }}
              onQuickLeave={(empId, date, empName) => {
                setQuickLeaveTarget({ empId, date, empName });
              }}
            />
          )}

          {activeTab === 'employees' && (
            <EmployeesView
              employees={data.employees}
              groups={data.groups}
              shifts={data.shifts}
              onAddEmployee={() => {
                setEditingEmployee(null);
                setEmpModalOpen(true);
              }}
              onEditEmployee={(emp) => {
                setEditingEmployee(emp);
                setEmpModalOpen(true);
              }}
              onToggleActive={handleToggleEmployeeActive}
              onDeleteEmployee={requestDeleteEmployee}
              onViewReport={(id) => setDetailEmpId(id)}
            />
          )}

          {activeTab === 'groups' && (
            <GroupsAndShiftsView
              groups={data.groups}
              shifts={data.shifts}
              employees={data.employees}
              scheduleOverrides={data.schedule_overrides || []}
              todayIso={data.todayIso}
              onSaveGroup={handleSaveGroup}
              onDeleteGroup={requestDeleteGroup}
              onSaveShift={handleSaveShift}
              onDeleteShift={requestDeleteShift}
              onSaveScheduleOverride={handleSaveScheduleOverride}
              onDeleteScheduleOverride={requestDeleteScheduleOverride}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarAndLeavesView {...calendarLeaveSharedProps} mode="calendar" />
          )}

          {activeTab === 'alerts' && (
            <AlertsAndDiagnosticsView
              dbSnapshot={{
                ...data,
                nextGroupId: 100,
                nextShiftId: 100,
                nextLogId: 100,
                nextLeaveId: 100,
              }}
              employees={data.employees}
              todayIso={data.todayIso}
              messenger={data.messenger}
              messengerLogs={data.messenger_logs || []}
              messengerStatus={data.messenger_status}
              onSaveMessengerSettings={handleSaveMessengerSettings}
              onSendAlerts={handleSendMessengerAlerts}
              onClearMessengerLogs={handleClearMessengerLogs}
              onRecordMessengerResults={handleRecordMessengerResults}
              onRunConnectionTest={handleRunConnectionTest}
              onBulkSaveShadIds={handleBulkSaveShadIds}
              overlayOpen={Boolean(
                empModalOpen ||
                  detailEmpId ||
                  quickFixTarget ||
                  quickLeaveTarget ||
                  confirmState ||
                  mobileMenuOpen
              )}
              onQuickFix={(empId, date, empName) => {
                setQuickFixTarget({ empId, date, empName });
                setQuickFixTime('17:00');
              }}
              onQuickLeave={(empId, date, empName) => {
                setQuickLeaveTarget({ empId, date, empName });
              }}
              onNotify={showToast}
            />
          )}



          {activeTab === 'requests' && (
            <LeaveRequestsView
              currentUser={currentUser}
              onNotify={showToast}
              onDataChanged={async () => {
                await refreshData(false);
              }}
              onPendingCountChange={setPendingRequestsCount}
              dbVersion={dbVersionTick}
              leaveManageProps={
                hasPermission(currentUser, 'manage_calendar') ? calendarLeaveSharedProps : undefined
              }
            />
          )}

          {activeTab === 'minutes' && (
            <MinutesView
              currentUser={currentUser}
              companyName={data.settings.company_name}
              onNotify={showToast}
              onChanged={async () => {
                await refreshData(false);
              }}
              mode="staff"
            />
          )}

          {activeTab === 'office_requests' && (
            <OfficeRequestsView
              currentUser={currentUser}
              routing={data.settings.request_routing}
              companyName={data.settings.company_name}
              onNotify={showToast}
              onPendingCountChange={setPendingOfficeCount}
              dbVersion={dbVersionTick}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              currentUser={currentUser}
              canManageBackups={canManageBackups}
              canManageDevice={canManageDevice}
              settings={data.settings}
              employees={data.employees}
              groups={data.groups}
              preferences={uiPrefs}
              onChange={setUiPrefs}
              onNotify={showToast}
              onRequestConfirm={(opts) =>
                setConfirmState({
                  ...opts,
                  onConfirm: async () => {
                    try {
                      await opts.onConfirm();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'عملیات انجام نشد', 'err');
                    } finally {
                      setConfirmState(null);
                    }
                  },
                })
              }
              onDataRestored={async () => {
                await refreshData(true);
              }}
              onSaveAndExit={currentUser.role === 'admin' ? handleSaveAndExit : undefined}
              savingAndExiting={savingAndExiting}
              onSaveSettings={handleSaveSettings}
              onSyncDevice={handleSyncDevice}
              onTestDeviceConnection={() => handleRunConnectionTest('device')}
              onImportUsbContent={handleImportUsb}
              onImportBackupFile={handleImportBackup}
              onRequestReset={requestResetDatabase}
            />
          )}
        </main>
      </div>

      {/* Add / Edit Employee Modal */}
      <EmployeeModal
        open={empModalOpen}
        editingEmployee={editingEmployee}
        groups={data.groups}
        shifts={data.shifts}
        onClose={() => setEmpModalOpen(false)}
        onSave={handleSaveEmployee}
      />

      {/* Individual Comprehensive Employee Report Modal */}
      <EmployeeDetailModal
        employee={detailEmployee}
        summary={detailReport?.monthly[0] || null}
        dailyRows={detailReport?.daily || []}
        jalaliFrom={detailReport?.jalali_from || gregorianToJalali(dateFrom)}
        jalaliTo={detailReport?.jalali_to || gregorianToJalali(dateTo)}
        excelUrl={
          detailEmployee
            ? buildExcelExportUrl({
                dateFrom,
                dateTo,
                empId: detailEmployee.emp_id,
                includeInactive: true,
              })
            : '#'
        }
        canEditPunches={canEditPunches}
        onDownloadExcel={handleDownloadExcel}
        onClose={() => setDetailEmpId(null)}
        onQuickFix={(empId, date, empName) => {
          setQuickFixTarget({ empId, date, empName });
          setQuickFixTime('17:00');
        }}
        onQuickLeave={(empId, date, empName) => {
          setQuickLeaveTarget({ empId, date, empName });
        }}
      />

      {/* Quick Leave / Mission Modal with Live Conflict Detection */}
      <QuickLeaveModal
        open={Boolean(quickLeaveTarget)}
        target={quickLeaveTarget}
        dbSnapshot={data}
        onClose={() => setQuickLeaveTarget(null)}
        onSave={handleAddLeave}
      />

      {/* Inline Punch Editor Modal (Edit / Delete / Add Punches for a Day) */}
      <PunchEditorModal
        target={punchEditorTarget}
        onClose={() => setPunchEditorTarget(null)}
        onChanged={async (msg) => {
          await refreshData(false);
          showToast(msg, 'ok');
        }}
        onError={(msg) => showToast(msg, 'err')}
      />

      {/* Quick Fix Missing Punch Modal */}
      {quickFixTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-fix-title"
        >
          <form
            onSubmit={submitQuickFix}
            className="w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-xl p-5 space-y-4"
          >
            <div>
              <h3 id="quick-fix-title" className="text-sm font-bold text-slate-900">
                ثبت تردد اصلاحی
              </h3>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {toPersianDigits(quickFixTarget.empName)} · {toPersianDigits(gregorianToJalali(quickFixTarget.date))}
              </p>
            </div>
            <div>
              <label htmlFor="quick-fix-time" className="block text-xs font-medium text-slate-700 mb-1.5">
                ساعت ورود یا خروج جاافتاده
              </label>
              <input
                id="quick-fix-time"
                type="time"
                value={quickFixTime}
                onChange={(e) => setQuickFixTime(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickFixTarget(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
              >
                ثبت ساعت
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        onConfirm={() => {
          confirmState?.onConfirm();
        }}
        onCancel={() => setConfirmState(null)}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-5 z-[70] max-w-md sm:max-w-lg px-4 py-3 rounded-xl shadow-xl text-xs leading-6 font-medium text-white flex items-start gap-3 transition-opacity ${
            toast.tone === 'err' ? 'bg-rose-700' : 'bg-slate-900'
          }`}
        >
          <span className="break-words flex-1">{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="بستن پیام"
            className="text-white/75 hover:text-white shrink-0 mt-0.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
