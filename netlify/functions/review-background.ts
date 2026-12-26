import {jobSignature} from '../../src/lib/job-signature';
import {runReview} from '../../src/lib/run-review';
import {supabaseAdmin} from '../../src/lib/supabase';

export default async function handler(req:Request){
  const {id}=await req.json().catch(()=>({}));
  if(typeof id!=='string'|| !/^job-[a-f0-9-]{36}$/.test(id)||req.headers.get('x-job-auth')!==jobSignature(id))return;
  const {data:job,error}=await supabaseAdmin.from('projects').update({title:'正在审阅'})
    .eq('type','review-job').eq('id',id).eq('title','审阅中').select('user_id,data').maybeSingle();
  if(error)throw Error('Cannot claim review');
  if(!job)return;
  let data;
  try{
    const result=await runReview(job.user_id,job.data.body);
    data={done:true,status:result.status,payload:await result.json()};
  }catch{
    data={done:true,status:502,payload:{error:'未完成审阅，请稍后重试'}};
  }
  for(let i=0;i<3;i++){
    const saved=await supabaseAdmin.from('projects').update({data,title:'审阅完成'}).eq('type','review-job').eq('id',id).eq('user_id',job.user_id);
    if(!saved.error)return;
  }
  throw Error('Cannot save review');
}
