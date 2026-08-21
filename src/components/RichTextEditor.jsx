import React,{useEffect,useRef}from'react';
import{Bold,Italic,Underline,List,ListOrdered,Link as LinkIcon,Undo2,Redo2,Heading2,Quote,Code2,AlignLeft,AlignCenter,AlignRight,RemoveFormatting}from'lucide-react';

export default function RichTextEditor({value,onChange}){
  const ref=useRef(null);
  useEffect(()=>{if(ref.current&&ref.current.innerHTML!==value)ref.current.innerHTML=value||''},[value]);

  const exec=(cmd,arg=null)=>{
    document.execCommand(cmd,false,arg);
    ref.current?.focus();
    onChange(ref.current?.innerHTML||'');
  };

  const link=()=>{
    const url=window.prompt('Link URL');
    if(url)exec('createLink',url);
  };

  return <div className="rte">
    <div className="rte-toolbar">
      <button type="button" title="Undo" onClick={()=>exec('undo')}><Undo2/></button>
      <button type="button" title="Redo" onClick={()=>exec('redo')}><Redo2/></button>
      <i/>
      <button type="button" title="Heading" onClick={()=>exec('formatBlock','h2')}><Heading2/></button>
      <button type="button" title="Bold" onClick={()=>exec('bold')}><Bold/></button>
      <button type="button" title="Italic" onClick={()=>exec('italic')}><Italic/></button>
      <button type="button" title="Underline" onClick={()=>exec('underline')}><Underline/></button>
      <i/>
      <button type="button" title="Bulleted list" onClick={()=>exec('insertUnorderedList')}><List/></button>
      <button type="button" title="Numbered list" onClick={()=>exec('insertOrderedList')}><ListOrdered/></button>
      <button type="button" title="Quote" onClick={()=>exec('formatBlock','blockquote')}><Quote/></button>
      <button type="button" title="Code block" onClick={()=>exec('formatBlock','pre')}><Code2/></button>
      <i/>
      <button type="button" title="Align left" onClick={()=>exec('justifyLeft')}><AlignLeft/></button>
      <button type="button" title="Align center" onClick={()=>exec('justifyCenter')}><AlignCenter/></button>
      <button type="button" title="Align right" onClick={()=>exec('justifyRight')}><AlignRight/></button>
      <button type="button" title="Link" onClick={link}><LinkIcon/></button>
      <button type="button" title="Clear formatting" onClick={()=>exec('removeFormat')}><RemoveFormatting/></button>
      <select title="Text size" onChange={e=>exec('fontSize',e.target.value)} defaultValue="3">
        <option value="2">Small</option><option value="3">Normal</option><option value="4">Large</option><option value="5">XL</option>
      </select>
      <input title="Text color" type="color" onChange={e=>exec('foreColor',e.target.value)}/>
    </div>
    <div ref={ref} className="rte-content" contentEditable suppressContentEditableWarning onInput={()=>onChange(ref.current?.innerHTML||'')} data-placeholder="Write the role exactly as employees should see it…"/>
  </div>
}
