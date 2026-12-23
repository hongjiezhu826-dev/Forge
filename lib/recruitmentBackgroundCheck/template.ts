/** Transcribed from the supplied S8-07 背调授权书.docx; only original blanks are filled. */
export function backgroundAuthorizationParagraphs(input:{candidateName:string;identityNumber:string;contactPhone:string;contactEmail:string}):string[] {
 return [
 '为核验您的相关信息的真实性，我们（示例企业）对您本人进行背景调查。请仔细阅读以下授权内容并由本人签字确认。',
 `本人${input.candidateName}，身份证号：${input.identityNumber}。我同意示例企业对我本人进行背景核查。本人已知晓示例企业会通过自有渠道（包括但不限于本人提供的联系人、原单位同事、就读学校、学信网）核实本人的相关信息。对于上述公司在个人信息核查过程中可能产生的法律责任本人予以免除。`,
 '注意事项：',
 '①此授权书经授权人同意后生效。此次签署授权的员工背景调查只适用于核验人选背景信息的真实性，并不适用于公司从事营利性活动。员工背景调查结果仅限于本公司内部或其他因法律、法规或政府机关原因。',
 `②您有权于背调开展结束前撤销前述授权，您可联系我们进行操作。热线：${input.contactPhone}，邮箱：${input.contactEmail}。`,
 '背调内容包含下列各项中的部分或全部：身份验证、负面社会安全记录、民事诉讼、失信记录、教育经历核实、专业资格类证书核实、工作履历和表现、人事查档等。',
 ];
}
export const BACKGROUND_SECTION_FIELDS = [
 {key:'education',label:'教育经历',min:1,max:6,fields:[['school','学校'],['major','专业'],['degree','学历或学位'],['startDate','开始日期'],['endDate','结束日期']]},
 {key:'employment',label:'工作经历',min:0,max:10,fields:[['company','单位'],['position','岗位'],['startDate','开始日期'],['endDate','结束日期'],['description','工作内容（选填）']]},
 {key:'references',label:'证明人',min:0,max:8,fields:[['name','姓名'],['company','单位'],['relationship','与本人关系'],['phone','联系电话'],['email','电子邮箱（选填）']]},
] as const;
export const escapeBackgroundHtml = (value:unknown):string => String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
