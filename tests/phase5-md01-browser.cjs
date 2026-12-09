const {chromium}=require('/pw/playwright');
const https=require('node:https'),http=require('node:http'),fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process');
const base='https://localhost:3443';
let passed=0,failed=0,target='md01-app',expectedFixtureFailure=false,expectedFixtureErrors=0;
const results=[],errors=[],failures=[],timings=[],httpErrors=[];
const server=https.createServer({key:fs.readFileSync('/cert/key'),cert:fs.readFileSync('/cert/crt')},(req,res)=>{
 const upstream=http.request({hostname:target,port:3000,path:req.url,method:req.method,headers:{...req.headers,'x-forwarded-proto':'https'}},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)});
 upstream.on('error',()=>{res.writeHead(503);res.end('Isolated proxy unavailable')});req.pipe(upstream);
});
(async()=>{
 await new Promise(r=>server.listen(3443,r));
 const executable=cp.execFileSync('find',['/ms-playwright','-name','chrome','-type','f','-print','-quit'],{encoding:'utf8'}).trim();
 const browser=await chromium.launch({executablePath:executable,args:['--no-sandbox','--disable-dev-shm-usage']});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:1000},reducedMotion:'reduce'});
 const page=await context.newPage();
 page.on('response',r=>{if(r.status()>=400&&expectedFixtureFailure&&new URL(r.url()).pathname==='/api/admin/master-notifications'){expectedFixtureErrors++;return;}if(r.status()>=400)httpErrors.push({path:new URL(r.url()).pathname,status:r.status()})});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!(expectedFixtureFailure&&m.text().includes('503')))errors.push(m.text())});
 page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')failures.push(r.url()+' '+r.failure()?.errorText)});
 async function check(name,fn){try{await fn();passed++;results.push('PASS '+name)}catch(e){failed++;results.push('FAIL '+name+': '+e.message.slice(0,400))}console.log(results.at(-1));if(await page.locator('dialog[open]').count())await page.keyboard.press('Escape');}
 await page.goto(base+'/dashboard/login');
 await page.getByLabel('Email',{exact:true}).fill('owner@md01.invalid');await page.getByLabel('Password',{exact:true}).fill('Synthetic-md01-pass');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(base+'/dashboard');
 if(process.env.MD01_PREFERENCES_ONLY==='1'){
  target='md01-write';await page.goto(base+'/dashboard/settings#notification-preferences');
  const control=page.getByRole('checkbox',{name:'Contact — administrator',exact:true});
  await control.waitFor();assert.equal(await control.isDisabled(),false);
  await control.uncheck();await page.getByRole('button',{name:'Save notification preferences',exact:true}).click();
  await page.getByText('Preferences saved. No email was sent or delivery enabled.',{exact:true}).waitFor();
  await page.reload();await control.waitFor();assert.equal(await control.isChecked(),false);
  await control.check();await page.getByRole('button',{name:'Save notification preferences',exact:true}).click();
  await page.getByText('Preferences saved. No email was sent or delivery enabled.',{exact:true}).waitFor();
  target='md01-app';await page.reload();await control.waitFor();assert.equal(await control.isChecked(),true);assert.equal(await control.isDisabled(),true);
  console.log('PASS 5 notification-preference browser assertions: writable edit, persisted reload, reset, read-only value, read-only control');
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  await browser.close();server.close();return;
 }
 await page.getByRole('region',{name:'Projects overview'}).waitFor();
 await check('synthetic browser login and rendered Overview',async()=>{await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();assert.equal(await page.locator('[data-widget]').count(),10)});
 await check('eight planned modules and nine active navigation entries',async()=>{
  assert.equal(await page.locator('.master-module-planned').count(),8);
  assert.equal(await page.locator('.master-module-nav a').count(),9);
 });
 await check('unsafe project title is inert text',async()=>{
  await page.getByRole('link',{name:'<script>window.__xss=1</script>',exact:true}).first().waitFor();
  assert.equal(await page.evaluate(()=>window.__xss),undefined);
 });
 await check('notifications dialog, categories and read-only controls',async()=>{
  await page.getByRole('button',{name:/^Notifications/}).click();const dialog=page.getByRole('dialog',{name:'Notifications',exact:true});
  await dialog.getByLabel('Notification category').selectOption('approvals');
  await dialog.getByRole('link',{name:'GitHub approval pending',exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Mark latest records read',exact:true}).isDisabled(),true);
  await page.keyboard.press('Control+k');assert.equal(await page.locator('dialog[open]').count(),1,'Search must not steal another modal focus');
  await page.keyboard.press('Escape');assert.equal(await dialog.isVisible(),false);assert.equal(await page.getByRole('button',{name:/^Notifications/}).evaluate(el=>el===document.activeElement),true);
 });
 await check('command palette Ctrl K, search results and focus return',async()=>{
  await page.keyboard.press('Control+k');const d=page.getByRole('dialog',{name:'Search workspace'});
  await d.getByLabel('Modules, projects, experience and tasks').fill('Synthetic');
  await d.locator('.command-results button').first().waitFor();await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button',{name:/Search.*Ctrl K/}).evaluate(el=>el===document.activeElement),true);
 });
 await check('Command K shortcut',async()=>{await page.keyboard.press('Meta+k');await page.getByRole('dialog',{name:'Search workspace'}).waitFor();await page.keyboard.press('Escape')});
 await check('widget hide, reorder, compact density and refresh persistence',async()=>{
  await page.getByRole('button',{name:'Customize widgets',exact:true}).click();const d=page.getByRole('dialog',{name:'Customize Overview'});
  await d.getByRole('checkbox',{name:'Idea Vault',exact:true}).uncheck();
  await d.getByRole('button',{name:'Move Projects up',exact:true}).click();await d.getByLabel('Widget density').selectOption('compact');
  await d.getByRole('button',{name:'Done',exact:true}).click();await page.reload();
  await page.locator('.master-overview[data-density=compact]').waitFor();
  assert.equal(await page.locator('[data-widget=ideas]').count(),0);
  assert.equal(await page.locator('[data-widget]').nth(1).getAttribute('data-widget'),'projects');
  await page.getByRole('button',{name:'Customize widgets',exact:true}).click();await page.getByRole('button',{name:'Reset default layout',exact:true}).click();await page.getByRole('button',{name:'Done',exact:true}).click();
 });
 for(const theme of ['light','dark'])for(const width of [360,390,768,1024,1440,1920,2560]){
  await check(theme+' layout '+width,async()=>{
   await page.setViewportSize({width,height:1000});await page.getByLabel('Dashboard theme').selectOption(theme);
   await page.waitForFunction(t=>document.documentElement.dataset.masterTheme===t,theme);
   const started=Date.now();await page.reload();await page.getByRole('region',{name:'Projects overview'}).waitFor();await page.locator('.overview-count').first().waitFor();
   timings.push(Date.now()-started);await page.waitForTimeout(150);
   const size=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,width:innerWidth}));assert(size.doc<=size.width+1,JSON.stringify(size));
   assert.equal(await page.locator('.shiv-ui').first().evaluate(el=>getComputedStyle(el).colorScheme),theme);
   const contrast=await page.locator('.master-module-nav a[aria-current]').evaluate(el=>{
    const style=getComputedStyle(el);
    const luminance=color=>{const rgb=color.match(/[0-9.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};
    const a=luminance(style.color),b=luminance(style.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
   });
   assert(contrast>=4.5,'Active navigation text contrast '+contrast);
   if([360,1440].includes(width))await page.screenshot({path:'/output/'+theme+'-'+width+'.png',fullPage:true});
  });
 }
 await check('system theme follows preference changes',async()=>{
  await page.getByLabel('Dashboard theme').selectOption('system');
  await page.emulateMedia({colorScheme:'light'});await page.waitForFunction(()=>document.documentElement.dataset.masterTheme==='light');
  await page.emulateMedia({colorScheme:'dark'});await page.waitForFunction(()=>document.documentElement.dataset.masterTheme==='dark');
  await page.getByLabel('Dashboard theme').selectOption('dark');
 });
 await check('mobile drawer focus trap and escape restore',async()=>{
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  const nav=page.getByRole('dialog',{name:'Workspace navigation'});await nav.waitFor();
  await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('#master-sidebar').evaluate(el=>el.contains(document.activeElement)),true);
  await page.keyboard.press('Tab');assert.equal(await nav.getByRole('button',{name:'Close navigation',exact:true}).evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('button',{name:'Open navigation',exact:true}).evaluate(el=>el===document.activeElement),true);
 });
 await page.setViewportSize({width:1440,height:1000});
 await check('sidebar collapse persists after refresh',async()=>{
  const toggle=page.getByRole('button',{name:'Innovation Lab',exact:true});await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await page.reload();assert.equal(await toggle.getAttribute('aria-expanded'),'false');await toggle.click();
 });
 await check('activity source filter',async()=>{await page.getByLabel('Activity source').selectOption('projects');assert(await page.locator('.master-activity-list li').count()>0);await page.getByLabel('Activity source').selectOption('all')});
 await check('automation pagination and completion-based success rate',async()=>{
  const section=page.getByRole('region',{name:'Automation execution overview'});
  await section.getByRole('button',{name:'Next',exact:true}).click();await section.getByText('Page 2 · 15 records',{exact:true}).waitFor();
  await section.getByRole('button',{name:'Previous',exact:true}).click();
  assert(await section.getByText('66.7%',{exact:true}).count()>0);
 });
 await check('hidden tab suspends health polling',async()=>{
  let calls=0;const listener=r=>{if(r.url().endsWith('/api/admin/backend-health'))calls++};page.on('request',listener);
  await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));
  const before=calls;await page.waitForTimeout(31000);assert.equal(calls,before);
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
  await page.waitForTimeout(800);assert.equal(calls,before+1);page.off('request',listener);
 });
 await check('Overview has no unexpected HTTP errors',async()=>assert.deepEqual(httpErrors,[]));
 await check('all existing routes and legacy aliases retain dashboard shell',async()=>{
  for(const path of ['projects','experiences','tasks','forms','funny-reels','gaming-v7','jobs','settings','approvals','types','crm','contacts','appointments']){
   const response=await page.goto(base+'/dashboard/'+path);assert.equal(response.status(),200,path);
   await page.locator('.master-module-nav').waitFor();
  }
 });
 await check('theme choice persisted across module navigation',async()=>assert.equal(await page.evaluate(()=>document.documentElement.dataset.masterTheme),'dark'));
 await check('writable isolated notification acknowledgement updates bell and persists',async()=>{
  target='md01-write';await page.goto(base+'/dashboard');await page.getByRole('region',{name:'Projects overview'}).waitFor();
  await page.getByRole('button',{name:/^Notifications/}).click();
  const d=page.getByRole('dialog',{name:'Notifications',exact:true});await d.getByRole('button',{name:'Mark latest records read',exact:true}).click();
  await page.getByRole('button',{name:'Notifications · 0 unread in latest 50',exact:true}).waitFor();
  await page.keyboard.press('Escape');await page.reload();
  await page.getByRole('button',{name:'Notifications · 0 unread in latest 50',exact:true}).waitFor();
 });
 await check('Create project uses existing editor and immediately updates local public API',async()=>{
  await page.getByRole('button',{name:'Create project',exact:true}).first().click();
  const d=page.getByRole('dialog',{name:'New project',exact:true});
  await d.getByLabel(/^Project title/).fill('MD01 browser fixture');
  await d.getByLabel(/^Description/).fill('Synthetic isolated editor acceptance only');
  await d.getByRole('button',{name:'Save project',exact:true}).click();await d.waitFor({state:'hidden'});
  const response=await page.request.get(base+'/api/v1/projects');const rows=await response.json();const record=rows.find(r=>r.title==='MD01 browser fixture');assert(record);
  assert.equal((await page.request.delete(base+'/api/admin/projects/'+record.id,{headers:{origin:base}})).status(),200);
  target='md01-app';await page.goto(base+'/dashboard');await page.getByText('Review mode · Editing disabled',{exact:true}).waitFor();
 });
 await check('stale health response expires rather than showing old CPU',async()=>{
  await page.route('**/api/admin/backend-health',route=>route.fulfill({json:{checked_at:new Date(Date.now()-180000).toISOString(),resources:{cpu:{process_percent:99}},status:'healthy'}}));
  await page.getByRole('button',{name:'Refresh health',exact:true}).click();
  await page.getByText(/No fresh health snapshot/).waitFor();
  const card=page.getByRole('heading',{name:'Application CPU',exact:true}).locator('..');assert((await card.innerText()).includes('Unavailable'));
  await page.unroute('**/api/admin/backend-health');await page.getByRole('button',{name:'Refresh health',exact:true}).click();
  await page.getByText(/^Checked:/).waitFor();
 });
 await check('notification loading, empty and error states use safe client UI',async()=>{
  await page.route('**/api/admin/master-notifications',async route=>{await new Promise(r=>setTimeout(r,350));await route.fulfill({json:{data:[],availability:{crm:'available'},readStateAvailable:true,unread:0}})});
  await page.goto(base+'/dashboard');
  await page.locator('#workspace-content').getByText('Loading notifications…',{exact:true}).waitFor();
  await page.locator('#workspace-content').getByText('No notifications in this category.',{exact:true}).waitFor();
  await page.unroute('**/api/admin/master-notifications');
  expectedFixtureFailure=true;
  await page.route('**/api/admin/master-notifications',route=>route.fulfill({status:503,json:{message:'Synthetic source unavailable'}}));
  await page.getByRole('button',{name:'Refresh notifications',exact:true}).click();
  await page.locator('#workspace-content').getByText('Notifications unavailable.',{exact:true}).waitFor();
  await page.unroute('**/api/admin/master-notifications');expectedFixtureFailure=false;
  await page.reload();await page.getByRole('region',{name:'Projects overview'}).waitFor();
 });
 await check('notification preference shortcut reaches actual stored settings',async()=>{
  await page.getByRole('link',{name:'Notification preferences',exact:true}).click();
  await page.getByRole('heading',{name:'Notification email preferences',exact:true}).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:'Contact — administrator',exact:true}).isDisabled(),true);
 });
 // Missing providers in other modules are expected unavailable states, not Overview failures.
 results.push('Console diagnostics: '+JSON.stringify([...new Set(errors)]));
 results.push('Failed requests: '+JSON.stringify([...new Set(failures)]));
 timings.sort((a,b)=>a-b);
 const report={passed,failed,results,consoleErrors:[...new Set(errors)],failedRequests:[...new Set(failures)],httpErrors,expectedFixtureErrors,browserNavigation:{scope:'isolated Overview reload to project panel, no production claim',samples:timings.length,p50_ms:timings[Math.ceil(timings.length*.5)-1],p95_ms:timings[Math.ceil(timings.length*.95)-1]}};
 fs.writeFileSync('/output/browser-results.json',JSON.stringify(report,null,2));
 await browser.close();server.close();process.exitCode=failed?1:0;
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
