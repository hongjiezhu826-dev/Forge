import {PERFORMANCE_AI_FEATURES,validatePerformanceAiOutput,type PerformanceAiValidationContext} from '../../lib/performance/ai/contracts';

type Metadata=Readonly<{
  contract:'performance-ai-metadata/v1';
  feature:string;
  validationContext:PerformanceAiValidationContext;
}>;

function invalid(issues:string[]):never{
  throw Object.assign(new Error('AI_PROVIDER_RESPONSE_INVALID'),{name:'AiProviderOutputValidationError',issues});
}

function metadata(value:unknown):Metadata{
  if(!value||typeof value!=='object'||Array.isArray(value))return invalid(['metadata:contract']);
  const candidate=value as Record<string,unknown>;
  if(candidate.contract!=='performance-ai-metadata/v1'||typeof candidate.feature!=='string'||!PERFORMANCE_AI_FEATURES.includes(candidate.feature as never)||!candidate.validationContext||typeof candidate.validationContext!=='object'||Array.isArray(candidate.validationContext))return invalid(['metadata:contract']);
  return candidate as unknown as Metadata;
}

export function parsePerformanceProviderOutput(kind:'performance-candidate',content:string,metadataValue:unknown):unknown{
  if(kind!=='performance-candidate')return invalid(['outputKind:performance-candidate']);
  const pinned=metadata(metadataValue);
  let output:unknown;
  try{output=JSON.parse(content.trim().replace(/^```(?:json)?\s*/iu,'').replace(/\s*```$/u,'')) as unknown;}
  catch{return invalid(['response:json']);}
  const result=validatePerformanceAiOutput(pinned.feature,output,pinned.validationContext);
  if(!result.valid)return invalid(result.issues.map(item=>`${item.code}:${item.field}`).slice(0,12));
  return result.candidate;
}
