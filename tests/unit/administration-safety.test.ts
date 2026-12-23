import {expect,it} from 'vitest';
import * as stock from '../../features/administration/stockContracts';
import {parseItem} from '../../features/administration/contracts';
const input={id:'9ace7871-7a89-4275-b365-242fdc067725',itemId:'pen',itemVersion:1,stockVersion:2,safetyVersion:0,safetyStock:10};
it('validates bounded safety policy requests and rejects unknown keys',()=>{
 expect(stock.parseSafetyStock(input)).toEqual(input);
 for(const safetyStock of [-1,1.5,'3',100000000,NaN])expect(()=>stock.parseSafetyStock({...input,safetyStock})).toThrow();
 for(const safetyVersion of [-1,1.2,'0',Number.MAX_SAFE_INTEGER])expect(()=>stock.parseSafetyStock({...input,safetyVersion})).toThrow();
 for(const change of [{id:'bad'},{itemId:''},{itemId:'x'.repeat(81)},{stockVersion:0},{itemVersion:Number.MAX_SAFE_INTEGER},{extra:1}])expect(()=>stock.parseSafetyStock({...input,...change})).toThrow();
 expect(stock.parseSafetyStock({...input,safetyStock:0})).toMatchObject({safetyStock:0});
 expect(stock.parseSafetyStock({...input,safetyStock:99999999})).toMatchObject({safetyStock:99999999});
});
it('preserves legacy new-item canonical shape and accepts safety only on creation',()=>{
 const item={name:'笔',unit:'支',specification:'',category:'',enabled:true,stockQuantity:2};
 expect(parseItem(item)).toEqual(item);
 expect(parseItem({...item,safetyStock:3})).toEqual({...item,safetyStock:3});
 expect(()=>parseItem({...item,safetyStock:-1})).toThrow();
 expect(()=>parseItem({...item,id:'pen',version:1,stockVersion:1,safetyStock:0})).toThrow();
});
