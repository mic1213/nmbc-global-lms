// Executed via node --input-type=module in the LMS container. Never change Drive sharing.
import {db} from './server/db.js';
import {getDriveAccessToken,streamDriveVideo} from './server/gdrive.js';
import {readFileSync} from 'node:fs';
import {getPublicEmailSettings} from './server/mailer.js';
import {getLoginSettings} from './server/auth.js';

const sizes=[[5119126033,3087999131,4589363257,3698167708,4197473212,3153943627,4779089380,3232632453,4542304832,3969473835,4446639410,2596233431],[531941832,932957646,856283724,841142651,991050196,968175908],[903044292,1028857730,956132082,961949791,953234206,934900328,949235530,952364146,912871335,950490838,433934985],[953629566,1023216386,1065469711]];
const plans=[
 ['活出生命力 行使大使命','NMBC-MISSION','行使大使命'],
 ['方言禱告和方言的恩賜','NMBC-TONGUES','方言禱告和方言的恩賜'],
 ['五大職分','NMBC-17','五大職分'],
 ['其他恩賜與職事','NMBC-08','其他恩賜與職事']
];
function check(ok,msg){ if(!ok) throw new Error(msg); }
const mode=process.argv[2];
const mock=mode==='test' && process.env.LMS_STORAGE_DIR?.startsWith('/tmp/') && process.env.NODE_ENV==='test';
check(mock || (process.env.LMS_STORAGE_DIR==='/data' && ['plan','apply'].includes(mode)), 'unexpected environment');
const root=readFileSync('server/nmbcYoutubeVideos.js','utf8').match(/Folder ID: ([\w-]+)/)[1];
const token=mock?'':(await getDriveAccessToken()).token;
async function list(parent){
  const q=new URLSearchParams({q:"'"+parent+"' in parents and trashed=false",pageSize:1000,
    supportsAllDrives:true,includeItemsFromAllDrives:true,fields:'nextPageToken,files(id,name,mimeType,size,videoMediaMetadata)'});
  const r=await fetch('https://www.googleapis.com/drive/v3/files?'+q,{headers:{Authorization:'Bearer '+token}});
  check(r.ok,'folder status '+r.status);
  const data=await r.json();
  check(!data.nextPageToken,'partial listing');
  return data.files;
}
async function read(index,name,folders){
  if(mock)return sizes[index].map((_,i)=>({id:'mock-'+index+'-'+i,duration:60}));
  const folder=folders.filter(f=>f.name===name && f.mimeType==='application/vnd.google-apps.folder');
  check(folder.length===1,'folder missing or ambiguous '+index);
  const files=(await list(folder[0].id)).filter(f=>f.mimeType==='video/mp4');
  check(files.length===sizes[index].length,'video count changed '+index);
  const videos=[];
  for(const [i,size] of sizes[index].entries()){
    const f=files.find(f=>Number(f.size)===size && Number(f.name.match(/\d+/)?.[0])===i+1);
    check(f,'file mismatch '+index+' '+(i+1));
    const duration=Math.round(Number(f.videoMediaMetadata?.durationMillis)/1000);
    check(duration>0,'missing duration '+index+' '+(i+1));
    const {upstream}=await streamDriveVideo(f.id,'bytes=0-15');
    check(upstream?.status===206 && (await upstream.arrayBuffer()).byteLength===16,'video read failed '+index+' '+(i+1));
    videos.push({id:f.id,duration});
  }
  return videos;
}
const folders=mock?[]:await list(root);
const videos=[];
for(const [index,[name]] of plans.entries()){
  videos.push(await read(index,name,folders));
  console.log('verified',index,videos[index].length);
}
function publish(apply) {
 db.exec('BEGIN IMMEDIATE');
 try {
  const before=db.prepare('SELECT count(*) n FROM course_enrollments').get().n;
  let added=0,existing=0;
  for(const [index,[name,code,match]] of plans.entries()){
    const matches=db.prepare('SELECT * FROM courses WHERE code=? OR instr(title_zh_tw,?)>0').all(code,match);
    check(matches.length<=1,'ambiguous course '+index);
    if(!matches.length && index<2){
      db.prepare(`INSERT INTO courses(code,title_zh_tw,title_zh_cn,title_en,credits,category,assignment_required,allowed_level_codes)
         VALUES(?,?,?,?,?,?,0,'["AUD","BACH","MAST","DOC"]')`).run(code,name,
          index?'方言祷告和方言的恩赐':'活出生命力 行使大使命',
          index?'Praying in Tongues and the Gift of Tongues':'Living with Vitality and Fulfilling the Great Commission',
          index?0:2,index?'聖靈與恩賜':'牧會與宣教');
    }
    const c=matches[0]||db.prepare('SELECT * FROM courses WHERE code=?').get(code);
    check(c?.title_zh_tw.includes(match),'unknown course '+index);
    if(index<2)check(Number(c.credits)===(index?0:2),'credit conflict '+index);
    const lessons=db.prepare('SELECT * FROM lessons WHERE course_id=? ORDER BY sort_order').all(c.id);
    const placeholder=lessons.length===1 && lessons[0].video_source_type==='none' && lessons[0].title_zh_tw.includes('影片候補') && lessons[0].hls_status==='none' ? lessons[0]:null;
    if(placeholder) check(!db.prepare('SELECT 1 FROM lesson_progress WHERE lesson_id=?').get(placeholder.id),'placeholder has progress '+index);
    const ids=new Set(videos[index].map(f=>f.id));
    check(lessons.every(l=>l===placeholder || ids.has(l.gdrive_file_id)), 'manual lessons need review '+index);
    for (const [i,v] of videos[index].entries()){
      const prior=db.prepare('SELECT * FROM lessons WHERE gdrive_file_id=?').all(v.id);
      if(prior.length){
        check(prior.length===1&&prior[0].course_id===c.id&&prior[0].sort_order===i+1&&prior[0].video_source_type==='gdrive_api','existing lesson conflict '+index);
        existing++;continue;
      }
      const args=[i+1,name+' 第 '+(i+1)+' 堂',c.title_zh_cn+' 第 '+(i+1)+' 堂',c.title_en+' · Session '+(i+1),v.id,v.duration];
      if(i===0 && placeholder){
        db.prepare(`UPDATE lessons SET sort_order=?,title_zh_tw=?,title_zh_cn=?,title_en=?,gdrive_file_id=?,duration_seconds=?,
          video_source_type='gdrive_api',reading_content='',required_reading_seconds=0 WHERE id=?`).run(...args,placeholder.id);
      }else{
        db.prepare(`INSERT INTO lessons(sort_order,title_zh_tw,title_zh_cn,title_en,gdrive_file_id,duration_seconds,course_id,
          video_source_type,required_reading_seconds) VALUES(?,?,?,?,?,?,?,'gdrive_api',0)`).run(...args,c.id);
      }
      added++;
    }
    db.prepare('UPDATE courses SET is_published=1,allow_self_apply=1 WHERE id=?').run(c.id);
    console.log('catalog',c.code,videos[index].length);
  }
  const empty=db.prepare(`UPDATE courses SET is_published=0 WHERE is_published=1 AND NOT EXISTS(
    SELECT 1 FROM lessons l WHERE l.course_id=courses.id AND (l.hls_status='ready'
       OR (l.video_source_type IN ('gdrive_api','gdrive_embed') AND trim(coalesce(l.gdrive_file_id,''))!='')
       OR (l.video_source_type IN ('direct_url','demo_local','gdrive_embed') AND trim(coalesce(l.video_url,''))!='')) )
       RETURNING code`).all();
  check(before===db.prepare('SELECT count(*) n FROM course_enrollments').get().n,'enrollment changed');
  const open=db.prepare('SELECT code FROM courses WHERE is_published=1 ORDER BY code').all();
  console.log('added',added,'existing',existing,'hidden',empty.length,'open',open.length,open.map(r=>r.code).join(','));
  db.exec(apply?'COMMIT':'ROLLBACK');
  return added;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
console.log('mail',getPublicEmailSettings().enabled,'hall',getLoginSettings().courseHallEnabled);
if(mock){
  check(publish(false)===32 && publish(true)===32 && publish(true)===0,'idempotency');
  check(db.prepare("SELECT is_published FROM courses WHERE code='NMBC-10'").get().is_published===0,'wrong mapping');
  check(db.prepare("SELECT count(*) n FROM courses WHERE is_published=1").get().n===9,'incorrect hall');
}
else publish(mode==='apply');
console.log('catalog',mode,'OK');
