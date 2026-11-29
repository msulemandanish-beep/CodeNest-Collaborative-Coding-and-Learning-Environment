import {useEffect,useRef} from 'react';
import Editor,{loader} from '@monaco-editor/react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import {MonacoBinding} from 'y-monaco';
self.MonacoEnvironment={getWorker:()=>new EditorWorker()};
loader.config({monaco});

const DARK_THEME='codenest-dark';
const LIGHT_THEME='codenest-light';
let themesReady=false;
function registerThemes(){
  if(themesReady)return;
  monaco.editor.defineTheme(DARK_THEME,{base:'vs-dark',inherit:true,rules:[
    {token:'comment',foreground:'728491',fontStyle:'italic'},
    {token:'keyword',foreground:'c5a8e8'},
    {token:'keyword.operator',foreground:'9fb3c2'},
    {token:'string',foreground:'b8d98a'},
    {token:'number',foreground:'e8b97e'},
    {token:'type',foreground:'7fcac1'},
    {token:'type.identifier',foreground:'7fcac1'},
    {token:'function',foreground:'8db9f2'},
    {token:'identifier.function',foreground:'8db9f2'},
    {token:'variable',foreground:'d8e2e9'},
    {token:'variable.predefined',foreground:'7fcac1'},
    {token:'delimiter',foreground:'9aabb8'},
  ],colors:{
    'editor.background':'#121a20','editor.foreground':'#d8e2e9','editorLineNumber.foreground':'#5f7280','editorLineNumber.activeForeground':'#c1ced6',
    'editorCursor.foreground':'#a9e878','editor.selectionBackground':'#41675b66','editor.lineHighlightBackground':'#ffffff07','editor.lineHighlightBorder':'#00000000',
    'editorIndentGuide.background1':'#27343d','editorIndentGuide.activeBackground1':'#4c626f','editorWidget.background':'#19232b','editorWidget.border':'#34434d',
    'editorSuggestWidget.background':'#19232b','editorSuggestWidget.border':'#34434d','editorSuggestWidget.selectedBackground':'#263a3d','editorHoverWidget.background':'#19232b','editorHoverWidget.border':'#34434d',
    'editorGutter.background':'#121a20','editorOverviewRuler.border':'#00000000','scrollbarSlider.background':'#81929d22','scrollbarSlider.hoverBackground':'#81929d44','scrollbarSlider.activeBackground':'#81929d66',
    'minimap.background':'#121a20','peekViewEditor.background':'#162027','peekViewResult.background':'#19232b','peekViewTitle.background':'#19232b','peekView.border':'#34434d'
  }});
  monaco.editor.defineTheme(LIGHT_THEME,{base:'vs',inherit:true,rules:[
    {token:'comment',foreground:'78868d',fontStyle:'italic'},
    {token:'keyword',foreground:'7652a6'},
    {token:'keyword.operator',foreground:'596a73'},
    {token:'string',foreground:'467b36'},
    {token:'number',foreground:'a7651f'},
    {token:'type',foreground:'19766c'},
    {token:'type.identifier',foreground:'19766c'},
    {token:'function',foreground:'2f67a8'},
    {token:'identifier.function',foreground:'2f67a8'},
    {token:'variable',foreground:'27343c'},
    {token:'variable.predefined',foreground:'19766c'},
    {token:'delimiter',foreground:'687984'},
  ],colors:{
    'editor.background':'#fbfcfa','editor.foreground':'#27343c','editorLineNumber.foreground':'#a0aaa7','editorLineNumber.activeForeground':'#5b6b68',
    'editorCursor.foreground':'#3f7f32','editor.selectionBackground':'#9acd7b55','editor.lineHighlightBackground':'#263e2c08','editor.lineHighlightBorder':'#00000000',
    'editorIndentGuide.background1':'#e2e8e2','editorIndentGuide.activeBackground1':'#b6c5b8','editorWidget.background':'#ffffff','editorWidget.border':'#d9e2da',
    'editorSuggestWidget.background':'#ffffff','editorSuggestWidget.border':'#d9e2da','editorSuggestWidget.selectedBackground':'#eaf2e7','editorHoverWidget.background':'#ffffff','editorHoverWidget.border':'#d9e2da',
    'editorGutter.background':'#fbfcfa','editorOverviewRuler.border':'#00000000','scrollbarSlider.background':'#5e746622','scrollbarSlider.hoverBackground':'#5e746644','scrollbarSlider.activeBackground':'#5e746666',
    'minimap.background':'#fbfcfa','peekViewEditor.background':'#f5f8f4','peekViewResult.background':'#ffffff','peekViewTitle.background':'#ffffff','peekView.border':'#d9e2da'
  }});
  themesReady=true;
}

export default function CodeEditor({doc,onCursor,height='390px',readOnly=false,fontSize=14,wordWrap=true,theme='dark'}){
  const binding=useRef(),instance=useRef();
  useEffect(()=>()=>binding.current?.destroy(),[doc]);
  useEffect(()=>{instance.current?.updateOptions({readOnly,fontSize,lineHeight:Math.round(fontSize*1.65),wordWrap:wordWrap?'on':'off'});},[readOnly,fontSize,wordWrap]);
  useEffect(()=>{registerThemes();monaco.editor.setTheme(theme==='light'?LIGHT_THEME:DARK_THEME);},[theme]);
  return <Editor height={height} theme={theme==='light'?LIGHT_THEME:DARK_THEME} language="python" defaultValue={doc.getText('code').toString()} onMount={editor=>{
    registerThemes();monaco.editor.setTheme(theme==='light'?LIGHT_THEME:DARK_THEME);
    instance.current=editor;
    binding.current?.destroy();binding.current=new MonacoBinding(doc.getText('code'),editor.getModel(),new Set([editor]));
    editor.onDidChangeCursorPosition(e=>onCursor?.(e.position.lineNumber));
  }} options={{fontFamily:'"Cascadia Code","JetBrains Mono",Consolas,"Courier New",monospace',fontSize,lineHeight:Math.round(fontSize*1.65),fontLigatures:true,padding:{top:16},readOnly,minimap:{enabled:false},scrollBeyondLastLine:false,automaticLayout:true,tabSize:4,insertSpaces:true,wordWrap:wordWrap?'on':'off',accessibilitySupport:'on',ariaLabel:'Shared Python code',renderLineHighlight:'gutter',renderWhitespace:'selection',bracketPairColorization:{enabled:true},guides:{indentation:true,highlightActiveIndentation:true},smoothScrolling:true,stickyScroll:{enabled:false},scrollbar:{verticalScrollbarSize:10,horizontalScrollbarSize:10,useShadows:false}}}/>;
}
