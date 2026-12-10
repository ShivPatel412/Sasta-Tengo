export const themeKey='shiv-master-theme-v1';
export const validTheme=value=>['light','dark','system'].includes(value)?value:'system';
export function resolvedTheme(value,systemDark=false){return validTheme(value)==='system'?(systemDark?'dark':'light'):value;}
export const themeBootstrap="try{var t=localStorage.getItem('shiv-master-theme-v1');document.documentElement.dataset.masterTheme=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'}catch{}";
