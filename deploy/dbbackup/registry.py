"""Release the student registry and collapsible syllabus changes only."""
from first import APP, main, verify_layout, run

def verify_registry():
    verify_layout()
    run('docker', 'exec', APP, 'node', '--input-type=module', '-e', """
import {readdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir='client/dist/assets/';
function read(prefix, suffix) {
  const names=readdirSync(dir).filter(x=>x.startsWith(prefix) && x.endsWith(suffix));
  assert.equal(names.length,1);
  return readFileSync(dir+names[0],'utf8');
}
const admin=read('AdminDashboard-','.js'), css=read('index-','.css');
assert.ok(admin.includes('registry-suspended') && admin.includes('已停權'));
assert.ok(css.includes('.registry-suspended') && css.includes('.chapter-toggle'));
assert.ok(!css.includes('.classroom-grid>aside{order:2'));
console.log('Registry and chapters OK');
""")

if __name__=='__main__':
    main(previous_revision='40b3d0591a48d2736c08c527e8c45466292d7511',
         revision='afc66a1eb5d01007c759ea3b0494801f8068c572',
         branch='ui/registry-chapters', verify=verify_registry)
