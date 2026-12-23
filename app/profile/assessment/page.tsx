import Link from 'next/link';
import { resolveAccessManifest } from '../../auth/accessManifest';
import {requireSingleUser} from '../../auth/singleUserAuth';
import { PermissionState } from '../../components/access/AccessState';
import { BreadcrumbSeparator, PageShell } from '../../components/ui/PageShell';
import {ButtonLink} from '../../components/ui/Button';
import {AssessmentHub} from './AssessmentHub';
import './assessment.css';
export const dynamic='force-dynamic';
export const metadata={title:'个人测评中心｜FORGE HR OS',description:'潜能发挥度测评与潜能上限与方向测评统一入口，支持双测交叉诊断。'};
export default async function AssessmentPage(){
  const session=await requireSingleUser('/profile/assessment');
  const { operations } = (await resolveAccessManifest(session)).capabilities;
  if (session.role === 'visitor' || !operations.canView) {
    return <PermissionState reason={operations.reason} title="个人测评中心" />;
  }
  return <PageShell className="assessment-page" density="comfortable" title="个人测评中心"
    breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><Link href="/profile">个人中心</Link><BreadcrumbSeparator /><span aria-current="page">个人测评中心</span></>}
    actions={<ButtonLink href="/profile" variant="quiet">返回个人中心</ButtonLink>}>
    <AssessmentHub/>
  </PageShell>;
}
