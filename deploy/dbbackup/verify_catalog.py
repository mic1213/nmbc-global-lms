"""Read back catalog after publish without creating enrollments, signed URLs, or sessions."""
import subprocess
import socket
import sys
if socket.gethostname()!='nmbc-lms':
    sys.exit('Wrong host')
js = r"""
import assert from 'node:assert/strict';
import {db} from './server/db.js';
import {getLoginSettings} from './server/auth.js';
import {streamDriveVideo} from './server/gdrive.js';
db.exec('PRAGMA query_only=ON');
assert.equal(getLoginSettings().courseHallEnabled,true);
const expected=new Map([['NMBC-MISSION',[12,2]],['NMBC-TONGUES',[6,0]],['NMBC-08',[3]],['NMBC-17',[11]]]);
const all=db.prepare('SELECT id,code,is_published,allow_self_apply,credits FROM courses').all();
let open=0,empty=0;
const ids=new Set(), sources=[];
for (const c of all) {
  const lessons=db.prepare('SELECT * FROM lessons WHERE course_id=? ORDER BY sort_order').all(c.id);
  const hasVideo=lessons.some(l=>l.hls_status==='ready' || (l.video_source_type!=='none' && (l.gdrive_file_id?.trim()||l.video_url?.trim())));
  if(!hasVideo) {empty++;assert.equal(c.is_published,0);}
  if(c.is_published) open++;
  if(!expected.has(c.code))continue;
  const [n,credits]=expected.get(c.code);
  assert.equal(c.is_published,1);
  assert.equal(c.allow_self_apply,1);
  if(credits!==undefined)assert.equal(c.credits,credits);
  assert.equal(lessons.length,n);
  for(const [i,l] of lessons.entries()) {
    assert.equal(l.sort_order,i+1);
    assert.equal(l.video_source_type,'gdrive_api');
    assert.ok(l.duration_seconds>0 && l.gdrive_file_id);
    ids.add(l.gdrive_file_id);
  }
  sources.push([c.code,lessons[n-1].gdrive_file_id]);
  console.log(c.code,n,'lessons, credits',c.credits,'apply enabled');
}
assert.equal(ids.size,32);
console.log('published',open,'empty and hidden',empty,'unique Drive files',ids.size);
for(const [code,file] of sources) {
  const {upstream:r}=await streamDriveVideo(file,'bytes=1048576-1049599');
  assert.equal(r.status,206);
  assert.ok(r.headers.get('content-range')?.startsWith('bytes 1048576-1049599/'));
  assert.equal((await r.arrayBuffer()).byteLength,1024);
  console.log(code,'seek OK');
}
console.log('READBACK OK');
"""
subprocess.run(['docker','exec','-i','nmbc-global-lms','node','--input-type=module','-'],input=js,text=True,check=True)
