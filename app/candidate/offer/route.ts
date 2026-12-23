import { renderOfferReplyPage } from "../../../lib/recruitmentOffer/page";

export function GET() {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  return new Response(renderOfferReplyPage(nonce), { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store, private",
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
  } });
}
