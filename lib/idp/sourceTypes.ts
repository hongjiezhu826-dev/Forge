import type {DimensionId} from '../talent/developmentTypes';

export type QualificationIdpSource={type:'qualification_review';reviewId:string;strategy:'next-level-gap'|'current-gap-next-level'|'current-level-gap'};
export type TalentIdpSource={type:'talent_assessment';publicationId:string;publicationVersion:number;employeeRecordId:string;selectedDimensionIds:DimensionId[]};
export type IdpSource=QualificationIdpSource|TalentIdpSource;
