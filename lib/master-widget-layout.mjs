export const overviewWidgets=Object.freeze([
 ['kpis','KPI overview'],['health','Server health'],['projects','Projects'],['ideas','Idea Vault'],['activity','Recent activity'],['automation','Automation overview'],['notifications','Notifications'],['crm','CRM overview'],['gaming','Gaming status'],['actions','Quick actions']
].map(([id,label])=>Object.freeze({id,label})));
export const widgetStorageKey='shiv-master-overview-layout-v1';
export const widgetPresets=Object.freeze({Balanced:{},Focus:{order:['actions','projects','activity','kpis'],hidden:['automation','health','ideas','gaming','crm','notifications'],density:'compact'},Operations:{order:['health','automation','gaming','notifications','activity'],hidden:['ideas','crm']}});
const defaultWide=new Set(['kpis','health','automation']);
export function normalizeWidgetLayout(value){
 const ids=overviewWidgets.map(w=>w.id),order=Array.isArray(value?.order)?[...new Set(value.order.filter(x=>ids.includes(x)))]:[];
 const sizes=Object.fromEntries(ids.map(id=>{
  const size=Object.hasOwn(value?.sizes??{},id)?value.sizes[id]:null;
  return [id,size==='wide'||size==='standard'?size:defaultWide.has(id)?'wide':'standard'];
 }));
 return {version:1,sizes,order:[...order,...ids.filter(x=>!order.includes(x))],hidden:Array.isArray(value?.hidden)?[...new Set(value.hidden.filter(x=>ids.includes(x)))]:[],density:value?.density==='compact'?'compact':'comfortable'};
}
export function moveWidget(layout,id,delta){
 const next=normalizeWidgetLayout(layout),index=next.order.indexOf(id),target=index+delta;
 if(index>=0&&target>=0&&target<next.order.length)[next.order[index],next.order[target]]=[next.order[target],next.order[index]];
 return next;
}

export function reorderWidget(layout,source,target){
 const next=normalizeWidgetLayout(layout);
 const from=next.order.indexOf(source),to=next.order.indexOf(target);
 if(from<0||to<0||from===to)return next;
 next.order.splice(from,1);
 next.order.splice(to,0,source);
 return next;
}
