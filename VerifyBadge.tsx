import { CreditCard, Fingerprint, Hand, KeyRound, PenLine, ScanFace } from 'lucide-react';

interface VerifyBadgeProps {
  method: string;
  compact?: boolean;
}

const METHOD_STYLES: Record<string, string> = {
  'چهره': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'اثر انگشت': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'کارت': 'bg-sky-50 text-sky-700 border-sky-200',
  'رمز عبور': 'bg-amber-50 text-amber-800 border-amber-200',
  'کف دست': 'bg-teal-50 text-teal-700 border-teal-200',
  'دستی': 'bg-slate-100 text-slate-700 border-slate-300',
};

function VerifyIcon({ method, className }: { method: string; className: string }) {
  if (method === 'چهره') return <ScanFace className={className} />;
  if (method === 'اثر انگشت') return <Fingerprint className={className} />;
  if (method === 'کارت') return <CreditCard className={className} />;
  if (method === 'رمز عبور') return <KeyRound className={className} />;
  if (method === 'کف دست') return <Hand className={className} />;
  if (method === 'دستی') return <PenLine className={className} />;
  return null;
}

export function VerifyBadge({ method, compact = false }: VerifyBadgeProps) {
  if (!method || method === '—' || method === 'نامشخص') {
    return method ? (
      <span className="text-[10px] text-slate-400">{method}</span>
    ) : null;
  }

  const style = METHOD_STYLES[method] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`verify-badge inline-flex items-center gap-1 border rounded whitespace-nowrap leading-none ${style} ${
        compact ? 'px-1.5 py-0.5 text-[10px] font-medium' : 'px-2 py-1 text-[11px] font-medium'
      }`}
    >
      <VerifyIcon method={method} className={compact ? 'h-2.5 w-2.5 shrink-0' : 'h-3 w-3 shrink-0'} />
      <span>{method}</span>
    </span>
  );
}
