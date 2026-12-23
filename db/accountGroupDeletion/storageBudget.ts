import {DomainError} from '../../lib/server/httpErrors';

export type DeletionReadBudget=Readonly<{deadline:number}>;
const cancelled=new WeakSet<DeletionReadBudget>();
const budgets=new WeakSet<DeletionReadBudget>();

function timeout(budget:DeletionReadBudget):never{
  cancelled.add(budget);
  throw new DomainError({code:'ENTERPRISE_DELETION_STORAGE_READ_TIMEOUT',status:503,
    publicMessage:'附件读取超时，本轮处理已暂停，请稍后重试。',reasonCode:'storage_read_timeout'});
}

/** One non-renewable, monotonic budget. Callers may shorten but never enlarge it. */
export function createDeletionReadBudget(durationMs=45_000):DeletionReadBudget{
  if(!Number.isInteger(durationMs)||durationMs<1||durationMs>45_000)throw new TypeError('Invalid deletion read budget');
  const budget=Object.freeze({deadline:performance.now()+durationMs});
  budgets.add(budget);return budget;
}

export function assertDeletionReadBudget(budget:DeletionReadBudget):number{
  if(!budgets.has(budget))throw new TypeError('Invalid deletion read budget');
  const remaining=budget.deadline-performance.now();
  if(cancelled.has(budget)||remaining<=0)timeout(budget);
  return remaining;
}

/** READS ONLY: a discarded result proves neither cancellation nor a missing object.
 * Never wrap delete/abort/put or callbacks with destructive continuations here.
 */
export async function readDeletionStorage<T>(budget:DeletionReadBudget,read:()=>Promise<T>):Promise<T>{
  const remaining=assertDeletionReadBudget(budget);
  const duration=Math.min(10_000,remaining),readDeadline=Math.min(budget.deadline,performance.now()+duration);
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const result=await Promise.race([
      Promise.resolve().then(()=>{assertDeletionReadBudget(budget);if(performance.now()>=readDeadline)timeout(budget);return read();}),
      new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>{try{timeout(budget);}catch(error){reject(error);}},duration);
      }),
    ]);
    assertDeletionReadBudget(budget);
    if(performance.now()>=readDeadline)timeout(budget);
    return result;
  }finally{if(timer!==undefined)clearTimeout(timer);}
}
