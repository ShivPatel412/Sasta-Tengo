import {z} from 'zod';
const tracking=z.object({tracking_id:z.string().regex(/^[1-9][0-9]{0,19}$/),tracking_version:z.number().int().positive(),correlation_id:z.uuid(),requestId:z.uuid()});
export function callbackEvent(input,executionId,outcome){
 const data=tracking.parse(input);
 if(data.requestId!==data.correlation_id)throw new Error('Correlation mismatch');
 const id=String(executionId);
 if(!/^[A-Za-z0-9_.:-]{1,128}$/.test(id))throw new Error('Invalid execution ID');
 const status=outcome==='verified_success'?'succeeded':outcome==='verified_failure'?'failed':'uncertain';
 return {id:data.tracking_id,version:data.tracking_version,status,execution_id:id,...(status==='succeeded'?{}:{error_code:'UNKNOWN'})};
}
