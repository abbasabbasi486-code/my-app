import {
  Activity,
  AlertTriangle,
  AtSign,
  BellRing,
  Briefcase,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  History,
  LogOut,
  Maximize2,
  MessageSquareText,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildExcelExportUrl, downloadAuthenticated, fetchAuthenticatedBase64 } from '../lib/api';
import { calculateReport, formatDurationFa, formatMessengerMessage } from '../lib/attendance';
import type { ShadLoginState, ShadProgressEvent, ShadQueueItem, ShadQueueResultItem } from '../lib/electron';
import { addDaysIso, gregorianToJalali, toPersianDigits } from '../lib/jalali';
import {
  AppDatabase,
  ConnectionCheckStatus,
  ConnectionTestResult,
  DailyReportRow,
  DailyStatus,
  Employee,
  MessengerLog,
  MessengerProvider,
  MessengerProviderStatus,
  MessengerSettings,
} from '../lib/types';
import { APP_VERSION } from '../lib/version';
import { Avatar } from './Avatar';
import { JalaliDatePicker } from './JalaliDatePicker';

interface AlertsAndDiagnosticsViewProps {
  dbSnapshot: AppDatabase;
  employees: Employee[];
  todayIso: string;
  messenger: MessengerSettings;
  messengerLogs: MessengerLog[];
  messengerStatus: MessengerProviderStatus;
  onSaveMessengerSettings: (payload: Partial<MessengerSettings>) => Promise<void>;
  onSendAlerts: (payload: {
    provider: MessengerProvider;
    items: Array<{
      emp_id: string;
      emp_name: string;
      date: string;
      status: DailyStatus;
      chat_id?: string;
      message: string;
    }>;
  }) => Promise<{ ok: boolean; message: string; sentCount: number; failedCount: number }>;
  onClearMessengerLogs: () => Promise<void>;
  onRecordMessengerResults: (payload: {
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
  }) => Promise<{ ok: boolean; recordedCount: number; message: string }>;
  onRunConnectionTest: (scope?: 'all' | 'device') => Promise<ConnectionTestResult>;
  onBulkSaveShadIds: (
    items: Array<{ emp_id: string; messenger_chat_id: string }>
  ) => Promise<{ ok: boolean; updatedCount: number; message: string }>;
  overlayOpen?: boolean;
  onQuickFix: (empId: string, date: string, empName: string) => void;
  onQuickLeave: (empId: string, date: string, empName: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type AlertsSubTab = 'browser' | 'group' | 'individual' | 'ids' | 'alerts' | 'diagnostics';

const STATUS_STYLE: Record<ConnectionCheckStatus, string> = {
  excellent: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  good: 'bg-sky-50 text-sky-700 border-sky-200',
  poor: 'bg-amber-50 text-amber-800 border-amber-200',
  unconfigured: 'bg-slate-100 text-slate-600 border-slate-200',
  error: 'bg-rose-50 text-rose-700 border-rose-200',
};

const STATUS_LABEL: Record<ConnectionCheckStatus, string> = {
  excellent: 'عالی',
  good: 'مناسب',
  poor: 'ضعیف / ناپایدار',
  unconfigured: 'تنظیم نشده',
  error: 'قطع / خطا',
};

const DAILY_STATUS_BADGE: Record<string, string> = {
  'عادی': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'تأخیر/تعجیل': 'bg-amber-50 text-amber-800 border-amber-200',
  'تردد ناقص': 'bg-rose-50 text-rose-700 border-rose-200',
  'غیبت': 'bg-rose-50 text-rose-700 border-rose-200',
  'تعطیل': 'bg-slate-100 text-slate-600 border-slate-200',
  'تعطیل‌کاری': 'bg-sky-50 text-sky-700 border-sky-200',
  'مرخصی روزانه': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'مأموریت': 'bg-violet-50 text-violet-700 border-violet-200',
};

const TEMPLATE_TOKENS = ['{name}', '{emp_id}', '{date}', '{status}', '{punches}', '{shift}'];
const DEFAULT_GROUP_HEADER = 'گزارش وضعیت تردد پرسنل — تاریخ {date}';
const MIN_SHAD_WIDTH = 320;
const MIN_SHAD_HEIGHT = 340;

export function AlertsAndDiagnosticsView({
  dbSnapshot,
  employees,
  todayIso,
  messenger,
  messengerLogs,
  onSaveMessengerSettings,
  onClearMessengerLogs,
  onRecordMessengerResults,
  onRunConnectionTest,
  onBulkSaveShadIds,
  overlayOpen = false,
  onQuickFix,
  onQuickLeave,
  onNotify,
}: AlertsAndDiagnosticsViewProps) {
  const isElectron = Boolean(window.electronAPI?.isElectron);
  const resultsFileRef = useRef<HTMLInputElement>(null);
  const shadContainerRef = useRef<HTMLDivElement>(null);

  // Focused sub-tab navigation keeps Shad Web full-height and prevents BrowserView overlap
  const [activeSubTab, setActiveSubTab] = useState<AlertsSubTab>(isElectron ? 'browser' : 'alerts');

  // Date to check for missing / incomplete punches & group summary
  const [checkDate, setCheckDate] = useState(todayIso);
  const [includeAbsent, setIncludeAbsent] = useState(messenger.notify_absent);
  const [includeIncomplete, setIncludeIncomplete] = useState(messenger.notify_incomplete);
  const [includeDelay, setIncludeDelay] = useState(messenger.notify_delay);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  // Messenger preferences (strictly Shad only)
  const [defaultChatId, setDefaultChatId] = useState(messenger.default_chat_id);
  const [template, setTemplate] = useState(messenger.message_template);
  const [savingSettings, setSavingSettings] = useState(false);

  // Shad Group Notification state
  const [groupName, setGroupName] = useState(messenger.group_name || '');
  const [groupSendMode, setGroupSendMode] = useState<'combined' | 'individual'>(
    messenger.group_send_mode === 'individual' ? 'individual' : 'combined'
  );
  const [groupHeader, setGroupHeader] = useState(DEFAULT_GROUP_HEADER);
  const [groupSelectedIds, setGroupSelectedIds] = useState<Record<string, boolean>>({});
  const [groupSearch, setGroupSearch] = useState('');
  const [savingGroupPrefs, setSavingGroupPrefs] = useState(false);

  // Individual Date-Range Report Sender state
  const [indEmpId, setIndEmpId] = useState(() => employees[0]?.emp_id || '');
  const [indChatId, setIndChatId] = useState(
    () => (employees[0]?.messenger_chat_id || employees[0]?.phone || '').trim()
  );
  const [indDateFrom, setIndDateFrom] = useState(() => addDaysIso(todayIso, -13));
  const [indDateTo, setIndDateTo] = useState(todayIso);
  const [indIncludePunches, setIndIncludePunches] = useState(true);
  const [indIncludeLeaves, setIndIncludeLeaves] = useState(true);
  const [indIncludeMissions, setIndIncludeMissions] = useState(true);
  const [indIncludeSummary, setIndIncludeSummary] = useState(true);
  const [indAutoSplit, setIndAutoSplit] = useState(true);
  const [indSendMode, setIndSendMode] = useState<'both' | 'excel' | 'message'>('both');
  const [preparingIndExcel, setPreparingIndExcel] = useState(false);

  useEffect(() => {
    if (!indEmpId && employees.length > 0) {
      setIndEmpId(employees[0].emp_id);
      setIndChatId((employees[0].messenger_chat_id || employees[0].phone || '').trim());
    }
  }, [employees, indEmpId]);

  useEffect(() => {
    setGroupName((prev) => (prev ? prev : messenger.group_name || ''));
    if (messenger.group_send_mode === 'combined' || messenger.group_send_mode === 'individual') {
      setGroupSendMode(messenger.group_send_mode);
    }
  }, [messenger.group_name, messenger.group_send_mode]);

  // Bulk Shad ID Editor state
  const [shadIdDrafts, setShadIdDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const e of employees) map[e.emp_id] = e.messenger_chat_id || '';
    return map;
  });
  const [idSearch, setIdSearch] = useState('');
  const [savingShadIds, setSavingShadIds] = useState(false);
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkPasteText, setBulkPasteText] = useState('');

  useEffect(() => {
    setShadIdDrafts((prev) => {
      const next: Record<string, string> = { ...prev };
      for (const e of employees) {
        if (!(e.emp_id in next)) {
          next[e.emp_id] = e.messenger_chat_id || '';
        }
      }
      return next;
    });
  }, [employees]);

  // Embedded Electron Shad Browser state
  const [shadBrowserOpen, setShadBrowserOpen] = useState(isElectron);
  const [shadTooSmall, setShadTooSmall] = useState(false);
  const [shadState, setShadState] = useState<ShadLoginState>({
    ready: false,
    loggedIn: false,
    mode: 'hidden',
    queueRunning: false,
  });
  const dryRun = false;
  const [delaySeconds, setDelaySeconds] = useState(3);
  const [queueStatusText, setQueueStatusText] = useState('');
  const [liveResults, setLiveResults] = useState<ShadQueueResultItem[]>([]);
  const [showResultsList, setShowResultsList] = useState(false);
  const [queueRunning, setQueueRunning] = useState(false);

  // Diagnostics state
  const [testing, setTesting] = useState(false);
  const [lastResult, setLastResult] = useState<ConnectionTestResult | null>(null);
  const [testHistory, setTestHistory] = useState<
    Array<{ time: string; server: number; device: number; messenger: number; holidays: number }>
  >([]);

  const empMap = useMemo(() => new Map(employees.map((e) => [e.emp_id, e])), [employees]);

  // Sync Electron embedded BrowserView bounds strictly inside the browser sub-tab
  // and ONLY when enough height exists (>= 340px) so Shad Web never crushes/overlaps.
  const syncShadBounds = useCallback(() => {
    if (!isElectron) return;
    if (
      activeSubTab !== 'browser' ||
      !shadBrowserOpen ||
      overlayOpen ||
      shadState.mode === 'popout' ||
      !shadContainerRef.current
    ) {
      setShadTooSmall(false);
      window.electronAPI?.hideShadView();
      return;
    }

    const rect = shadContainerRef.current.getBoundingClientRect();
    const headerEl = document.querySelector('header');
    const headerBottom = headerEl ? Math.max(0, headerEl.getBoundingClientRect().bottom) : 0;
    const asideEl = document.querySelector('aside');
    let maxRight = window.innerWidth;
    if (asideEl) {
      const ar = asideEl.getBoundingClientRect();
      if (ar.width > 0 && ar.left > window.innerWidth * 0.4) {
        maxRight = Math.min(maxRight, ar.left);
      }
    }

    const visLeft = Math.max(rect.left, 0);
    const visTop = Math.max(rect.top, headerBottom);
    const visRight = Math.min(rect.right, maxRight);
    const visBottom = Math.min(rect.bottom, window.innerHeight);
    const visW = Math.round(visRight - visLeft);
    const visH = Math.round(visBottom - visTop);

    if (visW < MIN_SHAD_WIDTH || visH < MIN_SHAD_HEIGHT) {
      setShadTooSmall(true);
      window.electronAPI?.hideShadView();
      return;
    }

    setShadTooSmall(false);
    window.electronAPI?.setShadViewBounds({
      x: Math.round(visLeft),
      y: Math.round(visTop),
      width: visW,
      height: visH,
    });
  }, [isElectron, activeSubTab, shadBrowserOpen, overlayOpen, shadState.mode]);

  useEffect(() => {
    if (!isElectron) return;
    if (activeSubTab !== 'browser' || !shadBrowserOpen || overlayOpen) {
      window.electronAPI?.hideShadView();
      return;
    }

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => syncShadBounds());
    };

    scheduleSync();
    const ro = new ResizeObserver(scheduleSync);
    if (shadContainerRef.current) {
      ro.observe(shadContainerRef.current);
    }
    window.addEventListener('resize', scheduleSync);
    window.addEventListener('scroll', scheduleSync, true);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, true);
    };
  }, [
    isElectron,
    activeSubTab,
    shadBrowserOpen,
    overlayOpen,
    syncShadBounds,
    queueStatusText,
    showResultsList,
    liveResults.length,
  ]);

  useEffect(() => {
    if (!isElectron) return;
    return () => {
      window.electronAPI?.hideShadView();
    };
  }, [isElectron]);

  // Subscribe to Electron Shad login/state and progress events
  useEffect(() => {
    if (!isElectron || !window.electronAPI) return;
    window.electronAPI.checkShadLogin().then((st) => {
      setShadState(st);
      setQueueRunning(Boolean(st.queueRunning));
    });
    const unsubState = window.electronAPI.onShadState((st) => {
      setShadState(st);
      setQueueRunning(Boolean(st.queueRunning));
    });
    const unsubProgress = window.electronAPI.onShadProgress((ev: ShadProgressEvent) => {
      if (ev.phase === 'searching') {
        setQueueRunning(true);
        setQueueStatusText(ev.message || 'در حال جستجو و ارسال...');
      } else if (ev.phase === 'item_done' && ev.result) {
        setLiveResults((prev) => [...prev, ev.result!]);
        if (!ev.result.ok) {
          setShowResultsList(true);
        }
      } else if (ev.phase === 'stopped') {
        setQueueRunning(false);
        setQueueStatusText(ev.message || 'عملیات متوقف شد.');
      } else if (ev.phase === 'finished') {
        setQueueRunning(false);
        const list = ev.results || [];
        const okCount = list.filter((r) => r.ok).length;
        setQueueStatusText(
          `پایان ارسال: ${toPersianDigits(okCount)} موفق از ${toPersianDigits(list.length)} مورد.`
        );
        if (list.some((r) => !r.ok)) {
          setShowResultsList(true);
        }
      }
    });
    return () => {
      unsubState();
      unsubProgress();
    };
  }, [isElectron]);

  // Full report for checkDate (used by both daily alerts & Shad group sender)
  const dayReportRows = useMemo<DailyReportRow[]>(() => {
    try {
      const rep = calculateReport(dbSnapshot, {
        dateFrom: checkDate,
        dateTo: checkDate,
        includeInactive: false,
        todayIso: checkDate > todayIso ? checkDate : todayIso,
      });
      return rep.daily;
    } catch {
      return [];
    }
  }, [dbSnapshot, checkDate, todayIso]);

  const dayReportByEmp = useMemo(
    () => new Map(dayReportRows.map((r) => [r.emp_id, r])),
    [dayReportRows]
  );

  // Filtered rows needing follow-up on checkDate
  const alertRows = useMemo<DailyReportRow[]>(() => {
    return dayReportRows.filter((r) => {
      if (r.status === 'تردد ناقص' && includeIncomplete) return true;
      if (r.status === 'غیبت' && includeAbsent) return true;
      if (r.status === 'تأخیر/تعجیل' && includeDelay) return true;
      return false;
    });
  }, [dayReportRows, includeIncomplete, includeAbsent, includeDelay]);

  const makeFallbackRow = useCallback(
    (emp: Employee): DailyReportRow => {
      const existing = dayReportByEmp.get(emp.emp_id);
      if (existing) return existing;
      const shift = dbSnapshot.shifts.find((s) => s.id === emp.shift_id);
      return {
        emp_id: emp.emp_id,
        name: emp.name,
        role_title: emp.role_title,
        photo_url: emp.photo_url,
        department: emp.department,
        group_id: emp.group_id,
        group_name: dbSnapshot.groups.find((g) => g.id === emp.group_id)?.name || 'بدون گروه',
        group_color: '#1d4ed8',
        shift_name: shift?.name || 'شیفت پیش‌فرض',
        shift_window: shift ? `${shift.start_time} تا ${shift.end_time}` : '—',
        active: emp.active,
        date: checkDate,
        jalali_date: gregorianToJalali(checkDate),
        weekday_name: '',
        in_time: '—',
        out_time: '—',
        in_verify_method: '',
        out_verify_method: '',
        all_punches: '—',
        punch_count: 0,
        verify_summary: '—',
        worked_mins: 0,
        expected_mins: 0,
        late_mins: 0,
        early_mins: 0,
        overtime_mins: 0,
        balance_mins: 0,
        status: 'تردد ناقص' as DailyStatus,
        note: '',
      };
    },
    [dayReportByEmp, dbSnapshot.shifts, dbSnapshot.groups, checkDate]
  );

  const filteredEmployeesForIds = useMemo(() => {
    const q = idSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.emp_id.toLowerCase().includes(q) ||
        (shadIdDrafts[e.emp_id] || '').toLowerCase().includes(q) ||
        (e.phone || '').includes(q)
    );
  }, [employees, idSearch, shadIdDrafts]);

  const filteredEmployeesForGroup = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => {
      const st = dayReportByEmp.get(e.emp_id)?.status || '';
      return (
        e.name.toLowerCase().includes(q) ||
        e.emp_id.toLowerCase().includes(q) ||
        (e.department || '').toLowerCase().includes(q) ||
        st.toLowerCase().includes(q)
      );
    });
  }, [employees, groupSearch, dayReportByEmp]);

  const configuredShadCount = useMemo(
    () => employees.filter((e) => Boolean((e.messenger_chat_id || '').trim())).length,
    [employees]
  );

  const dirtyShadCount = useMemo(
    () =>
      employees.filter(
        (e) =>
          (shadIdDrafts[e.emp_id] ?? (e.messenger_chat_id || '')).trim() !==
          (e.messenger_chat_id || '').trim()
      ).length,
    [employees, shadIdDrafts]
  );

  const buildRowMessage = (row: DailyReportRow) => formatMessengerMessage(template, row);

  const selectedRows = alertRows.filter((r) => selectedIds[r.emp_id]);

  const selectedStaffRows = useMemo<DailyReportRow[]>(
    () => employees.filter((e) => selectedIds[e.emp_id]).map(makeFallbackRow),
    [employees, selectedIds, makeFallbackRow]
  );

  const selectedGroupRows = useMemo<DailyReportRow[]>(
    () => employees.filter((e) => groupSelectedIds[e.emp_id]).map(makeFallbackRow),
    [employees, groupSelectedIds, makeFallbackRow]
  );

  const selectedWithIdCount = useMemo(
    () =>
      selectedStaffRows.filter((r) => {
        const emp = empMap.get(r.emp_id);
        const draftId = (shadIdDrafts[r.emp_id] ?? emp?.messenger_chat_id ?? '').trim();
        return Boolean(draftId || (emp?.phone || '').trim());
      }).length,
    [selectedStaffRows, empMap, shadIdDrafts]
  );

  const buildCombinedGroupMessage = useCallback(
    (rows: DailyReportRow[]): string => {
      const jalaliDate = toPersianDigits(gregorianToJalali(checkDate));
      const headerLine = (groupHeader.trim() || DEFAULT_GROUP_HEADER).replace(/\{date\}/g, jalaliDate);
      if (rows.length === 0) return headerLine;
      const lines = rows.map((r, idx) => {
        const punchesText = r.all_punches === '—' ? 'ثبت نشده' : toPersianDigits(r.all_punches);
        const shiftText = r.shift_window === '—' ? '' : ` | شیفت: ${toPersianDigits(r.shift_window)}`;
        return `${toPersianDigits(idx + 1)}. ${r.name} (کد ${toPersianDigits(r.emp_id)}) — ${r.status} | تردد: ${punchesText}${shiftText}`;
      });
      return `${headerLine}\n\n${lines.join('\n')}`;
    },
    [checkDate, groupHeader]
  );

  const groupPreviewText = useMemo(() => {
    if (selectedGroupRows.length === 0) {
      return 'حداقل یک نفر را از لیست پرسنل انتخاب کنید تا پیش‌نمایش پیام گروه نمایش داده شود.';
    }
    if (groupSendMode === 'combined') {
      return buildCombinedGroupMessage(selectedGroupRows);
    }
    const sample = selectedGroupRows
      .slice(0, 2)
      .map((r) => buildRowMessage(r))
      .join('\n\n──────────\n\n');
    if (selectedGroupRows.length > 2) {
      return `${sample}\n\n... و ${toPersianDigits(selectedGroupRows.length - 2)} پیام جداگانه دیگر`;
    }
    return sample;
  }, [selectedGroupRows, groupSendMode, buildCombinedGroupMessage, template]);

  const handleSelectIndEmp = (newEmpId: string) => {
    setIndEmpId(newEmpId);
    const emp = employees.find((e) => e.emp_id === newEmpId);
    setIndChatId((emp?.messenger_chat_id || emp?.phone || '').trim());
  };

  const individualReportState = useMemo(() => {
    const emp = employees.find((e) => e.emp_id === indEmpId) || null;
    if (!emp) {
      return { emp: null, report: null, error: 'لطفاً یک پرسنل انتخاب کنید.', chunks: [] as string[], fullText: '' };
    }
    try {
      const rep = calculateReport(dbSnapshot, {
        dateFrom: indDateFrom,
        dateTo: indDateTo,
        empId: emp.emp_id,
        includeInactive: true,
        todayIso: indDateTo > todayIso ? indDateTo : todayIso,
      });
      const summary = rep.monthly[0];
      const rows = [...rep.daily].sort((a, b) => a.date.localeCompare(b.date));
      const overlappingLeaves = (dbSnapshot.leaves || [])
        .filter((lv) => lv.emp_id === emp.emp_id && lv.date_to >= indDateFrom && lv.date_from <= indDateTo)
        .sort((a, b) => a.date_from.localeCompare(b.date_from));

      const leaveItems = overlappingLeaves.filter(
        (lv) => lv.leave_type === 'مرخصی روزانه' || lv.leave_type === 'مرخصی ساعتی'
      );
      const missionItems = overlappingLeaves.filter((lv) => lv.leave_type === 'مأموریت');
      const deviceLeaveRows = rows.filter((r) => (r.device_leave_mins || 0) > 0);
      const deviceMissionRows = rows.filter((r) => (r.device_mission_mins || 0) > 0);

      const divider = '━━━━━━━━━━━━━━';
      const headerLines: string[] = [
        'گزارش حضور و غیاب بازه‌ای',
        divider,
        `پرسنل: ${emp.name} (کد ${toPersianDigits(emp.emp_id)})`,
        summary
          ? `گروه/شیفت: ${summary.group_name} — ${summary.shift_name} (${toPersianDigits(summary.shift_window)})`
          : '',
        `بازه: ${toPersianDigits(rep.jalali_from)} تا ${toPersianDigits(rep.jalali_to)}`,
      ].filter(Boolean);

      const bodyLines: string[] = [...headerLines];

      if (indIncludeSummary && summary) {
        const totalDevLeaveMins = rows.reduce((s, r) => s + (r.device_leave_mins || 0), 0);
        const totalDevMissionMins = rows.reduce((s, r) => s + (r.device_mission_mins || 0), 0);
        bodyLines.push('');
        bodyLines.push('خلاصه کل بازه:');
        bodyLines.push(`• حضور: ${toPersianDigits(summary.present_days)} روز`);
        bodyLines.push(`• غیبت: ${toPersianDigits(summary.absent_days)} روز | تردد ناقص: ${toPersianDigits(summary.incomplete_days)} روز`);
        bodyLines.push(`• مرخصی: ${toPersianDigits(summary.leave_days)} روز | مأموریت: ${toPersianDigits(summary.mission_days)} روز`);
        bodyLines.push(`• کارکرد: ${formatDurationFa(summary.worked_mins, '۰')}`);
        bodyLines.push(`• تأخیر: ${formatDurationFa(summary.late_mins, '۰')} | تعجیل: ${formatDurationFa(summary.early_mins, '۰')}`);
        bodyLines.push(`• اضافه‌کاری: ${formatDurationFa(summary.overtime_mins, '۰')}`);
        if (totalDevLeaveMins > 0 || totalDevMissionMins > 0) {
          bodyLines.push(
            `• ثبت روی دستگاه: مرخصی ${formatDurationFa(totalDevLeaveMins, '۰')} | مأموریت ${formatDurationFa(totalDevMissionMins, '۰')}`
          );
        }
      }

      if (indIncludePunches && rows.length > 0) {
        bodyLines.push('');
        bodyLines.push(divider);
        bodyLines.push('ورود و خروج روزانه:');
        for (const r of rows) {
          const punchTxt =
            r.in_time === '—' && r.out_time === '—'
              ? 'بدون تردد'
              : r.all_punches !== '—'
              ? toPersianDigits(r.all_punches)
              : `${toPersianDigits(r.in_time)} تا ${toPersianDigits(r.out_time)}`;
          const extras: string[] = [];
          if (indIncludeLeaves && (r.device_leave_mins || 0) > 0) {
            extras.push(`مرخصی دستگاه: ${formatDurationFa(r.device_leave_mins || 0, '۰')}`);
          }
          if (indIncludeMissions && (r.device_mission_mins || 0) > 0) {
            extras.push(`مأموریت دستگاه: ${formatDurationFa(r.device_mission_mins || 0, '۰')}`);
          }
          bodyLines.push(`• ${toPersianDigits(r.jalali_date)} (${r.weekday_name}) — ${r.status}`);
          bodyLines.push(`   تردد: ${punchTxt}${extras.length > 0 ? ` | ${extras.join('، ')}` : ''}`);
        }
      }

      if (indIncludeLeaves) {
        bodyLines.push('');
        bodyLines.push(divider);
        bodyLines.push('وضعیت مرخصی‌ها:');
        if (leaveItems.length === 0 && deviceLeaveRows.length === 0) {
          bodyLines.push('• موردی ثبت نشده است.');
        } else {
          for (const lv of leaveItems) {
            const jFrom = toPersianDigits(gregorianToJalali(lv.date_from));
            const jTo = toPersianDigits(gregorianToJalali(lv.date_to));
            const datePart = lv.date_from === lv.date_to ? jFrom : `${jFrom} تا ${jTo}`;
            const hrsPart = lv.leave_type === 'مرخصی ساعتی' && lv.hours > 0 ? ` (${toPersianDigits(lv.hours)} ساعت)` : '';
            const notePart = lv.note ? ` — ${lv.note}` : '';
            bodyLines.push(`• ${lv.leave_type}: ${datePart}${hrsPart}${notePart}`);
          }
          for (const dr of deviceLeaveRows) {
            bodyLines.push(
              `• مرخصی ثبت‌شده روی دستگاه: ${toPersianDigits(dr.jalali_date)} (${formatDurationFa(dr.device_leave_mins || 0, '۰')})`
            );
          }
        }
      }

      if (indIncludeMissions) {
        bodyLines.push('');
        bodyLines.push(divider);
        bodyLines.push('وضعیت مأموریت‌ها:');
        if (missionItems.length === 0 && deviceMissionRows.length === 0) {
          bodyLines.push('• موردی ثبت نشده است.');
        } else {
          for (const mv of missionItems) {
            const jFrom = toPersianDigits(gregorianToJalali(mv.date_from));
            const jTo = toPersianDigits(gregorianToJalali(mv.date_to));
            const datePart = mv.date_from === mv.date_to ? jFrom : `${jFrom} تا ${jTo}`;
            const notePart = mv.note ? ` — ${mv.note}` : '';
            bodyLines.push(`• مأموریت: ${datePart}${notePart}`);
          }
          for (const dr of deviceMissionRows) {
            bodyLines.push(
              `• مأموریت ثبت‌شده روی دستگاه: ${toPersianDigits(dr.jalali_date)} (${formatDurationFa(dr.device_mission_mins || 0, '۰')})`
            );
          }
        }
      }

      const fullText = bodyLines.join('\n').trim();
      const MAX_CHUNK = 3200;
      const chunks: string[] = [];
      if (!indAutoSplit || fullText.length <= MAX_CHUNK) {
        chunks.push(fullText);
      } else {
        const lines = bodyLines;
        let current = '';
        for (const line of lines) {
          const candidate = current ? `${current}\n${line}` : line;
          if (candidate.length > MAX_CHUNK && current) {
            chunks.push(current);
            current = line;
          } else {
            current = candidate;
          }
        }
        if (current) chunks.push(current);
        if (chunks.length > 1) {
          for (let i = 0; i < chunks.length; i++) {
            chunks[i] = `[بخش ${toPersianDigits(i + 1)} از ${toPersianDigits(chunks.length)}]\n${chunks[i]}`;
          }
        }
      }

      return { emp, report: rep, error: '', chunks, fullText };
    } catch (err) {
      return {
        emp,
        report: null,
        error: err instanceof Error ? err.message : 'بازه تاریخ انتخاب‌شده معتبر نیست.',
        chunks: [] as string[],
        fullText: '',
      };
    }
  }, [
    employees,
    indEmpId,
    indDateFrom,
    indDateTo,
    indIncludePunches,
    indIncludeLeaves,
    indIncludeMissions,
    indIncludeSummary,
    indAutoSplit,
    dbSnapshot,
    todayIso,
  ]);

  const handleCopyIndividualText = async () => {
    if (!individualReportState.fullText) {
      onNotify('متنی برای کپی وجود ندارد.', 'err');
      return;
    }
    try {
      await navigator.clipboard.writeText(individualReportState.fullText);
      onNotify('گزارش بازه‌ای فرد کپی شد.');
    } catch {
      onNotify('امکان کپی خودکار در مرورگر فراهم نشد.', 'err');
    }
  };

  const handleDownloadIndividualQueue = () => {
    if (!individualReportState.emp || individualReportState.chunks.length === 0) {
      onNotify('ابتدا پرسنل و بازه تاریخ معتبر انتخاب کنید.', 'err');
      return;
    }
    const targetChat = indChatId.trim();
    const emp = individualReportState.emp;
    const queueItems: ShadQueueItem[] = individualReportState.chunks.map((msg, idx) => ({
      emp_id: emp.emp_id,
      emp_name:
        individualReportState.chunks.length > 1
          ? `${emp.name} (بخش ${toPersianDigits(idx + 1)})`
          : emp.name,
      phone: emp.phone || '',
      chat_id: targetChat,
      target_type: 'user',
      date: indDateTo,
      status: 'عادی',
      message: msg,
    }));
    const payload = {
      created_at: new Date().toISOString(),
      date_from: indDateFrom,
      date_to: indDateTo,
      provider: 'shad',
      target_type: 'user',
      items: queueItems,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shad-individual-${emp.emp_id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify(`فایل صف گزارش بازه‌ای ${emp.name} دانلود شد.`);
  };

  const indExcelUrl = useMemo(() => {
    if (!indEmpId || !indDateFrom || !indDateTo) return '';
    return buildExcelExportUrl({
      dateFrom: indDateFrom,
      dateTo: indDateTo,
      empId: indEmpId,
      includeInactive: true,
    });
  }, [indEmpId, indDateFrom, indDateTo]);

  const indExcelCaption = useMemo(() => {
    const emp = individualReportState.emp;
    const rep = individualReportState.report;
    if (!emp || !rep) return '';
    return `گزارش اکسل تردد ${emp.name} (کد ${toPersianDigits(emp.emp_id)})\nبازه: ${toPersianDigits(rep.jalali_from)} تا ${toPersianDigits(rep.jalali_to)}`;
  }, [individualReportState.emp, individualReportState.report]);

  const handleDownloadIndividualExcel = async () => {
    if (!indExcelUrl || !individualReportState.emp || individualReportState.error) {
      onNotify(individualReportState.error || 'بازه تاریخ یا پرسنل معتبر نیست.', 'err');
      return;
    }
    setPreparingIndExcel(true);
    try {
      const emp = individualReportState.emp;
      await downloadAuthenticated(
        indExcelUrl,
        `attendance-${emp.emp_id}-${indDateFrom}-to-${indDateTo}.xlsx`
      );
      onNotify(`فایل اکسل گزارش بازه‌ای ${emp.name} دانلود شد.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در دانلود فایل اکسل', 'err');
    } finally {
      setPreparingIndExcel(false);
    }
  };

  const handleSendIndividualInShad = async () => {
    const emp = individualReportState.emp;
    const targetChat = indChatId.trim();
    const wantsText = indSendMode === 'message' || indSendMode === 'both';
    const wantsExcel = indSendMode === 'excel' || indSendMode === 'both';

    if (!emp || individualReportState.error) {
      onNotify(individualReportState.error || 'گزارش معتبری برای ارسال آماده نیست.', 'err');
      return;
    }
    if (wantsText && individualReportState.chunks.length === 0) {
      onNotify('متن پیام گزارش آماده نیست.', 'err');
      return;
    }
    if (!targetChat) {
      onNotify('لطفاً آیدی شاد یا شماره مقصد را وارد کنید.', 'err');
      return;
    }
    if (!window.electronAPI?.startShadQueue) {
      if (wantsExcel) {
        await handleDownloadIndividualExcel();
      } else {
        handleDownloadIndividualQueue();
      }
      return;
    }

    let excelFile: { base64: string; filename: string } | null = null;
    if (wantsExcel) {
      setPreparingIndExcel(true);
      try {
        excelFile = await fetchAuthenticatedBase64(
          indExcelUrl,
          `report-${emp.emp_id}-${indDateFrom}-${indDateTo}.xlsx`
        );
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'خطا در ساخت فایل اکسل گزارش', 'err');
        setPreparingIndExcel(false);
        return;
      } finally {
        setPreparingIndExcel(false);
      }
    }

    const queueItems: ShadQueueItem[] = [];
    if (indSendMode === 'excel' && excelFile) {
      queueItems.push({
        emp_id: emp.emp_id,
        emp_name: `${emp.name} (اکسل)`,
        phone: targetChat,
        chat_id: targetChat,
        target_type: 'user',
        date: indDateTo,
        status: 'عادی',
        message: '',
        send_mode: 'excel',
        file_base64: excelFile.base64,
        file_name: excelFile.filename,
        file_caption: indExcelCaption,
      });
    } else {
      const chunks = individualReportState.chunks;
      chunks.forEach((msg, idx) => {
        const isLast = idx === chunks.length - 1;
        const attachExcelHere = Boolean(isLast && excelFile && indSendMode === 'both');
        queueItems.push({
          emp_id: emp.emp_id,
          emp_name:
            chunks.length > 1
              ? `${emp.name} (بخش ${toPersianDigits(idx + 1)})`
              : emp.name,
          phone: targetChat,
          chat_id: targetChat,
          target_type: 'user',
          date: indDateTo,
          status: 'عادی',
          message: msg,
          send_mode: attachExcelHere ? 'both' : 'message',
          ...(attachExcelHere && excelFile
            ? {
                file_base64: excelFile.base64,
                file_name: excelFile.filename,
                file_caption: indExcelCaption,
              }
            : {}),
        });
      });
    }

    setActiveSubTab('browser');
    setShadBrowserOpen(true);
    setLiveResults([]);
    setShowResultsList(false);
    setQueueRunning(true);
    const modeLabel =
      indSendMode === 'both'
        ? 'پیام متنی + فایل اکسل'
        : indSendMode === 'excel'
        ? 'فایل اکسل'
        : `${toPersianDigits(queueItems.length)} پیام`;
    setQueueStatusText(`در حال ارسال گزارش بازه‌ای «${emp.name}» (${modeLabel}) به ${targetChat}...`);

    try {
      const res = await window.electronAPI.startShadQueue({
        items: queueItems,
        dryRun,
        delayMs: delaySeconds * 1000,
      });
      if (!res.ok) {
        onNotify(res.error || 'ارسال گزارش بازه‌ای انجام نشد.', 'err');
        return;
      }
      const results = res.results || [];
      if (results.length > 0) {
        await onRecordMessengerResults({
          provider: 'shad',
          items: results.map((item) => ({
            emp_id: item.emp_id,
            emp_name: item.emp_name,
            date: item.date,
            status: (item.status || 'عادی') as DailyStatus,
            chat_id: item.chat_id || targetChat,
            message: item.message,
            ok: Boolean(item.ok),
            detail: item.detail,
          })),
        });
        const okCount = results.filter((x) => x.ok).length;
        onNotify(
          `ارسال گزارش بازه‌ای پایان یافت: ${toPersianDigits(okCount)} موفق از ${toPersianDigits(results.length)} مورد.`,
          okCount === results.length && okCount > 0 ? 'ok' : 'err'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ارسال گزارش بازه‌ای', 'err');
    } finally {
      setQueueRunning(false);
    }
  };

  const handleSendIndividualOpenChat = async () => {
    const emp = individualReportState.emp;
    if (!emp || individualReportState.error) {
      onNotify(individualReportState.error || 'گزارش معتبری آماده نیست.', 'err');
      return;
    }
    const wantsText = indSendMode === 'message' || indSendMode === 'both';
    const wantsExcel = indSendMode === 'excel' || indSendMode === 'both';
    const text = wantsText ? individualReportState.chunks[0] || '' : '';
    if (wantsText && !text.trim()) {
      onNotify('متنی برای ارسال آماده نیست.', 'err');
      return;
    }

    if (wantsExcel && window.electronAPI?.sendFileInOpenChat) {
      setPreparingIndExcel(true);
      try {
        const excelFile = await fetchAuthenticatedBase64(
          indExcelUrl,
          `report-${emp.emp_id}-${indDateFrom}-${indDateTo}.xlsx`
        );
        const res = await window.electronAPI.sendFileInOpenChat({
          message: text,
          file_base64: excelFile.base64,
          file_name: excelFile.filename,
          file_caption: indExcelCaption,
          send_mode: indSendMode,
          dryRun,
        });
        onNotify(res.detail, res.ok ? 'ok' : 'err');
        if (res.ok && !dryRun) {
          await onRecordMessengerResults({
            provider: 'shad',
            items: [
              {
                emp_id: emp.emp_id,
                emp_name: emp.name,
                date: indDateTo,
                status: 'عادی',
                chat_id: indChatId.trim() || 'چت بازشده',
                message:
                  text || `[فایل اکسل: ${excelFile.filename}] ${indExcelCaption}`.trim(),
                ok: true,
                detail: res.detail,
              },
            ],
          });
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'خطا در ارسال فایل اکسل', 'err');
      } finally {
        setPreparingIndExcel(false);
      }
      return;
    }

    if (!window.electronAPI?.sendInOpenChat) return;
    const res = await window.electronAPI.sendInOpenChat({ message: text, dryRun });
    onNotify(res.detail, res.ok ? 'ok' : 'err');
    if (res.ok && !dryRun) {
      await onRecordMessengerResults({
        provider: 'shad',
        items: [
          {
            emp_id: emp.emp_id,
            emp_name: emp.name,
            date: indDateTo,
            status: 'عادی',
            chat_id: indChatId.trim() || 'چت بازشده',
            message: text,
            ok: true,
            detail: res.detail,
          },
        ],
      });
    }
  };

  const handleSavePrefs = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await onSaveMessengerSettings({
        provider: 'shad',
        default_chat_id: defaultChatId.trim(),
        notify_incomplete: includeIncomplete,
        notify_absent: includeAbsent,
        notify_delay: includeDelay,
        message_template: template.trim(),
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveGroupPrefs = async () => {
    setSavingGroupPrefs(true);
    try {
      await onSaveMessengerSettings({
        provider: 'shad',
        group_name: groupName.trim(),
        group_send_mode: groupSendMode,
      });
      onNotify('نام گروه و شیوه ارسال گروهی در تنظیمات ذخیره شد.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات گروه', 'err');
    } finally {
      setSavingGroupPrefs(false);
    }
  };

  const handleSaveAllShadIds = async () => {
    const items = employees.map((e) => ({
      emp_id: e.emp_id,
      messenger_chat_id: (shadIdDrafts[e.emp_id] ?? e.messenger_chat_id ?? '').trim(),
    }));
    setSavingShadIds(true);
    try {
      await onBulkSaveShadIds(items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ذخیره آیدی‌های شاد', 'err');
    } finally {
      setSavingShadIds(false);
    }
  };

  const handleApplyBulkPaste = () => {
    const lines = bulkPasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      onNotify('متنی برای اعمال وارد نشده است.', 'err');
      return;
    }
    let matched = 0;
    const nextDrafts = { ...shadIdDrafts };
    for (const line of lines) {
      const parts = line.split(/[,;\t|]+/).map((p) => p.trim());
      if (parts.length < 2) continue;
      const [codeOrName, idVal] = parts;
      const emp = employees.find(
        (e) => e.emp_id === codeOrName || e.name.trim() === codeOrName
      );
      if (emp) {
        nextDrafts[emp.emp_id] = idVal;
        matched++;
      }
    }
    setShadIdDrafts(nextDrafts);
    setShowBulkPaste(false);
    setBulkPasteText('');
    onNotify(
      matched > 0
        ? `${toPersianDigits(matched)} آیدی شاد در جدول پر شد؛ برای ثبت نهایی دکمه «ذخیره آیدی‌های شاد» را بزنید.`
        : 'هیچ کد پرسنلی یا نام مطابقی در متن پیدا نشد.',
      matched > 0 ? 'ok' : 'err'
    );
  };

  const handleCopyMessage = async (row: DailyReportRow) => {
    const text = buildRowMessage(row);
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`متن یادآوری ${row.name} کپی شد.`);
    } catch {
      onNotify('امکان کپی خودکار در مرورگر فراهم نشد.', 'err');
    }
  };

  const handleCopyGroupText = async () => {
    if (selectedGroupRows.length === 0) {
      onNotify('ابتدا حداقل یک نفر را انتخاب کنید.', 'err');
      return;
    }
    const text =
      groupSendMode === 'combined'
        ? buildCombinedGroupMessage(selectedGroupRows)
        : selectedGroupRows.map((r) => buildRowMessage(r)).join('\n\n──────────\n\n');
    try {
      await navigator.clipboard.writeText(text);
      onNotify('متن پیام گروه شاد کپی شد.');
    } catch {
      onNotify('امکان کپی خودکار در مرورگر فراهم نشد.', 'err');
    }
  };

  const handleRunElectronAutoSend = async (rows: DailyReportRow[]) => {
    if (!window.electronAPI?.startShadQueue) {
      onNotify('ارسال خودکار داخل برنامه دسکتاپ (Electron) فعال است.', 'err');
      return;
    }
    if (rows.length === 0) {
      onNotify('هیچ کاربری برای ارسال انتخاب نشده است.', 'err');
      return;
    }

    if (dirtyShadCount > 0) {
      try {
        await onBulkSaveShadIds(
          employees.map((e) => ({
            emp_id: e.emp_id,
            messenger_chat_id: (shadIdDrafts[e.emp_id] ?? e.messenger_chat_id ?? '').trim(),
          }))
        );
      } catch {
        // continue using drafts in memory
      }
    }

    const queueItems: ShadQueueItem[] = rows.map((r) => {
      const emp = empMap.get(r.emp_id);
      const effectiveChatId = (shadIdDrafts[r.emp_id] ?? emp?.messenger_chat_id ?? '').trim();
      return {
        emp_id: r.emp_id,
        emp_name: r.name,
        phone: emp?.phone || '',
        chat_id: effectiveChatId || defaultChatId.trim(),
        target_type: 'user',
        date: r.date,
        status: r.status,
        message: buildRowMessage(r),
      };
    });

    const missingIdNames = queueItems
      .filter((it) => !it.chat_id && !it.phone)
      .map((it) => it.emp_name);
    const validItems = queueItems.filter((it) => Boolean(it.chat_id || it.phone));

    if (validItems.length === 0) {
      onNotify(
        `برای کاربران انتخاب‌شده آیدی شاد تعریف نشده است (${missingIdNames.slice(0, 3).join('، ')}). ابتدا آیدی شاد هر نفر را در تب «مدیریت آیدی شاد پرسنل» ثبت کنید.`,
        'err'
      );
      return;
    }

    // Switch straight to the full-height Shad browser tab so user can watch automation live
    setActiveSubTab('browser');
    setShadBrowserOpen(true);
    setLiveResults([]);
    setShowResultsList(false);
    setQueueRunning(true);
    setQueueStatusText(
      missingIdNames.length > 0
        ? `آماده‌سازی ارسال برای ${toPersianDigits(validItems.length)} نفر (${toPersianDigits(missingIdNames.length)} نفر بدون آیدی شاد رد می‌شوند)...`
        : `در حال آماده‌سازی جستجو با آیدی شاد برای ${toPersianDigits(validItems.length)} نفر...`
    );

    try {
      const res = await window.electronAPI.startShadQueue({
        items: validItems,
        dryRun,
        delayMs: delaySeconds * 1000,
      });
      if (!res.ok) {
        onNotify(res.error || 'شروع ارسال انجام نشد.', 'err');
        return;
      }
      const results = res.results || [];
      if (results.length > 0) {
        await onRecordMessengerResults({
          provider: 'shad',
          items: results.map((item) => ({
            emp_id: item.emp_id,
            emp_name: item.emp_name,
            date: item.date,
            status: (item.status || 'تردد ناقص') as DailyStatus,
            chat_id: item.chat_id || '—',
            message: item.message,
            ok: Boolean(item.ok),
            detail: item.detail,
          })),
        });
        const okCount = results.filter((x) => x.ok).length;
        onNotify(
          `عملیات پایان یافت: ${toPersianDigits(okCount)} موفق از ${toPersianDigits(results.length)} مورد.`,
          okCount === results.length && okCount > 0 ? 'ok' : 'err'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ارسال خودکار شاد', 'err');
    } finally {
      setQueueRunning(false);
    }
  };

  const handleSendGroupInShad = async () => {
    const cleanGroup = groupName.trim();
    if (!cleanGroup) {
      onNotify('لطفاً ابتدا نام دقیق گروه شاد را وارد کنید.', 'err');
      return;
    }
    if (selectedGroupRows.length === 0) {
      onNotify('حداقل یک نفر را برای ارسال اطلاعات در گروه انتخاب کنید.', 'err');
      return;
    }

    // Persist group name & mode silently so next visit remembers them
    try {
      await onSaveMessengerSettings({
        provider: 'shad',
        group_name: cleanGroup,
        group_send_mode: groupSendMode,
      });
    } catch {
      // non-blocking
    }

    const queueItems: ShadQueueItem[] =
      groupSendMode === 'combined'
        ? [
            {
              emp_id: `GROUP-${selectedGroupRows.length}`,
              emp_name: `گزارش تجمیعی (${toPersianDigits(selectedGroupRows.length)} نفر)`,
              chat_id: cleanGroup,
              target_type: 'group',
              group_name: cleanGroup,
              date: checkDate,
              status: 'تردد ناقص',
              message: buildCombinedGroupMessage(selectedGroupRows),
            },
          ]
        : selectedGroupRows.map((r) => ({
            emp_id: r.emp_id,
            emp_name: r.name,
            chat_id: cleanGroup,
            target_type: 'group',
            group_name: cleanGroup,
            date: r.date,
            status: r.status,
            message: buildRowMessage(r),
          }));

    if (!window.electronAPI?.startShadQueue) {
      handleDownloadGroupQueue(queueItems, cleanGroup);
      return;
    }

    setActiveSubTab('browser');
    setShadBrowserOpen(true);
    setLiveResults([]);
    setShowResultsList(false);
    setQueueRunning(true);
    setQueueStatusText(
      `در حال جستجوی گروه «${cleanGroup}» و ارسال ${
        groupSendMode === 'combined'
          ? 'پیام تجمیعی'
          : `${toPersianDigits(queueItems.length)} پیام جداگانه`
      }...`
    );

    try {
      const res = await window.electronAPI.startShadQueue({
        items: queueItems,
        dryRun,
        delayMs: delaySeconds * 1000,
      });
      if (!res.ok) {
        onNotify(res.error || 'شروع ارسال گروهی انجام نشد.', 'err');
        return;
      }
      const results = res.results || [];
      if (results.length > 0) {
        await onRecordMessengerResults({
          provider: 'shad',
          items: results.map((item) => ({
            emp_id: item.emp_id,
            emp_name: item.emp_name,
            date: item.date,
            status: (item.status || 'تردد ناقص') as DailyStatus,
            chat_id: item.chat_id || `گروه: ${cleanGroup}`,
            message: item.message,
            ok: Boolean(item.ok),
            detail: item.detail,
          })),
        });
        const okCount = results.filter((x) => x.ok).length;
        onNotify(
          `ارسال گروهی پایان یافت: ${toPersianDigits(okCount)} موفق از ${toPersianDigits(results.length)} مورد.`,
          okCount === results.length && okCount > 0 ? 'ok' : 'err'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در ارسال گروهی شاد', 'err');
    } finally {
      setQueueRunning(false);
    }
  };

  const handleSendGroupManualOpenChat = async () => {
    if (!window.electronAPI?.sendInOpenChat) return;
    if (selectedGroupRows.length === 0) {
      onNotify('حداقل یک نفر را انتخاب کنید.', 'err');
      return;
    }
    const text =
      groupSendMode === 'combined'
        ? buildCombinedGroupMessage(selectedGroupRows)
        : selectedGroupRows.map((r) => buildRowMessage(r)).join('\n\n──────────\n\n');
    const res = await window.electronAPI.sendInOpenChat({ message: text, dryRun });
    onNotify(res.detail, res.ok ? 'ok' : 'err');
    if (res.ok && !dryRun) {
      await onRecordMessengerResults({
        provider: 'shad',
        items: [
          {
            emp_id: `GROUP-${selectedGroupRows.length}`,
            emp_name: `گزارش تجمیعی (${toPersianDigits(selectedGroupRows.length)} نفر)`,
            date: checkDate,
            status: 'تردد ناقص',
            chat_id: groupName.trim() ? `گروه: ${groupName.trim()}` : 'گروه بازشده',
            message: text,
            ok: true,
            detail: res.detail,
          },
        ],
      });
    }
  };

  const handleSendManualInOpenChat = async (row: DailyReportRow) => {
    if (!window.electronAPI?.sendInOpenChat) return;
    const text = buildRowMessage(row);
    const res = await window.electronAPI.sendInOpenChat({ message: text, dryRun });
    onNotify(res.detail, res.ok ? 'ok' : 'err');
    if (res.ok && !dryRun) {
      const emp = empMap.get(row.emp_id);
      await onRecordMessengerResults({
        provider: 'shad',
        items: [
          {
            emp_id: row.emp_id,
            emp_name: row.name,
            date: row.date,
            status: row.status,
            chat_id: (shadIdDrafts[row.emp_id] ?? emp?.messenger_chat_id ?? defaultChatId) || '—',
            message: text,
            ok: true,
            detail: res.detail,
          },
        ],
      });
    }
  };

  const handleDownloadGroupQueue = (items?: ShadQueueItem[], customGroupName?: string) => {
    const cleanGroup = (customGroupName ?? groupName).trim();
    const queueList: ShadQueueItem[] =
      items ||
      (groupSendMode === 'combined'
        ? [
            {
              emp_id: `GROUP-${selectedGroupRows.length}`,
              emp_name: `گزارش تجمیعی (${toPersianDigits(selectedGroupRows.length)} نفر)`,
              chat_id: cleanGroup,
              target_type: 'group',
              group_name: cleanGroup,
              date: checkDate,
              status: 'تردد ناقص',
              message: buildCombinedGroupMessage(selectedGroupRows),
            },
          ]
        : selectedGroupRows.map((r) => ({
            emp_id: r.emp_id,
            emp_name: r.name,
            chat_id: cleanGroup,
            target_type: 'group',
            group_name: cleanGroup,
            date: r.date,
            status: r.status,
            message: buildRowMessage(r),
          })));

    if (queueList.length === 0) {
      onNotify('ابتدا حداقل یک نفر را برای ارسال گروهی انتخاب کنید.', 'err');
      return;
    }

    const payload = {
      created_at: new Date().toISOString(),
      date_iso: checkDate,
      date_jalali: gregorianToJalali(checkDate),
      provider: 'shad',
      target_type: 'group',
      group_name: cleanGroup,
      mode: groupSendMode,
      items: queueList,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'shad-group-queue.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify(`فایل shad-group-queue.json با ${toPersianDigits(queueList.length)} پیام گروهی دانلود شد.`);
  };

  const handleDownloadShadQueue = (rows: DailyReportRow[]) => {
    if (rows.length === 0) {
      onNotify('ردیفی برای ساخت فایل صف پیام‌های شاد وجود ندارد.', 'err');
      return;
    }
    const payload = {
      created_at: new Date().toISOString(),
      date_iso: checkDate,
      date_jalali: gregorianToJalali(checkDate),
      provider: 'shad',
      items: rows.map((r) => {
        const emp = empMap.get(r.emp_id);
        return {
          emp_id: r.emp_id,
          emp_name: r.name,
          phone: emp?.phone || '',
          chat_id: (shadIdDrafts[r.emp_id] ?? emp?.messenger_chat_id ?? defaultChatId).trim(),
          date: r.date,
          jalali_date: r.jalali_date,
          status: r.status,
          shift_window: r.shift_window,
          message: buildRowMessage(r),
        };
      }),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'shad-queue.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify(`فایل shad-queue.json شامل ${toPersianDigits(rows.length)} یادآوری آماده دانلود شد.`);
  };

  const handleMarkSent = async (row: DailyReportRow) => {
    const emp = empMap.get(row.emp_id);
    const res = await onRecordMessengerResults({
      provider: 'shad',
      items: [
        {
          emp_id: row.emp_id,
          emp_name: row.name,
          date: row.date,
          status: row.status,
          chat_id:
            (shadIdDrafts[row.emp_id] ?? emp?.messenger_chat_id ?? emp?.phone ?? defaultChatId) ||
            '—',
          message: buildRowMessage(row),
          ok: true,
          detail: 'تأیید ارسال دستی از طریق شاد وب (web.shad.ir)',
        },
      ],
    });
    onNotify(res.message);
  };

  const handleImportShadResults = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        results?: Array<{
          emp_id?: string;
          emp_name?: string;
          date?: string;
          status?: DailyStatus;
          chat_id?: string;
          message?: string;
          ok?: boolean;
          detail?: string;
        }>;
      };
      if (!Array.isArray(parsed.results) || parsed.results.length === 0) {
        onNotify('فایل shad-results.json معتبر نیست یا رکوردی ندارد.', 'err');
        return;
      }
      const res = await onRecordMessengerResults({
        provider: 'shad',
        items: parsed.results.map((r) => ({
          emp_id: String(r.emp_id || ''),
          emp_name: String(r.emp_name || r.emp_id || ''),
          date: String(r.date || checkDate),
          status: (r.status || 'تردد ناقص') as DailyStatus,
          chat_id: r.chat_id ? String(r.chat_id) : '—',
          message: String(r.message || ''),
          ok: Boolean(r.ok),
          detail: String(r.detail || 'ثبت‌شده از گزارش ارسال شاد وب'),
        })),
      });
      onNotify(res.message);
    } catch {
      onNotify('خطا در خواندن فایل گزارش شاد (JSON).', 'err');
    } finally {
      if (resultsFileRef.current) resultsFileRef.current.value = '';
    }
  };

  const allChecked = alertRows.length > 0 && alertRows.every((r) => selectedIds[r.emp_id]);

  const toggleAll = () => {
    if (allChecked) {
      setSelectedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const r of alertRows) next[r.emp_id] = true;
      setSelectedIds(next);
    }
  };

  const runTest = async () => {
    setTesting(true);
    try {
      const res = await onRunConnectionTest('all');
      setLastResult(res);
      const getLat = (id: string) => res.checks.find((c) => c.id === id)?.latency_ms || 0;
      setTestHistory((prev) => [
        ...prev.slice(-7),
        {
          time: toPersianDigits(res.tested_at.slice(11, 19)),
          server: getLat('server'),
          device: getLat('device'),
          messenger: getLat('messenger'),
          holidays: getLat('holidays'),
        },
      ]);
      onNotify(
        `تست کیفیت اتصال انجام شد — امتیاز کلی: ${toPersianDigits(res.overall_score)} از ۱۰۰`,
        res.overall_status === 'error' ? 'err' : 'ok'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'خطا در اجرای تست اتصال', 'err');
    } finally {
      setTesting(false);
    }
  };

  const renderStatusIcon = (st: ConnectionCheckStatus) => {
    if (st === 'excellent' || st === 'good') return <CheckCircle2 className="h-4 w-4 shrink-0" />;
    if (st === 'poor') return <AlertTriangle className="h-4 w-4 shrink-0" />;
    if (st === 'unconfigured') return <Clock className="h-4 w-4 shrink-0" />;
    return <XCircle className="h-4 w-4 shrink-0" />;
  };

  const okLiveCount = liveResults.filter((r) => r.ok).length;
  const failedLiveCount = liveResults.length - okLiveCount;

  const subTabs: Array<{ id: AlertsSubTab; label: string; icon: typeof Monitor; badge?: string }> = [
    {
      id: 'browser',
      label: 'مرورگر و ارسال شاد',
      icon: Monitor,
      badge: queueRunning ? 'در حال اجرا' : undefined,
    },
    {
      id: 'group',
      label: 'ارسال در گروه شاد',
      icon: MessageSquareText,
      badge: selectedGroupRows.length > 0 ? toPersianDigits(selectedGroupRows.length) : undefined,
    },
    {
      id: 'individual',
      label: 'گزارش بازه‌ای فرد',
      icon: CalendarRange,
    },
    {
      id: 'ids',
      label: 'مدیریت آیدی شاد پرسنل',
      icon: AtSign,
      badge: toPersianDigits(configuredShadCount),
    },
    {
      id: 'alerts',
      label: 'یادآوری‌های روز و الگو',
      icon: BellRing,
      badge: alertRows.length > 0 ? toPersianDigits(alertRows.length) : undefined,
    },
    {
      id: 'diagnostics',
      label: 'تاریخچه و تست اتصال',
      icon: Activity,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Focused Sub-tab Navigation — keeps Shad Browser full height with zero overlap over tables */}
      <div role="tablist" className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`px-1.5 py-0.5 text-[10px] rounded tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Compact Live Status Banner shown on other sub-tabs while queue runs or finished */}
      {activeSubTab !== 'browser' && (queueRunning || queueStatusText) && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
            queueRunning
              ? 'bg-blue-50 border-blue-200 text-blue-900'
              : failedLiveCount > 0
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{queueStatusText || 'ارسال خودکار در حال اجرا است...'}</span>
          <div className="flex items-center gap-2">
            {queueRunning && isElectron && (
              <button
                type="button"
                onClick={() => window.electronAPI?.stopShadQueue()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-700 rounded hover:bg-rose-800"
              >
                <Square className="h-3 w-3" />
                توقف
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSubTab('browser')}
              className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-300 rounded text-slate-800 hover:bg-slate-50"
            >
              نمایش مرورگر شاد
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 1: Embedded Shad Web Browser & Auto-Sender */}
      {activeSubTab === 'browser' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Monitor className="h-4 w-4 text-blue-700 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">
                مرورگر پیام‌رسان شاد (web.shad.ir)
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isElectron ? (
                <>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border rounded ${
                      shadState.loggedIn
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {shadState.loggedIn ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" />
                        وارد شاد شده‌اید
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-3 w-3" />
                        نیازمند ورود
                      </>
                    )}
                  </span>

                  <button
                    type="button"
                    onClick={() => window.electronAPI?.toggleShadPopout()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    {shadState.mode === 'popout' ? 'بازگشت به کادر داخلی' : 'پنجره مستقل شاد'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShadBrowserOpen((prev) => !prev)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                  >
                    {shadBrowserOpen ? 'مخفی کردن' : 'نمایش کادر'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.electronAPI?.reloadShadView()}
                    title="بارگذاری مجدد شاد"
                    className="p-1.5 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const st = await window.electronAPI?.checkShadLogin();
                      if (st) {
                        setShadState(st);
                        onNotify(
                          st.loggedIn
                            ? 'حساب شاد آماده جستجو و ارسال پیام است.'
                            : 'لطفاً ابتدا شماره موبایل و کد تأیید را در کادر شاد وارد کنید.',
                          st.loggedIn ? 'ok' : 'err'
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                  >
                    <Check className="h-3 w-3" />
                    بررسی ورود
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.electronAPI?.clearShadSession();
                      onNotify('نشست ورود شاد پاک شد؛ می‌توانید با حساب دیگری وارد شوید.');
                    }}
                    title="خروج از حساب شاد"
                    className="p-1.5 text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <a
                    href={`/api/export/project-zip?v=${APP_VERSION}`}
                    download={`st-face-130-attendance-v${APP_VERSION}.zip`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    دانلود نسخه دسکتاپ (Electron ZIP)
                  </a>
                  <a
                    href="https://web.shad.ir/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    باز کردن شاد وب
                  </a>
                </>
              )}
            </div>
          </div>

          {isElectron ? (
            <div className="p-3 space-y-2.5 bg-slate-50/60">
              {/* Compact Automation Control Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                    مکث (ثانیه):
                    <input
                      type="number"
                      min={2}
                      max={15}
                      value={delaySeconds}
                      onChange={(e) =>
                        setDelaySeconds(Math.max(2, Math.min(15, Number(e.target.value) || 3)))
                      }
                      className="w-14 px-1.5 py-0.5 text-xs text-center tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {queueRunning ? (
                    <button
                      type="button"
                      onClick={() => window.electronAPI?.stopShadQueue()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800"
                    >
                      <Square className="h-3.5 w-3.5" />
                      توقف ارسال
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={alertRows.length === 0}
                        onClick={() =>
                          handleRunElectronAutoSend(selectedRows.length > 0 ? selectedRows : alertRows)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        ارسال فردی (
                        {toPersianDigits(selectedRows.length > 0 ? selectedRows.length : alertRows.length)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSubTab('group')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" />
                        ارسال در گروه
                      </button>
                    </>
                  )}
                </div>
              </div>

              {(queueStatusText || liveResults.length > 0) && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/90 overflow-hidden">
                  <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
                    <span className="truncate">{queueStatusText || 'آماده ارسال'}</span>
                    {liveResults.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowResultsList((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 hover:underline shrink-0"
                      >
                        گزارش ({toPersianDigits(okLiveCount)} موفق / {toPersianDigits(failedLiveCount)} ناموفق)
                        {showResultsList ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                  {showResultsList && liveResults.length > 0 && (
                    <div className="max-h-24 overflow-y-auto border-t border-blue-200 bg-white divide-y divide-slate-100 text-xs">
                      {liveResults.map((res, idx) => (
                        <div
                          key={`${res.emp_id}-${idx}`}
                          className="px-3 py-1 flex items-center justify-between gap-2"
                        >
                          <span className="font-medium text-slate-800 shrink-0">
                            {res.emp_name}
                          </span>
                          <span className={`truncate ${res.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {res.ok ? '✓ ' : '✗ '}
                            {toPersianDigits(res.detail)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Spacious clipped host div for Electron BrowserView */}
              {shadBrowserOpen && (
                <div
                  ref={shadContainerRef}
                  className="w-full h-[min(560px,calc(100vh-230px))] min-h-[380px] rounded-xl border-2 border-dashed border-slate-300 bg-slate-100 flex flex-col items-center justify-center gap-3 p-6 text-center text-xs text-slate-600 overflow-hidden"
                >
                  {shadState.mode === 'popout' ? (
                    <>
                      <div className="font-semibold text-slate-800">
                        پیام‌رسان شاد در پنجره مستقل با ارتفاع کامل باز است.
                      </div>
                      <button
                        type="button"
                        onClick={() => window.electronAPI?.toggleShadPopout()}
                        className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                      >
                        بازگرداندن شاد به این کادر
                      </button>
                    </>
                  ) : overlayOpen ? (
                    <span>مرورگر شاد تا بسته شدن پنجره بازشده موقتاً پنهان است.</span>
                  ) : shadTooSmall ? (
                    <>
                      <AlertTriangle className="h-6 w-6 text-amber-600" />
                      <div className="font-bold text-slate-800 max-w-md leading-6">
                        برای جلوگیری از به‌هم‌ریختگی ظاهر پیام‌رسان شاد، کادر در ارتفاع کمتر از ۳۴۰ پیکسل موقتاً پنهان شد.
                      </div>
                      <p className="text-slate-500 max-w-md">
                        صفحه را به بالا اسکرول کنید یا برای بهترین تجربه از پنجره مستقل شاد استفاده نمایید.
                      </p>
                      <button
                        type="button"
                        onClick={() => window.electronAPI?.toggleShadPopout()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        باز کردن در پنجره مستقل شاد (۱۰۸۰×۷۶۰ — توصیه‌شده)
                      </button>
                    </>
                  ) : (
                    <span>در حال نمایش مرورگر مستقل پیام‌رسان شاد (https://web.shad.ir/)...</span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-5 bg-blue-50/60 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1.5 text-xs text-slate-700 max-w-3xl leading-6">
                <div className="font-bold text-slate-900">
                  این بخش در محیط دسکتاپ (Electron) به‌عنوان مرورگر مستقل شاد وب باز می‌شود
                </div>
                <p>
                  در پیش‌نمایش تحت وب امکان کنترل مستقیم سایت <span className="font-mono">web.shad.ir</span> وجود ندارد. وقتی پروژه را با{' '}
                  <span className="font-mono" dir="ltr">npm run electron:start</span> روی کامپیوتر خودتان اجرا کنید، پیام‌رسان شاد داخل همین کادر باز می‌شود و برنامه با تأیید خالی شدن کادر پیام ارسال را انجام می‌دهد.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={resultsFileRef}
                  type="file"
                  accept=".json"
                  onChange={handleImportShadResults}
                  className="hidden"
                  id="shad-results-upload"
                />
                <button
                  type="button"
                  disabled={alertRows.length === 0}
                  onClick={() =>
                    handleDownloadShadQueue(selectedRows.length > 0 ? selectedRows : alertRows)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-700" />
                  دانلود صف پیام‌ها (JSON)
                </button>
                <button
                  type="button"
                  onClick={() => resultsFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  بارگذاری گزارش ارسال
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 2: Dedicated Shad Group Notification Sender */}
      {activeSubTab === 'group' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <MessageSquareText className="h-5 w-5 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  ارسال پیام اطلاع‌رسانی در گروه شاد
                </h2>
                <p className="text-xs text-slate-500">
                  نام دقیق گروه را وارد کنید و افراد مورد نظر را انتخاب نمایید — نیازی به ثبت آیدی شاد شخصی پرسنل نیست.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingGroupPrefs}
                onClick={handleSaveGroupPrefs}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                <Save className="h-3.5 w-3.5" />
                {savingGroupPrefs ? 'در حال ذخیره...' : 'ذخیره نام گروه'}
              </button>
              <button
                type="button"
                disabled={selectedGroupRows.length === 0}
                onClick={handleCopyGroupText}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
              >
                <Copy className="h-3.5 w-3.5" />
                کپی متن
              </button>
              {isElectron ? (
                <>
                  <button
                    type="button"
                    disabled={selectedGroupRows.length === 0}
                    onClick={handleSendGroupManualOpenChat}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    ارسال در چت بازشده
                  </button>
                  <button
                    type="button"
                    disabled={queueRunning || selectedGroupRows.length === 0 || !groupName.trim()}
                    onClick={handleSendGroupInShad}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    ارسال در گروه شاد ({toPersianDigits(selectedGroupRows.length)})
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={selectedGroupRows.length === 0}
                  onClick={() => handleDownloadGroupQueue()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  دانلود صف گروه (JSON)
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Group Name, Date & Send Mode */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="shad-group-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  نام دقیق گروه در شاد
                </label>
                <input
                  id="shad-group-name"
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="مثال: گروه پرسنل اداری"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <JalaliDatePicker
                  id="group-check-date"
                  label="تاریخ گزارش (شمسی)"
                  value={checkDate}
                  onChange={(v) => setCheckDate(v)}
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">شیوه ارسال</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGroupSendMode('combined')}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      groupSendMode === 'combined'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    یک پیام تجمیعی
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupSendMode('individual')}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      groupSendMode === 'individual'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    پیام جداگانه هر فرد
                  </button>
                </div>
              </div>
            </div>

            {groupSendMode === 'combined' && (
              <div>
                <label htmlFor="shad-group-header" className="block text-xs font-medium text-slate-700 mb-1.5">
                  تیتر پیام تجمیعی (از {'{date}'} برای تاریخ شمسی استفاده کنید)
                </label>
                <input
                  id="shad-group-header"
                  type="text"
                  value={groupHeader}
                  onChange={(e) => setGroupHeader(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Employee Selector Table */}
              <div className="xl:col-span-7 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative w-full sm:w-64">
                    <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={groupSearch}
                      onChange={(e) => setGroupSearch(e.target.value)}
                      placeholder="جستجوی پرسنل یا وضعیت..."
                      className="w-full pr-9 pl-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, boolean> = {};
                        for (const r of dayReportRows) {
                          if (r.status === 'تردد ناقص' || r.status === 'غیبت') {
                            next[r.emp_id] = true;
                          }
                        }
                        setGroupSelectedIds(next);
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                    >
                      افراد تردد ناقص/غیبت
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, boolean> = {};
                        for (const e of filteredEmployeesForGroup) next[e.emp_id] = true;
                        setGroupSelectedIds(next);
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      انتخاب همه
                    </button>
                    {selectedGroupRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setGroupSelectedIds({})}
                        className="px-2.5 py-1.5 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
                      >
                        لغو انتخاب
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-[420px] overflow-y-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-slate-600 border-b border-slate-200 z-10">
                      <tr>
                        <th className="px-3 py-2 text-center w-10">
                          <input
                            type="checkbox"
                            aria-label="انتخاب همه برای گروه"
                            checked={
                              filteredEmployeesForGroup.length > 0 &&
                              filteredEmployeesForGroup.every((e) => groupSelectedIds[e.emp_id])
                            }
                            onChange={() => {
                              const allSel =
                                filteredEmployeesForGroup.length > 0 &&
                                filteredEmployeesForGroup.every((e) => groupSelectedIds[e.emp_id]);
                              setGroupSelectedIds((prev) => {
                                const next = { ...prev };
                                for (const e of filteredEmployeesForGroup) {
                                  if (allSel) delete next[e.emp_id];
                                  else next[e.emp_id] = true;
                                }
                                return next;
                              });
                            }}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                          />
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">پرسنل</th>
                        <th className="px-3 py-2 text-center font-semibold">وضعیت</th>
                        <th className="px-3 py-2 text-center font-semibold">ترددها</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredEmployeesForGroup.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                            پرسنلی یافت نشد.
                          </td>
                        </tr>
                      ) : (
                        filteredEmployeesForGroup.map((emp) => {
                          const row = dayReportByEmp.get(emp.emp_id);
                          const st = row?.status || 'نامشخص';
                          const badgeCls =
                            DAILY_STATUS_BADGE[st] || 'bg-slate-100 text-slate-600 border-slate-200';
                          const checked = Boolean(groupSelectedIds[emp.emp_id]);
                          return (
                            <tr
                              key={emp.emp_id}
                              onClick={() =>
                                setGroupSelectedIds((prev) => ({
                                  ...prev,
                                  [emp.emp_id]: !prev[emp.emp_id],
                                }))
                              }
                              className={`cursor-pointer hover:bg-slate-50 ${checked ? 'bg-blue-50/60' : ''}`}
                            >
                              <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  aria-label={`انتخاب ${emp.name} برای گروه`}
                                  checked={checked}
                                  onChange={(e) =>
                                    setGroupSelectedIds((prev) => ({
                                      ...prev,
                                      [emp.emp_id]: e.target.checked,
                                    }))
                                  }
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-2">
                                  <Avatar name={emp.name} src={emp.photo_url} size="sm" />
                                  <div>
                                    <div className="font-semibold text-slate-900">{emp.name}</div>
                                    <div className="text-[11px] text-slate-500 tabular-nums">
                                      کد {toPersianDigits(emp.emp_id)}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-2 text-center">
                                <span className={`inline-block px-2 py-0.5 text-[11px] font-medium border rounded ${badgeCls}`}>
                                  {st}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-center tabular-nums text-slate-600">
                                {!row || row.all_punches === '—'
                                  ? 'ثبت نشده'
                                  : toPersianDigits(row.all_punches)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Live Preview Box */}
              <div className="xl:col-span-5 flex flex-col space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    پیش‌نمایش پیام ارسالی به گروه
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {groupSendMode === 'combined'
                      ? '۱ پیام تجمیعی'
                      : `${toPersianDigits(selectedGroupRows.length)} پیام جداگانه`}
                  </span>
                </div>
                <div className="flex-1 min-h-[260px] max-h-[420px] overflow-y-auto p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs leading-6 text-slate-800 whitespace-pre-wrap">
                  {groupPreviewText}
                </div>
                <div className="text-[11px] text-slate-500 leading-5">
                  {isElectron
                    ? 'پس از زدن دکمه «ارسال در گروه شاد»، برنامه به‌صورت خودکار وارد تب مرورگر شاد می‌شود، نام گروه را جستجو و باز می‌کند، پیام را درج و دکمه سبز ارسال را می‌زند و خالی شدن کادر را تأیید می‌کند.'
                    : 'در نسخه دسکتاپ (Electron)، ارسال در گروه شاد به‌صورت خودکار انجام می‌شود. در نسخه وب می‌توانید متن را کپی یا فایل صف JSON را دانلود کنید.'}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SUB-TAB 2.5: Individual Date-Range Report Sender via Shad */}
      {activeSubTab === 'individual' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CalendarRange className="h-5 w-5 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  ارسال گزارش بازه‌ای یک فرد (تردد، مرخصی و مأموریت) در شاد
                </h2>
                <p className="text-xs text-slate-500">
                  یک پرسنل و بازه تاریخ دلخواه انتخاب کنید و جزئیات ورود/خروج، مرخصی و مأموریت او را به آیدی شاد مشخص‌شده بفرستید.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadIndividualExcel}
                disabled={
                  preparingIndExcel ||
                  !individualReportState.emp ||
                  Boolean(individualReportState.error)
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {preparingIndExcel ? 'در حال آماده‌سازی...' : 'دانلود اکسل این بازه'}
              </button>
              <button
                type="button"
                onClick={handleCopyIndividualText}
                disabled={!individualReportState.fullText}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
              >
                <Copy className="h-3.5 w-3.5" />
                کپی متن
              </button>
              {isElectron ? (
                <>
                  <button
                    type="button"
                    disabled={
                      queueRunning ||
                      preparingIndExcel ||
                      !individualReportState.emp ||
                      Boolean(individualReportState.error) ||
                      (indSendMode !== 'excel' && !individualReportState.fullText)
                    }
                    onClick={handleSendIndividualOpenChat}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    ارسال در چت بازشده
                  </button>
                  <button
                    type="button"
                    disabled={
                      queueRunning ||
                      preparingIndExcel ||
                      !individualReportState.emp ||
                      Boolean(individualReportState.error) ||
                      !indChatId.trim() ||
                      (indSendMode !== 'excel' && !individualReportState.fullText)
                    }
                    onClick={handleSendIndividualInShad}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {indSendMode === 'excel'
                      ? 'ارسال فایل اکسل در شاد'
                      : indSendMode === 'both'
                      ? `ارسال پیام + اکسل (${toPersianDigits(individualReportState.chunks.length)} پیام)`
                      : `ارسال در شاد وب (${toPersianDigits(individualReportState.chunks.length)} پیام)`}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!individualReportState.fullText}
                  onClick={handleDownloadIndividualQueue}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  دانلود صف (JSON)
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-5">
            {individualReportState.error && (
              <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-300 text-xs font-medium text-amber-900">
                {toPersianDigits(individualReportState.error)}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="ind-emp-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                  انتخاب پرسنل
                </label>
                <select
                  id="ind-emp-select"
                  value={indEmpId}
                  onChange={(e) => handleSelectIndEmp(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {employees.length === 0 && <option value="">پرسنلی ثبت نشده</option>}
                  {employees.map((e) => (
                    <option key={e.emp_id} value={e.emp_id}>
                      {toPersianDigits(`${e.name} (${e.emp_id})`)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ind-chat-id" className="block text-xs font-medium text-slate-700 mb-1.5">
                  آیدی شاد یا شماره مقصد
                </label>
                <input
                  id="ind-chat-id"
                  type="text"
                  dir="ltr"
                  value={indChatId}
                  onChange={(e) => setIndChatId(e.target.value)}
                  placeholder="@username یا 0912..."
                  className="w-full px-3 py-2 text-sm font-mono text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <JalaliDatePicker
                  id="ind-date-from"
                  label="از تاریخ (شمسی)"
                  value={indDateFrom}
                  onChange={setIndDateFrom}
                />
              </div>

              <div>
                <JalaliDatePicker
                  id="ind-date-to"
                  label="تا تاریخ (شمسی)"
                  value={indDateTo}
                  onChange={setIndDateTo}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-800">شیوه ارسال گزارش بازه‌ای</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => setIndSendMode('both')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                    indSendMode === 'both'
                      ? 'bg-blue-50 text-blue-800 border-blue-400 ring-1 ring-blue-300'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <FileSpreadsheet className="h-4 w-4 shrink-0" />
                  پیام متنی + فایل اکسل
                </button>
                <button
                  type="button"
                  onClick={() => setIndSendMode('excel')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                    indSendMode === 'excel'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-400 ring-1 ring-emerald-300'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <FileSpreadsheet className="h-4 w-4 shrink-0" />
                  فقط فایل اکسل (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => setIndSendMode('message')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                    indSendMode === 'message'
                      ? 'bg-slate-100 text-slate-900 border-slate-500 ring-1 ring-slate-300'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <MessageSquareText className="h-4 w-4 shrink-0" />
                  فقط پیام متنی
                </button>
              </div>
              {indSendMode !== 'message' && (
                <p className="text-[11px] text-slate-500">
                  در برنامه دسکتاپ (Electron)، فایل اکسل رسمی این بازه شامل خلاصه کارکرد، ریز تردد روزانه، مرخصی و مأموریت به‌صورت خودکار پیوست و ارسال می‌شود.
                </p>
              )}
            </div>

            {indSendMode !== 'excel' && (
              <div className="flex flex-wrap items-center gap-4 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={indIncludeSummary}
                    onChange={(e) => setIndIncludeSummary(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  خلاصه کل بازه
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={indIncludePunches}
                    onChange={(e) => setIndIncludePunches(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  ورود و خروج روزانه
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={indIncludeLeaves}
                    onChange={(e) => setIndIncludeLeaves(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  مرخصی‌ها (سیستم و دستگاه)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={indIncludeMissions}
                    onChange={(e) => setIndIncludeMissions(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  مأموریت‌ها (سیستم و دستگاه)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={indAutoSplit}
                    onChange={(e) => setIndAutoSplit(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  تقسیم خودکار پیام‌های طولانی
                </label>
              </div>
            )}

            {indSendMode !== 'message' && individualReportState.emp && !individualReportState.error && (
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-emerald-900">
                      فایل اکسل پیوست: گزارش تردد {toPersianDigits(individualReportState.emp.name)} (.xlsx)
                    </div>
                    <div className="text-[11px] text-emerald-800 whitespace-pre-line">
                      {indExcelCaption}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-emerald-800 whitespace-nowrap">
                  شامل خلاصه، ریز تردد، مرخصی و مأموریت
                </span>
              </div>
            )}

            {indSendMode !== 'excel' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800">پیش‌نمایش پیام گزارش بازه‌ای</span>
                  <span className="text-slate-500 tabular-nums">
                    {toPersianDigits(individualReportState.fullText.length)} کاراکتر ·{' '}
                    {toPersianDigits(individualReportState.chunks.length)} پیام
                  </span>
                </div>
                <div className="max-h-[420px] overflow-y-auto p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs leading-6 text-slate-800 whitespace-pre-wrap">
                  {individualReportState.chunks.length > 0
                    ? individualReportState.chunks.join('\n\n━━━━━━━━━━━━━━\n\n')
                    : 'محتوایی برای نمایش وجود ندارد.'}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 3: Dedicated Staff Shad IDs Manager & Recipient Picker */}
      {activeSubTab === 'ids' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AtSign className="h-5 w-5 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  مدیریت آیدی شاد پرسنل و انتخاب دریافت‌کنندگان
                </h2>
                <p className="text-xs text-slate-500">
                  آیدی شاد هر کاربر (مثلاً <span className="font-mono" dir="ltr">@ali_rezaei</span>) را وارد کنید و تیک افرادی را که می‌خواهید پیام دریافت کنند بزنید ({toPersianDigits(configuredShadCount)} از {toPersianDigits(employees.length)} نفر آیدی دارند).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBulkPaste((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                <Users className="h-3.5 w-3.5" />
                ورود دسته‌ای آیدی‌ها
              </button>
              <button
                type="button"
                disabled={savingShadIds || employees.length === 0}
                onClick={handleSaveAllShadIds}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                <Save className="h-3.5 w-3.5" />
                {savingShadIds
                  ? 'در حال ذخیره...'
                  : dirtyShadCount > 0
                  ? `ذخیره تغییرات (${toPersianDigits(dirtyShadCount)})`
                  : 'ذخیره آیدی‌های شاد'}
              </button>
              {isElectron ? (
                <button
                  type="button"
                  disabled={queueRunning || selectedStaffRows.length === 0}
                  onClick={() => handleRunElectronAutoSend(selectedStaffRows)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                >
                  <Play className="h-3.5 w-3.5" />
                  ارسال به انتخاب‌شده‌ها ({toPersianDigits(selectedStaffRows.length)})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={selectedStaffRows.length === 0}
                  onClick={() => handleDownloadShadQueue(selectedStaffRows)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  صف انتخاب‌شده‌ها ({toPersianDigits(selectedStaffRows.length)})
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-4">
            {showBulkPaste && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800">
                  ورود دسته‌ای: در هر خط کد پرسنلی (یا نام) و آیدی شاد را با کاما یا فاصله-تب جدا کنید
                </div>
                <textarea
                  rows={4}
                  dir="ltr"
                  value={bulkPasteText}
                  onChange={(e) => setBulkPasteText(e.target.value)}
                  placeholder={'101,@reza_mohammadi\n102,@sara_karimi\n103,09126772341'}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg text-left focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyBulkPaste}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                  >
                    اعمال روی جدول
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBulkPaste(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    بستن
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full sm:w-80">
                <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={idSearch}
                  onChange={(e) => setIdSearch(e.target.value)}
                  placeholder="جستجو بر اساس نام، کد پرسنلی یا آیدی شاد..."
                  className="w-full pr-9 pl-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold tabular-nums">
                  انتخاب‌شده: {toPersianDigits(selectedStaffRows.length)} نفر
                  {selectedStaffRows.length > 0 && ` (${toPersianDigits(selectedWithIdCount)} نفر دارای آیدی)`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    for (const emp of filteredEmployeesForIds) {
                      const idVal = (shadIdDrafts[emp.emp_id] ?? emp.messenger_chat_id ?? '').trim();
                      if (idVal || (emp.phone || '').trim()) {
                        next[emp.emp_id] = true;
                      }
                    }
                    setSelectedIds(next);
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                >
                  انتخاب افراد دارای آیدی
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    for (const emp of filteredEmployeesForIds) next[emp.emp_id] = true;
                    setSelectedIds(next);
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  انتخاب همه
                </button>
                {selectedStaffRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds({})}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
                  >
                    لغو انتخاب
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto lg:overflow-x-visible border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="sticky-report-thead bg-slate-100 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 text-center w-12">
                      <input
                        type="checkbox"
                        aria-label="انتخاب همه پرسنل"
                        checked={
                          filteredEmployeesForIds.length > 0 &&
                          filteredEmployeesForIds.every((e) => selectedIds[e.emp_id])
                        }
                        onChange={() => {
                          const allSel =
                            filteredEmployeesForIds.length > 0 &&
                            filteredEmployeesForIds.every((e) => selectedIds[e.emp_id]);
                          setSelectedIds((prev) => {
                            const next = { ...prev };
                            for (const e of filteredEmployeesForIds) {
                              if (allSel) delete next[e.emp_id];
                              else next[e.emp_id] = true;
                            }
                            return next;
                          });
                        }}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                      />
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">پرسنل</th>
                    <th className="px-3 py-2.5 text-center font-semibold">کد پرسنلی</th>
                    <th className="px-3 py-2.5 text-center font-semibold">شماره تماس</th>
                    <th className="px-3 py-2.5 text-right font-semibold w-64">آیدی شاد (Username / ID)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEmployeesForIds.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        پرسنلی با این فیلتر پیدا نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredEmployeesForIds.map((emp) => {
                      const draftVal = shadIdDrafts[emp.emp_id] ?? emp.messenger_chat_id ?? '';
                      const isDirty = draftVal.trim() !== (emp.messenger_chat_id || '').trim();
                      const isSelected = Boolean(selectedIds[emp.emp_id]);
                      return (
                        <tr
                          key={emp.emp_id}
                          className={`hover:bg-slate-50/70 ${isSelected ? 'bg-blue-50/50' : ''}`}
                        >
                          <td className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              aria-label={`انتخاب ${emp.name} برای ارسال`}
                              checked={isSelected}
                              onChange={(e) =>
                                setSelectedIds((prev) => ({
                                  ...prev,
                                  [emp.emp_id]: e.target.checked,
                                }))
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <Avatar name={emp.name} src={emp.photo_url} size="sm" />
                              <div>
                                <div className="font-semibold text-slate-900">{emp.name}</div>
                                <div className="text-[11px] text-slate-500">{emp.role_title || 'پرسنل'}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-center tabular-nums text-slate-700">
                            {toPersianDigits(emp.emp_id)}
                          </td>
                          <td className="px-3 py-2 text-center tabular-nums text-slate-600">
                            {emp.phone ? toPersianDigits(emp.phone) : '—'}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              dir="ltr"
                              value={draftVal}
                              onChange={(e) =>
                                setShadIdDrafts((prev) => ({
                                  ...prev,
                                  [emp.emp_id]: e.target.value,
                                }))
                              }
                              placeholder="@username"
                              className={`w-full px-2.5 py-1.5 text-xs font-mono text-left bg-white border rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                                isDirty ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
                              }`}
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* SUB-TAB 4: Daily Alerts + Shad Settings & Reminder Template */}
      {activeSubTab === 'alerts' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <BellRing className="h-5 w-5 text-blue-700 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    اطلاع‌رسانی به افراد دارای تردد ناقص یا بدون ثبت ساعت
                  </h2>
                  <p className="text-xs text-slate-500">
                    افرادی که در روز کاری انتخاب‌شده مرخصی یا مأموریت ندارند و ساعت ورود/خروج آن‌ها ناقص یا ثبت‌نشده است
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isElectron ? (
                  <button
                    type="button"
                    disabled={queueRunning || alertRows.length === 0}
                    onClick={() =>
                      handleRunElectronAutoSend(selectedRows.length > 0 ? selectedRows : alertRows)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    ارسال خودکار در شاد (
                    {toPersianDigits(selectedRows.length > 0 ? selectedRows.length : alertRows.length)})
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={alertRows.length === 0}
                    onClick={() =>
                      handleDownloadShadQueue(selectedRows.length > 0 ? selectedRows : alertRows)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    دانلود صف شاد (
                    {toPersianDigits(selectedRows.length > 0 ? selectedRows.length : alertRows.length)})
                  </button>
                )}
              </div>
            </div>

            <div className="px-5 py-4 bg-slate-50/50 border-b border-slate-100 flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-4">
                <div className="w-44">
                  <JalaliDatePicker
                    id="alert-check-date"
                    label="تاریخ بررسی (شمسی)"
                    value={checkDate}
                    onChange={(v) => {
                      setCheckDate(v);
                      setSelectedIds({});
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-4 pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeIncomplete}
                      onChange={(e) => setIncludeIncomplete(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    تردد ناقص (فقط ورود یا خروج)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeAbsent}
                      onChange={(e) => setIncludeAbsent(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    عدم ثبت ساعت (غیبت بدون مرخصی)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeDelay}
                      onChange={(e) => setIncludeDelay(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    تأخیر / تعجیل
                  </label>
                </div>
              </div>

              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium bg-emerald-50 text-emerald-700 border-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                کانال فعال: پیام‌رسان شاد (web.shad.ir)
              </div>
            </div>

            <div className="overflow-x-auto lg:overflow-x-visible">
              <table className="w-full text-xs">
                <thead className="sticky-report-thead">
                  <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-3 text-center w-10">
                      <input
                        type="checkbox"
                        aria-label="انتخاب همه"
                        checked={allChecked}
                        onChange={toggleAll}
                        disabled={alertRows.length === 0}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                      />
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">پرسنل</th>
                    <th className="px-3 py-3 text-center font-semibold">وضعیت</th>
                    <th className="px-3 py-3 text-center font-semibold">ترددهای ثبت‌شده</th>
                    <th className="px-3 py-3 text-center font-semibold">آیدی شاد</th>
                    <th className="px-3 py-3 text-right font-semibold">اقدام سریع / ارسال</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {alertRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                        در تاریخ {toPersianDigits(gregorianToJalali(checkDate))} هیچ پرسنلی با وضعیت نیازمند پیگیری یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    alertRows.map((row) => {
                      const empChatId = (
                        shadIdDrafts[row.emp_id] ?? empMap.get(row.emp_id)?.messenger_chat_id ?? ''
                      ).trim();
                      const effectiveChat = empChatId || defaultChatId.trim();
                      return (
                        <tr key={`${row.emp_id}-${row.date}`} className="hover:bg-slate-50/80">
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              aria-label={`انتخاب ${row.name}`}
                              checked={Boolean(selectedIds[row.emp_id])}
                              onChange={(e) =>
                                setSelectedIds((prev) => ({
                                  ...prev,
                                  [row.emp_id]: e.target.checked,
                                }))
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <Avatar name={row.name} src={row.photo_url} size="sm" />
                              <div>
                                <div className="font-semibold text-slate-900">{row.name}</div>
                                <div className="text-[11px] text-slate-500 tabular-nums">
                                  کد {toPersianDigits(row.emp_id)} · {toPersianDigits(row.shift_window)}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`inline-block px-2 py-0.5 border rounded text-[11px] font-medium ${
                                row.status === 'تأخیر/تعجیل'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                            {row.all_punches === '—' ? 'ثبت نشده' : toPersianDigits(row.all_punches)}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono text-slate-600" dir="ltr">
                            {empChatId ? (
                              <span>{empChatId}</span>
                            ) : effectiveChat ? (
                              <span className="text-slate-500" title="استفاده از آیدی پیش‌فرض">
                                {effectiveChat}
                              </span>
                            ) : (
                              <span className="text-amber-700 text-[11px]" dir="rtl">
                                ثبت نشده
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isElectron && (
                                <button
                                  type="button"
                                  onClick={() => handleSendManualInOpenChat(row)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800"
                                >
                                  <Send className="h-3 w-3" />
                                  ارسال در چت بازشده
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCopyMessage(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 rounded hover:bg-blue-800"
                              >
                                <Copy className="h-3 w-3" />
                                کپی پیام
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMarkSent(row)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                              >
                                <Check className="h-3 w-3" />
                                ارسال شد
                              </button>
                              <button
                                type="button"
                                onClick={() => onQuickFix(row.emp_id, row.date, row.name)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded hover:bg-sky-100"
                              >
                                <Plus className="h-3 w-3" />
                                ثبت ساعت
                              </button>
                              <button
                                type="button"
                                onClick={() => onQuickLeave(row.emp_id, row.date, row.name)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100"
                              >
                                <Briefcase className="h-3 w-3" />
                                مرخصی
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2.5">
              <Send className="h-5 w-5 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  تنظیمات پیام‌رسان شاد و متن یادآوری
                </h2>
                <p className="text-xs text-slate-500">
                  پیام‌رسان انتخابی سامانه فقط شاد وب (web.shad.ir) است؛ متن یادآوری خودکار را در این بخش ویرایش کنید
                </p>
              </div>
            </div>

            <form onSubmit={handleSavePrefs} className="p-5 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    پیام‌رسان انتخابی
                  </label>
                  <div className="w-full px-3 py-2 text-sm font-semibold bg-slate-50 border border-slate-300 rounded-lg text-slate-800 flex items-center justify-between gap-2">
                    <span>پیام‌رسان شاد (Shad Web)</span>
                    <span className="text-[11px] font-mono text-blue-700" dir="ltr">
                      web.shad.ir
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor="msg-default-chat" className="block text-xs font-medium text-slate-700 mb-1.5">
                    آیدی شاد پیش‌فرض (اختیاری — برای افراد بدون آیدی)
                  </label>
                  <input
                    id="msg-default-chat"
                    type="text"
                    dir="ltr"
                    value={defaultChatId}
                    onChange={(e) => setDefaultChatId(e.target.value)}
                    placeholder="@group_id"
                    className="w-full px-3 py-2 text-sm font-mono text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="msg-template" className="text-xs font-medium text-slate-700">
                    الگوی متن یادآوری
                  </label>
                  <div className="flex flex-wrap items-center gap-1">
                    {TEMPLATE_TOKENS.map((tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => setTemplate((prev) => `${prev} ${tok}`)}
                        className="px-2 py-0.5 text-[11px] font-mono bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors"
                      >
                        {tok}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  id="msg-template"
                  rows={4}
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                  className="w-full px-3 py-2 text-xs leading-6 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors"
              >
                {savingSettings ? 'در حال ذخیره...' : 'ذخیره تنظیمات پیام‌رسان'}
              </button>
            </form>
          </section>
        </div>
      )}

      {/* SUB-TAB 5: Connection Diagnostics + Sent Notification History */}
      {activeSubTab === 'diagnostics' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Activity className="h-5 w-5 text-blue-700 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    تست کیفیت اتصال سامانه، دستگاه و شاد وب
                  </h2>
                  <p className="text-xs text-slate-500">
                    بررسی زمان پاسخ (Latency)، نوسان و درصد موفقیت اتصال‌ها در لحظه
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={runTest}
                disabled={testing}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-4 w-4 ${testing ? 'animate-spin' : ''}`} />
                {testing ? 'در حال تست اتصال‌ها...' : 'شروع تست کیفیت اتصال'}
              </button>
            </div>

            <div className="p-5 space-y-5">
              {!lastResult ? (
                <div className="p-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-2">
                  <Wifi className="h-7 w-7 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-slate-700">
                    هنوز تستی در این نشست اجرا نشده است
                  </div>
                  <p className="text-xs text-slate-500 max-w-md mx-auto leading-6">
                    با زدن دکمه «شروع تست کیفیت اتصال»، وضعیت سرور داخلی، دستگاه ST-Face 130،
                    دسترسی به web.shad.ir و سرویس تقویم سنجیده می‌شود.
                  </p>
                </div>
              ) : (
                <>
                  <div
                    className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${STATUS_STYLE[lastResult.overall_status]}`}
                  >
                    <div className="flex items-center gap-2.5">
                      {lastResult.overall_status === 'error' ? (
                        <WifiOff className="h-5 w-5 shrink-0" />
                      ) : (
                        <Wifi className="h-5 w-5 shrink-0" />
                      )}
                      <div>
                        <div className="text-sm font-bold">
                          وضعیت کلی اتصال: {STATUS_LABEL[lastResult.overall_status]}
                        </div>
                        <div className="text-xs opacity-85 tabular-nums mt-0.5">
                          آخرین بررسی: {toPersianDigits(lastResult.tested_at.slice(11, 19))}
                        </div>
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-2xl font-extrabold tabular-nums">
                        {toPersianDigits(lastResult.overall_score)}
                        <span className="text-xs font-medium opacity-80"> / ۱۰۰</span>
                      </div>
                      <div className="text-[11px] opacity-80">امتیاز کیفیت</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {lastResult.checks.map((chk) => (
                      <div
                        key={chk.id}
                        className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900">{chk.title}</div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                              {chk.target}
                            </div>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold border rounded ${STATUS_STYLE[chk.status]}`}
                          >
                            {renderStatusIcon(chk.status)}
                            {STATUS_LABEL[chk.status]}
                          </span>
                        </div>

                        <div className="flex items-baseline justify-between gap-2 pt-1">
                          <span className="text-xs font-semibold text-slate-800">
                            {toPersianDigits(chk.summary)}
                          </span>
                          {chk.latency_ms !== null && (
                            <span className="text-sm font-bold tabular-nums text-slate-900">
                              {toPersianDigits(chk.latency_ms)} میلی‌ثانیه
                            </span>
                          )}
                        </div>

                        {typeof chk.success_rate === 'number' && (
                          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                chk.status === 'excellent'
                                  ? 'bg-emerald-600'
                                  : chk.status === 'good'
                                  ? 'bg-sky-600'
                                  : chk.status === 'poor'
                                  ? 'bg-amber-500'
                                  : 'bg-rose-600'
                              }`}
                              style={{ width: `${Math.max(4, chk.success_rate)}%` }}
                            />
                          </div>
                        )}

                        <p className="text-[11px] text-slate-600 leading-5">
                          {toPersianDigits(chk.detail)}
                        </p>
                      </div>
                    ))}
                  </div>

                  {testHistory.length > 0 && (
                    <div className="pt-2">
                      <div className="text-xs font-semibold text-slate-700 mb-2.5">
                        نمودار زمان پاسخ در تست‌های این نشست (میلی‌ثانیه — کمتر بهتر است)
                      </div>
                      <div className="h-44 w-full" dir="ltr">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={testHistory} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                            <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#64748b' }} />
                            <YAxis
                              tick={{ fontSize: 11, fill: '#64748b' }}
                              width={36}
                              tickFormatter={(v) => toPersianDigits(v)}
                            />
                            <Tooltip
                              formatter={(value: unknown) => toPersianDigits(String(value))}
                              contentStyle={{
                                direction: 'rtl',
                                fontSize: 12,
                                borderRadius: 10,
                                borderColor: '#e2e8f0',
                              }}
                            />
                            <Bar dataKey="server" name="سرور داخلی" fill="#10b981" radius={[3, 3, 0, 0]} maxBarSize={20} />
                            <Bar dataKey="device" name="دستگاه" fill="#1d4ed8" radius={[3, 3, 0, 0]} maxBarSize={20} />
                            <Bar dataKey="messenger" name="شاد وب" fill="#f59e0b" radius={[3, 3, 0, 0]} maxBarSize={20} />
                            <Bar dataKey="holidays" name="تقویم آنلاین" fill="#6366f1" radius={[3, 3, 0, 0]} maxBarSize={20} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <History className="h-5 w-5 text-blue-700 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">تاریخچه ارسال یادآوری‌ها</h2>
                  <p className="text-xs text-slate-500">
                    آخرین {toPersianDigits(messengerLogs.length)} تلاش برای ارسال پیام یادآوری
                  </p>
                </div>
              </div>
              {messengerLogs.length > 0 && (
                <button
                  type="button"
                  onClick={onClearMessengerLogs}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  پاک‌کردن تاریخچه
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-3 text-center font-semibold">زمان ارسال</th>
                    <th className="px-3 py-3 text-right font-semibold">پرسنل / گروه</th>
                    <th className="px-3 py-3 text-center font-semibold">تاریخ تردد</th>
                    <th className="px-3 py-3 text-center font-semibold">مقصد</th>
                    <th className="px-3 py-3 text-center font-semibold">وضعیت ارسال</th>
                    <th className="px-3 py-3 text-right font-semibold">جزئیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {messengerLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-slate-500">
                        هنوز پیامی ارسال نشده است.
                      </td>
                    </tr>
                  ) : (
                    messengerLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/80">
                        <td className="px-3 py-2.5 text-center tabular-nums text-slate-600 whitespace-nowrap">
                          {toPersianDigits(log.sent_at)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                          {log.emp_name}{' '}
                          <span className="text-[11px] font-normal text-slate-500 tabular-nums">
                            ({toPersianDigits(log.emp_id)})
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center tabular-nums whitespace-nowrap">
                          {toPersianDigits(gregorianToJalali(log.date))}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap text-slate-600">
                          {log.chat_id && log.chat_id !== '—' ? log.chat_id : 'پیام‌رسان شاد'}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 border rounded text-[11px] font-medium ${
                              log.ok
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {log.ok ? 'موفق' : 'ناموفق'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 max-w-[280px] truncate" title={log.detail}>
                          {toPersianDigits(log.detail)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
