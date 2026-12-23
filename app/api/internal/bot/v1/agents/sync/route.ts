import { postAgents } from '../../../agents';

export function POST(request: Request) {
  return postAgents(request, 'sync');
}

export const runtime = 'edge';
