import {writeFileSync} from 'node:fs';
const base='n8n-nodes-base.';
const nodes=[
 {name:'Authenticated fixture webhook',type:base+'webhook',typeVersion:2,position:[0,0],id:'qa05-hook',parameters:{httpMethod:'POST',path:'qa05-callback-fixture',authentication:'headerAuth',responseMode:'onReceived'}},
 {name:'Validate synthetic outcome',type:base+'code',typeVersion:2,position:[240,0],id:'qa05-validate',parameters:{jsCode:`const b=$input.first().json.body; if(!b||b.source!=='shiv-dashboard'||!/^([1-9][0-9]{0,19})$/.test(b.tracking_id)||!Number.isSafeInteger(b.tracking_version)||b.tracking_version<1||typeof b.correlation_id!=='string'||b.correlation_id!==b.requestId||!(/^[0-9a-f-]{36}$/i.test(b.correlation_id)))throw new Error('Invalid tracking identity'); return [{json:{id:b.tracking_id,version:b.tracking_version,status:'succeeded',execution_id:String($execution.id)}}];`}},
 {name:'Record verified fixture completion',type:base+'httpRequest',typeVersion:4.2,position:[480,0],id:'qa05-event',parameters:{method:'POST',url:'https://studio.shivpatel.in/api/jobs/automation-events',authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',sendBody:true,specifyBody:'json',jsonBody:'={{ JSON.stringify($json) }}',options:{redirect:{redirect:{followRedirects:false}},timeout:10000}}}
];
const connections={};for(let i=0;i<nodes.length-1;i++)connections[nodes[i].name]={main:[[{node:nodes[i+1].name,type:'main',index:0}]]};
writeFileSync(new URL('./workflow.fixture.json',import.meta.url),JSON.stringify({name:'QA05 — Synthetic callback fixture (inactive)',active:false,nodes,connections,settings:{executionOrder:'v1',executionTimeout:30}},null,2)+'\n');
