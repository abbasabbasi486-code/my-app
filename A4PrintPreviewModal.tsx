import { Printer, X } from 'lucide-react';
import { ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface A4PrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  orientation: 'landscape' | 'portrait';
  onOrientationChange: (o: 'landscape' | 'portrait') => void;
  /** Optional extra controls rendered in the modal toolbar (e.g. report type selector) */
  toolbarExtra?: ReactNode;
  /** Sheet inner content (rendered identically in preview and print output) */
  children: ReactNode;
}

/**
 * WYSIWYG A4 print preview with isolated print-only DOM portal and named A4 @page rules.
 * On print, everything under <body> except the print portal is hidden so no sidebar,
 * filter bar or scroll container can clip or shift the printed report.
 */
export function A4PrintPreviewModal({
  open,
  onClose,
  title,
  orientation,
  onOrientationChange,
  toolbarExtra,
  children,
}: A4PrintPreviewModalProps) {
  const [scale, setScale] = useState(0.85);

  useEffect(() => {
    if (!open) return;
    const computeScale = () => {
      const baseWidthPx = orientation === 'landscape' ? 1123 : 794;
      const available = Math.min(window.innerWidth - 48, 1360);
      setScale(Math.max(0.3, Math.min(1, available / baseWidthPx)));
    };
    computeScale();
    window.addEventListener('resize', computeScale);
    return () => window.removeEventListener('resize', computeScale);
  }, [open, orientation]);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add('a4-preview-modal-open');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('a4-preview-modal-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const sheetWidth = orientation === 'landscape' ? 1123 : 794;
  const sheetMinHeight = orientation === 'landscape' ? 794 : 1123;

  const screenModal = (
    <div className="a4-preview-screen fixed inset-0 z-[150] bg-slate-900/70 backdrop-blur-xs flex flex-col" dir="rtl">
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-2">
          <Printer className="h-4 w-4 text-blue-700" />
          <span className="text-sm font-bold text-slate-900">{title}</span>
          <span className="text-[11px] text-slate-500 hidden md:inline">— فرمت استاندارد کاغذ A4 (متناسب با چاپ و PDF)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbarExtra}
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onOrientationChange('landscape')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                orientation === 'landscape' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              افقی A4
            </button>
            <button
              type="button"
              onClick={() => onOrientationChange('portrait')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                orientation === 'portrait' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              عمودی A4
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              // Ensure print stylesheet and portal class are committed before opening dialog
              window.setTimeout(() => window.print(), 60);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            چاپ / ذخیره PDF روی A4
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پیش‌نمایش چاپ"
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
            بستن
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-200/70 flex justify-center items-start">
        <div className="shrink-0" style={{ width: sheetWidth * scale }}>
          <div
            className="a4-sheet a4-sheet-preview bg-white text-slate-900 shadow-2xl border border-slate-300"
            style={{
              width: `${sheetWidth}px`,
              minHeight: `${sheetMinHeight}px`,
              padding: '10mm',
              zoom: scale,
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );

  const printPortal = (
    <div className="a4-print-portal" dir="rtl">
      <div
        className={`a4-sheet a4-sheet-print ${orientation === 'landscape' ? 'a4-page-landscape' : 'a4-page-portrait'}`}
        dir="rtl"
      >
        {children}
      </div>
    </div>
  );

  return (
    <>
      {createPortal(screenModal, document.body)}
      {createPortal(printPortal, document.body)}
    </>
  );
}
