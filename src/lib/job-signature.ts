import {createHmac} from 'node:crypto';

export function jobSignature(id:string) {
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!key)throw Error('Missing job configuration');
  return createHmac('sha256',key).update('review-job:'+id).digest('hex');
}
