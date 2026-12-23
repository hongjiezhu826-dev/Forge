"use client";
import { useLayoutEffect, useState } from "react";

/** Keep the filter with the history entry while the mounted form responds directly to input. */
export function useReportChoice(key:string):[string,(value:string)=>void] {
  const [value,setValue]=useState("");
  useLayoutEffect(()=>{
    const restore=()=>{
      const saved=window.history.state?.hrReportFilters?.[key];
      setValue(typeof saved==="string" ? saved : "");
    };
    restore();
    window.addEventListener("popstate",restore);
    return ()=>window.removeEventListener("popstate",restore);
  },[key]);
  return [value,next=>{
    setValue(next);
    const state=window.history.state;
    window.history.replaceState({...state,hrReportFilters:{...state?.hrReportFilters,[key]:next}},"");
  }];
}
