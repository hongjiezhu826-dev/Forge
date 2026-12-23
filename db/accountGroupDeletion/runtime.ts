import {tenantTransactionCheck} from '../tenantTransactions';
import {deletionConflict} from './inventory';
import {AsyncLocalStorage} from 'node:async_hooks';
import {accountGroupError} from '../../app/auth/accountGroupContext';

export type DeletionRuntime=Readonly<{runtimeId:string;epoch:number}>;
const runtimes=new WeakMap<DeletionRuntime,D1Database>();
const storageContexts=new AsyncLocalStorage<Readonly<{runtimeId:unknown}>>();
const fileRuntimeUnavailable=()=>accountGroupError('ENTERPRISE_DELETION_RUNTIME_UNAVAILABLE',409,'附件服务正在切换或维护，请稍后重试。');

/** Entrypoint-owned binding, never a request header/body. Each async request retains
 * its original launch identity; overlapping requests cannot replace one another. */
export function withStorageRuntimeContext<T>(configuration:{FORGE_STORAGE_RUNTIME_ID?:unknown},operation:()=>T):T{
  return storageContexts.run(Object.freeze({runtimeId:configuration.FORGE_STORAGE_RUNTIME_ID}),operation);
}

/** Pre-launch compatibility is limited to a database with no registered runtime.
 * Once managed, an absent or stale server binding cannot silently become legacy. */
export async function readFileIoRuntime(db:D1Database):Promise<DeletionRuntime|null>{
  const expected=storageContexts.getStore()?.runtimeId;
  if(expected!==undefined){
    if(typeof expected!=='string')throw fileRuntimeUnavailable();
    try{return await readDeletionRuntime(db,expected);}
    catch(error){
      if(error instanceof Error && 'code' in error && error.code==='ENTERPRISE_DELETION_RUNTIME_UNAVAILABLE')throw fileRuntimeUnavailable();
      throw error;
    }
  }
  if(await db.prepare("SELECT 1 FROM account_group_deletion_runtime WHERE id='local'").first())
    throw fileRuntimeUnavailable();
  return null;
}

export function fileIoRuntimePredicate(db:D1Database,runtime:DeletionRuntime|null){
  return runtime?deletionRuntimePredicate(db,runtime):{
    sql:"NOT EXISTS(SELECT 1 FROM account_group_deletion_runtime WHERE id='local')",bindings:[],
  };
}

export async function assertFileIoRuntimeCurrent(db:D1Database,runtime:DeletionRuntime|null):Promise<void>{
  const gate=fileIoRuntimePredicate(db,runtime);
  if(!await db.prepare(`SELECT 1 WHERE ${gate.sql}`).bind(...gate.bindings).first())
    throw fileRuntimeUnavailable();
}

/** Server startup pins its runtime ID; this never registers a runtime or mints recovery proof. */
export async function readDeletionRuntime(db:D1Database,expectedRuntimeId:string):Promise<DeletionRuntime>{
  if(typeof expectedRuntimeId!=='string'||!expectedRuntimeId||expectedRuntimeId.length>256)throw deletionConflict('ENTERPRISE_DELETION_RUNTIME_UNAVAILABLE');
  const row=await db.prepare("SELECT runtime_id,epoch FROM account_group_deletion_runtime WHERE id='local' AND state='running' AND runtime_id=?")
    .bind(expectedRuntimeId).first<{runtime_id:string;epoch:number}>();
  if(!row)throw deletionConflict('ENTERPRISE_DELETION_RUNTIME_UNAVAILABLE');
  const handle=Object.freeze({runtimeId:row.runtime_id,epoch:row.epoch});runtimes.set(handle,db);return handle;
}

/** Identity-only validation permits a late observation to settle its own exact receipt. */
export function assertDeletionRuntimeIdentity(db:D1Database,runtime:DeletionRuntime):void {
  if(runtimes.get(runtime)!==db)throw deletionConflict('ENTERPRISE_DELETION_RUNTIME_UNAVAILABLE');
}
export function deletionRuntimePredicate(db:D1Database,runtime:DeletionRuntime){
  assertDeletionRuntimeIdentity(db,runtime);
  return {sql:"EXISTS(SELECT 1 FROM account_group_deletion_runtime WHERE id='local' AND state='running' AND runtime_id=? AND epoch=?)",bindings:[runtime.runtimeId,runtime.epoch]};
}
export function deletionRuntimeCheck(db:D1Database,runtime:DeletionRuntime){
  const gate=deletionRuntimePredicate(db,runtime);return tenantTransactionCheck(db,gate.sql,...gate.bindings);
}
