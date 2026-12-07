// Hyperdrive MySQL does not support protocol-level prepared statements.
// mysql2.query performs its own value escaping; never interpolate request data.
function connectionAdapter(connection) {
 return {
  execute:(sql,values)=>connection.query(sql,values),
  beginTransaction:()=>connection.beginTransaction(),
  commit:()=>connection.commit(),
  rollback:()=>connection.rollback(),
  release:()=>connection.release(),
  destroy:()=>connection.destroy()
 };
}
export async function hyperdriveDatabase(pool) {
 const [rows]=await pool.query("SHOW VARIABLES LIKE 'sql_mode'");
 if(!rows[0]||typeof rows[0].Value!=='string'||
    rows[0].Value.split(',').includes('NO_BACKSLASH_ESCAPES')) {
  console.error('Hyperdrive SQL mode incompatible',{rowCount:rows.length,columns:Object.keys(rows[0]||{}),modeType:typeof rows[0]?.Value,mode:typeof rows[0]?.Value==='string'?rows[0].Value:null});
  throw new Error('Unsupported SQL escaping mode');
 }
 return {
  execute:(sql,values)=>pool.query(sql,values),
  getConnection:async()=>connectionAdapter(await pool.getConnection()),
  end:()=>pool.end()
 };
}
