"use client";

/**
 * Shared Whiteboard — canvas-based, synced over Yjs Y.Map.
 * Falls back to a local-only canvas if Yjs is not installed.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eraser, Minus, Pen, RotateCcw, Square, Trash2 } from "lucide-react";

type Tool = "pen" | "eraser" | "line" | "rect";
type Color = string;

interface Point { x: number; y: number; }
interface Stroke {
  id: string;
  tool: Tool;
  color: Color;
  width: number;
  points: Point[];
}

const COLORS = ["#00f2fe", "#7000ff", "#37d99f", "#ff5c7a", "#ffd15a", "#ffffff", "#a0a0c0"];

export function SharedWhiteboard({
  groupId,
  userId,
}: {
  groupId: string;
  userId: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState<Color>("#00f2fe");
  const [width, setWidth] = useState(3);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [drawing, setDrawing] = useState(false);
  const currentStroke = useRef<Stroke | null>(null);
  const yjsRef = useRef<{ ydoc: unknown; ystrokes: unknown; provider: unknown } | null>(null);

  // Try to connect Yjs for real-time sync
  useEffect(() => {
    let cleanup = () => {};
    (async () => {
      try {
        const [{ Doc, Map: YMap }, { WebsocketProvider }] = await Promise.all([
          import("yjs" as string) as Promise<typeof import("yjs")>,
          import("y-websocket" as string) as Promise<typeof import("y-websocket")>,
        ]);
        const ydoc = new Doc();
        const ystrokes = ydoc.getMap<Stroke>("strokes");
        const wsUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000")
          .replace(/^http/, "ws") + "/ws/yjs";
        const provider = new WebsocketProvider(wsUrl, `wb:${groupId}`, ydoc);
        yjsRef.current = { ydoc, ystrokes, provider };

        ystrokes.observe(() => {
          setStrokes(Array.from(ystrokes.values()));
        });

        cleanup = () => {
          provider.destroy();
          ydoc.destroy();
        };
      } catch {
        // Yjs not installed — local only
      }
    })();
    return () => cleanup();
  }, [groupId]);

  // Redraw canvas whenever strokes change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0d0b1e";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const stroke of strokes) {
      if (stroke.points.length < 2) continue;
      ctx.beginPath();
      ctx.strokeStyle = stroke.tool === "eraser" ? "#0d0b1e" : stroke.color;
      ctx.lineWidth = stroke.tool === "eraser" ? stroke.width * 4 : stroke.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (stroke.tool === "line" && stroke.points.length >= 2) {
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        ctx.lineTo(stroke.points[stroke.points.length - 1].x, stroke.points[stroke.points.length - 1].y);
      } else if (stroke.tool === "rect" && stroke.points.length >= 2) {
        const p0 = stroke.points[0];
        const p1 = stroke.points[stroke.points.length - 1];
        ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
        ctx.stroke();
        continue;
      } else {
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (const pt of stroke.points.slice(1)) ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }
  }, [strokes]);

  const getPos = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    if ("touches" in e) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
      };
    }
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const startDraw = useCallback((e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const pos = getPos(e);
    currentStroke.current = {
      id: `${userId}-${Date.now()}`,
      tool,
      color,
      width,
      points: [pos],
    };
    setDrawing(true);
  }, [tool, color, width, userId]);

  const continueDraw = useCallback((e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!drawing || !currentStroke.current) return;
    const pos = getPos(e);
    currentStroke.current.points.push(pos);

    // Local preview
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const pts = currentStroke.current.points;
    ctx.beginPath();
    ctx.strokeStyle = currentStroke.current.tool === "eraser" ? "#0d0b1e" : currentStroke.current.color;
    ctx.lineWidth = currentStroke.current.tool === "eraser" ? currentStroke.current.width * 4 : currentStroke.current.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.moveTo(pts[pts.length - 2].x, pts[pts.length - 2].y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  }, [drawing]);

  const endDraw = useCallback(() => {
    if (!drawing || !currentStroke.current) return;
    const stroke = currentStroke.current;
    setDrawing(false);
    currentStroke.current = null;

    // Sync to Yjs if available
    if (yjsRef.current) {
      const ystrokes = yjsRef.current.ystrokes as Map<string, Stroke>;
      ystrokes.set(stroke.id, stroke);
    } else {
      setStrokes((prev) => [...prev, stroke]);
    }
  }, [drawing]);

  const clearBoard = () => {
    if (yjsRef.current) {
      const ystrokes = yjsRef.current.ystrokes as Map<string, Stroke>;
      ystrokes.clear();
    } else {
      setStrokes([]);
    }
  };

  const downloadBoard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `whiteboard-${groupId}.png`;
    link.href = canvas.toDataURL();
    link.click();
  };

  const undo = () => {
    setStrokes((prev) => prev.slice(0, -1));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0, border: "1px solid var(--border)", borderRadius: 16, overflow: "hidden" }}>
      {/* Toolbar */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "10px 14px", borderBottom: "1px solid var(--border)", background: "rgba(8,5,25,.5)", flexWrap: "wrap" }}>
        {/* Tools */}
        {([["pen", Pen], ["eraser", Eraser], ["line", Minus], ["rect", Square]] as [Tool, React.ComponentType<{ size: number }>][]).map(([t, Icon]) => (
          <button
            key={t}
            onClick={() => setTool(t)}
            title={t}
            style={{
              width: 34, height: 34, borderRadius: 9, border: "1px solid",
              borderColor: tool === t ? "var(--cyan)" : "var(--border)",
              background: tool === t ? "rgba(0,242,254,.12)" : "transparent",
              color: tool === t ? "var(--cyan)" : "var(--muted)",
              display: "grid", placeItems: "center", cursor: "pointer",
            }}
          >
            <Icon size={15} />
          </button>
        ))}

        <div style={{ width: 1, height: 24, background: "var(--border)", margin: "0 4px" }} />

        {/* Colors */}
        {COLORS.map((c) => (
          <button
            key={c}
            onClick={() => setColor(c)}
            style={{
              width: 22, height: 22, borderRadius: "50%", border: "2px solid",
              borderColor: color === c ? "white" : "transparent",
              background: c, cursor: "pointer", padding: 0,
            }}
          />
        ))}

        <div style={{ width: 1, height: 24, background: "var(--border)", margin: "0 4px" }} />

        {/* Width */}
        <input
          type="range" min={1} max={20} value={width}
          onChange={(e) => setWidth(Number(e.target.value))}
          style={{ width: 70, accentColor: "var(--cyan)" }}
        />

        <div style={{ flex: 1 }} />

        {/* Actions */}
        <button onClick={undo} title="Undo" style={{ width: 34, height: 34, borderRadius: 9, border: "1px solid var(--border)", background: "transparent", color: "var(--muted)", display: "grid", placeItems: "center", cursor: "pointer" }}>
          <RotateCcw size={14} />
        </button>
        <button onClick={clearBoard} title="Clear" style={{ width: 34, height: 34, borderRadius: 9, border: "1px solid var(--border)", background: "transparent", color: "var(--danger)", display: "grid", placeItems: "center", cursor: "pointer" }}>
          <Trash2 size={14} />
        </button>
        <button onClick={downloadBoard} title="Download" style={{ width: 34, height: 34, borderRadius: 9, border: "1px solid var(--border)", background: "transparent", color: "var(--muted)", display: "grid", placeItems: "center", cursor: "pointer" }}>
          <Download size={14} />
        </button>
      </div>

      {/* Canvas */}
      <canvas
        ref={canvasRef}
        width={1200}
        height={600}
        style={{ width: "100%", height: "auto", cursor: tool === "eraser" ? "cell" : "crosshair", display: "block", touchAction: "none" }}
        onMouseDown={startDraw}
        onMouseMove={continueDraw}
        onMouseUp={endDraw}
        onMouseLeave={endDraw}
        onTouchStart={startDraw}
        onTouchMove={continueDraw}
        onTouchEnd={endDraw}
      />
    </div>
  );
}
