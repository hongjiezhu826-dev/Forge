import { requireSingleUser } from '../../../auth/singleUserAuth';
import { RecommendationPageContent } from '../../RecruitmentRecommendation';

export const dynamic = 'force-dynamic';
export const metadata = { title: '简历推荐｜FORGE HR' };

export default async function RecommendationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ reply?: string | string[] }> }) {
  const { id } = await params;
  const query = await searchParams;
  const initialReply = query.reply === 'arrange_interview' || query.reply === 'not_suitable' ? query.reply : undefined;
  await requireSingleUser(`/recruitment/recommendations/${encodeURIComponent(id)}${initialReply ? `?reply=${initialReply}` : ''}`);
  return <RecommendationPageContent id={id} initialReply={initialReply} />;
}
