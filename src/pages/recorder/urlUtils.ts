// ---- 录制器纯工具函数（从 Recorder.tsx 抽出）----

export function normalizeRecorderUrl(raw: string): { url: string; ok: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { url: trimmed, ok: false };
  if (/^https?:\/\//i.test(trimmed)) return { url: trimmed, ok: true };
  const host = trimmed.split(/[/:]/, 1)[0].toLowerCase();
  const isLocal =
    host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" ||
    /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  return { url: `${isLocal ? "http" : "https"}://${trimmed}`, ok: true };
}

export function urlHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function urlPathname(url: string): string {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return "/";
  }
}
