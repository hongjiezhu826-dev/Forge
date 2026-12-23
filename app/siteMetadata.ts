import type { Metadata } from "next";
import { PRODUCT_VERSION } from "./release/releaseIdentity";

export const PUBLIC_SITE_ORIGIN = new URL("https://forge.example.invalid");

const title = `FORGE HR OS ${PRODUCT_VERSION}｜连接判断、项目与工作的 HR 运行平台`;
const description =
  `FORGE HR OS ${PRODUCT_VERSION} 以统一项目连接判断、任务、资料、沟通、审批、招聘与交付，让每项工作都能被继续、协作和复盘。`;

export function buildSiteMetadata(): Metadata {
  const imageUrl = new URL("/og.png", PUBLIC_SITE_ORIGIN).href;
  return {
    metadataBase: PUBLIC_SITE_ORIGIN,
    title,
    description,
    icons: { icon: "/icon.svg", shortcut: "/favicon.ico" },
    openGraph: {
      title,
      description,
      type: "website",
      locale: "zh_CN",
      images: [{ url: imageUrl, width: 1672, height: 941, alt: "FORGE HR OS｜推进一个可验证的 HR 判断" }],
    },
    twitter: { card: "summary_large_image", title, description, images: [imageUrl] },
  };
}
