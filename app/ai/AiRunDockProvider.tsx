"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";
import { tenantStorageKey } from "../../lib/client/tenantStorage";
import {AI_RUN_REGISTER_EVENT,captureCurrentSourcePath} from '../../lib/client/aiRequestActivity';
import {AssessmentActivityBridge} from './AssessmentActivityBridge';
import { usePathname } from "next/navigation";
import { isPublicShellPath } from "../navigation/publicPaths";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { AiRunView } from "../../features/ai/runTypes";

const STORAGE_KEY = "forge:ai-run-dock:v1";
const ACTIVE_STATUSES = new Set<AiRunView["status"]>(["queued", "running", "canceling"]);
export const RECRUITMENT_AI_RUN_SETTLED_EVENT = "forge:recruitment-ai-run-settled";

type PersistedDock = Readonly<{
  expanded: boolean;
  returnPaths: Record<string, string>;
  runKeys: string[];
  selectedRunKey: string;
}>;

type AiRunDockContextValue = Readonly<{
  inlineRunKeys: string[];
  attachInlineRun: (runKey: string) => () => void;
  activeRuns: AiRunView[];
  deleteTerminal: (runKey: string) => Promise<void>;
  dismissRun: (runKey: string) => void;
  expand: () => void;
  expanded: boolean;
  minimize: () => void;
  provided: boolean;
  registerRun: (runKey: string, sourcePath?: string) => void;
  returnPaths: Readonly<Record<string, string>>;
  runKeys: string[];
  runs: Readonly<Record<string, AiRunView>>;
  selectRun: (runKey: string) => void;
  selectedRunKey: string;
  setExpanded: (expanded: boolean) => void;
  syncRun: (run: AiRunView, options?: {reveal?: boolean; sourcePath?: string}) => void;
}>;

const inertContext: AiRunDockContextValue = {
  inlineRunKeys: [],
  attachInlineRun: () => () => undefined,
  activeRuns: [],
  deleteTerminal: async () => undefined,
  dismissRun: () => undefined,
  expand: () => undefined,
  expanded: false,
  minimize: () => undefined,
  provided: false,
  registerRun: () => undefined,
  returnPaths: {},
  runKeys: [],
  runs: {},
  selectRun: () => undefined,
  selectedRunKey: "",
  setExpanded: () => undefined,
  syncRun: () => undefined,
};

const AiRunDockContext = createContext<AiRunDockContextValue>(inertContext);

function safeRunKey(value: unknown) {
  const candidate = typeof value === "string" ? value.trim() : "";
  return candidate.length > 0 && candidate.length <= 2_048 && /^ar1\.[A-Za-z0-9._-]+$/u.test(candidate)
    ? candidate
    : "";
}

function safeReturnPath(value: unknown) {
  if (typeof window === "undefined" || typeof value !== "string") return "";
  const candidate = value.trim();
  if (!candidate.startsWith("/") || candidate.startsWith("//") || candidate.length > 2_048) return "";
  const url = URL.parse(candidate, window.location.origin);
  if (
    !url
    || url.origin !== window.location.origin
    || isPublicShellPath(url.pathname)
    || /^\/(ai-runs|approvals|cycles|imports|templates|versions)\/?$/u.test(url.pathname)
  ) {
    return "";
  }
  url.searchParams.delete("runKey");
  return `${url.pathname}${url.search}${url.hash}`;
}

function sameSourceTree(candidatePath: string, basePath: string) {
  if (typeof window === "undefined") return false;
  const candidateUrl = URL.parse(candidatePath, window.location.origin);
  const baseUrl = URL.parse(basePath, window.location.origin);
  if (!candidateUrl || !baseUrl) return false;
  const baseNormalized = baseUrl.pathname.replace(/\/+$/u, "") || "/";
  const candidateNormalized = candidateUrl.pathname.replace(/\/+$/u, "") || "/";
  if (baseNormalized === "/") return candidateNormalized === "/";
  return candidateNormalized === baseNormalized || candidateNormalized.startsWith(`${baseNormalized}/`);
}

function pruneReturnPaths(paths: Record<string, string>, keys: string[]) {
  const allowed = new Set(keys);
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(paths)) {
    if (allowed.has(key) && value) next[key] = value;
  }
  return next;
}

function readPersistedDock(): PersistedDock {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(tenantStorageKey(STORAGE_KEY)) || "null");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    const value = parsed as Record<string, unknown>;
    const runKeys = Array.isArray(value.runKeys)
      ? [...new Set(value.runKeys.map(safeRunKey).filter(Boolean))].slice(-12)
      : [];
    const selectedRunKey = safeRunKey(value.selectedRunKey);
    const rawPaths = value.returnPaths && typeof value.returnPaths === "object" && !Array.isArray(value.returnPaths)
      ? value.returnPaths as Record<string, unknown>
      : {};
    const returnPaths: Record<string, string> = {};
    for (const key of runKeys) {
      const safe = safeReturnPath(rawPaths[key]);
      if (safe) returnPaths[key] = safe;
    }
    return {
      expanded: value.expanded === true,
      returnPaths,
      runKeys,
      selectedRunKey: runKeys.includes(selectedRunKey) ? selectedRunKey : runKeys.at(-1) || "",
    };
  } catch {
    return { expanded: false, returnPaths: {}, runKeys: [], selectedRunKey: "" };
  }
}

export function AiRunDockProvider({ children }: { children: ReactNode }) {
  const publicShell = isPublicShellPath(usePathname());
  const [initial] = useState<PersistedDock>(() => typeof window === "undefined"
    ? { expanded: false, returnPaths: {}, runKeys: [], selectedRunKey: "" }
    : readPersistedDock());
  const [expanded, setExpanded] = useState(initial.expanded);
  const [inlineRunKeys,setInlineRunKeys]=useState<string[]>([]);
  const attachInlineRun=useCallback((value:string)=>{
    const key=safeRunKey(value);if(!key)return()=>undefined;
    setInlineRunKeys(current=>[...current,key]);
    return()=>setInlineRunKeys(current=>{const index=current.indexOf(key);return index<0?current:current.filter((_,i)=>i!==index);});
  },[]);
  const [runKeys, setRunKeys] = useState<string[]>(initial.runKeys);
  const [returnPaths, setReturnPaths] = useState<Record<string, string>>(initial.returnPaths);
  const [runs, setRuns] = useState<Record<string, AiRunView>>({});
  const previousRuns = useRef(runs);
  const [selectedRunKey, setSelectedRunKey] = useState(initial.selectedRunKey);
  const knownRunKeys = useRef(new Set<string>(initial.runKeys));
  const effectiveSelectedRunKey = selectedRunKey && runKeys.includes(selectedRunKey)
    ? selectedRunKey
    : runKeys.at(-1) || "";

  useEffect(() => {
    const previous = previousRuns.current;
    previousRuns.current = runs;
    if (Object.values(runs).some(run =>
      (run.surface === "recruitment" || run.surface === "recruitment-mail") &&
      !ACTIVE_STATUSES.has(run.status) && previous[run.runKey]?.status !== run.status
    )) {
      window.dispatchEvent(new CustomEvent(RECRUITMENT_AI_RUN_SETTLED_EVENT));
    }
  }, [runs]);

  useEffect(() => {
    window.localStorage.setItem(
      tenantStorageKey(STORAGE_KEY),
      JSON.stringify({
        expanded,
        returnPaths: pruneReturnPaths(returnPaths, runKeys),
        runKeys,
        selectedRunKey: effectiveSelectedRunKey,
      }),
    );
  }, [effectiveSelectedRunKey, expanded, returnPaths, runKeys]);

  const removeRun = useCallback((runKey: string) => {
    knownRunKeys.current.delete(runKey);
    setRunKeys((current) => current.filter((key) => key !== runKey));
    setReturnPaths((current) => {
      if (!(runKey in current)) return current;
      const next = { ...current };
      delete next[runKey];
      return next;
    });
    setRuns((current) => {
      const next = { ...current };
      delete next[runKey];
      return next;
    });
    setSelectedRunKey((current) => current === runKey ? "" : current);
  }, []);

  const registerRun = useCallback((value: string, sourcePath?: string) => {
    const runKey = safeRunKey(value);
    if (!runKey) return;
    knownRunKeys.current.add(runKey);
    const captured = safeReturnPath(sourcePath ?? captureCurrentSourcePath());
    setRunKeys((current) => {
      const next = current.at(-1) === runKey
        ? current
        : [...current.filter((key) => key !== runKey), runKey].slice(-12);
      if (captured) {
        setReturnPaths((prev) => pruneReturnPaths({ ...prev, [runKey]: captured }, next));
      }
      return next;
    });
    setSelectedRunKey(runKey);
    setExpanded(true);
  }, []);

  useEffect(()=>{
    const register=(event:Event)=>{
      const detail=(event as CustomEvent<{runKey:string;scope:string;sourcePath?:string}>).detail;
      if(detail?.scope===tenantStorageKey('ai-request'))registerRun(detail.runKey, detail.sourcePath);
    };
    window.addEventListener(AI_RUN_REGISTER_EVENT,register);
    return()=>window.removeEventListener(AI_RUN_REGISTER_EVENT,register);
  },[registerRun]);

  const syncRun = useCallback((run: AiRunView, options?: {reveal?: boolean; sourcePath?: string}) => {
    const runKey = safeRunKey(run.runKey);
    if (!runKey) return;
    const fresh = !knownRunKeys.current.has(runKey);
    knownRunKeys.current.add(runKey);
    setRuns((current) => ({ ...current, [runKey]: run }));
    const explicitPath = safeReturnPath(options?.sourcePath);
    const livePath = fresh ? safeReturnPath(captureCurrentSourcePath()) : "";
    const candidatePath = explicitPath || (livePath && run.sourcePath && sameSourceTree(livePath, run.sourcePath) ? livePath : "");
    setRunKeys((current) => {
      const next = current.includes(runKey) ? current : [...current, runKey].slice(-12);
      if (candidatePath) {
        setReturnPaths((prev) => (prev[runKey] && !explicitPath ? prev : pruneReturnPaths({ ...prev, [runKey]: candidatePath }, next)));
      }
      return next;
    });
    if (fresh) {
      setSelectedRunKey(runKey);
      setExpanded(options?.reveal !== false);
    }
  }, []);

  const deleteTerminal = useCallback(async (runKey: string) => {
    const run = runs[runKey];
    if (!run || ACTIVE_STATUSES.has(run.status)) return;
    const response = await fetch(`/api/ai-runs?runKey=${encodeURIComponent(runKey)}`, {
      method: "DELETE",
    });
    const payload = await response.json().catch(() => ({})) as {
      deleted?: { total?: number };
      error?: string;
    };
    if (!response.ok) throw new Error(payload.error || "无法删除这条 AI 运行记录。");
    if (Number(payload.deleted?.total ?? 0) !== 1) {
      throw new Error("AI 运行记录状态已变化，请刷新后重试。");
    }
    removeRun(runKey);
  }, [removeRun, runs]);

  const statusSignature = runKeys.map((key) => runs[key]?.status || "missing").join("|");
  const activeRuns = runKeys.map((runKey) => runs[runKey]).filter((run): run is AiRunView => Boolean(run && ACTIVE_STATUSES.has(run.status)));
  useEffect(() => {
    if (publicShell || runKeys.length === 0) return;
    const needsRefresh = runKeys.some((key) => !runs[key] || ACTIVE_STATUSES.has(runs[key].status));
    if (!needsRefresh) return;
    const controller = new AbortController();
    let stopped = false;
    let timer = 0;

    const refresh = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      let hasActive = false;
      await Promise.all(runKeys.map(async (runKey) => {
        const known = runs[runKey];
        if (known && !ACTIVE_STATUSES.has(known.status)) return;
        try {
          const response = await fetch(`/api/ai-runs?runKey=${encodeURIComponent(runKey)}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const payload = await response.json().catch(() => ({})) as { run?: AiRunView };
          if ((response.status === 403 || response.status === 404) && !stopped) {
            removeRun(runKey);
            return;
          }
          if (!response.ok || !payload.run || payload.run.runKey !== runKey || stopped) return;
          setRuns((current) => ({ ...current, [runKey]: payload.run! }));
          hasActive ||= ACTIVE_STATUSES.has(payload.run.status);
        } catch (error) {
          if (!(error instanceof DOMException && error.name === "AbortError")) hasActive ||= Boolean(known && ACTIVE_STATUSES.has(known.status));
        }
      }));
      if (!stopped && hasActive) timer = window.setTimeout(refresh, 1_200);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
      else if (timer) window.clearTimeout(timer);
    };
    void refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopped = true;
      controller.abort();
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  // Status changes intentionally restart polling so terminal runs stop immediately.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicShell, removeRun, runKeys.join("|"), statusSignature]);

  const value = useMemo<AiRunDockContextValue>(() => ({
    inlineRunKeys,
    attachInlineRun,
    activeRuns,
    deleteTerminal,
    dismissRun: removeRun,
    expand: () => setExpanded(true),
    expanded,
    minimize: () => setExpanded(false),
    provided: true,
    registerRun,
    returnPaths,
    runKeys,
    runs,
    selectRun: setSelectedRunKey,
    selectedRunKey: effectiveSelectedRunKey,
    setExpanded,
    syncRun,
  }), [activeRuns, deleteTerminal, effectiveSelectedRunKey, expanded, registerRun, removeRun, returnPaths, runKeys, runs, syncRun,inlineRunKeys,attachInlineRun]);

  return <AiRunDockContext.Provider value={value}>{!publicShell && <AssessmentActivityBridge />}{children}</AiRunDockContext.Provider>;
}

export function useAiRunDock() {
  return useContext(AiRunDockContext);
}
