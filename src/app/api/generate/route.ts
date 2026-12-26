import {jobSignature} from '../../../lib/job-signature';
import { NextResponse } from 'next/server';
import { rateLimit, getClientIp } from '../../../lib/rate-limit';
import { supabaseAdmin } from '../../../lib/supabase';
import { getUserIdFromRequest } from '../../../lib/request-auth';
import {runReview} from '../../../lib/run-review';
import type { Source } from '../../../lib/audit';

const fail=(error:string,status:number)=>NextResponse.json({error},{status});
const jobType='review-job';
export async function GET(req:Request){
  const userId=await getUserIdFromRequest(req);
  if(!userId)return fail('登录已过期',401);
  const id=new URL(req.url).searchParams.get('job');
  if(!id||!/^job-[a-f0-9-]{36}$/.test(id))return fail('无效任务',400);
  const {data,error}=await supabaseAdmin.from('projects').select('data').eq('id',id).eq('type',jobType).eq('user_id',userId).maybeSingle();
  if(error)return fail('暂时无法获取进度',503);
  if(!data)return fail('未找到任务',404);
  if(!data.data.done)return NextResponse.json({job:id},{status:202,headers:{'Cache-Control':'no-store'}});
  return NextResponse.json(data.data.payload,{status:data.data.status,headers:{'Cache-Control':'no-store'}});
}
export async function POST(req:Request){
  if(!rateLimit(getClientIp(req)).allowed)return fail('请求太频繁，请稍后重试',429);
  const userId=await getUserIdFromRequest(req);
  if(!userId)return fail('请登录后检测',401);
  const {data:profile,error}=await supabaseAdmin.from('profiles').select('plan,plan_expire').eq('id',userId).single();
  if(error||!profile)return fail('无法读取套餐，请稍后重试',503);
  const paid=['basic','deep','season'].includes(profile.plan) && Date.parse(profile.plan_expire)>Date.now();
  const body=await req.json().catch(()=>null);
  const type=body?.type;
  const sections:Source[]=body?.sections;
  if(!['thesis','review','fix','recheck'].includes(type)||!Array.isArray(sections)||!sections.length||
     sections.length>500||sections.some(s=>!s||typeof s.title!=='string'||s.title.length>500||typeof s.content!=='string'))
    return fail('文稿结构无效，单次支持最多500节、标题500字符',400);
  const chars=sections.reduce((n,s)=>n+s.content.length,0);
  if(!chars||chars>100000)return fail('请提交 1 至 100000 字符的正文。超长文稿请分卷检测',400);
  const isFix=type==='fix';
  if(!paid){
    if(isFix||type==='recheck')return fail('修改需开通套餐',403);
    const {count,error}=await supabaseAdmin.from('usage_logs').select('id',{count:'exact',head:true})
      .eq('user_id',userId).eq('type','detect');
    if(error)return fail('暂时无法核对用量',503);
    if(count)return fail('免费检测次数已用完，请开通套餐',403);
  }
  const base=process.env.API_BASE_URL?.replace(/\/+$/,'');
  const key=process.env.THESIS_MODEL_KEY || process.env.API_KEY,model=process.env.API_MODEL;
  if(!base?.startsWith('https://')||!key||!model)return fail('模型服务未配置，未扣次数',503);

  if(!process.env.THESIS_MODEL_KEY)return runReview(userId,body);
  // Queue the input under the authenticated owner. The worker receives only an opaque identifier.
  const id='job-'+crypto.randomUUID();
  const db=supabaseAdmin.from('projects');
  await db.delete().eq('type',jobType).like('id','job-%').lt('created_at',new Date(Date.now()-3600000).toISOString());
  const {error:insertError}=await supabaseAdmin.from('projects').insert({id,user_id:userId,title:'审阅中',type:jobType,data:{body}});
  if(insertError)return fail('任务暂时无法创建',503);
  const target='https://starlit-profiterole-b37340.netlify.app/.netlify/functions/review-background';
  const started=await fetch(target,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','x-job-auth':jobSignature(id)},body:JSON.stringify({id}),signal:AbortSignal.timeout(12000)}).catch(()=>null);
  if(started?.status!==202){
    await supabaseAdmin.from('projects').delete().eq('id',id).eq('user_id',userId);
    return fail('审阅未能启动，请稍后重试',503);
  }
  return NextResponse.json({job:id},{status:202});
}
