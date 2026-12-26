'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { ThesisProject, ThesisSection, ThesisDiagnostic, ThesisIssue, ThesisReport, DiagnosticDimension } from '../types';
import { countWords, generateDocx } from '../lib/utils';
import { getMaterialTemplate, getDimensionLabels, splitByTemplate, DEFAULT_MATERIAL_TEMPLATE_ID } from '../lib/templates';
import { useAuth } from '../lib/auth';
import { saveProject, listProjects, deleteProject, getProject, restoreProject, type ProjectMeta } from '../lib/db';
import { useToast } from './components/ToastProvider';

import LoginModal from './components/LoginModal';
import ImportView from './components/ImportView';
import SectionSidebar from './components/SectionSidebar';
import EditorView from './components/EditorView';
import AutoFixOverlay from './components/AutoFixOverlay';
import ThesisReportView from './components/ThesisReportView';
import PricingModal, { type PlanId } from './components/PricingModal';

import {dimensions,type Review,type Edit} from '../lib/audit';
import {localWord,exportWord, type importWord} from '../lib/word';
import Changes from './components/Changes';

export default function Home() {
  const { error: toastError, warning: toastWarning } = useToast();

  // ========== 用户系统 ==========
  const { user, logout, sendCode, verifyCode, canUse, recordUsage, updateUser } = useAuth();
  const [showLogin, setShowLogin] = useState(false);
  const [showPricing, setShowPricing] = useState(false);

  // ========== 论文数据 ==========
  const [project, setProject] = useState<ThesisProject | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [inputText, setInputText] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [materialTemplateId, setMaterialTemplateId] = useState(DEFAULT_MATERIAL_TEMPLATE_ID);
  const materialTemplate = getMaterialTemplate(materialTemplateId);
  const dimensionLabels = getDimensionLabels(materialTemplate);

  // ========== 检测状态 ==========
  const [diagnostics, setDiagnostics] = useState<Record<string, ThesisDiagnostic>>({});
  const [thesisReport, setThesisReport] = useState<ThesisReport | null>(null);
  const thesisDetectLoading = false;
  const [showThesisReport, setShowThesisReport] = useState(false);
  const [showMobileSectionSidebar, setShowMobileSectionSidebar] = useState(false);
  const diagnosticLoading = false;
  const fixingIssueId = null;
  const fixStage = '';
  const [autoFixStage, setAutoFixStage] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(true);
  const [highlightMode, setHighlightMode] = useState(true);
  const [, setRawText] = useState('');

  // ========== 项目历史 ==========
  const [projectHistory, setProjectHistory] = useState<ProjectMeta[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const selectedSection = project?.sections.find(s => s.id === selectedSectionId);
  const currentDiagnostic = selectedSectionId ? diagnostics[selectedSectionId] : null;

  // ========== 加载历史项目列表 ==========
  const refreshHistory = useCallback(async () => {
    if (!user) {
      setProjectHistory([]);
      return;
    }
    setHistoryLoading(true);
    try {
      const list = await listProjects(user.id);
      setProjectHistory(list);
    } catch (e) {
      console.warn('[加载历史] 失败', e);
    } finally {
      setHistoryLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const timer = setTimeout(() => {
      refreshHistory();
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshHistory]);

  // ========== 自动保存 ==========
  const autoSave = useCallback(async () => {
    if (!project || !user) return;
    try {
      await saveProject(user.id, project, diagnostics, thesisReport);
      // 静默刷新历史列表（不触发 loading）
      const list = await listProjects(user.id);
      setProjectHistory(list);
    } catch (e) {
      console.warn('[自动保存] 失败', e);
    }
  }, [project, diagnostics, thesisReport, user]);

  // 防抖自动保存：project 或 diagnostics 变化后 2 秒保存
  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => {
      autoSave();
    }, 2000);
    return () => clearTimeout(timer);
  }, [project, diagnostics, thesisReport, autoSave]);

  // ========== 加载历史项目 ==========
  const handleLoadProject = useCallback(async (projectId: string) => {
    if (!user) return;
    setHistoryLoading(true);
    try {
      const stored = await getProject(user.id, projectId);
      if (!stored) return;
      const { project: restoredProj, diagnostics: restoredDiag, report: restoredReport } = restoreProject(stored);
      setMaterialTemplateId(restoredProj.materialType || DEFAULT_MATERIAL_TEMPLATE_ID);
      clearChanges();setProject(restoredProj);
      setDiagnostics(restoredDiag);
      setThesisReport(restoredReport);
      if (restoredProj.sections.length > 0) {
        setSelectedSectionId(restoredProj.sections[0].id);
      }
      // 恢复输入区数据（方便再次导入）
      const fullText = restoredProj.sections.map(s => s.title + '\n' + s.content).join('\n\n');
      setInputText(fullText);
      setRawText(fullText);
      setProjectTitle(restoredProj.title);
    } catch (e) {
      console.warn('[加载项目] 失败', e);
      toastError('加载项目失败');
    } finally {
      setHistoryLoading(false);
    }
  }, [user]);

  // ========== 删除历史项目 ==========
  const handleDeleteProject = useCallback(async (projectId: string) => {
    if (!user) return;
    try {
      await deleteProject(user.id, projectId);
      setProjectHistory(prev => prev.filter(p => p.id !== projectId));
      // 如果当前打开的是被删除的项目，清空当前项目
      if (project?.id === projectId) {
        clearChanges();setProject(null);
        setSelectedSectionId('');
        setThesisReport(null);
        setShowThesisReport(false);
      }
    } catch (e) {
      console.warn('[删除项目] 失败', e);
      toastError('删除失败');
    }
  }, [user, project, projectHistory]);

  const handlePlanUpgraded = (plan: Exclude<PlanId, 'free'>, expiresAt: string) => {
    updateUser({ plan, planExpire: expiresAt });
  };

  // ========== 导入材料 ==========
  const handleImport = () => {
    if (!inputText.trim()) return;
    const text = inputText;
    const sections = splitByTemplate(materialTemplateId, text);
    const thesisSections: ThesisSection[] = sections.map((s, i) => ({
      id: `sec_${i}_${Date.now()}`,
      title: s.title,
      type: s.type as ThesisSection['type'],
      content: s.content,
      wordCount: countWords(s.content),
    }));

    const newProject: ThesisProject = {
      id:crypto.randomUUID(),
      materialType: materialTemplateId,
      title: projectTitle || (materialTemplateId === 'personal_statement' ? '个人陈述' : '未命名论文'),
      type: materialTemplate.defaultProject.type,
      major: materialTemplate.defaultProject.major,
      citationStyle: materialTemplate.defaultProject.citationStyle,
      wordLimit: materialTemplate.defaultProject.wordLimit,
      sections: thesisSections,
      references: [],
    };
    setProject(newProject);
    setDiagnostics({});
    setThesisReport(null);
    setShowThesisReport(false);
    if (thesisSections.length > 0) setSelectedSectionId(thesisSections[0].id);
  };

  type Pending = {edits:Edit[];notes:string;dim:DiagnosticDimension};
  const [pending,setPending]=useState<Pending|null>(null);
  const [undo,setUndo]=useState<{project:ThesisProject;diag:typeof diagnostics;report:ThesisReport|null;section:string}[]>([]);
  const original=useRef<File|null>(null);
  const ask = async <T,>(type:string, sections:ThesisSection[],extra:Record<string,unknown>={}):Promise<T>=>{
    let res=await fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({type,material:materialTemplateId,sections:sections.map(({title,content})=>({title,content})),...extra})});
    let data=await res.json();
    if(res.status===202 && data.job){
      const endpoint='/api/generate?job='+encodeURIComponent(data.job);
      const started=Date.now();
      let failures=0;
      while(res.status===202){
        if(Date.now()-started>900000)throw Error('等待超时，请不要重复提交');
        await new Promise(resolve=>setTimeout(resolve,3500));
        try{
          const next=await fetch(endpoint,{cache:'no-store'});
          if(next.status>=500 && failures<2)throw Error('查询中');
          data=await next.json();res=next;failures=0;
          if(res.status===202)setAutoFixStage('正在审阅，已等待 '+Math.round((Date.now()-started)/1000)+' 秒，请勿关闭页面');
        }catch{if(++failures>4)throw Error('获取进度失败，请检查网络');}
      }
    }
    if(res.status===401)setShowLogin(true);
    if(!res.ok||!data.result)throw Error(data.error || '检测失败');
    return data.result;
  };
  function ready(type:'detect'|'fix'){
    if(!user){setShowLogin(true);return false;}
    if(!canUse(type)){setShowPricing(true);return false;}
    return true;
  }
  async function busy(stage:string, task:()=>Promise<void>){
    setAutoFixStage(stage);
    try{await task();}catch(e){toastError(e instanceof Error ? e.message : '操作失败，请重试');}
    finally{setAutoFixStage('');}
  }
  const handleDetectAll=async()=>{
    if(!project||!ready('detect'))return;
    await busy('逐节核对数据、论证和引文…',async()=>{
      const r=await ask<Review & {coverage:ThesisReport['coverage']}>('thesis',project.sections);
      const find=(dim:string)=>r.issues.filter(i=>i.dim===dim).map(i=>({...i,
        category:[project.sections[i.section]?.title,i.category].filter(Boolean).join(' · ')}));
      setThesisReport({...scores(r),id:crypto.randomUUID(),timestamp:Date.now(),summary:r.summary,coverage:r.coverage,
        materialType:materialTemplateId,sectionScores:Object.fromEntries(project.sections.flatMap((s,i)=>
          typeof r.chapters?.[i]==='number'?[[s.id,r.chapters[i]]]:[])),
        crossSectionIssues:find('cross'),referenceIssues:find('reference')});
      setShowThesisReport(true);
      recordUsage('detect');
    });
  };
  function scores(r:Review){
    const dimension=(idx:number)=>({score:r.scores[idx],issues:r.issues.filter(i=>i.dim===dimensions[idx]||
      (idx===1&&i.dim==='cross')||(idx===4&&i.dim==='reference')).map(i=>({...i,startSnippet:i.evidence.slice(0,15)}))});
    return {aiTrace:dimension(0),consistency:dimension(1),logic:dimension(2),format:dimension(3),academic:dimension(4),
      overallScore:Math.round(r.scores.reduce((a,b)=>a+b,0)/5)};
  }
  const handleDetect=async()=>{
    if(!selectedSection || !ready('detect'))return;
    await busy('核查本节五个维度…',async()=>{
      const r=await ask<Review>('review',[selectedSection]);
      setDiagnostics(prev=>({...prev,[selectedSection.id]:{...scores(r),id:crypto.randomUUID(),timestamp:Date.now(),sectionId:selectedSection.id}}));
      recordUsage('detect');
    });
  };
  const preview=async(dim:DiagnosticDimension,issues:ThesisIssue[])=>{
    if(!selectedSection||!ready('fix'))return;
    const lines=selectedSection.content.split('\n');
    const rows=new Set<number>();
    for(const issue of issues){
      const needle=issue.evidence.replace(/^[“「"『]|[”」"』]$/g,'').trim();
      if(!needle)continue;
      for(const part of needle.split(/…+|\.{3,}|\n/)){
        if(!part.trim())continue;
        const matches=lines.flatMap((l,i)=>l.includes(part.trim())?[i]:[]);
        if(matches.length===1 && !selectedSection.wordRows?.[matches[0]]?.locked)rows.add(matches[0]);
      }
    }
    if(!rows.size){toastWarning('证据未唯一定位或涉及受保护段落，请在原稿手动核对');return;}
    await busy('生成修改对照，不改动原稿…',async()=>{
      const result=await ask<Pending>('fix',[selectedSection],{dim,rows:[...rows],issues});
      setPending({...result,dim});
      recordUsage('fix');
    });
  };
  const handleFixIssue=(dim:DiagnosticDimension,_index:number,issue:ThesisIssue)=>preview(dim,[issue]);
  const handleFixAll=(dim:DiagnosticDimension)=>preview(dim,currentDiagnostic?.[dim].issues||[]);
  const applyChanges=async(edits:Edit[])=>{
    if(!pending||!project||!selectedSection||!currentDiagnostic)return;
    const lines=selectedSection.content.split('\n');
    const {dim}=pending;
    for(const e of edits){
      if(lines[e.row]!==e.before || e.risk || selectedSection.wordRows?.[e.row]?.locked)return;
      lines[e.row]=e.after;
    }
    const content=lines.join('\n');
    const section={...selectedSection,content,wordCount:countWords(content)};
    setUndo(prev=>[...prev.slice(-19),{project,diag:diagnostics,report:thesisReport,section:section.id}]);
    setProject({...project,sections:project.sections.map(s=>s.id===section.id?section:s)});
    setPending(null);
    setThesisReport(null);
    setDiagnostics(prev=>{const next={...prev};delete next[section.id];return next;});
    await busy('已应用，正在复核本节…',async()=>{
      const r=await ask<Review>('recheck',[section],{dim});
      setDiagnostics(prev=>({...prev,[section.id]:{...scores(r),timestamp:Date.now(),sectionId:section.id,id:crypto.randomUUID()}}));
    });
  };
  const revert=()=>{
    const last=undo[undo.length-1];if(!last)return;
    setProject(last.project);setDiagnostics(last.diag);setThesisReport(last.report);
    setSelectedSectionId(last.section);setUndo(prev=>prev.slice(0,-1));
  };

  // ========== 导出 .txt ==========
  const handleExportTxt = () => {
    if (!project) return;
    let text = `${project.title}\n\n`;
    for (const s of project.sections) {
      text += `${s.title}\n${s.content}\n\n`;
    }
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ========== 导出 .docx ==========
  const handleExportDocx = async () => {
    if (!project) return;
    try {
      const source=project.wordId ? original.current || await localWord(project.wordId) : null;
      if(project.wordId && !source){
        toastError('本机未找到原件，请重新选择导入时的 Word 文件以还原排版');
        sourcePicker.current?.click();
        return;
      }
      const blob = source ? await exportWord(source,project) : await generateDocx(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.title}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toastError(err instanceof Error?err.message:'Word 导出失败，原稿未变');
    }
  };
  const sourcePicker=useRef<HTMLInputElement>(null);
  const clearChanges=()=>{original.current=null;setUndo([]);setPending(null);};

  // ========== 返回首页（保留输入数据）==========
  const handleBackToHome = () => {
    clearChanges();setProject(null);
    setSelectedSectionId('');
    setThesisReport(null);
    setShowThesisReport(false);
    // 保留 inputText / rawText / projectTitle，方便用户再次导入
  };

  // ========== 重置项目（清空所有数据）==========
  const handleReset = () => {
    clearChanges();setProject(null);
    setInputText('');
    setRawText('');
    setDiagnostics({});
    setThesisReport(null);
    setShowThesisReport(false);
    setSelectedSectionId('');
    setProjectTitle('');
  };

  // ========== 文件选择处理器 ==========
  const handleFileSelect = (text: string) => {
    setRawText(text);
    setInputText(text);
  };

  // ========== docx 结构化导入处理器 ==========
  const handleDocxSectionsSelect = ({sections,title}:Awaited<ReturnType<typeof importWord>>,file:File)=>{
    clearChanges();
    original.current=file;
    const wordId=crypto.randomUUID();
    void localWord(wordId,file).catch(()=>toastWarning('浏览器无法缓存原件，刷新后需要重新选择文件'));
    setRawText('');setInputText('');
    setProject({id:crypto.randomUUID(),wordId,title:projectTitle||title,materialType:materialTemplateId,
      ...materialTemplate.defaultProject,sections,references:[]});
    setDiagnostics({});setThesisReport(null);setShowThesisReport(false);setSelectedSectionId(sections[0].id);
  };

  // ========== 导入界面 ==========
  if (!project) {
    return (
      <div className="min-h-screen bg-theme-base">
        <ImportView
          user={user}
          projectTitle={projectTitle}
          selectedMaterialType={materialTemplateId}
          inputText={inputText}
          showLogin={showLogin}
          projectHistory={projectHistory}
          historyLoading={historyLoading}
          onLogin={() => setShowLogin(true)}
          onLogout={logout}
          onTitleChange={setProjectTitle}
          onMaterialTypeChange={setMaterialTemplateId}
          onTextChange={v=>{setInputText(v);setRawText(v);}}
          onImport={handleImport}
          onFileSelect={handleFileSelect}
          onDocxSectionsSelect={handleDocxSectionsSelect}
          onLoadProject={handleLoadProject}
          onDeleteProject={handleDeleteProject}
          onOpenPricing={() => setShowPricing(true)}
        />
        {showLogin && (
          <LoginModal sendCode={sendCode} verifyCode={verifyCode} onClose={() => setShowLogin(false)} />
        )}
        {showPricing && (
          <PricingModal
            currentPlan={user?.plan || 'free'}
            onPlanUpgraded={handlePlanUpgraded}
            onClose={() => setShowPricing(false)}
          />
        )}
      </div>
    );
  }

  // ========== 主界面 ==========
  return (
    <div className="min-h-screen text-theme-primary flex">
      {/* Desktop Section Sidebar */}
      <div className="hidden md:flex">
        <SectionSidebar
          project={project}
          selectedSectionId={selectedSectionId}
          diagnostics={diagnostics}
          userPhone={user?.phone}
          userPlan={user?.plan}
          detectCount={user?.detectCount}
          onSelectSection={setSelectedSectionId}
          onExportTxt={handleExportTxt}
          onExportDocx={handleExportDocx}
          onBackToHome={handleBackToHome}
          onReset={handleReset}
          onOpenPricing={() => setShowPricing(true)}
        />
      </div>

      {/* Mobile Section Sidebar Drawer */}
      {showMobileSectionSidebar && (
        <>
          <div
            className="fixed inset-0 bg-black/40 z-40 md:hidden"
            onClick={() => setShowMobileSectionSidebar(false)}
          />
          <div className="fixed left-0 top-0 bottom-0 w-64 z-50 md:hidden">
            <SectionSidebar
              project={project}
              selectedSectionId={selectedSectionId}
              diagnostics={diagnostics}
              userPhone={user?.phone}
              userPlan={user?.plan}
              detectCount={user?.detectCount}
              onSelectSection={(id) => {
                setSelectedSectionId(id);
                setShowMobileSectionSidebar(false);
              }}
              onExportTxt={handleExportTxt}
              onExportDocx={handleExportDocx}
              onBackToHome={() => {
                handleBackToHome();
                setShowMobileSectionSidebar(false);
              }}
              onReset={handleReset}
              onOpenPricing={() => {
                setShowPricing(true);
                setShowMobileSectionSidebar(false);
              }}
            />
          </div>
        </>
      )}

      {selectedSection && (
        <EditorView
          section={selectedSection}
          diagnostic={currentDiagnostic}
          diagnosticLoading={diagnosticLoading}
          dimensionLabels={dimensionLabels}
          thesisReport={thesisReport}
          thesisDetectLoading={thesisDetectLoading}
          autoFixStage={autoFixStage}
          highlightMode={highlightMode}
          showDiagnostics={showDiagnostics}
          fixingIssueId={fixingIssueId}
          fixStage={fixStage}
          onOpenSectionSidebar={() => setShowMobileSectionSidebar(true)}
          onRevert={undo.length?revert:undefined}
          onDetect={handleDetect}
          onDetectAll={handleDetectAll}
          onShowReport={() => setShowThesisReport(true)}
          onToggleHighlight={() => setHighlightMode(!highlightMode)}
          onToggleDiagnostics={() => setShowDiagnostics(!showDiagnostics)}
          onFixIssue={handleFixIssue}
          onFixAll={handleFixAll}
        />
      )}

      <input ref={sourcePicker} type="file" className="hidden" accept=".docx" onChange={async e=>{
        const file=e.target.files?.[0];e.target.value='';
        if(!file||!project.wordId)return;
        try{
          await exportWord(file,project);
          original.current=file;
          void localWord(project.wordId,file).catch(()=>{});
          await handleExportDocx();
        }catch{toastError('原件不匹配，请选择导入时的文件');}
      }}/>
      {pending && <Changes {...pending} onCancel={()=>setPending(null)} onApply={applyChanges}/>}
      <AutoFixOverlay stage={autoFixStage} />

      {showThesisReport && thesisReport && (
        <ThesisReportView
          report={thesisReport}
          sections={project.sections}
          onClose={() => setShowThesisReport(false)}
        />
      )}

      {showLogin && (
        <LoginModal sendCode={sendCode} verifyCode={verifyCode} onClose={() => setShowLogin(false)} />
      )}

      {showPricing && (
        <PricingModal
          currentPlan={user?.plan || 'free'}
          onPlanUpgraded={handlePlanUpgraded}
          onClose={() => setShowPricing(false)}
        />
      )}
    </div>
  );
}
