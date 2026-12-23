export function returnToRecycle(query: { from?: string | string[] }) {
  return query.from === "trash" ? "/trash" : undefined;
}
export function restoredHref(href:string) {
  const [path,rawQuery]=href.split("?");
  if(!["/inbox","/cycles","/templates","/projects"].includes(path)) return null;
  const query=new URLSearchParams(rawQuery);
  if(!query.get(path==="/projects"?"id":"focus")) return null;
  query.set("from","trash");
  return path+"?"+query;
}
