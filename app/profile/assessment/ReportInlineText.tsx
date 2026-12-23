import type {ReportInline} from '../../../lib/assessment/reportPresentation';
export function ReportInlineText({parts}:{parts:ReportInline[]}){
 return <>{parts.map((part,i)=>part.strong?<strong key={i}>{part.text}</strong>:part.text)}</>;
}
