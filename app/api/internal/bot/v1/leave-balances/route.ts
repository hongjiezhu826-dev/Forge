import { getLeaveBalances } from '../../leaveBalances';

export function GET(request: Request) {
  return getLeaveBalances(request, 'leaveBalances');
}

export const runtime = 'edge';
