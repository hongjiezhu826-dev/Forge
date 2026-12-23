'use client';
import {useCallback,useMemo,useState} from 'react';
import type {SupplyItem} from '../../features/administration/contracts';
import {addCartLine,cartTotalQuantity,MAX_CART_LINES,removeCartLine,syncCartLines,updateCartQuantity,type CartLine} from './claimCart';
export type CartAddStatus='added'|'existing'|'limit'|'unavailable';
/** Draft cart shared by the catalog table and the claim dialog. It never submits on its own. */
export function useClaimCart(items:SupplyItem[],warehouseId='cn'){
 const [drafts,setDrafts]=useState<Record<string,CartLine[]>>({});
 const [notes,setNotes]=useState<Record<string,string>>({});
 const note=notes[warehouseId]??'';
 const setNote=useCallback((value:string)=>setNotes(current=>({...current,[warehouseId]:value})),[warehouseId]);
 const setDraft=useCallback((next:CartLine[]|((current:CartLine[])=>CartLine[]))=>setDrafts(current=>({...current,[warehouseId]:typeof next==='function'?next(current[warehouseId]??[]):next})),[warehouseId]);
 const [open,setOpen]=useState(false);
 // Derived on every snapshot so refreshed versions/stock can never go stale in a draft line.
 const lines=useMemo(()=>syncCartLines(drafts[warehouseId]??[],items),[drafts,warehouseId,items]);
 const add=useCallback((item:SupplyItem):CartAddStatus=>{
  const result=addCartLine(lines,item);
  if(result.lines!==lines)setDraft(result.lines);
  return result.status;
 },[lines,setDraft]);
 const has=useCallback((itemId:string)=>lines.some(line=>line.itemId===itemId),[lines]);
 const setQuantity=useCallback((itemId:string,quantity:string)=>setDraft(current=>updateCartQuantity(current,itemId,quantity)),[setDraft]);
 const remove=useCallback((itemId:string)=>setDraft(current=>removeCartLine(current,itemId)),[setDraft]);
 const clear=useCallback((itemIds?:string[])=>{setDraft(current=>itemIds?current.filter(line=>!itemIds.includes(line.itemId)):[]);setNote('');},[setDraft,setNote]);
 const totalQuantity=useMemo(()=>cartTotalQuantity(lines),[lines]);
 return {lines,note,setNote,open,setOpen,add,has,setQuantity,remove,clear,totalQuantity,full:lines.length>=MAX_CART_LINES};
}
