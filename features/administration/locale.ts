import {SUPPLY_CATALOG_TERMS} from './catalogTranslations';

export type SupplyLocale='zh'|'th'|'vi';
export type SupplyItemTranslation={name:string;specification:string;category:string;unit:string};
export type SupplyItemTranslations=Partial<Record<SupplyLocale,Partial<SupplyItemTranslation>>>;
export type SupplyTranslatableItem={name?:string;itemName?:string;specification?:string;category?:string;unit?:string;translations?:SupplyItemTranslations};
const fields=['name','specification','category','unit'] as const;

export function normalizeSupplyLocale(value:unknown):SupplyLocale {
 const short=typeof value==='string'?value.trim().toLowerCase().split(/[-_]/u)[0]:'';
 return short==='th'||short==='vi'?short:'zh';
}
export function localeTag(locale:SupplyLocale):string {
 return locale==='th'?'th-TH-u-ca-gregory':locale==='vi'?'vi-VN':'zh-CN';
}
/** Apply only to explicit catalogue fields, never employee notes or reasons. */
export function translateSupplyText(value:string,locale:SupplyLocale):string {
 const known=SUPPLY_CATALOG_TERMS[value]??SUPPLY_CATALOG_TERMS[value.trim()];
 return known?.[locale]??value;
}
export function localizeSupplyItem<T extends SupplyTranslatableItem>(item:T,locale:SupplyLocale):T {
 const result={...item};
 for(const field of fields){
  const sourceField=field==='name'&&typeof item.name!=='string'&&typeof item.itemName==='string'?'itemName':field;
  const source=item[sourceField];
  if(typeof source!=='string')continue;
  const explicit=item.translations?.[locale]?.[field];
  (result as SupplyTranslatableItem)[sourceField]=typeof explicit==='string'?explicit:translateSupplyText(source,locale);
 }
 return result;
}
export function localizeSupplyRecordItem<T extends SupplyTranslatableItem>(item:T,locale:SupplyLocale):T {
 return localizeSupplyItem(item,locale);
}
export function withSupplyTranslations<T extends SupplyTranslatableItem>(item:T):T & {translations:Record<'th'|'vi',SupplyItemTranslation>&SupplyItemTranslations} {
 const translations={...item.translations} as Record<'th'|'vi',SupplyItemTranslation>&SupplyItemTranslations;
 for(const locale of ['th','vi'] as const){
  const translated=localizeSupplyItem(item,locale);
  translations[locale]={name:translated.name??translated.itemName??'',specification:translated.specification??'',category:translated.category??'',unit:translated.unit??''};
 }
 return {...item,translations};
}

