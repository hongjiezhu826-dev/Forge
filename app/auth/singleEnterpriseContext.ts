import type {AccountGroupActor} from '../../db/accountGroupTypes';
import {accountGroupError,resolveAccountGroupContext} from './accountGroupContext';

/** Fixed internal relation, not a selectable enterprise or an authorization fallback. */
export async function resolveSingleEnterpriseContext(database:D1Database,actor:AccountGroupActor,selected?:string|null){
  if(selected && selected!=='ag_example'){
    throw accountGroupError('ACCOUNT_GROUP_FORBIDDEN',403,'该企业入口已停用，请重新登录。');
  }
  return resolveAccountGroupContext(database,actor,'ag_example');
}
