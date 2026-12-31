"""Check the imported cohort against its verified snapshot. No personal output."""
import os, socket, sqlite3, tempfile, json, hashlib, re
from pathlib import Path
from backup import ROOT, KEY, restore
from intake import check, output, health

def inspect_cohort():
    check(os.geteuid()==0 and socket.gethostname()=='nmbc-lms' and health(),'host or health')
    os.umask(0o077)
    mount=Path(output('docker','volume','inspect','nmbc-global-lms_lms_data','--format','{{.Mountpoint}}'))
    live=sqlite3.connect((mount/'db/lms.db').as_uri()+'?mode=ro',uri=True)
    live.execute('BEGIN')
    files=list(ROOT.glob('nmbc-20261231-232422-*.enc'))
    check(len(files)==1,'expected one verified intake snapshot')
    with tempfile.TemporaryDirectory(dir='/run') as tmp:
        path=Path(tmp)/'reference.db'
        restore(files[0].read_bytes(),KEY.read_bytes(),path)
        ref=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True)
        sql="SELECT id,student_code,password_hash FROM users WHERE role='student' AND lower(student_code)<>'test' ORDER BY id"
        original=ref.execute(sql).fetchall()
        ref.close()
    rows=live.execute(sql).fetchall()
    check(len(original)==53 and all(re.fullmatch('[BDM][0-9]{5}',r[1]) for r in original),'cohort')
    check([(i,c) for i,c,h in original]==[(i,c) for i,c,h in rows],'membership changed')
    changed=sum(a!=b for a,b in zip(original,rows))
    q=" FROM users WHERE role='student' AND lower(student_code)<>'test'"
    stats=live.execute("SELECT count(*),sum(status='active'),sum(status='suspended'),sum(email IS NULL),sum(active_session_id<>'')"+q).fetchone()
    settings=json.loads(live.execute("SELECT value FROM system_settings WHERE key='email_settings'").fetchone()[0])
    count=live.execute("SELECT count(*) FROM email_logs").fetchone()[0]
    live.close()
    print('Imported / active / suspended / missing email / session history:',stats,flush=True)
    print('Changed since import:',changed,'Mail enabled:',bool(settings.get('enabled')),'mail rows:',count,flush=True)
    check(not settings.get('enabled') and stats[:3]==(53,48,5),'mail or status')
    check(changed==0 and not stats[4],'account already in use')
    return hashlib.sha256(json.dumps(rows,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()

if __name__=='__main__':
    inspect_cohort()
