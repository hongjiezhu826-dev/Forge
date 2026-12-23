import type {ProjectHub} from '../../app/projects/projectHubTypes';
import type {StakeholderTaskResult} from '../../db/projectStakeholderTasks';

export function mergeStakeholderTask(project:ProjectHub,result:StakeholderTaskResult):ProjectHub{
  if(project.id!==result.projectId||project.version>result.projectVersion)return project;
  return {...project,version:result.projectVersion,actions:project.actions.some(task=>task.id===result.taskId)?project.actions:[...project.actions,result.task]};
}
