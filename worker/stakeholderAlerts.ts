import {materializeStakeholderAlerts} from '../db/projectStakeholderAlerts';
import type {ScheduledJob} from './scheduledJobs';

export function stakeholderAlertJob(db:D1Database):ScheduledJob{
  return {name:'stakeholder-alerts',run:()=>materializeStakeholderAlerts(db)};
}
