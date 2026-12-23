import { postAgents } from '../../../agents';

export function POST(request: Request) {
  return postAgents(request, 'register');
}

export const runtime = 'edge';
