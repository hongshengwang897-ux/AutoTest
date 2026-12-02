import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";

/** WHartTest 风格全屏切换按钮（固定右上角，26px 圆角灰底） */
export default function FullscreenButton({ targetRef }: { targetRef: React.RefObject<HTMLElement | null> }) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const sync = () => { setIsFullscreen(document.fullscreenElement === targetRef.current); };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [targetRef]);

  const toggle = async () => {
    const el = targetRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch { /* 浏览器拒绝时静默 */ }
  };

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      title={isFullscreen ? "退出全屏" : "全屏"}
      className="absolute right-4 top-3.5 z-20 inline-flex h-[26px] w-[26px] items-center justify-center rounded-md bg-bg-elevated text-text-tertiary transition-colors hover:bg-border/60 hover:text-text"
    >
      {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
    </button>
  );
}
