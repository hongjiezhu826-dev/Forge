export type StakeholderDetailsVisibility = 'managers'|'project';

export type ProjectStakeholder = {
  id:string;
  projectId:string;
  name:string;
  orgRole:string;
  memberUsername:string|null;
  power:number;
  support:number;
  positioned:boolean;
  concern:string;
  detailsVisibility:StakeholderDetailsVisibility;
  revision:number;
  createdAt:string;
  updatedAt:string;
};

export type StakeholderSettings = {
  projectId:string;
  thresholdDays:number;
  revision:number;
  updatedAt:string;
};

export type StakeholderListResponse = {
  stakeholders:ProjectStakeholder[];
  capabilities:{canManage:boolean};
  settings:StakeholderSettings;
};

export type StakeholderScore = {power:number;support:number;positioned:boolean};
export type StakeholderHistoryItem = {
  id:string;
  stakeholderId:string;
  before:StakeholderScore;
  after:StakeholderScore;
  source:'manual'|'contact_log'|'ai_suggest';
  actor:string;
  createdAt:string;
};
export type StakeholderHistoryResponse = {items:StakeholderHistoryItem[];nextCursor:string|null};

export type StakeholderContact = {
  id:string;
  stakeholderId:string;
  contactDate:string;
  method:string;
  summary:string;
  reaction:string;
  power:number|null;
  support:number|null;
  detailsVisibility:StakeholderDetailsVisibility;
  actor:string;
  createdAt:string;
};
export type StakeholderContactsResponse = {items:StakeholderContact[];nextCursor:string|null};

export type CreateStakeholderInput = {
  projectId:string;name:string;orgRole:string;memberUsername:string|null;power:number;support:number;
  positioned:boolean;concern:string;detailsVisibility:StakeholderDetailsVisibility;requestKey:string;
};
export type UpdateStakeholderInput = {
  projectId:string;id:string;revision:number;requestKey:string;name?:string;orgRole?:string;
  memberUsername?:string|null;power?:number;support?:number;positioned?:boolean;concern?:string;
  detailsVisibility?:StakeholderDetailsVisibility;
};
export type DeleteStakeholderInput = {projectId:string;id:string;revision:number;requestKey:string};
export type ListStakeholderPageInput = {projectId:string;stakeholderId:string;cursor?:string};
export type CreateStakeholderContactInput = {
  projectId:string;stakeholderId:string;revision:number;contactDate:string;method:string;summary:string;
  reaction:string;power:number|null;support:number|null;detailsVisibility:StakeholderDetailsVisibility;requestKey:string;
};
export type UpdateStakeholderSettingsInput = {projectId:string;revision:number;thresholdDays:number;requestKey:string};
export type StakeholderCursor = {createdAt:string;id:string};
