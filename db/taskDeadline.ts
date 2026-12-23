// Match app/projects/taskDeadline.ts. Valid deadlines sort chronologically as UTC text.
// A date-only deadline expires at the end of its Shanghai day, not at midnight UTC.
export const taskDeadlineUtcSql = `CASE
  WHEN date(substr(due_at,1,10), '+0 days') = substr(due_at,1,10) THEN CASE
    WHEN length(due_at)=10 THEN strftime('%Y-%m-%dT%H:%M:%fZ',due_at||'T23:59:59.999+08:00')
    WHEN substr(due_at,11,1)='T' AND substr(due_at,12,2)<'24'
      AND (substr(due_at,-1)='Z' OR substr(due_at,-6,1) IN ('+','-'))
    THEN strftime('%Y-%m-%dT%H:%M:%fZ',due_at)
  END END`;
