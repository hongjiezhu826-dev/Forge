import { env } from 'cloudflare:workers';
import { requireTenantScope, revalidateTenantScope, type AccountGroupContext } from '../app/auth/accountGroupContext';
import { expectedHttpError } from '../lib/server/httpErrors';
import { administrationOwner, supplyError } from './administration';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

type Agent = {open_id:string;name:string;alias?:string};
type Stored = {version:number;agents:Agent[];known:Agent[]};
type Actor = {accountGroup?:AccountGroupContext};
const KEY='hr_bot_human_agents';
const CANDIDATE_PREFIX='hr_bot_human_candidate:';
const idPattern=/^ou_[A-Za-z0-9_-]{1,124}$/;

function aliasValue(value:unknown):string {
  if(typeof value!=='string'||!value.trim()||value.trim().length>40||/\p{Cc}/u.test(value))throw expectedHttpError('invalid_request');
  return value.trim();
}

function agentsValue(value:unknown, allowEmpty=true, maximum=10, uniqueNames=true):Agent[] {
  if(!Array.isArray(value)||value.length>maximum||(!allowEmpty&&value.length===0))throw expectedHttpError('invalid_request');
  const ids=new Set<string>(),names=new Set<string>();
  return value.map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(key=>!['name','open_id','alias'].includes(key)))throw expectedHttpError('invalid_request');
    const {open_id,name}=item as Record<string,unknown>;
    if(typeof open_id!=='string'||!idPattern.test(open_id)||typeof name!=='string'||!name||name!==name.trim()||name.length>120||/[\u0000-\u001f\u007f]/u.test(name)||ids.has(open_id)||(uniqueNames&&names.has(name)))throw expectedHttpError('invalid_request');
    ids.add(open_id);names.add(name);
    return 'alias' in item?{open_id,name,alias:aliasValue(item.alias)}:{open_id,name};
  });
}

function parseStored(text:string):Stored {
  let input:unknown;try{input=JSON.parse(text);}catch{throw supplyError('HR_AGENT_CONFIG_INVALID','客服设置不可用，请联系管理员。',503);}
  if(!input||typeof input!=='object'||Array.isArray(input))throw supplyError('HR_AGENT_CONFIG_INVALID','客服设置不可用，请联系管理员。',503);
  const row=input as {version?:unknown;agents?:unknown;known?:unknown};
  try{
    if(!Number.isSafeInteger(row.version)||Number(row.version)<1||Number(row.version)>=Number.MAX_SAFE_INTEGER)throw new Error('bad version');
    const agents=agentsValue(row.agents),known=agentsValue(row.known??row.agents,true,100,false);
    if(agents.some(agent=>!known.some(item=>item.open_id===agent.open_id&&item.name===agent.name)))throw new Error('unknown agent');
    return {version:Number(row.version),agents,known};
  }catch{throw supplyError('HR_AGENT_CONFIG_INVALID','客服设置不可用，请联系管理员。',503);}
}

function storedText(db:D1Database,group:string) {
  return db.prepare('SELECT value FROM forge_runtime_state WHERE account_group_id=? AND key=?').bind(group,KEY).first<string>('value');
}

async function read(db:D1Database,group:string):Promise<Stored|null>{
  const text=await storedText(db,group);
  return text===null?null:parseStored(text);
}

async function owner(actor:Actor,db:D1Database){
  const scope=await revalidateTenantScope(db,requireTenantScope(actor));
  if(!administrationOwner(scope))throw expectedHttpError('access_denied');
  return scope;
}

async function candidates(db:D1Database,group:string,current:Agent[]):Promise<Agent[]>{
  const rows=await db.prepare("SELECT key,value FROM forge_runtime_state WHERE account_group_id=? AND key LIKE ? ORDER BY key").bind(group,`${CANDIDATE_PREFIX}%`).all<{key:string;value:string}>();
  const found=new Map<string,Agent>();
  for(const agent of current)found.set(agent.open_id,{...agent});
  for(const row of rows.results){
    try{
      const [agent]=agentsValue([JSON.parse(row.value)],false);
      if(row.key===CANDIDATE_PREFIX+agent.open_id){
        const known=found.get(agent.open_id);
        found.set(agent.open_id,known?{...known,name:agent.name}:agent);
      }
    }catch{continue;}
  }
  const people=[...found.values()],nameCounts=new Map<string,number>(),knownIds=new Set(current.map(agent=>agent.open_id));
  for(const person of people)nameCounts.set(person.name,(nameCounts.get(person.name)??0)+1);
  return people.filter(person=>knownIds.has(person.open_id)||nameCounts.get(person.name)===1)
    .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.open_id.localeCompare(b.open_id));
}

export async function initializeHumanAgents(service:{groupId:string},input:unknown,db:D1Database=env.DB){
  const initial=agentsValue(input);
  const row:Stored={version:1,agents:initial,known:initial};
  await db.batch([
    tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)",service.groupId,service.groupId),
    db.prepare('INSERT OR IGNORE INTO forge_runtime_state(account_group_id,key,value,updated_at) VALUES (?,?,?,?)').bind(service.groupId,KEY,JSON.stringify(row),new Date().toISOString()),
  ]);
  return (await readHumanAgentsForBot(service,db))!;
}

export async function registerHumanAgent(service:{groupId:string},input:unknown,db:D1Database=env.DB){
  const [agent]=agentsValue([input],false);
  await db.batch([
    tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)",service.groupId,service.groupId),
    db.prepare(`INSERT INTO forge_runtime_state(account_group_id,key,value,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(account_group_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
      .bind(service.groupId,CANDIDATE_PREFIX+agent.open_id,JSON.stringify(agent),new Date().toISOString()),
  ]);
  return {ok:true};
}

export async function readHumanAgentsForBot(service:{groupId:string},db:D1Database=env.DB){
  const active=await db.prepare("SELECT 1 WHERE EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)").bind(service.groupId,service.groupId).first();
  if(!active)throw expectedHttpError('access_denied');
  const stored=await read(db,service.groupId);
  return stored?{version:stored.version,agents:stored.agents}:null;
}

export async function readHumanAgentSettings(actor:Actor,db:D1Database=env.DB){
  const scope=await owner(actor,db),stored=await read(db,scope.accountGroupId);
  return {initialized:!!stored,version:stored?.version??0,agents:stored?.agents??[],candidates:await candidates(db,scope.accountGroupId,stored?.known??[])};
}

export async function saveHumanAgentSettings(actor:Actor,input:unknown,db:D1Database=env.DB){
  const scope=await owner(actor,db);
  if(!input||typeof input!=='object'||Array.isArray(input))throw expectedHttpError('invalid_request');
  const value=input as {version?:unknown;openIds?:unknown;aliases?:unknown};
  if(Object.keys(value).some(key=>!['openIds','version','aliases'].includes(key))||!Number.isSafeInteger(value.version)||Number(value.version)<1||Number(value.version)>=Number.MAX_SAFE_INTEGER||!Array.isArray(value.openIds)||value.openIds.length>10||value.openIds.some(id=>typeof id!=='string'||!idPattern.test(id))||new Set(value.openIds).size!==value.openIds.length)throw expectedHttpError('invalid_request');
  const aliases=new Map<string,string>();
  if('aliases' in value){
    if(!value.aliases||typeof value.aliases!=='object'||Array.isArray(value.aliases))throw expectedHttpError('invalid_request');
    for(const [id,alias] of Object.entries(value.aliases)){
      if(!value.openIds.includes(id))throw expectedHttpError('invalid_request');
      aliases.set(id,aliasValue(alias));
    }
  }
  const previousText=await storedText(db,scope.accountGroupId);
  if(previousText===null)throw expectedHttpError('state_conflict');
  const previous=parseStored(previousText);
  if(previous.version!==value.version)throw expectedHttpError('state_conflict');
  const known=await candidates(db,scope.accountGroupId,previous.known),selected:Agent[]=[];
  for(const id of value.openIds){
    const item=known.find(candidate=>candidate.open_id===id);
    if(!item)throw expectedHttpError('state_conflict');
    const alias=value.aliases===undefined?item.alias:aliases.get(id);
    selected.push(alias===undefined?{open_id:id,name:item.name}:{open_id:id,name:item.name,alias});
  }
  try{agentsValue(selected);}catch{throw expectedHttpError('state_conflict');}
  const checks=selected.filter(agent=>!previous.known.some(old=>old.open_id===agent.open_id&&old.name===agent.name)).map(agent=>tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM forge_runtime_state WHERE account_group_id=? AND key=? AND json_extract(value,'$.open_id')=? AND json_extract(value,'$.name')=?)`,scope.accountGroupId,CANDIDATE_PREFIX+agent.open_id,agent.open_id,agent.name));
  const added=selected.filter(agent=>!previous.known.some(old=>old.open_id===agent.open_id));
  if(previous.known.length+added.length>100)throw supplyError('HR_AGENT_LIMIT','客服历史人员过多，请联系管理员。');
  const nextKnown=previous.known.map(old=>selected.find(agent=>agent.open_id===old.open_id)??old);
  const next:Stored={version:previous.version+1,agents:selected,known:[...nextKnown,...added]};
  await runTenantTransaction(db,scope,[db.prepare('UPDATE forge_runtime_state SET value=?,updated_at=? WHERE account_group_id=? AND key=? AND value=?')
    .bind(JSON.stringify(next),new Date().toISOString(),scope.accountGroupId,KEY,previousText)],{checks,requiredChanges:[0]});
  return {ok:true};
}
