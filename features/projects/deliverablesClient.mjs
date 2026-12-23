function successfulRows(result, field) {
  if (!result?.response?.ok) {
    const message = typeof result?.data?.error === "string"
      ? result.data.error
      : "交付物加载失败，请稍后重试。";
    throw new Error(message);
  }
  return Array.isArray(result.data?.[field]) ? result.data[field] : [];
}

export async function loadDeliverablesSnapshot(projectId, signal, requestJson) {
  const encodedProjectId = encodeURIComponent(projectId);
  const init = { cache: "no-store", signal };
  const [deliverableResult, notificationResult] = await Promise.all([
    requestJson(`/api/project-hubs/deliverables?projectId=${encodedProjectId}`, init),
    requestJson(`/api/project-hubs/notifications?projectId=${encodedProjectId}`, init),
  ]);
  return {
    projectId,
    deliverables: successfulRows(deliverableResult, "deliverables"),
    notifications: successfulRows(notificationResult, "notifications"),
  };
}
