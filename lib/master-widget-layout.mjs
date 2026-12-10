export const overviewWidgets=Object.freeze([
 ['kpis','KPI overview'],['health','Server health'],['projects','Projects'],['ideas','Idea Vault'],['activity','Recent activity'],['automation','Automation overview'],['notifications','Notifications'],['crm','CRM overview'],['gaming','Gaming status'],['actions','Quick actions']
].map(([id,label])=>Object.freeze({id,label})));
export const widgetStorageKey='shiv-master-overview-layout-v1';
export function normalizeWidgetLayout(value){
 const ids=overviewWidgets.map(w=>w.id),order=Array.isArray(value?.order)?[...new Set(value.order.filter(x=>ids.includes(x)))]:[];
 return {version:1,order:[...order,...ids.filter(x=>!order.includes(x))],hidden:Array.isArray(value?.hidden)?[...new Set(value.hidden.filter(x=>ids.includes(x)))]:[],density:value?.density==='compact'?'compact':'comfortable'};
}
export function moveWidget(layout,id,delta){
 const next=normalizeWidgetLayout(layout),index=next.order.indexOf(id),target=index+delta;
 if(index>=0&&target>=0&&target<next.order.length)[next.order[index],next.order[target]]=[next.order[target],next.order[index]];
 return next;
}
