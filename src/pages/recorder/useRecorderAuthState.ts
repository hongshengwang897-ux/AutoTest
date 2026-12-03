// ---- 内联登录态 Hook：拉取/重置导出脚本用的登录态 ----

import { useRef, useState } from "react";
import { get } from "@/api/client";
import { API } from "@/api/endpoints";
import type { InlineAuthState } from "@/lib/scriptCodegen";

export function useRecorderAuthState() {
  const [inlineAuthState, setInlineAuthState] = useState<InlineAuthState | null>(null);
  const authRequestRef = useRef(0);

  const loadInlineAuthState = async (targetUrl: string) => {
    const requestId = ++authRequestRef.current;
    try {
      const host = new URL(targetUrl).hostname.toLowerCase();
      const res = await get<InlineAuthState>(API.authStates.state(host));
      // 快速切换访问地址时，丢弃过期响应，避免旧登录态覆盖新站点的状态
      if (requestId === authRequestRef.current) setInlineAuthState(res.ok ? res.data : null);
    } catch {
      if (requestId === authRequestRef.current) setInlineAuthState(null);
    }
  };

  return { inlineAuthState, loadInlineAuthState };
}
