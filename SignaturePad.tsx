import { useEffect, useRef, useState } from 'react';
import { makeTypedSignaturePng } from '../lib/image-resize';

interface SignaturePadProps {
  nameHint?: string;
  onReady: (dataUrl: string | null) => void;
}

/**
 * Simple mouse / touch signature drawing pad on an HTML canvas.
 * Emits PNG data URLs (cropped/scaled compactly).
 */
export function SignaturePad({ nameHint = '', onReady }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#1e40af';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const exportDataUrl = () => {
    const c = canvasRef.current!;
    // Scale down to max width 360px for compact storage
    const out = document.createElement('canvas');
    const ratio = Math.min(1, 360 / c.width);
    out.width = Math.round(c.width * ratio);
    out.height = Math.round(c.height * ratio);
    const octx = out.getContext('2d')!;
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(c, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  };

  return (
    <div className="space-y-2">
      <div className="relative border border-slate-300 rounded-lg overflow-hidden bg-white">
        <canvas
          ref={canvasRef}
          width={600}
          height={180}
          className="w-full h-28 touch-none cursor-crosshair block"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawingRef.current = true;
            const ctx = e.currentTarget.getContext('2d')!;
            const p = getPos(e);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
          }}
          onPointerMove={(e) => {
            if (!drawingRef.current) return;
            const ctx = e.currentTarget.getContext('2d')!;
            const p = getPos(e);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            if (!hasInk) setHasInk(true);
          }}
          onPointerUp={() => {
            drawingRef.current = false;
            onReady(exportDataUrl());
          }}
          onPointerCancel={() => {
            drawingRef.current = false;
          }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">با موس یا لمس روی کادر بالا امضا بکشید.</span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              const c = canvasRef.current!;
              const ctx = c.getContext('2d')!;
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, c.width, c.height);
              setHasInk(false);
              onReady(null);
            }}
            className="px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
          >
            پاک کردن بوم
          </button>
          {nameHint && (
            <button
              type="button"
              onClick={() => {
                const url = makeTypedSignaturePng(nameHint);
                const img = new Image();
                img.onload = () => {
                  const c = canvasRef.current!;
                  const ctx = c.getContext('2d')!;
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, c.width, c.height);
                  ctx.drawImage(img, 60, 15, 480, 140);
                  setHasInk(true);
                  onReady(exportDataUrl());
                };
                img.src = url;
              }}
              className="px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer"
            >
              درج امضای تایپی ({nameHint})
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
