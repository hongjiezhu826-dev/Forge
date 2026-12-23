import {shanghaiDate} from './stakeholders/contracts';

export function taskDeadlineTone(date:string,now=new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return 'neutral';
  const remaining=(Date.parse(`${date}T00:00:00+08:00`)-Date.parse(`${shanghaiDate(now)}T00:00:00+08:00`))/86_400_000;
  return remaining<1?'danger':remaining>3?'success':'neutral';
}
