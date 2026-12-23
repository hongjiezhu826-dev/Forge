export class ProjectSaveConflict extends Error {
  constructor(readonly currentVersion: number) {
    super("项目已被其他成员更新，当前草稿已保留。请核对最新版本后再保存。");
  }
}
