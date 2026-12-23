import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "../db/schema/index.ts";

const migrationsDirectory = new URL("../drizzle/", import.meta.url);

function readMigratedTables() {
  const files = readdirSync(migrationsDirectory).filter((name) => name.endsWith(".sql")).sort();
  const database = new DatabaseSync(":memory:");
  try {
    database.exec("PRAGMA foreign_keys = ON");
    for (const file of files) {
      const statements = readFileSync(new URL(file, migrationsDirectory), "utf8")
        .split("--> statement-breakpoint");
      for (const [index, statement] of statements.entries()) {
        try {
          database.exec(statement);
        } catch (error) {
          throw new Error(`迁移 ${file} 第 ${index + 1} 段执行失败`, { cause: error });
        }
      }
    }

    const tables = database.prepare(`
      SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'd1_migrations'
      ORDER BY name
    `).all();
    const tableInfo = database.prepare("SELECT name FROM pragma_table_info(?) ORDER BY cid");
    return new Map(tables.map(({ name }) => [name, new Set(tableInfo.all(name).map((column) => column.name))]));
  } finally {
    database.close();
  }
}

function readDeclaredTables() {
  const tables = new Map();
  for (const [exportName, value] of Object.entries(schema)) {
    if (!is(value, SQLiteTable)) continue;
    const { name, columns } = getTableConfig(value);
    if (tables.has(name)) {
      throw new Error(`Drizzle 重复定义表 ${name}，请检查导出 ${exportName}`);
    }
    tables.set(name, new Set(columns.map((column) => column.name)));
  }
  return tables;
}

function findMissing(source, target, message) {
  const differences = [];
  for (const name of [...source.keys()].sort()) {
    const targetColumns = target.get(name);
    if (!targetColumns) {
      differences.push(`${message}表 ${name}`);
      continue;
    }
    for (const column of source.get(name)) {
      if (!targetColumns.has(column)) differences.push(`${message}列 ${name}.${column}`);
    }
  }
  return differences;
}

const migratedTables = readMigratedTables();
const declaredTables = readDeclaredTables();
const differences = [
  ...findMissing(migratedTables, declaredTables, "Drizzle 缺少"),
  ...findMissing(declaredTables, migratedTables, "迁移产出缺少"),
];

if (differences.length) {
  console.error(`Schema 一致性校验失败，共 ${differences.length} 项差异：\n${differences.join("\n")}`);
  process.exitCode = 1;
} else {
  let columnCount = 0;
  for (const columns of migratedTables.values()) columnCount += columns.size;
  console.log(`Schema 一致性校验通过，共 ${migratedTables.size} 张表、${columnCount} 列，双向差异为 0。`);
}
