export const channelNames = {
  pool: "内部人才库", platform: "招聘平台", referral: "同行转介绍",
  community: "行业社群", alumni: "前同事网络", other: "其他登记来源",
} as const;
export type ChannelId = keyof typeof channelNames;

const sources: Record<string, ChannelId> = {
  "forge人才库": "pool", "内部人才库": "pool", "人才库": "pool", "招聘平台": "platform", "boss直聘": "platform", "猎聘": "platform",
  "智联招聘": "platform", "前程无忧": "platform", "同行转介绍": "referral", "转介绍": "referral", "内推": "referral",
  "员工推荐": "referral", "同行引荐": "referral", "行业社群": "community", "行业协会": "community", "前同事网络": "alumni", "前同事": "alumni",
};

export function channelOf(source: string): ChannelId {
  const key = source.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
  return Object.hasOwn(sources, key) ? sources[key] : "other";
}
