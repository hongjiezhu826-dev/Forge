"use client";

import { Box } from "lucide-react";
import { localeTag } from "../../features/administration/locale";
import type { SupplyItem } from "../../features/administration/contracts";
import { Button } from "../components/ui/Button";
import { useAdministrationLocale } from "./AdministrationLocale";

type CatalogPanelProps = {
  visible: SupplyItem[];
  filtered: boolean;
  canClaim: boolean;
  canManage: boolean;
  hasItem: (itemId: string) => boolean;
  cartFull: boolean;
  cartCount: number;
  cartTotal: number;
  onAdd: (item: SupplyItem) => void;
  onRemove: (itemId: string) => void;
  onOpenCart: () => void;
  onManage: () => void;
  pendingClaim: boolean;
  onResumeClaim: () => void;
};

export function CatalogPanel({
  visible,
  filtered,
  canClaim,
  canManage,
  hasItem,
  cartFull,
  cartCount,
  cartTotal,
  onAdd,
  onRemove,
  onOpenCart,
  onManage,
  pendingClaim,
  onResumeClaim,
}: CatalogPanelProps) {
  const { t, locale, localizeItem } = useAdministrationLocale();

  return <>
    {!canClaim && <p className="administration-hint">{t("行政通知或飞书台账尚未就绪，请联系管理员完成配置后领用。")}</p>}
    {pendingClaim && <div className="administration-pending-claim" role="status"><span>{t("上一笔领用结果尚未确认，清单已暂时锁定。")}</span><Button size="small" onClick={onResumeClaim}>{t("继续处理")}</Button></div>}
    {visible.length === 0 ? <div className="administration-empty"><Box size={32} /><h2>{filtered ? t("没有找到相符物品") : t("暂无可领用物品")}</h2>{canManage && !filtered && <Button onClick={onManage}>{t("维护物品清单")}</Button>}</div> : <div className="administration-table-wrap administration-catalog-table"><table>
      <thead><tr><th>{t("物品名称")}</th><th>{t("规格")}</th><th>{t("分类")}</th><th>{t("单位")}</th><th className="administration-stock-cell">{t("剩余量")}</th><th className="administration-action-cell">{t("操作")}</th></tr></thead>
      <tbody>{visible.map(item => {
        const added = hasItem(item.id);
        const unavailable = item.stockQuantity === null || item.stockQuantity === 0;
        const lowStock = item.stockQuantity !== null && item.stockQuantity > 0 && item.stockQuantity < (item.safetyStock ?? 0);
        return <tr key={item.id}>
          <td className="administration-item-title">
            <strong>{localizeItem(item).name}</strong>
            {lowStock && <span className="administration-low-stock">{t("低库存")}</span>}
          </td>
          <td data-label={t("规格")}>{localizeItem(item).specification || "—"}</td>
          <td data-label={t("分类")}>{localizeItem(item).category || t("未分类")}</td>
          <td data-label={t("单位")}>{localizeItem(item).unit}</td>
          <td className="administration-stock-cell" data-label={t("剩余量")}><span className="administration-stock" data-empty={item.stockQuantity === 0} data-unset={item.stockQuantity === null}>{(item.externalStockQuantity ?? 0) < 0 ? t("待核对（{0}）", { "0": item.externalStockQuantity! }) : item.stockQuantity === null ? t("待维护") : item.stockQuantity.toLocaleString(localeTag(locale))}</span></td>
          <td className="administration-action-cell"><Button size="small" variant="secondary" aria-pressed={added} aria-disabled={cartFull && !added ? true : undefined} disabled={!canClaim || item.claimAvailable === false || unavailable || pendingClaim} title={item.claimAvailable === false ? t("该类物资的处理人尚未就绪，请联系管理员。") : added ? t("再次点击移出清单") : undefined} onClick={() => {
            if (added) onRemove(item.id);
            else onAdd(item);
          }}>{(item.externalStockQuantity ?? 0) < 0 ? t("待核对") : item.stockQuantity === null ? t("待维护") : item.stockQuantity === 0 ? t("已领完") : added ? t("已添加") : t("添加")}</Button></td>
        </tr>;
      })}</tbody>
    </table></div>}
    {cartCount > 0 && <div className="administration-cart-bar" role="group" aria-label={t("领用清单草稿")}>
      <span>{t("已选 ")}<strong>{cartCount}</strong>{t(" 种物品 · 共 ")}{cartTotal}{t(" 件")}</span>
      <Button size="medium" variant="primary" onClick={onOpenCart}>{t("查看领用清单")}</Button>
    </div>}
  </>;
}
