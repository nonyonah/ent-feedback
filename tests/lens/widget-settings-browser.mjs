import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
const require=createRequire(import.meta.url);

test('Widget settings contains every Lens control and saves workspace choices',{timeout:120000},async()=>{
 const {chromium}=require(process.env.HOME+'/.capy/work/analytics-probe/node_modules/playwright');
 const defaults={enabled:false,screenshotEnabled:true,consoleEnabled:true,networkEnabled:true,maskSelectors:[],retentionDays:90,replayEnabled:false,replayDefaultChecked:false,replayRetentionDays:30};
 const app=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {WidgetSettingsView} from './src/components/feedback/widget-settings-view';import {SettingsSidebar} from './src/components/feedback/dashboard-settings';import {SidebarProvider} from './src/components/ui/sidebar';createRoot(document.getElementById('app')).render(<SidebarProvider><SettingsSidebar section="widget"/><main style={{flex:1,minWidth:0}}><WidgetSettingsView/></main></SidebarProvider>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture',setup(b){
  const stubs={'delete-workspace':'DeleteWorkspace','team-settings':'TeamSettings','workspace-integrations-settings':'WorkspaceIntegrationsSettings','chat-settings':'ChatSettings','account-settings':'AccountSettings','billing-settings':'BillingSettings','notifications-panel':'NotificationsPanel','use-settings-href':'useRememberSettingsSection'};
  b.onResolve({filter:/(delete-workspace|team-settings|workspace-integrations-settings|chat-settings|account-settings|billing-settings|notifications-panel|use-settings-href)$/},a=>({path:a.path.split('/').pop(),namespace:'stub'}));
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({loader:'js',contents:`export const ${stubs[a.path]}=()=>null;`}));
  b.onResolve({filter:/^react(?:\/jsx-runtime)?$/,namespace:'fixture'},a=>({path:require.resolve(a.path)}));
  b.onResolve({filter:/^(next\/link|@\/(lib\/features|components\/feedback\/(project-provider|widget-preview-button)|server\/actions\/lens))$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({loader:'tsx',contents:a.path==='next/link'?`import React from 'react';export default function Link(props){return <a {...props}/>}`:a.path.endsWith('/features')?`export const features={lens:!location.search.includes('off')}`:a.path.endsWith('/widget-preview-button')?`export const WidgetPreviewButton=()=>null;`:a.path.endsWith('/project-provider')?`export const useProject=()=>({project:{id:'workspace-a',name:'Acme workspace',role:location.search.includes('member')?'member':'admin'},widgetSettings:{enabled:true,showChangelog:true,details:'optional',email:true,name:true,greeting:'',replyTime:'automatic'},settingsPending:false,settingsReady:true,updateWidgetSettings:async()=>true});`:`const defaults=${JSON.stringify(defaults)};export const loadLensSettingsAction=async()=>{window.loads=(window.loads||0)+1;return {ok:true,data:JSON.parse(localStorage.getItem('lens')||JSON.stringify(defaults))}};export const saveLensSettingsAction=async(wid,value)=>{window.saved={wid,value};localStorage.setItem('lens',JSON.stringify(value));return {ok:true,data:value}};` }));
 }}]});
 const postcss=require('postcss');const tailwind=require('@tailwindcss/postcss');const css=(await postcss([tailwind()]).process(await readFile('src/app/globals.css','utf8'),{from:process.cwd()+'/src/app/globals.css'})).css;
 const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(app.outputFiles[0].contents);}else if(req.url==='/style.css'){res.setHeader('Content-Type','text/css');res.end(css);}else {res.setHeader('Content-Type','text/html');res.end('<meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>body{font-family:system-ui;margin:0}</style><div id="app"></div><script src="/app.js"></script>');}});
 await new Promise(resolve=>server.listen(18771,'127.0.0.1',resolve));
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:1200}});
  await page.goto('http://localhost:18771');await page.getByRole('switch',{name:'Enable Lens',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Widget',exact:true}).count(),1);
  assert.equal(await page.getByRole('heading',{name:'Lens',exact:true}).count(),0,'no nested settings page');
  assert.equal(await page.getByRole('switch',{name:'Enable Lens',exact:true}).isChecked(),false);
  await page.getByRole('switch',{name:'Enable Lens',exact:true}).check();
  for(const name of ['Allow screenshots','Collect console errors','Collect failed requests'])assert.equal(await page.getByRole('switch',{name,exact:true}).isEnabled(),true);
  await page.getByRole('switch',{name:'Enable replay',exact:true}).check();
  await page.getByRole('switch',{name:'Include replay by default',exact:true}).check();
  await page.getByRole('spinbutton',{name:'Replay retention in days',exact:true}).fill('14');
  await page.getByRole('spinbutton',{name:'Retention in days',exact:true}).fill('60');
  await page.getByRole('textbox',{name:'Masked selectors',exact:true}).fill('.billing\n[data-private]');
  await page.getByRole('button',{name:'Save Lens settings',exact:true}).click();
  await page.waitForFunction(()=>!!window.saved);
  const saved=await page.evaluate(()=>window.saved);
  assert.equal(saved.wid,'workspace-a');assert.equal(saved.value.enabled,true);assert.equal(saved.value.replayEnabled,true);assert.equal(saved.value.replayDefaultChecked,true);assert.equal(saved.value.replayRetentionDays,14);assert.equal(saved.value.retentionDays,60);assert.deepEqual(saved.value.maskSelectors,['.billing','[data-private]']);
  await page.reload();await page.getByRole('switch',{name:'Enable Lens',exact:true}).waitFor();assert.equal(await page.getByRole('switch',{name:'Enable Lens',exact:true}).isChecked(),true);
  await page.locator('#lens').scrollIntoViewIfNeeded();
  const directory=process.env.HOME+'/.capy/work/lens-widget-settings';await mkdir(directory,{recursive:true});
  await page.locator('#lens').screenshot({path:directory+'/settings.png'});
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:directory+'/widget-sidebar.png'});
  assert.equal(await page.getByRole('link',{name:'Widget',exact:true}).getAttribute('aria-current'),'page');
  await page.getByRole('searchbox',{name:'Search settings'}).fill('missing');
  await page.getByText('No settings match “missing”.').waitFor();
  await page.getByRole('searchbox',{name:'Search settings'}).fill('');
  assert.equal(await page.getByRole('button',{name:'Save Lens settings',exact:true}).isEnabled(),false);
  await page.setViewportSize({width:390,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'settings fit a narrow viewport');
  await page.goto('http://localhost:18771/?member');await page.getByRole('heading',{name:'Widget',exact:true}).waitFor();assert.equal(await page.locator('#lens').count(),0);assert.equal(await page.evaluate(()=>window.loads||0),0);
  await page.goto('http://localhost:18771/?off');await page.getByRole('heading',{name:'Widget',exact:true}).waitFor();assert.equal(await page.locator('#lens').count(),0);assert.equal(await page.evaluate(()=>window.loads||0),0);
  console.log(JSON.stringify({allLensControlsInWidget:true,saved:true,memberAndFeatureGated:true,mobileFits:true,screenshot:directory+'/settings.png'}));
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
