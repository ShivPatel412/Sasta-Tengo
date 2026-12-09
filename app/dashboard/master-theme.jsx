'use client';
import {useEffect,useState} from 'react';
import {themeKey,validTheme,resolvedTheme} from '../../lib/master-theme.mjs';
export default function MasterThemeControl(){
 const [theme,setTheme]=useState('system'),[ready,setReady]=useState(false);
 useEffect(()=>{try{setTheme(validTheme(localStorage.getItem(themeKey)));}catch{}setReady(true);},[]);
 useEffect(()=>{
  if(!ready)return;
  const media=matchMedia('(prefers-color-scheme: dark)');
  const update=()=>{document.documentElement.dataset.masterTheme=resolvedTheme(theme,media.matches);};
  update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);
 },[theme,ready]);
 return <label className="master-theme-control">Theme<select aria-label="Dashboard theme" value={theme} onChange={e=>{const next=validTheme(e.target.value);setTheme(next);try{localStorage.setItem(themeKey,next);}catch{}}}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>;
}
