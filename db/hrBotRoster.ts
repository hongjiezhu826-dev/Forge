import { expectedHttpError } from '../lib/server/httpErrors';
import { readFeishuDirectorySnapshot } from './core/feishuDirectory';
import { queryCanonicalEmployees } from './employee/canonicalDirectory';

export async function readBotRosterSnapshot(db: D1Database, accountGroupId: string) {
  const [roster, directory, bindings] = await Promise.all([
    queryCanonicalEmployees(db, { accountGroupId }, { mode: 'active_roster' }),
    readFeishuDirectorySnapshot(db, accountGroupId),
    db.prepare('SELECT employee_id,user_id FROM employee_account_bindings WHERE account_group_id=?')
      .bind(accountGroupId).all<{ employee_id: string; user_id: string }>(),
  ]);
  const group = await db.prepare(`SELECT id FROM account_groups g WHERE id=? AND status='active'
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`).bind(accountGroupId).first();
  if (!group) throw expectedHttpError('access_denied');
  const rosterIds = new Set(roster.map(employee => employee.id));
  const employeeByUser = new Map(bindings.results.filter(row => rosterIds.has(row.employee_id)).map(row => [row.user_id, row.employee_id]));
  const people = directory.people.map(person => ({
    id: person.id, name: person.name, departmentIds: person.departmentIds, leaderId: person.leaderId,
    employeeId: person.localUserId ? employeeByUser.get(person.localUserId) ?? null : null,
    unionId: person.unionId, phoneHash: person.phoneHash, enterpriseEmail: person.enterpriseEmail, staffStatus: person.staffStatus,
  }));
  const contactByEmployee = new Map(people.map(person => [person.employeeId, person]));
  const employees = roster.map(employee => {
    const contact = contactByEmployee.get(employee.id);
    return {
      id: employee.id, employeeNo: employee.employeeNo, name: employee.name,
      centerId: employee.centerId, centerName: employee.centerName,
      departmentId: employee.departmentId, departmentName: employee.departmentName, position: employee.position,
      employmentStatus: employee.employmentStatus, directoryId: contact?.id ?? null,
      phoneHash: contact?.phoneHash ?? '', enterpriseEmail: contact?.enterpriseEmail ?? '', unionId: contact?.unionId ?? '',
    };
  });
  return { employees, people, departments: directory.departments, lastObservedAt: directory.lastObservedAt, stale: directory.stale };
}
