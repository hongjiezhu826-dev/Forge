import { Detail } from "../Detail";
import { protectedPage, listQuery, type Search } from "../entry";
import "../probation.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "试用期档案｜FORGE HR OS" };
export default async function ProbationDetail({
  params,
  searchParams,
}: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<Search>;
}) {
  const { caseId } = await params;
  const query = await searchParams;
  const returnQuery = new URLSearchParams(listQuery(query));
  if (typeof query.tab === "string") returnQuery.set("tab", query.tab);
  if (query.edit==="goals") returnQuery.set("edit","goals");
  if (query.version !== undefined)
    returnQuery.set(
      "version",
      typeof query.version === "string" ? query.version : "invalid",
    );
  const path =
    "/probation/" +
    encodeURIComponent(caseId) +
    (returnQuery.size ? "?" + returnQuery : "");
  return protectedPage(path, () => (
    <Detail
      key={path}
      id={caseId}
      requestedVersion={
        query.version === undefined
          ? undefined
          : typeof query.version === "string"
            ? query.version
            : ""
      }
      initialTab={typeof query.tab === "string" ? query.tab : ""}
      goalIntent={query.edit==="goals" ? "edit" : undefined}
      backQuery={listQuery(query)}
    />
  ));
}
