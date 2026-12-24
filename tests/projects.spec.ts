import {test,expect,type Page,type Locator} from '@playwright/test';
import {readFileSync} from 'node:fs';

const BASE='http://127.0.0.1:5173/#/converter/';
const FIXTURE='tests/fixtures/astronaut.png';
type Stored={id:string;name:string;updatedAt:number;filename?:string;duration?:number;type?:string;mask:number|null;removeBackground?:boolean;removalMethod?:string;tolerance?:number;motion?:{effect:string};settings:Record<string,unknown>};
const records=(page:Page)=>page.evaluate(()=>new Promise<Stored[]>((resolve,reject)=>{const r=indexedDB.open('glyph-studio',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>{db.close();resolve(q.result.map(({source,mask,...rest})=>({...rest,mask:mask?mask.data.reduce((a:number,b:number)=>a+b,0):null})))};q.onerror=()=>reject(q.error)}}));
const named=async(page:Page,name:string)=>(await records(page)).find(p=>p.name===name)!;
const snapshot=(canvas:Locator)=>canvas.evaluate((c:HTMLCanvasElement)=>c.toDataURL());
const editor=(page:Page,tool:string)=>page.locator(tool==='ascii'?'#ascii':'.converter-page');
const previewOf=(page:Page,tool:string)=>page.getByLabel(tool==='ascii'?'ASCII art preview':'Converted image preview');

async function start(page:Page,tool:string){
  await page.goto(BASE+tool);
  const ed=editor(page,tool);
  await ed.locator('input[type=file]').setInputFiles(FIXTURE);
  await expect(previewOf(page,tool)).toBeVisible();
  if(tool==='ascii')await ed.getByRole('button',{name:'Still',exact:true}).click();
  return ed;
}
async function save(ed:Locator,name:string){
  await ed.getByLabel('Project name').fill(name);
  await ed.getByRole('button',{name:'Save project'}).press('Enter');
  await expect(ed.getByText('Project saved.')).toBeVisible();
}
async function reopen(page:Page,tool:string,name:string){
  await page.reload();
  const ed=editor(page,tool);
  await ed.getByRole('button',{name:`Open ${name}`,exact:true}).press('Enter');
  await expect(ed.getByText('Project opened.')).toBeVisible();
  return ed;
}
const brightness=(ed:Locator)=>ed.getByRole("slider",{name:/^Brightness/});
const tolerance=(ed:Locator)=>ed.locator("label.range",{hasText:"Background tolerance"}).locator("input");
async function showDetails(ed:Locator){await ed.getByText('Detailed image settings').click()}

test('ASCII: save, reload and open restores image and settings, and saving again updates',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  let ed=await start(page,'ascii');
  await showDetails(ed);
  await ed.locator('#detail').fill('40');await ed.locator('#gamma').fill('1.5');await ed.locator('#edges').fill('0.8');
  await ed.getByLabel('Aspect ratio').selectOption('square');await ed.getByRole('combobox',{name:'Fit',exact:true}).selectOption('cover');
  await ed.getByLabel('Duration').selectOption('10');await ed.getByLabel('Loop').uncheck();
  await ed.getByLabel('File name').fill('portrait');await ed.getByLabel('PNG resolution').selectOption('2');
  await ed.getByLabel('Transparent PNG background').check();await ed.getByLabel('Video size').selectOption('480');await ed.getByLabel('Frames per second').selectOption('30');
  await ed.getByLabel('Remove image background').check();await ed.getByLabel('Removal method').selectOption('color');await ed.locator('#background-tolerance').fill('30');
  await save(ed,'Portrait');
  await ed.getByRole('button',{name:'Save project'}).click();await expect(ed.getByText('Project saved.')).toBeVisible();
  expect(await records(page)).toHaveLength(1);
  const before=await snapshot(previewOf(page,'ascii')),stored=(await records(page))[0];

  ed=await reopen(page,'ascii','Portrait');
  await expect.poll(()=>snapshot(previewOf(page,'ascii'))).toBe(before);
  await showDetails(ed);
  await expect(ed.locator('#detail')).toHaveValue('40');await expect(ed.locator('#gamma')).toHaveValue('1.5');await expect(ed.locator('#edges')).toHaveValue('0.8');
  await expect(ed.getByLabel('Aspect ratio')).toHaveValue('square');await expect(ed.getByRole('combobox',{name:'Fit',exact:true})).toHaveValue('cover');
  await expect(ed.getByLabel('Duration')).toHaveValue('10');await expect(ed.getByLabel('Loop')).not.toBeChecked();
  await expect(ed.getByLabel('File name')).toHaveValue('portrait');await expect(ed.getByLabel('PNG resolution')).toHaveValue('2');
  await expect(ed.getByLabel('Transparent PNG background')).toBeChecked();await expect(ed.getByLabel('Video size')).toHaveValue('480');await expect(ed.getByLabel('Frames per second')).toHaveValue('30');
  await expect(ed.getByLabel('Removal method')).toHaveValue('color');await expect(ed.locator('#background-tolerance')).toHaveValue('30');
  await expect(ed.getByRole('button',{name:'Still',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(ed.getByLabel('Project name')).toHaveValue('Portrait');
  await page.waitForTimeout(1800);
  expect((await records(page))[0]).toEqual(stored);
  expect(errors).toEqual([]);
});

const converters:[string,string,string,boolean][]=[
  ['one-bit','Pattern strength','60',false],['pink-phosphor','Bloom radius','70',true],['crt','Vignette','80',true],['flash-light','Beam width','150',true],
  ['receipt','Paper margin','60',false],['datamosh','Color separation','40',true],['blob-tracking','Box thickness','200',true]];
for(const [tool,slider,value,animated] of converters){
  test(`${tool}: save, reload and open restores image and settings`,async({page})=>{
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    let ed=await start(page,tool);
    await ed.getByLabel('Rotate image').selectOption('90');await ed.getByLabel('Flip horizontally').check();
    await brightness(ed).fill('20');await ed.getByLabel(slider,{exact:true}).fill(value);
    if(animated)await ed.getByLabel('Duration').selectOption('10');
    await ed.getByLabel('Remove image background').check();await ed.getByLabel('Removal method').selectOption('color');await tolerance(ed).fill('25');
    await save(ed,'First');
    await brightness(ed).fill('30');await ed.getByRole('button',{name:'Save project'}).click();await expect(ed.getByText('Project saved.')).toBeVisible();
    expect(await records(page)).toHaveLength(1);
    const before=await snapshot(previewOf(page,tool)),stored=(await records(page))[0];
    expect(stored.type).toBe(tool);

    ed=await reopen(page,tool,'First');
    await expect.poll(()=>snapshot(previewOf(page,tool))).toBe(before);
    await expect(ed.getByLabel('Rotate image')).toHaveValue('90');await expect(ed.getByLabel('Flip horizontally')).toBeChecked();
    await expect(brightness(ed)).toHaveValue('30');await expect(ed.getByLabel(slider,{exact:true})).toHaveValue(value);
    if(animated)await expect(ed.getByLabel('Duration')).toHaveValue('10');
    await expect(ed.getByLabel('Removal method')).toHaveValue('color');await expect(tolerance(ed)).toHaveValue('25');
    await page.waitForTimeout(1800);
    expect((await records(page))[0]).toEqual(stored);
    expect(errors).toEqual([]);
  });
}

for(const tool of ['ascii','one-bit']){
  test(`${tool}: a refined subject mask is restored without running detection again`,async({page})=>{
    test.setTimeout(120000);
    let ed=await start(page,tool);
    await ed.getByLabel('Remove image background').check();
    await expect(ed.getByText(/Subject isolated/)).toBeVisible({timeout:75000});
    await ed.getByRole('button',{name:'Refine subject mask'}).click();
    const box=(await ed.getByLabel('Mask refinement canvas').boundingBox())!;
    await page.mouse.move(box.x+box.width*.3,box.y+box.height*.6);await page.mouse.down();await page.mouse.move(box.x+box.width*.7,box.y+box.height*.6,{steps:5});await page.mouse.up();
    await save(ed,'Masked');
    const before=await snapshot(previewOf(page,tool)),stored=(await records(page))[0];
    expect(stored.mask).toBeGreaterThan(0);
    ed=await reopen(page,tool,'Masked');
    await expect(ed.getByText('Saved mask restored.')).toBeVisible();
    await expect.poll(()=>snapshot(previewOf(page,tool))).toBe(before);
    await page.waitForTimeout(1800);
    expect((await records(page))[0]).toEqual(stored);
  });
}

for(const tool of ['ascii','crt','receipt']){
  test(`${tool}: edits autosave and survive a reload`,async({page})=>{
    let ed=await start(page,tool);
    if(tool==='ascii')await showDetails(ed);
    await save(ed,'Auto');
    await brightness(ed).fill(tool==='ascii'?'0.2':'40');
    await expect(ed.locator('.save-state')).toHaveText('Saving…');
    await expect(ed.locator('.save-state')).toHaveText('Saved');
    ed=await reopen(page,tool,'Auto');
    if(tool==='ascii')await showDetails(ed);
    await expect(brightness(ed)).toHaveValue(tool==='ascii'?'0.2':'40');
    expect(await records(page)).toHaveLength(1);
  });
}

test('trying an image without saving creates no record',async({page})=>{
  for(const tool of ['ascii','one-bit']){
    const ed=await start(page,tool);
    if(tool==='ascii')await showDetails(ed);
    await brightness(ed).fill(tool==='ascii'?'0.2':'40');
    await page.waitForTimeout(1800);
    await page.reload();
    expect(await records(page)).toHaveLength(0);
  }
});

for(const tool of ['ascii','one-bit']){
  test(`${tool}: switching, duplicating, deleting and new images right after an edit keep projects apart`,async({page})=>{
    const ed=await start(page,tool),ascii=tool==='ascii';
    if(ascii)await showDetails(ed);
    const [a,b,c,d]=ascii?['0.1','0.2','0.3','0.4']:['10','20','30','40'];
    const value=async(name:string)=>String((await named(page,name)).settings.brightness);
    const opened=async(name:string)=>{await ed.getByRole('button',{name:`Open ${name}`,exact:true}).click();await expect(ed.getByLabel('Project name')).toHaveValue(name)};
    await brightness(ed).fill(a);await save(ed,'One');
    await ed.getByRole('button',{name:'Duplicate One',exact:true}).click();
    await expect(ed.getByText('Duplicated as “One copy”.')).toBeVisible();
    await expect(ed.getByLabel('Project name')).toHaveValue('One');
    expect(await records(page)).toHaveLength(2);

    await opened('One copy');await brightness(ed).fill(b);await opened('One');
    await expect(brightness(ed)).toHaveValue(a);
    expect(await value('One copy')).toBe(b);expect(await value('One')).toBe(a);
    const copy=await named(page,'One copy'),original=await named(page,'One');
    expect(copy.id).not.toBe(original.id);expect(copy.filename).toBe(original.filename);

    // A new image starts a new project and leaves the open one with its own picture and edits.
    await brightness(ed).fill(c);
    await ed.locator('input[type=file]').setInputFiles({name:'other.png',mimeType:'image/png',buffer:readFileSync(FIXTURE)});
    await expect(ed.getByLabel('Project name')).toHaveValue('Untitled project');
    await brightness(ed).fill(d);await page.waitForTimeout(1800);
    expect(await records(page)).toHaveLength(2);
    expect(await value('One')).toBe(c);expect((await named(page,'One')).filename).toBe('astronaut.png');

    // Opening over that unsaved work asks first.
    let asked='';
    page.once('dialog',async dialog=>{asked=dialog.message();await dialog.dismiss()});
    await ed.getByRole('button',{name:'Open One copy',exact:true}).click();
    await expect.poll(()=>asked).toContain('Unsaved changes');
    await expect(brightness(ed)).toHaveValue(d);
    page.once('dialog',dialog=>dialog.accept());
    await opened('One copy');await expect(brightness(ed)).toHaveValue(b);

    // Delete asks first, and a pending autosave does not bring the record back.
    page.once('dialog',dialog=>dialog.dismiss());
    await ed.getByRole('button',{name:'Delete One copy',exact:true}).click();
    expect(await records(page)).toHaveLength(2);
    await brightness(ed).fill(d);
    page.once('dialog',dialog=>dialog.accept());
    await ed.getByRole('button',{name:'Delete One copy',exact:true}).click();
    await expect(ed.getByText('Project deleted.')).toBeVisible();
    await page.waitForTimeout(1800);
    expect((await records(page)).map(p=>p.name)).toEqual(['One']);
  });
}

test('leaving a converter right after an edit still saves it',async({page})=>{
  const ed=await start(page,'one-bit');
  await save(ed,'Leaving');
  await brightness(ed).fill('50');
  await ed.getByRole('link',{name:'← Back to Features'}).click();
  await expect.poll(async()=>(await named(page,'Leaving')).settings.brightness,{timeout:1000}).toBe(50);
});

test('a failed save is reported and a later save works',async({page})=>{
  const ed=await start(page,'one-bit');
  const fail=()=>page.evaluate(()=>{const proto=IDBObjectStore.prototype as IDBObjectStore&{realPut?:IDBObjectStore['put']};proto.realPut??=proto.put;proto.put=()=>{throw new DOMException('full','QuotaExceededError')}});
  const recover=()=>page.evaluate(()=>{const proto=IDBObjectStore.prototype as IDBObjectStore&{realPut?:IDBObjectStore['put']};proto.put=proto.realPut!});
  await fail();
  await ed.getByRole('button',{name:'Save project'}).click();
  await expect(ed.getByRole('alert')).toContainText('Browser storage is full');
  await expect(ed.getByText('Project saved.')).toHaveCount(0);
  expect(await records(page)).toHaveLength(0);
  await recover();
  await save(ed,'Recovered');
  await fail();
  await brightness(ed).fill('45');
  await expect(ed.getByRole('alert')).toContainText('Could not save “Recovered”');
  await expect(ed.locator('.save-state')).toHaveText('Could not save');
  await recover();
  await brightness(ed).fill('46');
  await expect(ed.locator('.save-state')).toHaveText('Saved');
  await expect(ed.getByRole('alert')).toHaveCount(0);
  expect((await named(page,'Recovered')).settings.brightness).toBe(46);
});

test('legacy, imported and damaged records',async({page})=>{
  await page.goto('http://127.0.0.1:5173/');
  const data=readFileSync(FIXTURE).toString('base64');
  await page.evaluate(data=>new Promise<void>((resolve,reject)=>{
    const source=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'});
    const r=indexedDB.open('glyph-studio',1);r.onupgradeneeded=()=>r.result.createObjectStore('projects',{keyPath:'id'});
    r.onsuccess=()=>{const db=r.result,tx=db.transaction('projects','readwrite'),store=tx.objectStore('projects');
      // The shapes written before 6a2fede, without the settings added since.
      store.put({id:'old-ascii',name:'Old ascii',updatedAt:3,source,filename:'old.png',settings:{columns:40,brightness:0.1,contrast:1,gamma:1,invert:false,ramp:' .:#',color:'mono',foreground:'#80f5b5',background:'#09110f'},motion:{effect:'still',duration:5,speed:1,intensity:0.7,seed:42},removeBackground:false,removalMethod:'subject',tolerance:12,subjectThreshold:50,transparentPng:false,mask:null,fps:15});
      store.put({id:'old-bit',converterType:'image-converter',type:'one-bit',name:'Old bit',updatedAt:2,source,filename:'old.png',duration:5,settings:{preset:'Newspaper',intensity:50,detail:100,secondary:25,brightness:5,contrast:1.2,algorithm:'bayer',foreground:'#111111',background:'#f8f3df',invert:false,speed:1,x:50,y:50,header:'A',footer:'B',seed:42}});
      store.put({id:'broken',name:'Broken',updatedAt:1,source:new Blob(['not an image'],{type:'image/png'}),settings:{}});
      tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}}),data);
  const before=await records(page);
  await page.goto(BASE+'ascii');
  let ed=editor(page,'ascii');
  await ed.getByRole('button',{name:'Open Broken'}).click();
  await expect(ed.getByRole('alert')).toContainText('damaged');
  await ed.getByRole('button',{name:'Open Old ascii'}).click();
  await expect(ed.getByText('Project opened.')).toBeVisible();
  await expect(ed.getByRole('alert')).toHaveCount(0);
  await showDetails(ed);
  await expect(ed.locator('#detail')).toHaveValue('40');await expect(ed.locator('#edges')).toHaveValue('0');
  await expect(ed.getByLabel('Aspect ratio')).toHaveValue('original');await expect(ed.getByLabel('File name')).toHaveValue('glyph-art');await expect(ed.getByLabel('Loop')).toBeChecked();
  await page.goto(BASE+'one-bit');
  ed=editor(page,'one-bit');
  await ed.getByRole('button',{name:'Open Old bit'}).click();
  await expect(ed.getByText('Project opened.')).toBeVisible();
  await expect(ed.getByRole('slider',{name:'Pixel resolution'})).toHaveValue('100');await expect(ed.getByRole('slider',{name:'Pattern strength'})).toHaveValue('100');
  await expect(ed.getByLabel('Rotate image')).toHaveValue('0');await expect(ed.getByLabel('Remove image background')).not.toBeChecked();
  await page.waitForTimeout(1800);await page.reload();
  expect(await records(page)).toEqual(before);
});

test('a project imported from a backup file opens from the backup panel link',async({page})=>{
  let ed=await start(page,'crt');
  await brightness(ed).fill('33');await ed.getByLabel('Remove image background').check();await ed.getByLabel('Removal method').selectOption('color');
  await save(ed,'Travelling');
  const preview=await snapshot(previewOf(page,'crt'));
  ed=await start(page,'ascii');
  await ed.getByLabel('Loop').uncheck();await save(ed,'Characters');
  await page.goto('http://127.0.0.1:5173/');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export projects'}).click();
  const backup=readFileSync(await (await download).path());
  await page.evaluate(()=>new Promise<void>(resolve=>{const r=indexedDB.open('glyph-studio',1);r.onsuccess=()=>{const tx=r.result.transaction('projects','readwrite');tx.objectStore('projects').clear();tx.oncomplete=()=>{r.result.close();resolve()}}}));
  await page.getByLabel('Choose a project backup file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:backup});
  await page.getByRole('link',{name:'Image to CRT',exact:false}).last().click();
  ed=editor(page,'crt');
  await ed.getByRole('button',{name:'Open Travelling'}).click();
  await expect(ed.getByText('Project opened.')).toBeVisible();
  await expect(brightness(ed)).toHaveValue('33');
  await expect.poll(()=>snapshot(previewOf(page,'crt'))).toBe(preview);
  await page.goto(BASE+'ascii');
  ed=editor(page,'ascii');
  await ed.getByRole('button',{name:'Open Characters'}).click();
  await expect(ed.getByText('Project opened.')).toBeVisible();
  await expect(ed.getByLabel('Loop')).not.toBeChecked();
});

test('project controls fit at 320 px and Ctrl+S saves',async({page})=>{
  await page.setViewportSize({width:320,height:700});
  for(const tool of ['ascii','one-bit']){
    const ed=await start(page,tool);
    await ed.getByLabel('Project name').fill('W'.repeat(80));
    await page.keyboard.press('Control+s');
    await expect(ed.getByText('Project saved.')).toBeVisible();
    await expect(ed.getByRole('button',{name:/^Delete W/}).first()).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('opening a record that needs subject detection does not rewrite it',async({page})=>{
  test.setTimeout(120000);
  let ed=await start(page,'one-bit');
  await save(ed,'No mask');
  await page.evaluate(()=>new Promise<void>(resolve=>{const r=indexedDB.open('glyph-studio',1);r.onsuccess=()=>{const tx=r.result.transaction('projects','readwrite'),store=tx.objectStore('projects'),q=store.getAll();q.onsuccess=()=>{store.put({...q.result[0],removeBackground:true,removalMethod:'subject',mask:null})};tx.oncomplete=()=>{r.result.close();resolve()}}}));
  const stored=(await records(page))[0];
  ed=await reopen(page,'one-bit','No mask');
  await expect(ed.getByText(/Subject isolated/)).toBeVisible({timeout:75000});
  await page.waitForTimeout(1800);
  expect((await records(page))[0]).toEqual(stored);
});

test('reloading with an edit still pending warns and keeps the edit',async({page})=>{
  const ed=await start(page,'one-bit');
  await save(ed,'Pending');
  let warned='';
  page.once('dialog',async dialog=>{warned=dialog.type();await dialog.accept()});
  await brightness(ed).fill('50');
  await page.reload();
  expect(warned).toBe('beforeunload');
  expect((await named(page,'Pending')).settings.brightness).toBe(50);
});
