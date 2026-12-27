import { Activity, HardDriveUpload, RefreshCw, RotateCcw, Server, Upload } from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { toEnglishDigits, toPersianDigits } from '../lib/jalali';
import { ConnectionTestResult, DevicePunchStateMap, DeviceSettings } from '../lib/types';

function formatCodeList(codes?: number[], fallback: number[] = []): string {
  const src = Array.isArray(codes) ? codes : fallback;
  return src.join(', ');
}

function parseCodeList(raw: string): number[] {
  return Array.from(
    new Set(
      toEnglishDigits(raw)
        .split(/[,،\s]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d+$/.test(s))
        .map((s) => Number(s))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 255)
    )
  );
}

interface DeviceViewProps {
  settings: DeviceSettings;
  onSaveSettings: (payload: Partial<DeviceSettings>) => Promise<void>;
  onSyncDevice: () => Promise<{ ok: boolean; message: string }>;
  onTestDeviceConnection: () => Promise<ConnectionTestResult>;
  onImportUsbContent: (content: string) => Promise<string>;
  onImportBackupFile: (contentBase64: string, includeDeleted: boolean) => Promise<string>;
  onRequestReset: () => void;
}

export function DeviceView({
  settings,
  onSaveSettings,
  onSyncDevice,
  onTestDeviceConnection,
  onImportUsbContent,
  onImportBackupFile,
  onRequestReset,
}: DeviceViewProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [companyName, setCompanyName] = useState(settings.company_name);
  const [ip, setIp] = useState(settings.device_ip);
  const [port, setPort] = useState(settings.device_port);
  const [commKey, setCommKey] = useState(settings.comm_key);
  const [autoSync, setAutoSync] = useState(settings.auto_sync_minutes);
  const [leaveOutCodes, setLeaveOutCodes] = useState(
    formatCodeList(settings.device_punch_map?.leave_out_codes, [2])
  );
  const [leaveInCodes, setLeaveInCodes] = useState(
    formatCodeList(settings.device_punch_map?.leave_in_codes, [3])
  );
  const [missionOutCodes, setMissionOutCodes] = useState(
    formatCodeList(settings.device_punch_map?.mission_out_codes, [4])
  );
  const [missionInCodes, setMissionInCodes] = useState(
    formatCodeList(settings.device_punch_map?.mission_in_codes, [5])
  );
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [syncResult, setSyncResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [importMsg, setImportMsg] = useState('');
  const [includeDeletedBackup, setIncludeDeletedBackup] = useState(false);

  useEffect(() => {
    setCompanyName(settings.company_name);
    setIp(settings.device_ip);
    setPort(settings.device_port);
    setCommKey(settings.comm_key);
    setAutoSync(settings.auto_sync_minutes);
    setLeaveOutCodes(formatCodeList(settings.device_punch_map?.leave_out_codes, [2]));
    setLeaveInCodes(formatCodeList(settings.device_punch_map?.leave_in_codes, [3]));
    setMissionOutCodes(formatCodeList(settings.device_punch_map?.mission_out_codes, [4]));
    setMissionInCodes(formatCodeList(settings.device_punch_map?.mission_in_codes, [5]));
  }, [settings]);

  const buildPayload = (): Partial<DeviceSettings> => {
    const device_punch_map: DevicePunchStateMap = {
      leave_out_codes: parseCodeList(leaveOutCodes),
      leave_in_codes: parseCodeList(leaveInCodes),
      mission_out_codes: parseCodeList(missionOutCodes),
      mission_in_codes: parseCodeList(missionInCodes),
    };
    return {
      company_name: companyName,
      device_ip: ip.trim(),
      device_port: port,
      comm_key: commKey,
      auto_sync_minutes: autoSync,
      device_punch_map,
    };
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings(buildPayload());
      setSyncResult({ ok: true, msg: 'تنظیمات دستگاه، کدهای مرخصی/مأموریت و سازمان ذخیره شد.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      await onSaveSettings(buildPayload());
      const res = await onSyncDevice();
      setSyncResult({ ok: res.ok, msg: res.message });
    } finally {
      setSyncing(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setSyncResult(null);
    try {
      await onSaveSettings(buildPayload());
      const res = await onTestDeviceConnection();
      const chk = res.checks[0];
      if (chk) {
        const ok = chk.status === 'excellent' || chk.status === 'good';
        setSyncResult({
          ok,
          msg: `تست کیفیت اتصال (${chk.target}): ${chk.summary} — ${chk.detail}`,
        });
      }
    } finally {
      setTestingConn(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const header = new TextDecoder('ascii').decode(buf.subarray(0, 12));
      if (header.startsWith('ZK format')) {
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < buf.length; i += chunk) {
          binary += String.fromCharCode(...buf.subarray(i, i + chunk));
        }
        const msg = await onImportBackupFile(btoa(binary), includeDeletedBackup);
        setImportMsg(msg);
      } else {
        const text = new TextDecoder('utf-8').decode(buf);
        const msg = await onImportUsbContent(text);
        setImportMsg(msg);
      }
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'خطا در خواندن فایل');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const statusText = syncResult?.msg || settings.last_sync_status;
  const statusTone = syncResult
    ? syncResult.ok
      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
      : 'bg-rose-50 border-rose-200 text-rose-800'
    : 'bg-slate-50 border-slate-200 text-slate-700';

  return (
    <div className="space-y-6">
      {/* Device & Organization Settings */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <Server className="h-5 w-5 text-blue-700" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              تنظیمات سازمان و دستگاه ST-Face 130
            </h2>
            <p className="text-xs text-slate-500">
              اتصال مستقیم TCP/UDP روی شبکه محلی (فقط خواندنی — حافظه دستگاه هیچ‌گاه پاک نمی‌شود)
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="lg:col-span-2">
              <label htmlFor="cfg-company" className="block text-xs font-medium text-slate-700 mb-1.5">
                نام سازمان / شرکت (نمایش در اکسل)
              </label>
              <input
                id="cfg-company"
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="مثلاً شرکت پیشرو"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="cfg-ip" className="block text-xs font-medium text-slate-700 mb-1.5">
                آی‌پی دستگاه
              </label>
              <input
                id="cfg-ip"
                type="text"
                value={ip}
                onChange={(e) => setIp(e.target.value)}
                placeholder="172.21.15.201"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="cfg-port" className="block text-xs font-medium text-slate-700 mb-1.5">
                پورت TCP/UDP
              </label>
              <input
                id="cfg-port"
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="cfg-key" className="block text-xs font-medium text-slate-700 mb-1.5">
                رمز ارتباطی (Comm Key)
              </label>
              <input
                id="cfg-key"
                type="number"
                value={commKey}
                onChange={(e) => setCommKey(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="cfg-autosync" className="block text-xs font-medium text-slate-700 mb-1.5">
                دریافت خودکار و مستمر از دستگاه
              </label>
              <select
                id="cfg-autosync"
                value={String(autoSync || 1)}
                onChange={(e) => setAutoSync(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="0.5">هر ۳۰ ثانیه (آنی و مستمر)</option>
                <option value="1">هر ۱ دقیقه</option>
                <option value="2">هر ۲ دقیقه</option>
                <option value="5">هر ۵ دقیقه</option>
                <option value="10">هر ۱۰ دقیقه</option>
                <option value="15">هر ۱۵ دقیقه</option>
                <option value="30">هر ۳۰ دقیقه</option>
              </select>
            </div>
          </div>

          <div className="px-3.5 py-2.5 rounded-lg bg-blue-50/70 border border-blue-200 text-[11px] text-blue-900 leading-5">
            دریافت اطلاعات دستگاه با روش <strong>کامل و بدون قطع‌شدگی</strong> (چند مرحله‌ای با کاهش خودکار اندازه بسته‌ها در صورت کندی شبکه) انجام می‌شود و سرور به‌طور پیوسته داده‌های جدید را از دستگاه ST-Face 130 دریافت می‌کند. برای ویرایش یا افزودن دستی تردد نیز از ستون «اقدام / توضیح» در <strong>گزارش جامع تردد</strong> استفاده کنید.
          </div>

          {/* Device Leave & Mission Status Code Mapping */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-slate-800">
                تنظیم کدهای مرخصی و مأموریت دستگاه ST-Face 130
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-5">
                کدهای پیش‌فرض: {toPersianDigits('0')} ورود، {toPersianDigits('1')} خروج، {toPersianDigits('2')} خروج مرخصی، {toPersianDigits('3')} ورود مرخصی، {toPersianDigits('4')} مأموریت، {toPersianDigits('5')} بازگشت مأموریت. اگر در دستگاه شما کلیدهای تابع (F1–F4) کد متفاوتی دارند، شماره‌ها را با کاما وارد کنید. برای تکمیل کد وضعیت رکوردهای قدیمی، یک بار دوباره همگام‌سازی یا فایل <span className="font-mono">attlog.dat / backupdata.dat</span> را وارد کنید (بدون ایجاد رکورد تکراری).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="map-leave-out" className="block text-[11px] font-medium text-slate-700 mb-1">
                  کد خروج مرخصی
                </label>
                <input
                  id="map-leave-out"
                  type="text"
                  dir="ltr"
                  value={leaveOutCodes}
                  onChange={(e) => setLeaveOutCodes(e.target.value)}
                  placeholder="2"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="map-leave-in" className="block text-[11px] font-medium text-slate-700 mb-1">
                  کد ورود مرخصی
                </label>
                <input
                  id="map-leave-in"
                  type="text"
                  dir="ltr"
                  value={leaveInCodes}
                  onChange={(e) => setLeaveInCodes(e.target.value)}
                  placeholder="3"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="map-mission-out" className="block text-[11px] font-medium text-slate-700 mb-1">
                  کد مأموریت / خروج
                </label>
                <input
                  id="map-mission-out"
                  type="text"
                  dir="ltr"
                  value={missionOutCodes}
                  onChange={(e) => setMissionOutCodes(e.target.value)}
                  placeholder="4"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="map-mission-in" className="block text-[11px] font-medium text-slate-700 mb-1">
                  کد بازگشت مأموریت
                </label>
                <input
                  id="map-mission-in"
                  type="text"
                  dir="ltr"
                  value={missionInCodes}
                  onChange={(e) => setMissionInCodes(e.target.value)}
                  placeholder="5"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || syncing}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
            >
              ذخیره تنظیمات
            </button>
            <button
              type="button"
              disabled={syncing || testingConn}
              onClick={handleSync}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'در حال دریافت از دستگاه...' : 'اتصال و دریافت اطلاعات از دستگاه'}
            </button>
            <button
              type="button"
              disabled={syncing || testingConn}
              onClick={handleTestConnection}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-60 transition-colors"
            >
              <Activity className={`h-4 w-4 ${testingConn ? 'animate-pulse' : ''}`} />
              {testingConn ? 'در حال تست کیفیت اتصال...' : 'تست کیفیت اتصال دستگاه'}
            </button>
          </div>

          {statusText && (
            <div className={`p-3.5 rounded-lg border text-xs leading-6 ${statusTone}`}>
              {toPersianDigits(statusText)}
            </div>
          )}
        </form>
      </section>

      {/* USB Attlog File Import */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <HardDriveUpload className="h-5 w-5 text-blue-700" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">ورود فایل فلش مموری یا بکاپ دستگاه</h2>
            <p className="text-xs text-slate-500">
              پشتیبانی از <span className="font-mono">attlog.dat</span>،{' '}
              <span className="font-mono">backupdata.dat</span>،{' '}
              <span className="font-mono">.txt</span> و <span className="font-mono">.csv</span>
            </p>
          </div>
        </div>

        <div className="p-6 border border-dashed border-slate-300 rounded-xl bg-slate-50 text-center space-y-3">
          <Upload className="h-7 w-7 text-slate-400 mx-auto" />
          <p className="text-xs text-slate-600 leading-6">
            فایل تخلیه‌شده یا فایل بکاپ (<span className="font-mono">backupdata.dat</span>) دستگاه
            ST-Face 130 را انتخاب کنید تا پرسنل و ترددها به‌صورت خودکار وارد سامانه شوند.
          </p>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeDeletedBackup}
              onChange={(e) => setIncludeDeletedBackup(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>بازیابی ترددهای حذف‌شده از صفحات خالی فایل بکاپ (در صورت وجود)</span>
          </label>
          <input
            ref={fileRef}
            type="file"
            accept=".dat,.txt,.csv,.bak"
            onChange={handleFileChange}
            className="hidden"
            id="usb-attlog-input"
          />
          <div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <Upload className="h-4 w-4" />
              انتخاب فایل تردد یا بکاپ
            </button>
          </div>
        </div>

        {importMsg && (
          <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
            {importMsg}
          </div>
        )}
      </section>

      {/* Data Reset */}
      <section className="bg-white border border-rose-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <RotateCcw className="h-5 w-5 text-rose-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">بازگشت به حالت خام</h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-5">
              حذف تمام پرسنل، گروه‌ها، شیفت‌ها، ترددها، مرخصی‌ها و تعطیلات ثبت‌شده در سامانه
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRequestReset}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-4 w-4" />
          پاک‌سازی کامل
        </button>
      </section>
    </div>
  );
}
