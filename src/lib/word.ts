import JSZip from 'jszip';
import {countWords, detectSectionType, isTitleLine} from './utils';
import type {ThesisProject, ThesisSection} from '../types';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const paragraphs = (xml: Document) => Array.from(xml.getElementsByTagNameNS(W, 'p'));
const textNodes = (p: Element) => Array.from(p.getElementsByTagNameNS(W, 't'))
  .filter(t => t.closest('p') === p || !t.closest('p') && !Array.from(p.getElementsByTagNameNS(W,'p')).some(n => n.contains(t)));
function safeParagraph(p: Element) {
  if (p.parentElement?.localName !== 'body') return false;
  // Only plain runs are editable. A field, bookmark, link, drawing or mixed styling stays intact.
  const runs = Array.from(p.children).filter(e => e.localName !== 'pPr');
  const formats = new Set(runs.map(e => e.getElementsByTagNameNS(W,'rPr')[0]?.outerHTML ?? ''));
  return formats.size === 1 && runs.every(r => r.namespaceURI === W && r.localName === 'r' &&
    Array.from(r.children).every(e => e.namespaceURI === W && ['rPr','t'].includes(e.localName)));
}
async function openWord(file: Blob) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const source = await zip.file('word/document.xml')?.async('string');
  if (!source || /<!DOCTYPE/i.test(source)) throw Error('无法读取 Word 正文');
  const xml = new DOMParser().parseFromString(source,'application/xml');
  if (xml.querySelector('parsererror') || !paragraphs(xml).length) throw Error('文档结构不受支持');
  return {zip,xml};
}

export async function importWord(file: File) {
  const {xml} = await openWord(file);
  const sections: ThesisSection[] = [];
  let title = '';
  let current: ThesisSection | undefined;
  function begin(name:string) {
    current = {id:crypto.randomUUID(),title:name,type:detectSectionType(name) as ThesisSection['type'],
      content:'',wordCount:0,wordRows:[]};
    sections.push(current);
    return current;
  }
  paragraphs(xml).forEach((p,index)=>{
    const value = textNodes(p).map(e=>e.textContent).join('');
    if (!value.trim()) return;
    const style = p.getElementsByTagNameNS(W,'pStyle')[0]?.getAttributeNS(W,'val') || '';
    if (!current && !title && /^(Title|标题)$/i.test(style)) {title=value;return;}
    if (p.parentElement?.localName==='body' && (/^(Heading|标题)[1-9]$/i.test(style) ||
      (!style && !/^关键词/.test(value) && isTitleLine(value) && !/[。！？]/.test(value)))) {
      begin(value);
      return;
    }
    const sec = current || begin('正文');
    sec.wordRows!.push({index,original:value,locked:!safeParagraph(p)});
    sec.content += (sec.content ? '\n' : '')+value;
  });
  if (!sections.length) throw Error('没有可读文字');
  for(const s of sections) s.wordCount=countWords(s.content);
  return {sections,title:title || file.name.replace(/\.docx$/i,'')};
}

export async function exportWord(file: Blob, project: ThesisProject) {
  const {zip,xml} = await openWord(file);
  const ps = paragraphs(xml);
  let changed = false;
  for (const s of project.sections) {
    const rows=s.wordRows;
    const lines=s.content ? s.content.split('\n') : [];
    if (!rows || rows.length!==lines.length) throw Error('段落数量变化，请恢复原始文件');
    rows.forEach(({index,original,locked},i)=>{
      const p=ps[index];
      const nodes=p && textNodes(p);
      if (!nodes?.length || nodes.map(t=>t.textContent).join('')!==original) throw Error('所选原件与项目不匹配');
      if (lines[i]===original) return;
      if (locked || !safeParagraph(p)) throw Error('复杂段落已保护，未写入');
      let offset=0;
      nodes.forEach((node,j)=>{
        const end = j===nodes.length-1 ? lines[i].length : offset+(node.textContent?.length||0);
        const limit = /[\uD800-\uDBFF]/.test(lines[i].charAt(end-1)) ? end+1 : end;
        node.textContent=lines[i].slice(offset,limit);
        node.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
        offset=limit;
      });
      changed=true;
    });
  }
  if (!changed) return file;
  zip.file('word/document.xml',new XMLSerializer().serializeToString(xml));
  return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}

// Keep the package on this device. Cloud history only carries text and paragraph references.
export async function localWord(id:string, file?:Blob | null):Promise<Blob | undefined> {
  const db = await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('thesis-originals',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
  try {
    return await new Promise<Blob | undefined>((resolve,reject)=>{
      const tx=db.transaction('files',file===undefined?'readonly':'readwrite');
      const store=tx.objectStore('files');
      const req=file===undefined ? store.get(id) : file ? store.put(file,id) : store.delete(id);
      tx.oncomplete=()=>resolve(file===undefined?req.result:undefined);
      tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}
