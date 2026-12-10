import {sqlDialect} from './auth-sql.mjs';
const tables=Object.freeze({services:'services',projects:'projects',experience:'experience',education:'education'});
export function publicReadStatement(resource,filter='all',dialect=sqlDialect()){
 if(!Object.hasOwn(tables,resource))throw new Error('Unknown public resource');
 if(!['mysql','postgres'].includes(dialect))throw new Error('Unsupported database dialect');
 const pg=dialect==='postgres', q=pg?'"':'`', bind=pg?'$1':'?';
 const active=pg?'is_active IS TRUE':'is_active=1';
 const featured=pg?'is_featured IS TRUE':'is_featured=1';
 const order=q+'order'+q;
 const ordering={services:'id',projects:order+',created_at DESC',experience:order+',start_date DESC',education:order+',start_year DESC'}[resource];
 let where='';
 if(filter==='all')where=resource==='services'?' WHERE '+active:'';
 else if(filter==='featured'&&resource==='projects')where=' WHERE '+featured;
 else if(filter==='category'&&resource==='projects')where=' WHERE '+(pg?'lower(category)=lower('+bind+'::text)':'category='+bind);
 else if(filter==='id')where=' WHERE id='+bind+(resource==='services'?' AND '+active:'');
 else throw new Error('Unknown public resource filter');
 return 'SELECT * FROM '+q+tables[resource]+q+where+' ORDER BY '+ordering;
}
