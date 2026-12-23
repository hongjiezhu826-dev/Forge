'use client';

import {Pagination, type PaginationProps} from '../components/ui/Pagination';
import {useAdministrationLocale} from './AdministrationLocale';

export function AdministrationPagination({total, unit = 'record', ...props}: Omit<PaginationProps, 'strings' | 'summary'> & {total: number; unit?: 'record' | 'group'}) {
 const {t} = useAdministrationLocale();
 return <Pagination {...props} total={total} label={props.label ?? t('分页')} summary={t(unit === 'group' ? '共 {0} 组' : '共 {0} 条', {'0': total})} strings={{
  navigation:t('页码导航'), previous:t('上一页'), next:t('下一页'), page:page=>t('第 {0} 页',{'0':page}), jump:t('跳转页码'), pageInput:t('页码'), pageCount:count=>t('共 {0} 页',{'0':count}), submit:t('跳转'),
 }} />;
}
