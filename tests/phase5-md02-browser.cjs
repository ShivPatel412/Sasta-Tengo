const {chromium}=require('/pw/playwright');
const https=require('node:https'),http=require('node:http'),fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process');
const server=https.createServer({key:fs.readFileSync('/cert/key'),cert:fs.readFileSync('/cert/crt')},(req,res)=>{
 const upstream=http.request({hostname:'md02-write',port:3000,path:req.url,method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
 upstream.on('error',()=>{res.writeHead(503);res.end();});req.pipe(upstream);
});
const base='https://localhost:3443';
(async()=>{
 await new Promise(resolve=>server.listen(3443,resolve));
 const browser=await chromium.launch({executablePath:cp.execFileSync('find',['/ms-playwright','-name','chrome','-type','f','-print','-quit'],{encoding:'utf8'}).trim(),args:['--no-sandbox']});
 try{
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:960}});
  await context.addCookies([{name:'shiv_admin',value:'a'.repeat(64),url:base,secure:true}]);
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/dashboard/crm');
  await page.getByRole('heading',{name:'CRM overview'}).waitFor();
  await page.getByRole('button',{name:'Add contact',exact:true}).click();
  let dialog=page.getByRole('dialog',{name:'Add contact'});
  await dialog.getByLabel('Name',{exact:true}).fill('Browser fixture');
  await dialog.getByLabel('Email',{exact:true}).fill('browser@md02.invalid');
  await dialog.getByLabel('Phone',{exact:true}).fill('5550108799');
  await dialog.getByRole('button',{name:'Save contact',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await page.getByRole('link',{name:'Manage contacts',exact:true}).click();
  await page.getByRole('button',{name:'Browser fixture',exact:true}).click();
  dialog=page.getByRole('dialog');
  const profile=dialog.locator('.crm-profile');
  await profile.getByLabel('Name',{exact:true}).fill('Browser edited');
  await profile.getByRole('button',{name:'Save contact',exact:true}).click();
  await page.getByRole('button',{name:'Browser edited',exact:true}).waitFor();
  console.log('PASS desktop CRM overview, contact creation and profile edit');
  await page.goto(base+'/dashboard/forms');
  await page.getByText('<script>synthetic</script>',{exact:true}).waitFor();
  await page.getByLabel('Submission source').selectOption('booking');
  await page.getByText('Booking Fixture',{exact:true}).waitFor();
  assert.equal(await page.getByText('Synthetic Contact',{exact:true}).count(),0);
  await page.getByLabel('Submission source').selectOption('');
  await page.getByLabel('From date (UTC)').fill('2026-12-09');
  await page.getByLabel('Through date (UTC)').fill('2026-12-09');
  await page.getByText('Showing 2 of 2 records.').waitFor();
  await page.getByText('Landing Fixture',{exact:true}).click();
  await page.getByRole('dialog').getByText('Original answer',{exact:true}).waitFor();
  console.log('PASS form source, UTC date filter, inert text and original detail');
  await page.goto(base+'/dashboard/crm');
  await page.getByLabel('Dashboard theme').selectOption('light');
  await page.waitForFunction(()=>document.documentElement.dataset.masterTheme==='light');
  await page.setViewportSize({width:768,height:900});
  await page.getByRole('heading',{name:'CRM overview'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Dashboard theme').selectOption('dark');
  await page.reload();
  await page.waitForFunction(()=>document.documentElement.dataset.masterTheme==='dark');
  for(const path of ['crm','forms','contacts','appointments']){
   await page.goto(base+'/dashboard/'+path);
   await page.locator('.workspace-main h1').waitFor();
   const width=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   if(width>1)console.log(await page.evaluate(()=>[...document.querySelectorAll('*')].filter(el=>el.getBoundingClientRect().right>innerWidth+1&&!el.closest('table')).slice(0,12).map(el=>[el.tagName,el.className,Math.round(el.getBoundingClientRect().right)])));
   assert(width<=1,path+' mobile overflow: '+width);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS tablet overview, mobile CRM routes, light/dark persistence and no browser exceptions');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>server.close());
