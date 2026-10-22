"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/prototype-api";
import { walletError } from "@/lib/prototype-wallet";

export function useResource<T>(path: string | null, refreshKey: string | number = 0) {
  const key = `${path ?? ""}:${refreshKey}`;
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; loading: boolean }>({ key: "", data: null, error: null, loading: true });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    apiGet<T>(path, controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ key, data, error: null, loading: false });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ key, data: null, error: walletError(error), loading: false });
    });
    return () => controller.abort();
  }, [path, key]);
  return state.key === key ? state : state.key.startsWith(`${path}:`) ? { ...state, loading: false } : { data: null, error: null, loading: !!path };
}
