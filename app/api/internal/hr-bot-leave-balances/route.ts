import { getLeaveBalances } from '../bot/leaveBalances';

export function GET(request: Request) {
  return getLeaveBalances(request, 'legacyLeaveBalances');
}

export const runtime = 'edge';
