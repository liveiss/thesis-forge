'use client';
import { useState } from 'react';
import type {Edit} from '../../lib/audit';

export default function Changes({edits,notes,onApply,onCancel}:{
  edits:Edit[];notes:string;onApply:(items:Edit[])=>void;onCancel:()=>void
}) {
  const [choices,setChoices]=useState<Record<number,boolean>>({});
  const accepted=edits.filter(e=>!e.risk && choices[e.row]);
  function choose(row:number,value?:boolean){
    setChoices(prev=>{const next={...prev}; if(value===undefined)delete next[row];else next[row]=value;return next});
  }
  return <div role="dialog" aria-modal="true" aria-label="修改对照" className="fixed inset-0 z-50 bg-theme-backdrop flex items-center justify-center p-3">
    <div className="bg-theme-card w-full max-w-4xl rounded-2xl max-h-[92dvh] flex flex-col shadow-2xl">
      <div className="p-5 border-b border-theme-subtle">
        <h2 className="font-semibold">修改对照 · {edits.length} 段</h2>
        <p className="text-xs text-theme-muted mt-2">请核实数据和事实。未选择的段落保留原文。含风险的建议已锁定。</p>
      </div>
      <div className="overflow-y-auto p-5 space-y-5 text-sm">
        {notes && <p className="text-amber-600">{notes}</p>}
        {!edits.length && <p>缺少可安全替换的内容，请根据报告核对原稿。</p>}
        {edits.map(e=><article key={e.row} className="border border-theme-subtle p-4 rounded-xl">
          <strong>第 {e.row+1} 段</strong>　{e.reason}
          <div className="grid md:grid-cols-2 gap-3 mt-3 leading-7">
            <div className="p-3 bg-theme-surface-3 rounded-lg whitespace-pre-wrap break-words"><b>原文</b><p>{e.before}</p></div>
            <div className="p-3 bg-emerald-500/10 rounded-lg whitespace-pre-wrap break-words"><b>建议稿</b><p>{e.after}</p></div>
          </div>
          {e.risk?<p className="mt-3 text-amber-600">已拦截 · {e.risk}</p>:
            <div className="flex gap-5 items-center mt-3">
              {choices[e.row]===undefined ? <>
                <button className="text-emerald-600" onClick={()=>choose(e.row,true)}>接受</button>
                <button onClick={()=>choose(e.row,false)}>拒绝</button>
              </>:<><span>{choices[e.row]?'已接受':'已拒绝'}</span><button onClick={()=>choose(e.row)}>撤销选择</button></>}
            </div>}
        </article>)}
      </div>
      <div className="border-t border-theme-subtle p-4 flex justify-end gap-5 items-center text-sm">
        <button onClick={onCancel}>保留原文</button>
        <button className="px-4 py-2 bg-teal-700 text-white rounded-lg disabled:opacity-40" disabled={!accepted.length}
          onClick={()=>onApply(accepted)}>应用并复检（{accepted.length}）</button>
      </div>
    </div>
  </div>
}
