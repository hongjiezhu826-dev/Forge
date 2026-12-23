import { postAgents } from '../../agents';

export function POST(request: Request) {
  return postAgents(request);
}

export const runtime = 'edge';
