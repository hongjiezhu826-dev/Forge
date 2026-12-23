export type TalentCategory = "talent" | "rejected" | "withdrawn" | "talent_pool";
export type TalentDirectoryRoute = {category:TalentCategory; page:number};
export type TalentDirectoryLocation = TalentDirectoryRoute & {candidateId:string; query:string};
export const firstTalentPage:TalentDirectoryRoute = {category:"talent",page:1};

export function readTalentDirectoryRoute(params:URLSearchParams):TalentDirectoryRoute {
  const raw=params.get("category"), number=Number(params.get("page"));
  return {category:raw==="rejected" || raw==="withdrawn" || raw==="talent_pool"?raw:"talent",
    page:Number.isSafeInteger(number) && number>0 ? number:1};
}
export function writeTalentDirectoryRoute(url:URL,route:TalentDirectoryRoute) {
  if(route.category==="talent")url.searchParams.delete("category");else url.searchParams.set("category",route.category);
  if(route.page===1)url.searchParams.delete("page");else url.searchParams.set("page",String(route.page));
}
