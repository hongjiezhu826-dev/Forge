export const runtime = 'edge';
async function retired(request?:Request) {
  void request;
  return Response.json({error:'企业账号组功能已移除。',code:'ENTERPRISE_MANAGEMENT_RETIRED'},
    {status:410,headers:{'Cache-Control':'no-store'}});
}
export const GET=retired;
export const POST=retired;
export const PATCH=retired;
export const DELETE=retired;
