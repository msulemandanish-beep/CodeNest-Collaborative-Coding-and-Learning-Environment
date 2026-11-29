import {useEffect,useState} from 'react';

const KEY='codenest-theme';
const CHANGE='codenest-theme-change';
export function readTheme(){return localStorage.getItem(KEY)==='light'?'light':'dark';}
function paint(theme){document.documentElement.dataset.cnTheme=theme;document.documentElement.style.colorScheme=theme;}
if(typeof document!=='undefined')paint(readTheme());
export function useTheme(){
  const [theme,setThemeState]=useState(readTheme);
  useEffect(()=>{const sync=event=>setThemeState(event.detail||readTheme());window.addEventListener(CHANGE,sync);return()=>window.removeEventListener(CHANGE,sync);},[]);
  const setTheme=value=>{const next=typeof value==='function'?value(theme):value;if(!['dark','light'].includes(next))return;localStorage.setItem(KEY,next);paint(next);setThemeState(next);window.dispatchEvent(new CustomEvent(CHANGE,{detail:next}));};
  return [theme,setTheme];
}
