import {useEffect,useRef} from 'react';
import * as Y from 'yjs';

export default function PlainEditor({doc,readOnly=false,fontSize=14,wordWrap=true}){
  const input=useRef();
  useEffect(()=>{
    const area=input.current,text=doc.getText('code');let selection;
    area.value=text.toString();
    const before=transaction=>{
      selection=transaction.origin!==area&&document.activeElement===area?{
        start:Y.createRelativePositionFromTypeIndex(text,area.selectionStart,-1),
        end:Y.createRelativePositionFromTypeIndex(text,area.selectionEnd,-1),
        direction:area.selectionDirection,
      }:null;
    };
    const update=(_event,transaction)=>{
      if(transaction.origin===area)return;
      // Apply remote changes synchronously. A React-controlled value can lag a
      // transaction and turn the next keystroke into a deletion of remote text.
      area.value=text.toString();
      if(selection){const start=Y.createAbsolutePositionFromRelativePosition(selection.start,doc),end=Y.createAbsolutePositionFromRelativePosition(selection.end,doc);if(start&&end)area.setSelectionRange(start.index,end.index,selection.direction);}
    };
    const change=()=>{
      const old=text.toString(),next=area.value;let left=0,right=0;
      while(left<old.length&&left<next.length&&old[left]===next[left])left++;
      while(right<old.length-left&&right<next.length-left&&old[old.length-1-right]===next[next.length-1-right])right++;
      doc.transact(()=>{text.delete(left,old.length-left-right);text.insert(left,next.slice(left,next.length-right));},area);
    };
    doc.on('beforeTransaction',before);text.observe(update);area.addEventListener('input',change);
    return()=>{doc.off('beforeTransaction',before);text.unobserve(update);area.removeEventListener('input',change);};
  },[doc]);
  return <textarea ref={input} readOnly={readOnly} className="code-area" aria-label="Shared Python code" spellCheck="false" wrap={wordWrap?'soft':'off'} style={{fontSize,lineHeight:`${Math.round(fontSize*1.65)}px`,whiteSpace:wordWrap?'pre-wrap':'pre'}} defaultValue={doc.getText('code').toString()}/>;
}
