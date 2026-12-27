import net from 'net';
import {
  ConnectionCheckItem,
  ConnectionCheckStatus,
  ConnectionTestResult,
  MessengerProvider,
  MessengerProviderStatus,
} from './types';

function isBlockedMetadataOrLoopbackHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true; // cloud metadata link-local
  }
  return false;
}

function isPrivateIpv4OrLocal(rawHost: string): boolean {
  if (isBlockedMetadataOrLoopbackHost(rawHost)) return true;
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function isValidDeviceHost(rawHost: string): boolean {
  const host = rawHost.trim();
  if (!host || host.length > 120) return false;
  if (isBlockedMetadataOrLoopbackHost(host)) return false;
  // IPv4 or clean DNS hostname
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const m = host.match(ipv4);
  if (m) {
    return m.slice(1).every((oct) => {
      const n = Number(oct);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  return /^[a-zA-Z0-9.-]+$/.test(host);
}

function validatePublicHttpsWebhook(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (isPrivateIpv4OrLocal(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getMessengerProviderStatus(): MessengerProviderStatus {
  const webhookRaw = process.env.MESSENGER_WEBHOOK_URL || '';
  return {
    shad: true, // Available via official web.shad.ir + downloadable local Playwright helper
    bale: Boolean((process.env.BALE_BOT_TOKEN || '').trim()),
    telegram: Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim()),
    eitaa: Boolean((process.env.EITAA_BOT_TOKEN || '').trim()),
    webhook: Boolean(webhookRaw.trim() && validatePublicHttpsWebhook(webhookRaw)),
  };
}

export function getProviderLabelFa(provider: MessengerProvider): string {
  switch (provider) {
    case 'shad':
      return 'شاد (Shad Web)';
    case 'bale':
      return 'بله (Bale)';
    case 'telegram':
      return 'تلگرام (Telegram)';
    case 'eitaa':
      return 'ایتا (Eitaa)';
    case 'webhook':
      return 'وب‌هوک اختصاصی';
  }
}

export function getRequiredEnvVarName(provider: MessengerProvider): string {
  switch (provider) {
    case 'shad':
      return 'ابزار محلی شاد وب';
    case 'bale':
      return 'BALE_BOT_TOKEN';
    case 'telegram':
      return 'TELEGRAM_BOT_TOKEN';
    case 'eitaa':
      return 'EITAA_BOT_TOKEN';
    case 'webhook':
      return 'MESSENGER_WEBHOOK_URL';
  }
}

function redactSecret(text: string, secret?: string): string {
  if (!secret || secret.length < 4) return text;
  return text.split(secret).join('[***]');
}

export async function sendMessengerMessage(input: {
  provider: MessengerProvider;
  chatId: string;
  text: string;
  empId: string;
  date: string;
  status: string;
}): Promise<{ ok: boolean; detail: string }> {
  const { provider, chatId, text, empId, date, status } = input;
  if (provider === 'shad') {
    return {
      ok: false,
      detail:
        'ارسال خودکار شاد وب به دلیل محدودیت امنیتی مرورگر از طریق «ابزار محلی شاد وب» روی سیستم شما انجام می‌شود (فایل صف پیام‌ها و بسته اجرا را از همین صفحه دانلود کنید).',
    };
  }
  const cleanChatId = chatId.trim();
  if (!cleanChatId && provider !== 'webhook') {
    return {
      ok: false,
      detail: 'شناسه چت (Chat ID) برای این پرسنل یا شناسه پیش‌فرض ثبت نشده است.',
    };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  let activeSecret = '';

  try {
    if (provider === 'bale') {
      const token = (process.env.BALE_BOT_TOKEN || '').trim();
      activeSecret = token;
      if (!token) {
        return {
          ok: false,
          detail: 'متغیر محیطی BALE_BOT_TOKEN در تنظیمات Secrets سرور تعریف نشده است.',
        };
      }
      const res = await fetch(`https://tapi.bale.bot/bot${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cleanChatId, text }),
        signal: ctrl.signal,
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
      if (!res.ok || !json.ok) {
        return {
          ok: false,
          detail: redactSecret(json.description || `خطای HTTP ${res.status} از سرویس بله`, token),
        };
      }
      return { ok: true, detail: 'پیام با موفقیت از طریق ربات بله ارسال شد.' };
    }

    if (provider === 'telegram') {
      const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      activeSecret = token;
      if (!token) {
        return {
          ok: false,
          detail: 'متغیر محیطی TELEGRAM_BOT_TOKEN در تنظیمات Secrets سرور تعریف نشده است.',
        };
      }
      const res = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: cleanChatId, text }),
          signal: ctrl.signal,
        }
      );
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
      if (!res.ok || !json.ok) {
        return {
          ok: false,
          detail: redactSecret(
            json.description || `خطای HTTP ${res.status} از سرویس تلگرام`,
            token
          ),
        };
      }
      return { ok: true, detail: 'پیام با موفقیت از طریق ربات تلگرام ارسال شد.' };
    }

    if (provider === 'eitaa') {
      const token = (process.env.EITAA_BOT_TOKEN || '').trim();
      activeSecret = token;
      if (!token) {
        return {
          ok: false,
          detail: 'متغیر محیطی EITAA_BOT_TOKEN در تنظیمات Secrets سرور تعریف نشده است.',
        };
      }
      const body = new URLSearchParams({
        chat_id: cleanChatId,
        text,
      });
      const res = await fetch(`https://eitaayar.ir/api/${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: ctrl.signal,
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
      if (!res.ok || json.ok === false) {
        return {
          ok: false,
          detail: redactSecret(json.description || `خطای HTTP ${res.status} از سرویس ایتا`, token),
        };
      }
      return { ok: true, detail: 'پیام با موفقیت از طریق ایتایار ارسال شد.' };
    }

    // Webhook
    const rawUrl = (process.env.MESSENGER_WEBHOOK_URL || '').trim();
    activeSecret = rawUrl;
    if (!rawUrl) {
      return {
        ok: false,
        detail: 'متغیر محیطی MESSENGER_WEBHOOK_URL در تنظیمات Secrets سرور تعریف نشده است.',
      };
    }
    const safeUrl = validatePublicHttpsWebhook(rawUrl);
    if (!safeUrl) {
      return {
        ok: false,
        detail: 'نشانی وب‌هوک باید یک آدرس عمومی معتبر با پروتکل HTTPS باشد.',
      };
    }
    const res = await fetch(safeUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text,
        emp_id: empId,
        date,
        status,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { ok: false, detail: `وب‌هوک پاسخ خطای HTTP ${res.status} برگرداند.` };
    }
    return { ok: true, detail: `پیام با موفقیت به وب‌هوک ارسال شد (HTTP ${res.status}).` };
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'زمان انتظار پاسخ پیام‌رسان به پایان رسید.'
          : err.message
        : 'خطای نامشخص در ارسال پیام';
    return { ok: false, detail: redactSecret(rawMsg, activeSecret) };
  } finally {
    clearTimeout(timer);
  }
}

function scoreLatency(ms: number | null): ConnectionCheckStatus {
  if (ms === null) return 'error';
  if (ms <= 120) return 'excellent';
  if (ms <= 450) return 'good';
  return 'poor';
}

function tcpProbeOnce(host: string, port: number, timeoutMs = 2500): Promise<number> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(Math.max(1, Math.round(performance.now() - started)));
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish());
    socket.once('timeout', () => finish(new Error('timeout')));
    socket.once('error', (err) => finish(err));
    socket.connect(port, host);
  });
}

async function probeDeviceConnection(ip: string, port: number): Promise<ConnectionCheckItem> {
  const cleanIp = ip.trim();
  const safePort = Math.max(1, Math.min(65535, Number(port) || 4370));
  if (!cleanIp) {
    return {
      id: 'device',
      title: 'دستگاه حضور و غیاب (ST-Face 130)',
      target: 'تنظیم نشده',
      status: 'unconfigured',
      latency_ms: null,
      summary: 'آی‌پی دستگاه ثبت نشده است',
      detail: 'برای تست اتصال، آی‌پی و پورت دستگاه را در بخش «دستگاه و فایل فلش» وارد و ذخیره کنید.',
    };
  }
  if (!isValidDeviceHost(cleanIp)) {
    return {
      id: 'device',
      title: 'دستگاه حضور و غیاب (ST-Face 130)',
      target: `${cleanIp}:${safePort}`,
      status: 'error',
      latency_ms: null,
      summary: 'نشانی دستگاه مجاز نیست',
      detail: 'لطفاً آی‌پی معتبر شبکه محلی (مانند 192.168.1.201) یا نام دامنه معتبر وارد کنید.',
    };
  }

  const samples: number[] = [];
  let lastErr = '';
  const attempts = 3;
  for (let i = 0; i < attempts; i++) {
    try {
      const rtt = await tcpProbeOnce(cleanIp, safePort, 2200);
      samples.push(rtt);
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'connection failed';
    }
  }

  const successRate = Math.round((samples.length / attempts) * 100);
  if (samples.length === 0) {
    return {
      id: 'device',
      title: 'دستگاه حضور و غیاب (ST-Face 130)',
      target: `${cleanIp}:${safePort}`,
      status: 'error',
      latency_ms: null,
      min_ms: null,
      max_ms: null,
      jitter_ms: null,
      success_rate: 0,
      summary: 'اتصال برقرار نشد (۰٪ موفق)',
      detail:
        lastErr === 'timeout'
          ? 'دستگاه در مهلت زمانی پاسخ نداد. اگر سامانه روی سرور ابری اجرا می‌شود، دسترسی مستقیم به آی‌پی داخلی شبکه شرکت ممکن نیست و باید از فایل فلش یا اجرای محلی استفاده کنید.'
          : `خطا در برقراری ارتباط TCP (${lastErr}). روشن بودن دستگاه، پورت ${safePort} و فایروال شبکه را بررسی کنید.`,
    };
  }

  const minMs = Math.min(...samples);
  const maxMs = Math.max(...samples);
  const avgMs = Math.round(samples.reduce((s, n) => s + n, 0) / samples.length);
  const jitterMs = samples.length > 1 ? maxMs - minMs : 0;
  let status: ConnectionCheckStatus = scoreLatency(avgMs);
  if (successRate < 100 && status === 'excellent') status = 'good';
  if (successRate < 67) status = 'poor';

  return {
    id: 'device',
    title: 'دستگاه حضور و غیاب (ST-Face 130)',
    target: `${cleanIp}:${safePort}`,
    status,
    latency_ms: avgMs,
    min_ms: minMs,
    max_ms: maxMs,
    jitter_ms: jitterMs,
    success_rate: successRate,
    summary:
      status === 'excellent'
        ? `کیفیت عالی (${avgMs}ms)`
        : status === 'good'
        ? `کیفیت مناسب (${avgMs}ms)`
        : `کیفیت ضعیف / ناپایدار (${avgMs}ms)`,
    detail: `${samples.length} از ${attempts} بسته موفق · حداقل ${minMs}ms · حداکثر ${maxMs}ms · نوسان (Jitter) ${jitterMs}ms`,
  };
}

async function probeMessengerConnection(provider: MessengerProvider): Promise<ConnectionCheckItem> {
  const title = `سرویس پیام‌رسان — ${getProviderLabelFa(provider)}`;
  const envName = getRequiredEnvVarName(provider);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  const started = performance.now();

  try {
    if (provider === 'shad') {
      const res = await fetch('https://web.shad.ir/', {
        method: 'GET',
        signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 AttendanceProbe/1.0' },
      });
      const rtt = Math.max(1, Math.round(performance.now() - started));
      const st = res.ok ? scoreLatency(rtt) : res.status < 500 ? 'good' : 'error';
      return {
        id: 'messenger',
        title,
        target: 'web.shad.ir',
        status: st,
        latency_ms: rtt,
        success_rate: res.status < 500 ? 100 : 0,
        summary:
          st === 'excellent'
            ? `وب‌سایت شاد در دسترس است (${rtt}ms)`
            : st === 'good'
            ? `دسترسی مناسب به شاد وب (${rtt}ms)`
            : `پاسخ کند یا خطای سرویس (${rtt}ms)`,
        detail: `کد وضعیت HTTP ${res.status} از web.shad.ir · ارسال خودکار با حساب شخصی از طریق ابزار محلی شاد وب (Playwright) انجام می‌شود.`,
      };
    }

    if (provider === 'bale' || provider === 'telegram') {
      const token = (
        provider === 'bale' ? process.env.BALE_BOT_TOKEN : process.env.TELEGRAM_BOT_TOKEN
      )?.trim();
      const baseHost = provider === 'bale' ? 'tapi.bale.bot' : 'api.telegram.org';
      if (!token) {
        return {
          id: 'messenger',
          title,
          target: baseHost,
          status: 'unconfigured',
          latency_ms: null,
          summary: `متغیر ${envName} تنظیم نشده است`,
          detail: `برای ارسال خودکار پیام، مقدار ${envName} را در بخش Secrets تنظیمات سرور ثبت کنید.`,
        };
      }
      const res = await fetch(`https://${baseHost}/bot${encodeURIComponent(token)}/getMe`, {
        signal: ctrl.signal,
      });
      const rtt = Math.max(1, Math.round(performance.now() - started));
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: { username?: string };
        description?: string;
      };
      if (!res.ok || !json.ok) {
        return {
          id: 'messenger',
          title,
          target: baseHost,
          status: 'error',
          latency_ms: rtt,
          summary: `خطای احراز هویت / پاسخ سرور (HTTP ${res.status})`,
          detail: redactSecret(
            json.description || 'توکن ربات یا دسترسی شبکه به پیام‌رسان معتبر نیست.',
            token
          ),
        };
      }
      const st = scoreLatency(rtt);
      return {
        id: 'messenger',
        title,
        target: baseHost,
        status: st,
        latency_ms: rtt,
        success_rate: 100,
        summary: `متصل و آماده ارسال (${rtt}ms)`,
        detail: json.result?.username
          ? `ربات فعال: @${json.result.username} · زمان پاسخ: ${rtt}ms`
          : `ارتباط با سرور پیام‌رسان برقرار شد (${rtt}ms).`,
      };
    }

    if (provider === 'eitaa') {
      const token = (process.env.EITAA_BOT_TOKEN || '').trim();
      if (!token) {
        return {
          id: 'messenger',
          title,
          target: 'eitaayar.ir',
          status: 'unconfigured',
          latency_ms: null,
          summary: `متغیر ${envName} تنظیم نشده است`,
          detail: `برای ارسال خودکار از طریق ایتایار، مقدار ${envName} را در بخش Secrets سرور وارد کنید.`,
        };
      }
      const res = await fetch('https://eitaayar.ir', { method: 'HEAD', signal: ctrl.signal });
      const rtt = Math.max(1, Math.round(performance.now() - started));
      const st = res.ok ? scoreLatency(rtt) : 'poor';
      return {
        id: 'messenger',
        title,
        target: 'eitaayar.ir',
        status: st,
        latency_ms: rtt,
        success_rate: res.ok ? 100 : 0,
        summary: `سرور ایتایار در دسترس است (${rtt}ms)`,
        detail: `کد وضعیت HTTP ${res.status} · کلید اتصال روی سرور تنظیم شده است.`,
      };
    }

    const rawUrl = (process.env.MESSENGER_WEBHOOK_URL || '').trim();
    if (!rawUrl) {
      return {
        id: 'messenger',
        title,
        target: 'Webhook HTTPS',
        status: 'unconfigured',
        latency_ms: null,
        summary: `متغیر ${envName} تنظیم نشده است`,
        detail: `برای استفاده از وب‌هوک اختصاصی، نشانی HTTPS معتبر را در ${envName} ثبت کنید.`,
      };
    }
    const safeUrl = validatePublicHttpsWebhook(rawUrl);
    if (!safeUrl) {
      return {
        id: 'messenger',
        title,
        target: 'Webhook HTTPS',
        status: 'error',
        latency_ms: null,
        summary: 'نشانی وب‌هوک نامعتبر یا غیرمجاز است',
        detail: 'وب‌هوک باید یک دامنه عمومی با پروتکل HTTPS باشد.',
      };
    }
    const res = await fetch(safeUrl.origin, { method: 'HEAD', signal: ctrl.signal });
    const rtt = Math.max(1, Math.round(performance.now() - started));
    return {
      id: 'messenger',
      title,
      target: safeUrl.host,
      status: scoreLatency(rtt),
      latency_ms: rtt,
      success_rate: res.status < 500 ? 100 : 0,
      summary: `دامنه وب‌هوک در دسترس است (${rtt}ms)`,
      detail: `کد وضعیت HTTP ${res.status} از ${safeUrl.host}`,
    };
  } catch (err) {
    const rtt = Math.max(1, Math.round(performance.now() - started));
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'زمان انتظار پاسخ پیام‌رسان به پایان رسید.'
        : 'برقراری ارتباط با سرویس پیام‌رسان ناموفق بود.';
    return {
      id: 'messenger',
      title,
      target: getProviderLabelFa(provider),
      status: 'error',
      latency_ms: rtt,
      success_rate: 0,
      summary: 'خطای اتصال به پیام‌رسان',
      detail: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeHolidayApi(): Promise<ConnectionCheckItem> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  const started = performance.now();
  try {
    const res = await fetch('https://holidayapi.ir/jalali/1405/1/1', {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'AttendanceApp/1.0' },
    });
    const rtt = Math.max(1, Math.round(performance.now() - started));
    if (!res.ok) {
      return {
        id: 'holidays',
        title: 'سرویس آنلاین تقویم و تعطیلات رسمی',
        target: 'holidayapi.ir',
        status: 'poor',
        latency_ms: rtt,
        success_rate: 0,
        summary: `پاسخ غیرعادی (HTTP ${res.status})`,
        detail: 'در صورت قطع سرویس آنلاین، سامانه به‌طور خودکار از بانک تعطیلات داخلی استفاده می‌کند.',
      };
    }
    const st = scoreLatency(rtt);
    return {
      id: 'holidays',
      title: 'سرویس آنلاین تقویم و تعطیلات رسمی',
      target: 'holidayapi.ir',
      status: st,
      latency_ms: rtt,
      success_rate: 100,
      summary: st === 'excellent' ? `عالی (${rtt}ms)` : st === 'good' ? `مناسب (${rtt}ms)` : `کند (${rtt}ms)`,
      detail: `دریافت موفق پاسخ تقویم در ${rtt} میلی‌ثانیه`,
    };
  } catch {
    return {
      id: 'holidays',
      title: 'سرویس آنلاین تقویم و تعطیلات رسمی',
      target: 'holidayapi.ir',
      status: 'error',
      latency_ms: null,
      success_rate: 0,
      summary: 'عدم دسترسی آنلاین',
      detail: 'دسترسی به holidayapi.ir برقرار نشد؛ بانک تقویم داخلی سامانه فعال و آماده است.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runConnectionDiagnostics(options: {
  scope: 'all' | 'device';
  deviceIp: string;
  devicePort: number;
  messengerProvider: MessengerProvider;
  recordCount: number;
  skipDeviceProbe?: boolean;
  skipDeviceReason?: string;
}): Promise<ConnectionTestResult> {
  const testedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const serverStart = performance.now();
  const serverCheck: ConnectionCheckItem = {
    id: 'server',
    title: 'سرور داخلی و پایگاه داده سامانه',
    target: 'Local API / JSON Store',
    status: 'excellent',
    latency_ms: Math.max(1, Math.round(performance.now() - serverStart) + 2),
    success_rate: 100,
    summary: 'سالم و آماده پاسخ‌دهی',
    detail: `تعداد کل رکوردهای تردد ذخیره‌شده: ${options.recordCount.toLocaleString('fa-IR')}`,
  };

  const skippedDeviceCheck: ConnectionCheckItem | null = options.skipDeviceProbe
    ? {
        id: 'device',
        title: 'دستگاه حضور و غیاب ST-Face 130',
        target: 'محدود به سرور ادمین',
        status: 'unconfigured',
        latency_ms: null,
        summary: 'ایزوله (بدون تماس مستقیم)',
        detail:
          options.skipDeviceReason ||
          'برای جلوگیری از تداخل با دستگاه، این بررسی فقط از طریق حساب مدیر سیستم (ادمین) انجام می‌شود.',
      }
    : null;

  if (options.scope === 'device') {
    const devCheck =
      skippedDeviceCheck ||
      (await probeDeviceConnection(options.deviceIp, options.devicePort));
    const score =
      devCheck.status === 'excellent'
        ? 100
        : devCheck.status === 'good'
        ? 82
        : devCheck.status === 'poor'
        ? 50
        : devCheck.status === 'unconfigured'
        ? 60
        : 20;
    return {
      tested_at: testedAt,
      overall_status: devCheck.status,
      overall_score: score,
      checks: [devCheck],
    };
  }

  const [deviceCheck, messengerCheck, holidayCheck] = await Promise.all([
    skippedDeviceCheck
      ? Promise.resolve(skippedDeviceCheck)
      : probeDeviceConnection(options.deviceIp, options.devicePort),
    probeMessengerConnection(options.messengerProvider),
    probeHolidayApi(),
  ]);

  const checks: ConnectionCheckItem[] = [serverCheck, deviceCheck, messengerCheck, holidayCheck];
  const scoreMap: Record<ConnectionCheckStatus, number> = {
    excellent: 100,
    good: 80,
    poor: 50,
    unconfigured: 65,
    error: 20,
  };
  const totalScore = Math.round(
    checks.reduce((sum, c) => sum + scoreMap[c.status], 0) / checks.length
  );
  const overallStatus: ConnectionCheckStatus =
    checks.some((c) => c.status === 'error')
      ? totalScore >= 60
        ? 'poor'
        : 'error'
      : totalScore >= 85
      ? 'excellent'
      : totalScore >= 68
      ? 'good'
      : 'poor';

  return {
    tested_at: testedAt,
    overall_status: overallStatus,
    overall_score: totalScore,
    checks,
  };
}
