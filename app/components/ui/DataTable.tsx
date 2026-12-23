import type { Key, ReactNode, TableHTMLAttributes } from "react";
import {
  ToneTable, ToneTableBody, ToneTableCaption, ToneTableCell, ToneTableHead, ToneTableHeader, ToneTableRow,
} from "../../../vendor/tone/ui/table";

export type DataTableColumn<Row> = {
  align?: "left" | "center" | "right";
  header: ReactNode;
  key: string;
  mobileLabel?: string;
  render: (row: Row, index: number) => ReactNode;
};

export type DataTableProps<Row> = Omit<TableHTMLAttributes<HTMLTableElement>, "children"> & {
  caption: ReactNode;
  columns: readonly DataTableColumn<Row>[];
  emptyMessage?: ReactNode;
  getRowKey: (row: Row, index: number) => Key;
  getRowState?: (row: Row, index: number) => string | undefined;
  mobileLayout?: "scroll" | "card-stack" | "sticky-first-col";
  rows: readonly Row[];
};

export function DataTable<Row>({
  caption,
  className,
  columns,
  emptyMessage = "当前范围暂无记录",
  getRowKey,
  getRowState,
  mobileLayout = "scroll",
  role,
  rows,
  ...props
}: DataTableProps<Row>) {
  // Keep native table semantics when the opt-in card layout changes CSS display.
  const cardStack = mobileLayout === "card-stack";
  return (
    <ToneTable
      {...props}
      bordered={false}
      wrapperClassName="ui-data-table-wrap"
      className={["ui-data-table caption-top text-[length:var(--type-body)]", className].filter(Boolean).join(" ")}
      data-mobile-layout={mobileLayout}
      role={role ?? (cardStack ? "table" : undefined)}
    >
      <ToneTableCaption>{caption}</ToneTableCaption>
      <ToneTableHeader>
        <ToneTableRow>
          {columns.map(column => (
            <ToneTableHead
              key={column.key}
              scope="col"
              data-align={column.align ?? "left"}
              className={column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : undefined}
            >
              {column.header}
            </ToneTableHead>
          ))}
        </ToneTableRow>
      </ToneTableHeader>
      <ToneTableBody role={cardStack ? "rowgroup" : undefined}>
        {rows.length > 0 ? rows.map((row, rowIndex) => (
          <ToneTableRow data-state={getRowState?.(row, rowIndex)} key={getRowKey(row, rowIndex)} role={cardStack ? "row" : undefined}>
            {columns.map(column => {
              const label = column.mobileLabel ?? (typeof column.header === "string" ? column.header : undefined);
              const content = column.render(row, rowIndex);
              return (
                <ToneTableCell data-align={column.align ?? "left"} data-mobile-label={label} key={column.key} role={cardStack ? "cell" : undefined}>
                  {cardStack ? <div className="ui-data-table__cell-content">{content}</div> : content}
                </ToneTableCell>
              );
            })}
          </ToneTableRow>
        )) : (
          <ToneTableRow className="ui-data-table__empty" role={cardStack ? "row" : undefined}>
            <ToneTableCell colSpan={Math.max(1, columns.length)} role={cardStack ? "cell" : undefined}>{emptyMessage}</ToneTableCell>
          </ToneTableRow>
        )}
      </ToneTableBody>
    </ToneTable>
  );
}
