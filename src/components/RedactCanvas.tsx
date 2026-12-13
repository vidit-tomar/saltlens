import { ArrowLeft, Eraser, Move, RotateCcw, ScanSearch, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtractResponse, ExtractedMedicineItem } from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';
import {
  burnRedactionsToJpeg,
  loadAndSanitizeImage,
  type RedactionBox,
  type RedactionStroke,
} from '../lib/imagePrep.ts';
import { loadTurnstileScript } from '../lib/turnstileClient.ts';

interface RedactCanvasProps {
  file: File;
  turnstileSiteKey: string;
  localMode: boolean;
  onExtracted: (items: ExtractedMedicineItem[]) => void;
  onBack: () => void;
}

type ToolMode = 'box' | 'draw';
type DragMode = 'move' | 'resize' | 'draw' | null;

const HANDLE_RADIUS = 18;

export function RedactCanvas({
  file,
  turnstileSiteKey,
  localMode,
  onExtracted,
  onBack,
}: RedactCanvasProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sanitizedRef = useRef<HTMLCanvasElement | null>(null);
  const turnstileRef = useRef<HTMLDivElement | null>(null);

  const [dims, setDims] = useState<{ width: number; height: number } | null>(null);
  const [toolMode, setToolMode] = useState<ToolMode>('box');
  const [box, setBox] = useState<RedactionBox>({ x: 0, y: 0, w: 300, h: 100 });
  const [strokes, setStrokes] = useState<RedactionStroke[]>([]);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    originBox: RedactionBox;
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    originBox: { x: 0, y: 0, w: 300, h: 100 },
  });

  useEffect(() => {
    let cancelled = false;
    setError(null);
    loadAndSanitizeImage(file)
      .then((res) => {
        if (cancelled) return;
        sanitizedRef.current = res.canvas;
        setDims({ width: res.width, height: res.height });
        setBox({
          x: 0,
          y: 0,
          w: res.width,
          h: Math.max(48, Math.round(res.height * 0.25)),
        });
        setStrokes([]);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t.redact.errorGeneric);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [file, t.redact.errorGeneric]);

  useEffect(() => {
    if (localMode || !turnstileSiteKey || !turnstileRef.current) {
      return;
    }
    let widgetId: string | undefined;
    let cancelled = false;
    loadTurnstileScript()
      .then((api) => {
        if (cancelled || !turnstileRef.current) return;
        turnstileRef.current.innerHTML = '';
        widgetId = api.render(turnstileRef.current, {
          sitekey: turnstileSiteKey,
          callback: (token) => setTurnstileToken(token),
          'expired-callback': () => setTurnstileToken(''),
          'error-callback': () => setTurnstileToken(''),
        });
      })
      .catch(() => {
        // Turnstile widget load failure handled gracefully on submit.
      });

    return () => {
      cancelled = true;
      if (widgetId && window.turnstile?.remove) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [localMode, turnstileSiteKey]);

  const redrawPreview = useCallback(() => {
    const canvas = canvasRef.current;
    const src = sanitizedRef.current;
    if (!canvas || !src || !dims) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, dims.width, dims.height);
    ctx.drawImage(src, 0, 0);

    // Opaque black blackout rectangle
    ctx.fillStyle = '#000000';
    ctx.fillRect(box.x, box.y, box.w, box.h);

    // Freehand blackout strokes
    ctx.strokeStyle = '#000000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokes) {
      if (stroke.points.length === 0) continue;
      ctx.lineWidth = stroke.radius * 2;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      if (stroke.points.length === 1) {
        ctx.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1);
      } else {
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
      }
      ctx.stroke();
    }

    // Visual guide border & resize grip (not burned into JPEG export)
    ctx.save();
    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(box.x + 1.5, box.y + 1.5, Math.max(0, box.w - 3), Math.max(0, box.h - 3));
    ctx.setLineDash([]);

    const handleSize = Math.max(18, Math.round(dims.width * 0.032));
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(box.x + box.w - handleSize, box.y + box.h - handleSize, handleSize, handleSize);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${Math.max(12, Math.round(dims.width * 0.022))}px system-ui, sans-serif`;
    ctx.fillText(t.redact.hintBanner, Math.max(10, box.x + 12), Math.max(24, box.y + 26));
    ctx.restore();
  }, [box, dims, strokes, t.redact.hintBanner]);

  useEffect(() => {
    redrawPreview();
  }, [redrawPreview]);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * scaleY)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dims || !canvasRef.current) return;
    canvasRef.current.setPointerCapture(e.pointerId);
    const pt = toCanvasCoords(e);

    if (toolMode === 'draw') {
      dragStateRef.current = {
        mode: 'draw',
        startX: pt.x,
        startY: pt.y,
        originBox: box,
      };
      const radius = Math.max(10, Math.round(dims.width * 0.02));
      setStrokes((prev) => [...prev, { points: [pt], radius }]);
      return;
    }

    const nearCorner =
      Math.abs(pt.x - (box.x + box.w)) <= HANDLE_RADIUS * 2 &&
      Math.abs(pt.y - (box.y + box.h)) <= HANDLE_RADIUS * 2;

    if (nearCorner) {
      dragStateRef.current = {
        mode: 'resize',
        startX: pt.x,
        startY: pt.y,
        originBox: { ...box },
      };
      return;
    }

    const insideBox =
      pt.x >= box.x && pt.x <= box.x + box.w && pt.y >= box.y && pt.y <= box.y + box.h;
    if (insideBox) {
      dragStateRef.current = {
        mode: 'move',
        startX: pt.x,
        startY: pt.y,
        originBox: { ...box },
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dims || !dragStateRef.current.mode) return;
    const pt = toCanvasCoords(e);
    const { mode, startX, startY, originBox } = dragStateRef.current;

    if (mode === 'draw') {
      setStrokes((prev) => {
        if (prev.length === 0) return prev;
        const copy = [...prev];
        const last = copy[copy.length - 1];
        copy[copy.length - 1] = { ...last, points: [...last.points, pt] };
        return copy;
      });
      return;
    }

    if (mode === 'move') {
      const dx = pt.x - startX;
      const dy = pt.y - startY;
      const nx = Math.max(0, Math.min(dims.width - originBox.w, originBox.x + dx));
      const ny = Math.max(0, Math.min(dims.height - originBox.h, originBox.y + dy));
      setBox({ ...originBox, x: nx, y: ny });
      return;
    }

    if (mode === 'resize') {
      const dx = pt.x - startX;
      const dy = pt.y - startY;
      const nw = Math.max(40, Math.min(dims.width - originBox.x, originBox.w + dx));
      const nh = Math.max(32, Math.min(dims.height - originBox.y, originBox.h + dy));
      setBox({ ...originBox, w: nw, h: nh });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current.mode = null;
  };

  const handleReset = () => {
    if (!dims) return;
    setBox({ x: 0, y: 0, w: dims.width, h: Math.max(48, Math.round(dims.height * 0.25)) });
    setStrokes([]);
  };

  const handleScan = async () => {
    if (!sanitizedRef.current || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const { base64 } = burnRedactionsToJpeg(sanitizedRef.current, [box], strokes);
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: 'image/jpeg',
          turnstileToken: turnstileToken || undefined,
        }),
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error ?? t.redact.errorGeneric);
      }
      const data = (await res.json()) as ExtractResponse;
      onExtracted(data.items ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t.redact.errorGeneric);
    } finally {
      setSubmitting(false);
    }
  };

  const needsTurnstile = !localMode && Boolean(turnstileSiteKey) && !turnstileToken;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t.app.back}</span>
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <h2 className="text-lg font-bold text-slate-900">{t.redact.title}</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.redact.subtitle}</p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setToolMode('box')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              toolMode === 'box'
                ? 'bg-[#0F766E] text-white'
                : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            <Move className="h-3.5 w-3.5" />
            <span>{t.redact.modeBox}</span>
          </button>
          <button
            type="button"
            onClick={() => setToolMode('draw')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              toolMode === 'draw'
                ? 'bg-[#0F766E] text-white'
                : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>{t.redact.modeDraw}</span>
          </button>
          <button
            type="button"
            disabled={strokes.length === 0}
            onClick={() => setStrokes((prev) => prev.slice(0, -1))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>{t.redact.undoStroke}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.redact.reset}</span>
          </button>
        </div>

        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
          {dims && (
            <canvas
              ref={canvasRef}
              width={dims.width}
              height={dims.height}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              style={{ touchAction: 'none' }}
              className="mx-auto block max-h-[60vh] w-auto max-w-full cursor-crosshair"
            />
          )}
        </div>

        {!localMode && turnstileSiteKey && (
          <div className="mt-3 flex flex-col items-center gap-1">
            <div ref={turnstileRef} />
            {needsTurnstile && (
              <p className="text-xs text-slate-500">{t.redact.turnstileWaiting}</p>
            )}
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={!dims || submitting || needsTurnstile}
          onClick={handleScan}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 py-3 text-sm font-semibold text-white hover:bg-[#0D655E] disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          <ScanSearch className="h-4 w-4" />
          <span>{submitting ? t.redact.scanning : t.redact.scanCta}</span>
        </button>
      </section>
    </div>
  );
}
