"use client";

import { useEffect, useState } from "react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { safeBusinessReturnPath } from "../login/returnTo";
import type { TalentSearchResult } from "../talent-development/searchTypes";
import type { UtilityLink } from "./GlobalUtilityBar";

type SearchState = { rows: TalentSearchResult[] } | { error: true };

function searchKey(label: string) {
  return label.toLocaleLowerCase().replace(/\s+/gu, "");
}

export function useUtilitySearch(links: UtilityLink[], enabled: boolean) {
  const [input, setInput] = useState("");
  const [result, setResult] = useState<SearchState>();
  const [attempt, setAttempt] = useState(0);
  const term = input.trim();
  const query = searchKey(term);
  const matches = query ? links.filter(link => searchKey(link.module + link.label).includes(query)) : links;

  useEffect(() => {
    if (!enabled || !term) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const response = await tenantFetch("/api/talent-development/search?" + new URLSearchParams({ q: term }), {
          cache: "no-store", signal,
        });
        if (!response.ok) throw new Error("Talent search request failed");
        const { results } = await response.json() as { results: TalentSearchResult[] };
        if (!Array.isArray(results) || results.some(row => !row || typeof row.title !== "string"
          || typeof row.detail !== "string" || typeof row.href !== "string" || safeBusinessReturnPath(row.href) !== row.href)) {
          throw new Error("Invalid talent search result");
        }
        if (!signal.aborted) setResult({ rows: results });
      } catch {
        if (!signal.aborted) setResult({ error: true });
      }
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, term, attempt]);

  function update(value: string) {
    setInput(value);
    if (value.trim() !== term) setResult(undefined);
  }

  function retry() {
    setResult(undefined);
    setAttempt(n => n + 1);
  }

  return { input, update, term, matches, result, retry };
}
