import {renderBackgroundCheckPage} from '../../../lib/recruitmentBackgroundCheck/page';
export function GET() {
 const nonce=crypto.randomUUID().replaceAll('-','');
 return new Response(renderBackgroundCheckPage(nonce),{headers:{
 'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
 'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
 }});
}
