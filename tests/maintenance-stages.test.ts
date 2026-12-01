import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMaintenanceStage,maintenanceStages} from '../src/lib/maintenance-stages';
test('maintenance stage selection accepts only bounded known stages',()=>{
 for(const stage of maintenanceStages)assert.equal(parseMaintenanceStage({stage}),stage);
 for(const input of [null,[],{},'chat',{stage:'unknown'},{stage:'chat',workspaceId:'other'}])assert.throws(()=>parseMaintenanceStage(input));
});
