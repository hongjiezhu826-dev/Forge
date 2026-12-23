"use client";

import {useLayoutEffect,useRef} from "react";
import {Tabs,type TabsProps} from "../components/ui/Tabs";

export function QualificationModuleTabs(props:TabsProps) {
  const root=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const list=root.current?.querySelector<HTMLElement>('[role="tablist"]');
    if(!list)return;
    const reveal=()=>{
      const selected=list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if(!selected)return;
      const item=selected.getBoundingClientRect(),bounds=list.getBoundingClientRect();
      if(item.left<bounds.left)list.scrollLeft-=bounds.left-item.left;
      else if(item.right>bounds.right)list.scrollLeft+=item.right-bounds.right;
    };
    reveal();
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(reveal);
    observer?.observe(list);
    window.addEventListener("resize",reveal);
    return ()=>{observer?.disconnect();window.removeEventListener("resize",reveal);};
  },[props.value]);
  return <div ref={root} className="q-module-navigation"><Tabs {...props} className="qualification-tabs ui-tabs--underline"/></div>;
}
