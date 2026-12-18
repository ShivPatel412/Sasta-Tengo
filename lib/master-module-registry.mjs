export const retiredDashboardRoutes=Object.freeze(['automations','roadmap','business']);

const modules=[
 ['MD-01','Overview','overview','Workspace','existing','stats'],
 ['MD-02','CRM & Forms','forms','Workspace','existing','crm,forms'],
 ['MD-03','Tasks','tasks','Workspace','existing','tasks'],
 ['MD-04','Projects','projects','Workspace','existing','projects,project-drafts,github-import'],
 ['MD-05','Experience','experiences','Workspace','existing','experiences'],
 ['MD-06','Gaming Studio','funny-reels','Content Studio','existing','funny-reels'],
 ['MD-07','Gaming AI V7','gaming-v7','Content Studio','existing','gaming-status,funny-reels'],
 ['MD-08','Job Hunter','jobs','Business','existing','jobs'],
 ['MD-09','Settings','settings','Infrastructure','existing','workspace-settings,notifications'],
 ['MD-10','Idea Vault','ideas','Innovation Lab','existing','ideas'],
 ['MD-11','Knowledge Base','knowledge','Innovation Lab','existing','knowledge'],
 ['MD-12','AI Model Lab','models','Innovation Lab','existing','models'],
 ['MD-13','Business Hub','business','Business','existing','business'],
 ['MD-14','Personal Roadmap','roadmap','Business','existing','roadmap'],
 ['MD-15','Prompt Library','prompts','Innovation Lab','existing','prompts'],
 ['MD-16','Server Control','server','Infrastructure','existing','server,backend-health'],
 ['MD-17','Automation Center','automations','Infrastructure','existing','automation-center,automation-executions,workflows']
];
export const masterModules=Object.freeze(modules.map(([id,label,route,group,state,apis])=>Object.freeze({id,label,route,group,state,href:state==='existing'?(route==='overview'?'/dashboard':'/dashboard/'+route):null,apis:Object.freeze(apis?apis.split(','):[]),access:'owner'})));
export const masterGroups=Object.freeze(['Workspace','Innovation Lab','Business','Content Studio','Infrastructure']);
export function moduleNavigation(){return masterGroups.map(label=>({label,modules:masterModules.filter(m=>m.group===label)}));}

export function activeMasterRoute(section){
 if(['approvals','types'].includes(section))return 'projects';
 if(['crm','contacts','appointments'].includes(section))return 'forms';
 return section;
}
