export type ModuleId = "standards" | "reviews" | "idp" | "analytics" | "employees" | "trash";

export function qualificationModuleAt(url: Pick<URL, "searchParams" | "hash">, canUseFormalReview: boolean): ModuleId {
  const tab = url.searchParams.get("tab");
  if (tab === "reviews" || tab === "formal_review" || tab === "workflow") return canUseFormalReview ? "reviews" : "standards";
  if (tab === "idp" || tab === "analytics" || tab === "employees" || tab === "trash" || tab === "standards") return tab;
  return url.hash === "#formal-review" && canUseFormalReview ? "reviews" : "standards";
}

export function qualificationModuleHref(url: URL, view: ModuleId) {
  const next = new URL(url);
  if (view !== qualificationModuleAt(url, true)) next.searchParams.delete("reviewId");
  next.searchParams.set("tab", view);
  if (view !== "reviews" && next.hash === "#formal-review") next.hash = "";
  return next.pathname + next.search + next.hash;
}
