type Row = Record<string, unknown>;
const object = (v:unknown):Row => v && typeof v==="object" && !Array.isArray(v) ? v as Row : {};
const string = (v:unknown) => typeof v==="string" ? v.trim() : "";
export const companyIdentity = (s:string)=>s.normalize("NFKC").replace(/\s+/gu,"").toLowerCase();
export const companyKey=(company:string)=>companyIdentity(company).replace(/(?:股份有限公司|有限责任公司|有限公司|集团公司|集团|corporation|limited|ltd\.?)$/u,"");
const formal = (name:string)=>/(?:公司|集团|corporation|limited|ltd\.?)$/iu.test(name.trim());

export function matchesEmployer(name:string, query:string) {
  const employer=companyKey(name), search=companyKey(query);
  if(search.length<2 || !employer) return false;
  return formal(query) ? companyIdentity(name)===companyIdentity(query) : employer.includes(search);
}
export type CandidateWorkFact = {company:string;role:string;start?:string;end?:string;period?:string;current?:boolean};
const dateRange = /((?:19|20)\d{2}(?:[年./-]\d{1,2}月?)?)\s*[-~—至到]+\s*((?:19|20)\d{2}(?:[年./-]\d{1,2}月?)?|至今|现在)/u;

export function workFromResume(resume:string):CandidateWorkFact[] {
  const found:CandidateWorkFact[]=[];
  const lines=resume.split(/[\r\n]+/u).map(l=>l.trim()).filter(Boolean);
  let inExperience: boolean | undefined;
  for (const [i,line] of lines.entries()) {
    if (/^(?:工作经历|工作经验|任职经历|职业经历|work experience|employment history)\s*[:：]?$/iu.test(line)) {inExperience=true;continue;}
    if (/^(?:教育经历|教育背景|项目经历|专业技能|求职意向|家庭成员|联系方式|education|skills|projects)\s*[:：]?$/iu.test(line)) {inExperience=false;continue;}
    if (/家属|父亲|母亲|父母|配偶|亲属|父子|客户|供应商|合作方|推荐人|联系人|从未|并未|未曾|并非|并不|没有|不曾|联系电话|@/.test(line)) continue;
    const direct=/^(?:(?:本人|我)\s*)?(曾就职于|曾任职于|曾在|现就职于|现任职于)([\p{L}\p{N}（）()·&]{2,60}?(?:有限责任公司|股份有限公司|有限公司|集团公司))[\s，,]*(?:担任|任)([\p{L}· -]{2,28})(?=[。，,；;\n]|$)/u.exec(line);
    if(direct && (inExperience || /^(本人|我)/u.test(line))) {
      found.push({company:direct[2].trim(),role:direct[3].trim(),current:direct[1].startsWith("现")});
      continue;
    }
    const inlinePeriod = dateRange.exec(line);
    if (inExperience === false || (inExperience === undefined && inlinePeriod?.index !== 0)) continue;
    const employer=line.match(/[\p{L}\p{N}（）()·&]{2,60}(?:有限责任公司|股份有限公司|有限公司|集团公司)/u)?.[0];
    if(!employer) continue;
    const tail=line.slice(line.indexOf(employer)+employer.length).replace(/^[\s|/，,·\-—]+/u,"");
    const role=string(tail || lines[i+1]).replace(/^(?:职位|职务|岗位)\s*[:：]\s*/u,"");
    if(!role || role.length>32 || /[，,。；;@]|\d{4}|职责|公司/.test(role)) continue;
    if (inExperience === undefined && !/(?:工程师|主管|经理|专员|助理|总监|负责人|技术员|研发员)$/u.test(role)) continue;
    const period = inlinePeriod ?? dateRange.exec(lines[i-1] || "");
    found.push({company:employer,role,start:period?.[1],end:period?.[2]});
  }
  return found;
}

export function workFactsFromProfile(profile:Row, mayReadRegistration:boolean):CandidateWorkFact[] {
  const documents=[profile];
  if(mayReadRegistration) {
    documents.push(object(profile.externalRegistration));
    if(Array.isArray(profile.externalRegistrationHistory)) {
      documents.push(...profile.externalRegistrationHistory.map(entry=>object(object(entry).registration)));
    }
  }
  const facts:CandidateWorkFact[]=[];
  for(const doc of documents) {
    for(const key of ["workHistory","workExperiences","workExperience","employmentHistory","experiences","careerTimeline"]) {
      const entries=doc[key];
      if(!Array.isArray(entries)) continue;
      for(const value of entries) {
        const entry=object(value);
        if(key==="careerTimeline" && !["full_time","part_time","internship"].includes(string(entry.employmentType))) continue;
        const company=string(entry.company || entry.companyName || entry.organization || entry.employer);
        const role=string(entry.position || entry.jobTitle || entry.role || entry.title);
        if(company && role) facts.push({company,role,start:string(entry.startYm || entry.startDate || entry.start),
          end:string(entry.endYm || entry.endDate || entry.end),period:string(entry.period),current:entry.current===true || entry.isCurrent===true});
      }
    }
    const current=string(doc.currentCompany || doc.currentEmployer);
    const role=string(doc.currentTitle || doc.currentPosition);
    if(current && role) facts.push({company:current,role,current:true});
  }
  return facts.concat(workFromResume(string(profile.resumeText)));
}
