"use client";
import {useEffect,useRef} from 'react';
import type {ProjectHub} from './projectHubTypes';
/** Debounce drafts across projects; only one request can own the save channel. */
export function useProjectAutosave({projects,dirtyIds,pausedIds,busy,save}:{projects:ProjectHub[];dirtyIds:ReadonlySet<string>;pausedIds:ReadonlySet<string>;busy:boolean;save:(project:ProjectHub)=>Promise<boolean>}){
 const saveRef=useRef(save),inFlight=useRef(false);
 useEffect(()=>{saveRef.current=save;},[save]);
 const candidate=projects.find(p=>dirtyIds.has(p.id)&&!pausedIds.has(p.id)&&p.lifecycle!=='archived'&&['sponsor','pm','pmo'].includes(p.accessRole));
 useEffect(()=>{
  if(!candidate||busy||inFlight.current)return;
  const timer=setTimeout(()=>{inFlight.current=true;void saveRef.current(candidate).finally(()=>{inFlight.current=false;});},600);
  return()=>clearTimeout(timer);
 },[candidate,busy]);
}
