import {useEffect,useRef} from 'react';
import {Compartment, EditorState, type Extension} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,highlightActiveLine,highlightSpecialChars,drawSelection} from '@codemirror/view';
import {defaultKeymap,history,historyKeymap} from '@codemirror/commands';
import {defaultHighlightStyle,syntaxHighlighting} from '@codemirror/language';

const labels:Record<string,string> = {python:'Python', javascript:'JavaScript', sql:'SQL',html:'HTML'};
const grammar:Record<string,()=>Promise<Extension>>={
  python:()=>import('@codemirror/lang-python').then(m=>m.python()),
  javascript:()=>import('@codemirror/lang-javascript').then(m=>m.javascript()),
  sql:()=>import('@codemirror/lang-sql').then(m=>m.sql()),
  html:()=>import('@codemirror/lang-html').then(m=>m.html()),
};
const gameTheme=EditorView.theme({
  '&':{background:'#101426',color:'#f4f1e8',border:'1px solid #625486',borderRadius:'.5rem',maxWidth:'100%',overflow:'hidden'},
  '&.cm-focused':{outline:'2px solid #ffbf47',outlineOffset:'2px'},
  '.cm-content':{fontFamily:'ui-monospace, SFMono-Regular, Consolas, monospace',fontSize:'1rem',minHeight:'10rem',padding:'.5rem 0',caretColor:'#ffbf47'},
  '.cm-scroller':{overflow:'auto',maxHeight:'28rem'},
  '.cm-gutters':{background:'#181d35',color:'#a7adc5',border:'none'},
  '.cm-activeLine':{background:'#252541'},
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground':{background:'#444273'},
},{dark:true});

export default function TechEditor({language,source,onChange}:{language:string;source:string;onChange:(source:string)=>void}){
  const mount=useRef<HTMLDivElement>(null);
  const editor=useRef<EditorView|null>(null);
  const current=useRef(source);
  const onChangeRef=useRef(onChange);
  current.current=source;
  onChangeRef.current=onChange;
  useEffect(()=>{
    if(!mount.current)return;
    const dialect=new Compartment();
    const view=new EditorView({
      parent:mount.current,
      state:EditorState.create({
        doc:current.current,
        extensions:[gameTheme,lineNumbers(),highlightActiveLine(),highlightSpecialChars(),drawSelection(),history(),
          keymap.of([...defaultKeymap,...historyKeymap]),syntaxHighlighting(defaultHighlightStyle,{fallback:true}),
          EditorView.lineWrapping,dialect.of([]),
          EditorView.contentAttributes.of({'aria-label':'Редактор '+(labels[language]??language),'role':'textbox','aria-multiline':'true','spellcheck':'false'}),
          EditorView.updateListener.of(update=>{if(update.docChanged)onChangeRef.current(update.state.doc.toString());}),
        ]
      }),
    });
    editor.current=view;
    void grammar[language]?.().then(extension=>{
      if(editor.current===view)view.dispatch({effects:dialect.reconfigure(extension)});
    }).catch(()=>{/* Remain editable without syntax colors if a separate chunk is offline. */});
    return ()=>{view.destroy();editor.current=null;};
  },[language]);
  useEffect(()=>{
    const view=editor.current;
    if(view && view.state.doc.toString()!==source) {
      view.dispatch({changes:{from:0,to:view.state.doc.length,insert:source}});
    }
  },[source]);
  return <div ref={mount} className="code-editor" data-language={language}/>;
}
