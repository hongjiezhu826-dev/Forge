import { AsyncLocalStorage } from "node:async_hooks";
const background=new AsyncLocalStorage<ExecutionContext>();
export function withBackgroundTasks<T>(context:ExecutionContext,run:()=>T){return background.run(context,run);}
export function backgroundScheduler(){
 const context=background.getStore();
 if(!context)throw new Error("后台执行环境暂不可用，请稍后重试。");
 return (work:Promise<unknown>)=>context.waitUntil(work);
}
