import type { DiagnosticDimension, ThesisIssue } from '../types';
export const dimensions = ['aiTrace','consistency','logic','format','academic'] as const;
export type Category = DiagnosticDimension | 'cross' | 'reference';
export type Finding = ThesisIssue & {dim: Category; section: number};
export type Review = {
  scores: number[];
  issues: Finding[];
  summary: string;
  chapters: Record<string,number>;
  facts: string;
};
export type Edit = {row:number; before:string; after:string; reason:string; risk?:string};
export type Source = {title:string;content:string};
export type Part = Source & {section:number};

export function chunks(sources:Source[], limit=11000) {
  const packs: Part[][]=[];
  let used=0;
  for(const [section,s] of sources.entries()){
    let rest=s.content;
    do {
      if(!packs.length || used+rest.length+s.title.length>limit){
        packs.push([]);used=0;
      }
      let end=Math.min(rest.length, limit-s.title.length);
      if (end<0 || (end===0 && rest.length)) throw Error('标题过长');
      if(end<rest.length){
        const boundary=Math.max(rest.lastIndexOf('\n',end-1),rest.lastIndexOf('。',end-1));
        if(boundary>end/2) end=boundary+1;
        if(/[\uD800-\uDBFF]/.test(rest.charAt(end-1))) end--;
        if(!end)throw Error('无法分段');
      }
      packs[packs.length-1].push({section,title:s.title,content:rest.slice(0,end)});
      used+=end+s.title.length;
      rest=rest.slice(end);
    }while(rest.length);
  }
  return packs;
}

const numbers=(s:string):string[]=>s.match(/\d+(?:\.\d+)?/g) || [];
function computed(token:string,source:string){
  const ns=Array.from(new Set(numbers(source).map(Number)));
  if(ns.length>45)return false;
  const value=Number(token);
  const near=(v:number)=>Number.isFinite(v) &&
    Math.abs(v-value)<(token.includes('.')?0.5*10**(-token.split('.')[1].length):1e-8)+1e-9;
  // Verify direct changes and differences in percentage points between two groups.
  const ratios:number[]=[];
  for(const a of ns)for(const b of ns){
    if([a-b,a+b,a*b].some(near))return true;
    if(b && [100*a/b,100*(a-b)/b,100*(a-b)/a].some(near))return true;
    if(a<=b && b && source.includes('%'))ratios.push(100*a/b);
  }
  return ratios.some(a=>ratios.some(b=>near(a-b)));
}
export function guard(before:string, after:string, basis:string) {
  if(!after.trim() || /[\r\n<>]/.test(after) || after.length>before.length*1.7+45)
    return '建议超出原段落范围';
  const cites=(s:string)=>s.match(/\[[\d\s,，、–-]+\]|【[^】]+】|（[^（）]*\d{4}[^（）]*）/g)||[];
  if(JSON.stringify(cites(before))!==JSON.stringify(cites(after)))return '引用发生变化';
  const claims=/现行|馆规|制度规定|根据规定|规定要求|相关规定|政策要求|调查显示|研究证明|研究表明|证实了|显著提高|显著降低|统计显著|必然导致|直接导致|随机分配|随机抽样|受访者表示|据报道|文献指出|实验发现|实验表明|p\s*[=＜＞]/gi;
  if((after.match(claims)||[]).some(x=>!before.includes(x))) return '可能引入未经证实的依据或结论';
  if(numbers(after).some(x=>!numbers(before).some(y=>Number(y)===Number(x)) && !computed(x,basis)))
    return '包含无法从本节数字直接复算的新数值';
  return '';
}
