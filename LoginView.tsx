import { Eye, EyeOff, Lock, LogIn, ShieldCheck, User, UserPlus } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api } from '../lib/api';
import { PublicUser } from '../lib/types';
import { APP_VERSION_LABEL } from '../lib/version';

interface LoginViewProps {
  needsSetup: boolean;
  onAuthenticated: (token: string, user: PublicUser) => void;
}

export function LoginView({ needsSetup, onAuthenticated }: LoginViewProps) {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [displayName, setDisplayName] = useState(needsSetup ? 'مدیر سیستم' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('نام کاربری و رمز عبور را وارد کنید.');
      return;
    }
    if (needsSetup) {
      if (password.length < 6) {
        setError('رمز عبور باید حداقل ۶ کاراکتر باشد.');
        return;
      }
      if (password !== confirmPassword) {
        setError('تکرار رمز عبور با رمز اصلی مطابقت ندارد.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (needsSetup) {
        const res = await api.authSetup({
          username: username.trim().toLowerCase(),
          display_name: displayName.trim() || 'مدیر سیستم',
          password,
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await api.authLogin({
          username: username.trim().toLowerCase(),
          password,
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود به سامانه انجام نشد.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-7 bg-slate-900 text-white text-center space-y-2 border-b border-slate-800">
          <div className="h-12 w-12 rounded-2xl bg-blue-700 flex items-center justify-center mx-auto shadow-lg">
            {needsSetup ? (
              <ShieldCheck className="h-6 w-6 text-white" />
            ) : (
              <Lock className="h-6 w-6 text-white" />
            )}
          </div>
          <p className="text-xs text-slate-300 pt-1">
            {needsSetup
              ? 'راه‌اندازی اولیه حساب مدیر سیستم (ادمین)'
              : 'برای دسترسی به داشبورد، وارد حساب کاربری خود شوید'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {needsSetup && (
            <div className="px-3.5 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-5">
              این اولین اجرای سامانه است. یک نام کاربری و رمز عبور برای حساب مدیر سیستم تعریف کنید تا دسترسی سایر کاربران را مدیریت نمایید.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="login-username" className="block text-xs font-medium text-slate-700 mb-1.5">
              نام کاربری (انگلیسی)
            </label>
            <div className="relative">
              <User className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-username"
                type="text"
                dir="ltr"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full pr-9 pl-3 py-2.5 text-sm text-left font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label htmlFor="login-display" className="block text-xs font-medium text-slate-700 mb-1.5">
                نام نمایشی مدیر
              </label>
              <input
                id="login-display"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مدیر سیستم"
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
              رمز عبور
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={needsSetup ? 'حداقل ۶ کاراکتر' : '••••••••'}
                className="w-full pr-9 pl-10 py-2.5 text-sm text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {needsSetup && (
            <div>
              <label htmlFor="login-confirm" className="block text-xs font-medium text-slate-700 mb-1.5">
                تکرار رمز عبور
              </label>
              <input
                id="login-confirm"
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="تکرار رمز عبور"
                className="w-full px-3 py-2.5 text-sm text-left bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
          >
            {needsSetup ? <UserPlus className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
            {submitting
              ? 'در حال بررسی...'
              : needsSetup
              ? 'ساخت حساب مدیر و ورود به سامانه'
              : 'ورود به سامانه'}
          </button>
          <div className="pt-2 text-center space-y-1">
            <div className="text-[11px] text-slate-400 tabular-nums">{APP_VERSION_LABEL}</div>
            <div>
              <button
                type="button"
                onClick={() => setShowSupport((prev) => !prev)}
                aria-expanded={showSupport}
                className="text-[11px] text-slate-400 hover:text-blue-700 underline-offset-4 hover:underline transition-colors cursor-pointer"
              >
                پشتیبانی
              </button>
            </div>
            {showSupport && (
              <div className="mt-1 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 inline-block">
                فناوری کلاله (<span dir="ltr" className="tabular-nums">09117504349</span> - عباسی)
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
