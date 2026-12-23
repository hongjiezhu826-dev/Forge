import type { Metadata } from 'next';
import { requireSingleUser } from '../auth/singleUserAuth';
import { PermissionState } from '../components/access/AccessState';
import { administrationSnapshot } from '../../db/administration';
import { feishuConfig } from '../../lib/server/feishuClient';
import { AdministrationWorkspace } from './AdministrationWorkspace';
import './administration.css';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'行政｜FORGE'};
export default async function AdministrationPage({searchParams}:{searchParams:Promise<{tab?:string}>}){
 const actor=await requireSingleUser('/administration');
 if(actor.role==='visitor'||actor.role==='recruitment_specialist')return <PermissionState title="行政" reason="物品领用仅向开放办公工作台的成员开放。"/>;
 const data=await administrationSnapshot(actor,1,feishuConfig());
 return <AdministrationWorkspace initialData={data} initialTab={(await searchParams).tab} withPageShell/>;
}
