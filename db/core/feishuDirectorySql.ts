/** The public directory watermark and its members must identify the very same source and observation. */
export const directoryGeneration = `s.account_group_id=p.account_group_id AND s.hr_app=p.hr_app
  AND s.web_app=p.web_app AND s.tenant_key=p.tenant_key AND s.observed_at=p.observed_at`;
export const freshDirectoryGeneration = 's.observed_at BETWEEN unixepoch()-48*3600 AND unixepoch()+60';
