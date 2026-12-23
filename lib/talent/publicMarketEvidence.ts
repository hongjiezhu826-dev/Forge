import { publicSourceUrl, type MarketSource } from "./sourcingResearch";

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function shortText(value: unknown, max: number) {
  return typeof value === "string" && value.trim().length <= max ? value.trim() : "";
}

export const comparable = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\s\u200b-\u200d\ufeff]+/gu, "");
export const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const legalEnding = /有限(?:责任)?公司|股份公司|集团公司|分公司|合伙企业|株式会社|(?:机械|电子|设备|制造|电器)厂|\b(?:corporation|incorporated|limited|gmbh|ltd|llc|inc|plc)\b/iu;
export const legalName = (value: string) => legalEnding.test(value) || /(?:公司|总厂|集团|工厂|事务所|商行|合作社)$/.test(value) || /\b(?:AG|SE|S\.?A\.?|Co\.?)$/iu.test(value);

const secondaryDomains = /(?:^|\.)(?:sohu\.com|163\.com|toutiao\.com|thepaper\.cn|ifeng\.com|people\.com\.cn|xinhuanet\.com|chinanews\.com(?:\.cn)?|sina\.com\.cn|36kr\.com|zhihu\.com|tieba\.baidu\.com|bbs\.tianya\.cn|reddit\.com|wikipedia\.org|baike\.(?:baidu|sogou|so)\.com|baike\.com|qcc\.com|tianyancha\.com|aiqicha\.baidu\.com|zhipin\.com|51job\.com|zhaopin\.com|liepin\.com|jobui\.com|yingjiesheng\.com)$/iu;
const secondaryTitle = /新闻报道|最新新闻|企业新闻|新闻稿|新闻中心\s*[-|｜]|媒体报道|媒体转载|转载[自：:]|报讯|记者报道|快讯[：:]|招聘(?:公告|启事|简章|信息|岗位|职位)|校园招聘|社会招聘|校招公告|最新职位|职位详情|人才招聘\s*[-|｜]|论坛(?:帖子|讨论区)|通讯录|联系电话大全|联系方式大全|工商信息查询|招聘信息|press release|news (?:report|article)|job (?:listing|opening|description)|hiring now|message board/iu;
const searchEngine = /(?:^|\.)(?:google\.[a-z.]{2,12}|bing\.com|baidu\.com|so\.com|sogou\.com|duckduckgo\.com|yahoo\.[a-z.]{2,12}|yandex\.[a-z.]{2,8}|ecosia\.org|brave\.com)$/iu;
const newsPublisher = /(?:^|\.)(?:reuters\.com|apnews\.com|bbc\.(?:com|co\.uk)|bloomberg\.com|cnbc\.com|cnn\.com|nytimes\.com|theguardian\.com|ft\.com|wsj\.com|scmp\.com|chinadaily\.com\.cn|xinhua\.cn)$/iu;
const resultsTitle = /搜索结果|网页搜索|百度一下|百度搜索|谷歌搜索|必应搜索|搜狗搜索|360搜索|(?:Google|Bing|Yahoo|DuckDuckGo|Yandex)\s*(?:搜索|search)|search results(?: for)?\b/iu;
const publication = /(?:日报|晚报|晨报|商报|时报|周报|都市报|财经报|新闻网|新闻周刊)(?:网|客户端|数字报|电子版)?(?:\s*[-_—|｜·:：–]|$)|(?:^|\s[-|–—]\s)(?:the\s+)?[\p{L}\s]{0,45}\b(?:newspaper|daily news|gazette|herald|tribune|chronicle|times|post)\s*$/iu;

export function primaryPage(source: MarketSource) {
  const safe = publicSourceUrl(source.url);
  if (!safe || !source.title || !source.excerpt) return;
  const url = new URL(safe);
  if (secondaryDomains.test(url.hostname) || newsPublisher.test(url.hostname) || /^(?:news|epaper|bbs|jobs)\./iu.test(url.hostname)) return;
  if (resultsTitle.test(source.title) || publication.test(source.title)) return;
  if (searchEngine.test(url.hostname) && (/^(?:search|scholar)\./iu.test(url.hostname) ||
    /^\/(?:search|s|web|list|html|lite|link|ck\/a|results|baidu)(?:\/|$)/iu.test(url.pathname) ||
    ["q","query","wd","word","keyword","p","text"].some(key => url.searchParams.has(key)))) return;
  if (/\/(?:site[-_]?search|search[-_]?results|search)(?:\.[a-z]+)?\/?$/iu.test(url.pathname) || /^(?:search|serp)\./iu.test(url.hostname)) return;
  if (/(?:^|\/)(?:news|press-releases?|bbs|forum\/threads?|threads?|jobs?|recruitment|jobdetail|zhaopin)(?:\/|[-_.]|$)/iu.test(url.pathname)) return;
  if (secondaryTitle.test(source.title) || /(?:来源\s*[：:]\s*[^\n]{0,16}(?:日报|晚报|新闻网)|(?:本文|文章)转载自|本报(?:讯|记者)|记者(?:采访|走访|从.{0,20}获悉)|通讯员.{1,10}报道)/u.test(source.excerpt.slice(0, 450))) return;
  return url;
}

export type SourcePassage = { quote: string; before: string; after: string };

/** Return contiguous original characters. Only layout whitespace, width and case are equivalent. */
export function passages(body: string, requested: unknown): SourcePassage[] {
  const quote = shortText(requested, 650), needle = comparable(quote);
  if (needle.length < 3 || /[…]|\.{3,}|\n\s*---+\s*\n/u.test(quote)) return [];
  const indexes: number[] = [];
  let text = "", offset = 0;
  for (const character of body) {
    const normalized = comparable(character);
    text += normalized;
    for (let n = 0; n < normalized.length; n++) indexes.push(offset);
    offset += character.length;
  }
  const matches: SourcePassage[] = [];
  for (let index = text.indexOf(needle); index !== -1; index = text.indexOf(needle, index + needle.length)) {
    const start = indexes[index], last = indexes[index + needle.length - 1];
    const end = last + (body.codePointAt(last)! > 0xffff ? 2 : 1);
    matches.push({ quote: body.slice(start, end), before: body.slice(0, start), after: body.slice(end) });
  }
  return matches;
}

export function numberedSource(row: Record<string, unknown>, sources: MarketSource[]) {
  return Number.isInteger(row.source) && Number(row.source) >= 1 ? sources[Number(row.source) - 1] : undefined;
}
