import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Undo2, Trash2, Eraser, Check } from 'lucide-react';
import { t } from '../i18n';

const CANVAS_W = 480;
const CANVAS_H = 360;

const PALETTE = [
  '#111312', // Ink Black
  '#52525b', // Charcoal
  '#a1a1aa', // Light Grey
  '#fef3c7', // Warm Cream
  '#78350f', // Brown
  '#f5cba7', // Tan
  '#991b1b', // Deep Crimson
  '#d64545', // Crimson
  '#f97316', // Orange
  '#e59f3c', // Ochre
  '#84cc16', // Lime
  '#22c55e', // Green
  '#14453a', // Pine
  '#2ec4b6', // Mint
  '#38bdf8', // Sky Blue
  '#2563eb', // Royal Blue
  '#9333ea', // Purple
  '#ec4899', // Pink
];

const BRUSH_SIZES = [
  { id: 'sm', size: 4, dot: 8 },
  { id: 'md', size: 10, dot: 14 },
  { id: 'lg', size: 20, dot: 22 },
];

export default function DrawingCanvas({ lang, onSubmit, autoSubmitKey, disabled }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef(null);
  const historyRef = useRef([]);
  const historyNonBlankRef = useRef([false]);
  const hasDrawnRef = useRef(false);
  const submittedRef = useRef(false);

  const [color, setColor] = useState(PALETTE[0]);
  const [isEraser, setIsEraser] = useState(false);
  const [brushSize, setBrushSize] = useState(BRUSH_SIZES[1].size);
  const [canUndo, setCanUndo] = useState(false);

  const fillWhite = useCallback((ctx) => {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.restore();
  }, []);

  const pushHistory = useCallback((isNonBlank = true) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const snap = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    historyRef.current.push(snap);
    historyNonBlankRef.current.push(Boolean(isNonBlank));
    if (historyRef.current.length > 25) {
      historyRef.current.shift();
      historyNonBlankRef.current.shift();
    }
    hasDrawnRef.current = Boolean(isNonBlank);
    setCanUndo(historyRef.current.length > 1);
  }, []);

  // Initialize crisp white canvas on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    fillWhite(ctx);
    historyRef.current = [ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)];
    historyNonBlankRef.current = [false];
    hasDrawnRef.current = false;
    submittedRef.current = false;
    setCanUndo(false);
  }, [fillWhite]);

  const exportJpeg = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return canvas.toDataURL('image/jpeg', 0.65);
  }, []);

  const submitCanvas = useCallback(() => {
    if (submittedRef.current || disabled) return;
    submittedRef.current = true;
    if (!hasDrawnRef.current) {
      onSubmit(null, { skipped: true });
      return;
    }
    const dataUrl = exportJpeg();
    if (dataUrl) {
      onSubmit(dataUrl, { skipped: false });
    } else {
      onSubmit(null, { skipped: true });
    }
  }, [disabled, exportJpeg, onSubmit]);

  // Auto-submit when parent triggers timer expiry
  useEffect(() => {
    if (!autoSubmitKey) return;
    submitCanvas();
  }, [autoSubmitKey, submitCanvas]);

  const getCoords = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / rect.width;
    const scaleY = CANVAS_H / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e) => {
    if (disabled) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture?.(e.pointerId);

    const ctx = canvas.getContext('2d');
    const pt = getCoords(e);
    drawingRef.current = true;
    lastPointRef.current = pt;
    if (!isEraser) {
      hasDrawnRef.current = true;
    }

    const activeColor = isEraser ? '#ffffff' : color;
    const activeWidth = isEraser ? brushSize * 1.6 : brushSize;

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, activeWidth / 2, 0, Math.PI * 2);
    ctx.fillStyle = activeColor;
    ctx.fill();
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current || disabled) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const pt = getCoords(e);
    const prev = lastPointRef.current || pt;

    const activeColor = isEraser ? '#ffffff' : color;
    const activeWidth = isEraser ? brushSize * 1.6 : brushSize;

    ctx.beginPath();
    ctx.strokeStyle = activeColor;
    ctx.lineWidth = activeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    pushHistory(hasDrawnRef.current);
  };

  const handleUndo = () => {
    if (historyRef.current.length <= 1 || disabled) return;
    historyRef.current.pop();
    historyNonBlankRef.current.pop();
    const prev = historyRef.current[historyRef.current.length - 1];
    const prevNonBlank = historyNonBlankRef.current[historyNonBlankRef.current.length - 1];
    const canvas = canvasRef.current;
    if (canvas && prev) {
      const ctx = canvas.getContext('2d');
      ctx.putImageData(prev, 0, 0);
    }
    hasDrawnRef.current = Boolean(prevNonBlank);
    setCanUndo(historyRef.current.length > 1);
  };

  const handleClear = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    fillWhite(ctx);
    pushHistory(false);
  };

  return (
    <div className="draw-pad-wrap">
      <div className="canvas-frame">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="draw-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
      </div>

      <div className="draw-toolbar">
        {/* 18 vibrant colours in 6x3 mobile touch-friendly grid (~45x45px) */}
        <div className="color-row">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch ${!isEraser && color === c ? 'active' : ''}`}
              style={{ backgroundColor: c }}
              onClick={() => {
                setColor(c);
                setIsEraser(false);
              }}
              aria-label={c}
            />
          ))}
        </div>

        {/* Brush sizes + Eraser + Undo + Clear */}
        <div className="tools-row">
          <div className="brush-group">
            {BRUSH_SIZES.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`tool-btn ${brushSize === b.size ? 'active' : ''}`}
                onClick={() => setBrushSize(b.size)}
                aria-label={`Brush ${b.id}`}
              >
                <span
                  className="brush-dot"
                  style={{
                    width: b.dot,
                    height: b.dot,
                    backgroundColor: isEraser ? '#ffffff' : color,
                  }}
                />
              </button>
            ))}
          </div>

          <div className="action-group">
            <button
              type="button"
              className={`tool-btn ${isEraser ? 'active' : ''}`}
              onClick={() => setIsEraser((v) => !v)}
              title={t(lang, 'eraser')}
            >
              <Eraser size={18} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={handleUndo}
              disabled={!canUndo || disabled}
              title={t(lang, 'undo')}
            >
              <Undo2 size={18} />
            </button>
            <button
              type="button"
              className="tool-btn danger-ghost"
              onClick={handleClear}
              disabled={disabled}
              title={t(lang, 'clear')}
            >
              <Trash2 size={18} />
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="btn btn-primary btn-lg full-width"
        onClick={submitCanvas}
        disabled={disabled}
      >
        <Check size={20} /> {t(lang, 'doneDrawing')}
      </button>
    </div>
  );
}
