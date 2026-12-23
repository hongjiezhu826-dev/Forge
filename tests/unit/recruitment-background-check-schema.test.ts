import {expect,it} from 'vitest';
import {validateBackgroundCheckPayload} from '../../lib/recruitmentBackgroundCheck/schema';
import {INTAKE_SIGNATURE_PNG} from '../fixtures/recruitment-intake';
const minimal = () => ({identityNumber:'110101199001010011',consent:true,handwrittenSignature:INTAKE_SIGNATURE_PNG,authorizationVersion:'S8-07-v1'});
const legacy = () => ({...minimal(),education:[{school:'示例大学',major:'工程',degree:'本科',startDate:'2018-09',endDate:'2022-06'}],employment:[],noEmployment:true,references:[],referenceNote:'暂无可提供的证明人',qualifications:'',notes:''});
it('accepts authorization signature with identity number only and remains compatible with legacy history fields',()=>{
 const compact = validateBackgroundCheckPayload(minimal());
 expect(compact.identityNumber).toBe('110101199001010011');
 expect(compact.education).toBeUndefined();
 expect(validateBackgroundCheckPayload(legacy()).education).toHaveLength(1);
});
it.each([{candidateName:'override'},{identityNumber:''},{authorizationVersion:'other'},{handwrittenSignature:'data:image/svg+xml,<svg/>'},{consent:false},{notes:'x'.repeat(3001)},{noEmployment:'yes'}])('rejects invalid fields with a 400 domain error: %j',patch=>{expect(()=>validateBackgroundCheckPayload({...minimal(),...patch})).toThrowError(expect.objectContaining({status:400}));});
it('rejects nested unknown fields, invalid calendar dates and reversed intervals when legacy history is provided',()=>{for(const patch of [{secret:'x'},{startDate:'2022-02-30'},{startDate:'2025-01'}])expect(()=>validateBackgroundCheckPayload({...legacy(),education:[{...legacy().education[0],...patch}]})).toThrowError(expect.objectContaining({status:400}));});
