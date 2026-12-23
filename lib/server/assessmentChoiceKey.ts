import type {PotentialDimensionId} from '../assessment/profile';
import {POTENTIAL_DIMENSIONS} from '../assessment/profile';

// Each row maps the four original answer values, before display shuffling.
// V2–V8 share the key only where the responses retain their original meanings.
// Frequency questions and "not encountered" have no forced-choice points.
const M='mental', P='people', C='change', R='results', S='selfAwareness', T='transfer', E='energy', X='creation';
export const CHOICE_KEY:Readonly<Record<string,readonly [PotentialDimensionId,PotentialDimensionId,PotentialDimensionId,PotentialDimensionId]>>={
  b01:[C,M,P,R], b02:[R,X,P,C], b03:[P,S,P,C], b04:[T,R,C,S],
  b05:[R,C,P,R], b06:[P,C,R,M], b07:[E,T,C,R], b08:[R,X,P,E],
  b09:[S,M,X,P], b10:[E,T,P,M], b11:[E,X,P,R], b12:[P,P,C,M],
  b13:[M,R,P,C], b14:[R,X,T,P], b15:[E,R,P,S], b16:[R,X,P,E],
  b25:[M,R,C,P], b26:[R,P,R,P], b27:[T,P,C,R], b28:[C,P,M,R],
  b29:[C,T,P,T], b30:[P,T,M,X], b31:[E,T,P,E], b32:[E,C,P,R],
  b101:[M,P,M,R], b102:[P,M,C,R], b103:[M,R,P,M], b104:[T,P,M,R],
  b105:[M,X,C,P], b106:[M,P,P,R], b107:[M,R,T,P], b108:[M,R,P,C],
  b109:[P,R,P,M], b110:[P,M,X,R], b111:[R,M,P,M], b112:[P,M,R,C],
  b113:[M,R,M,M], b114:[T,C,C,M], b115:[M,M,M,R], b116:[M,P,R,R],
  b117:[C,P,C,T], b118:[M,P,T,R], b119:[M,P,M,M], b120:[M,X,R,C],
  b121:[C,M,P,C], b122:[R,P,X,M], b123:[M,P,X,M], b124:[M,C,R,P],
  b125:[R,M,P,T], b126:[R,R,P,M], b127:[C,P,R,C], b128:[M,X,R,C],
  b141:[T,S,S,C], b142:[T,M,T,E], b143:[C,S,E,M], b144:[M,T,E,P],
  b145:[T,P,S,M], b146:[P,T,R,P], b147:[C,T,P,X], b148:[M,P,T,C],
  b149:[C,X,T,M], b150:[S,T,P,T], b151:[T,P,R,E], b152:[T,P,S,C],
  b153:[T,M,T,P], b154:[T,E,R,S], b155:[M,C,T,P], b156:[P,R,S,T],
  b157:[T,E,T,S], b158:[T,X,P,M], b159:[X,S,M,T], b160:[S,T,P,M],
  b161:[C,P,T,M], b162:[R,T,P,M], b163:[S,R,E,S], b164:[M,S,C,T],
  b165:[C,P,R,T], b166:[S,M,P,C], b167:[R,P,P,P], b168:[T,S,T,M],
  b181:[P,R,R,M], b182:[P,X,M,C], b183:[P,P,P,X], b184:[R,P,T,R],
  b185:[M,P,R,P], b186:[M,C,S,P], b187:[R,P,X,C], b188:[P,R,P,M],
  b189:[R,T,P,R], b190:[M,R,M,P], b191:[P,R,R,M], b192:[T,R,C,P],
  b193:[T,R,P,P], b194:[C,T,P,M], b195:[P,M,C,R], b196:[T,P,C,M],
  b197:[P,R,S,T], b198:[E,R,R,X], b199:[E,E,P,T], b200:[T,S,E,X],
  b201:[E,T,X,S], b202:[S,E,T,M], b203:[E,R,C,S], b204:[X,R,E,S],
  b205:[M,T,E,X], b206:[E,R,P,X], b207:[E,P,T,X], b208:[M,R,C,P],
  b209:[P,X,E,E], b210:[R,P,T,S], b211:[P,R,X,M], b212:[R,P,P,X],
  b213:[X,P,R,M], b214:[C,T,P,R], b215:[P,E,T,R], b216:[S,T,E,S],
  b217:[P,P,M,R], b218:[P,R,T,S], b219:[E,T,P,C], b220:[P,X,C,R],
  // personal-talent/v9 (b301-b420): 3 groups x 40 items, 4 distinct dims per item, exact 20 hits/dim/group (60 total).
  ...Object.fromEntries((() => {
    const pattern:readonly (readonly [PotentialDimensionId,PotentialDimensionId,PotentialDimensionId,PotentialDimensionId])[]=[
      [M,P,C,R],[S,T,E,X], [M,P,C,S],[R,T,E,X], [M,P,C,T],[R,S,E,X], [M,P,C,E],[R,S,T,X], [M,P,C,X],[R,S,T,E],
      [M,P,R,S],[C,T,E,X], [M,P,R,T],[C,S,E,X], [M,P,R,E],[C,S,T,X], [M,P,R,X],[C,S,T,E], [M,P,S,T],[C,R,E,X],
      [M,P,S,E],[C,R,T,X], [M,P,S,X],[C,R,T,E], [M,P,T,E],[C,R,S,X], [M,P,T,X],[C,R,S,E], [M,P,E,X],[C,R,S,T],
      [M,C,R,S],[P,T,E,X], [M,C,R,T],[P,S,E,X], [M,C,R,E],[P,S,T,X], [M,C,R,X],[P,S,T,E], [M,C,S,T],[P,R,E,X],
    ];
    return Array.from({length:120},(_,i)=>[`b${301+i}`,pattern[i%40]] as const);
  })()),
};

type Choice={id:string;kind:string;selectedValue?:number};
export function choiceSignals(answers:readonly Choice[]){
  const rows=answers.filter(q=>q.kind==='self-reported-situational-choice'&&q.selectedValue!==0);
  return POTENTIAL_DIMENSIONS.map(({id})=>{
    const selectedIds:string[]=[],opportunityIds:string[]=[];
    let expected=0;
    for(const row of rows){
      const key=CHOICE_KEY[row.id];
      const options=key.filter(label=>label===id).length;
      if(!options||options===key.length)continue;
      opportunityIds.push(row.id);
      expected+=options/key.length;
      if(key[row.selectedValue!-1]===id)selectedIds.push(row.id);
    }
    const opportunities=opportunityIds.length;
    const hits=selectedIds.length;
    // Relative preference, not ability. Account for questions with multiple options
    // in the same dimension. One extra expected hit moderates very sparse draws.
    const ratio=(hits+1)/(expected+1);
    const reference=!opportunities?null:!hits?1:ratio<1?1.5:ratio<1.5?2:2.5;
    return {id,selectedIds,opportunityIds,hits,opportunities,expected,reference};
  });
}
export function preferenceReferences(
  signal:ReturnType<typeof choiceSignals>[number],
  choiceTexts?:ReadonlyMap<string,{question:string;answer:string}>,
){
  // A non-selection is a relative trade-off, never evidence of a missing capability.
  const ids=signal.hits?signal.selectedIds:signal.opportunityIds;
  return ids.slice(0,4).map(answerId=>{
    const item=choiceTexts?.get(answerId);
    const chosen=item?.answer?`选择「${item.answer}」`:'所选做法';
    return {answerId,observation:signal.hits
      ?`本题${chosen}体现了这一方向的选择倾向，未核实实际应用效果。`
      :`本题优先${chosen}而非该方向选项，属于情境取舍，不能由未选项推断这个维度的能力。`};
  });
}
export const CHOICE_RULES=`迫选题按选中做法的主要含义，每次给对应维度记一次选择。同一道题的多个选项若指向同一维，按该维选项数占比折算机会。所有选项同向的题不提供区分信息。没有经历和频率题不参与计票。每维用（命中次数加一）除以（各题该维选项占比之和加一）。有机会但未命中记 1 分，命中后比值不到 1 记 1.5 分，达到 1 且不到 1.5 记 2 分，达到 1.5 记 2.5 分。没有可比机会时不设迫选分。计票反映相对选择倾向，只用于偏好参考和核对访谈。未选某个做法不能据此判定能力差。`;
