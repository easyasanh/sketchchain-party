import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Undo2, Trash2, Eraser, Check } from 'lucide-react';
import { t } from '../i18n';

const CANVAS_W = 480;
const CANVAS_H = 360;

const PALETTE = [
  '#18181b', // Black
  '#52525b', // Charcoal
  '#a1a1aa', // Light Grey
  '#fef3c7', // Cream
  '#78350f', // Brown
  '#f5cba7', // Tan / Skin
  '#991b1b', // Crimson
  '#ef4444', // Red
  '#f97316', // Orange
  '#facc15', // Yellow
  '#84cc16', // Lime
  '#22c55e', // Green
  '#15803d', // Forest
  '#14b8a6', // Teal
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

  const pushHistory = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const snap = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    historyRef.current.push(snap);
    if (historyRef.current.length > 25) {
      historyRef.current.shift();
    }
    setCanUndo(historyRef.current.length > 1);
  }, []);

  // Initialize crisp white canvas on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    fillWhite(ctx);
    historyRef.current = [ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)];
    hasDrawnRef.current = false;
    submittedRef.current = false;
    setCanUndo(false);
  }, [fillWhite]);

  const exportJpeg = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return canvas.toDataURL('image/jpeg', 0.65);
  }, []);

  // Auto-submit when parent triggers timer expiry
  useEffect(() => {
    if (!autoSubmitKey || submittedRef.current || disabled) return;
    submittedRef.current = true;
    const dataUrl = exportJpeg();
    if (dataUrl) {
      onSubmit(dataUrl);
    }
  }, [autoSubmitKey, disabled, exportJpeg, onSubmit]);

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
    hasDrawnRef.current = true;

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
    pushHistory();
  };

  const handleUndo = () => {
    if (historyRef.current.length <= 1 || disabled) return;
    historyRef.current.pop();
    const prev = historyRef.current[historyRef.current.length - 1];
    const canvas = canvasRef.current;
    if (canvas && prev) {
      const ctx = canvas.getContext('2d');
      ctx.putImageData(prev, 0, 0);
    }
    setCanUndo(historyRef.current.length > 1);
  };

  const handleClear = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    fillWhite(ctx);
    pushHistory();
  };

  const handleDone = () => {
    if (disabled || submittedRef.current) return;
    submittedRef.current = true;
    const dataUrl = exportJpeg();
    if (dataUrl) {
      onSubmit(dataUrl);
    }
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
        {/* 18 vibrant colours */}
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
                    backgroundColor: isEraser ? '#cbd5e1' : color,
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
        onClick={handleDone}
        disabled={disabled}
      >
        <Check size={20} /> {t(lang, 'doneDrawing')}
      </button>
    </div>
  );
}
