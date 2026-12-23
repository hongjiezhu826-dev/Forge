export function probationTaskLink(caseId: string, key: string) {
  if (key === "bind-employee")
    return "/probation/" + encodeURIComponent(caseId) + "?tab=history";
  const version = /^confirm-([1-9]\d*)$/.exec(key)?.[1];
  const tab = ["progress", "supplement", "verify"].includes(key)
    ? "checkins"
    : key === "goals" || version
      ? "goals"
      : "review";
  return (
    "/probation/" +
    encodeURIComponent(caseId) +
    "?tab=" +
    tab +
    (version ? "&version=" + version : "")
  );
}
