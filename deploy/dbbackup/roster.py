"""One-time import. No PII in source, command line, log or local data files."""
import csv, io, hashlib, json, os, re, socket, subprocess, sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from layout import backup, health, git, check, APP

DOCUMENT='f7c98296ed0dcfcee7d4ddda8cc2dbf15f4f918f233b909ee956713ba5702728'
MODIFIED='2026-12-31T14:43:48.238Z'
def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def source():
    js="import {getDriveAccessToken} from './server/gdrive.js';process.stdout.write((await getDriveAccessToken()).token)"
    token=subprocess.check_output(['docker','exec',APP,'node','--input-type=module','-e',js],stderr=subprocess.DEVNULL,timeout=45).decode().strip()
    def get(url):
        with urlopen(Request(url,headers={'Authorization':'Bearer '+token}),timeout=45) as r:
            return r.read().decode('utf-8-sig')
    url='https://www.googleapis.com/drive/v3/files'
    q=dict(q="name='學員名單' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
           includeItemsFromAllDrives='true',supportsAllDrives='true',fields='files(id,modifiedTime)',pageSize=100)
    matches=[f for f in json.loads(get(url+'?'+urlencode(q)))['files'] if digest(f['id'])==DOCUMENT]
    check(len(matches)==1,'Drive access: source not visible')
    f=matches[0]
    check(f['modifiedTime']==MODIFIED,'roster changed, review again')
    try:
        values=json.loads(get('https://sheets.googleapis.com/v4/spreadsheets/'+f['id']+'/values/A1:G1004'))['values']
    except HTTPError as e:
        if e.code!=403: raise
        values=[r[:7] for r in csv.reader(io.StringIO(get(url+'/'+f['id']+'/export?mimeType=text%2Fcsv')))]
    meta=json.loads(get(url+'/'+f['id']+'?fields=modifiedTime&supportsAllDrives=true'))
    check(meta['modifiedTime']==MODIFIED,'source changed while reading')
    return values

def parse(values):
    rows=[[str(v).strip() for v in r[:7]]+['']*max(0,7-len(r)) for r in values if any(r[:7])]
    check(len(rows)==55 and rows[0]==['學籍','學號','畢業學分門檻','姓名','電子郵件','國籍','備註'],'sheet headers or count')
    check(rows[1][0]=='博士' and rows[1][1].startswith('D'),'excluded first row')
    levels={'學士':'BACH','碩士':'MAST','博士':'DOC'}
    countries={'台灣':('TW','Asia/Taipei'),'馬來西亞':('MY','Asia/Kuala_Lumpur'),'新加坡':('SG','Asia/Singapore'),
      '中國':('CN','Asia/Shanghai'),'美國':('US','Asia/Taipei'),'加拿大':('CA','Asia/Taipei'),'杜拜':('AE','Asia/Dubai')}
    seen=set()
    out=[]
    for i,(level,code,req,name,email,country,notes) in enumerate(rows[2:],3):
        email=email.lower()
        check(level in levels and country in countries and name and name!=rows[1][3],f'row {i} fields')
        check(re.fullmatch(levels[level][0]+r'[0-9]{5}',code) and code not in seen and code!=rows[1][1],f'row {i} ID')
        check(not email or (re.fullmatch(r'[^\s@,;<>"]+@(?:[a-z0-9-]+\.)+[a-z]{2,}',email) and email not in seen),f'row {i} email')
        check(not req or (req.isdigit() and 0<int(req)<=200),f'row {i} credits')
        seen.update((email,code))
        hold=notes=='保留學籍'
        check(hold==(51<=i<=55),'hold markers')
        out.append([code,email or None,name,levels[level],*countries[country],int(req) if req else None,notes,'suspended' if hold else 'active'])
    check(sum(not r[1] for r in out)==18 and sum(not r[6] for r in out)==3,'missing field totals')
    check([sum(r[3]==l for r in out) for l in ('DOC','MAST','BACH')]==[2,22,29],'level totals')
    return out

def execute(mode,rows,pin=''):
    js=Path(__file__).with_name('roster.mjs').read_text()
    payload=json.dumps([mode,rows,pin],ensure_ascii=True)
    proc=subprocess.run(['docker','exec','-i',APP,'node','--input-type=module','-'],input='const input='+payload+';\n'+js,text=True,capture_output=True,timeout=90)
    if proc.returncode:
        print('Check failed:',next((l for l in proc.stdout.splitlines() if l.startswith('STOP:')),'transaction or validation error'))
        sys.exit(1)
    return json.loads(proc.stdout)

def main():
    from intake import REV
    check(socket.gethostname()=='nmbc-lms' and os.geteuid()==0,'wrong host')
    os.chdir('/opt/nmbc-global-lms')
    check(health(),'unhealthy')
    args=sys.argv[1:]
    check(args in (['plan'],['verify']) or (len(args)==2 and args[0]=='apply' and re.fullmatch('[a-f0-9]{16}',args[1])),'plan, apply PLAN_ID or verify')
    rows=parse(source())
    if args==['plan']:
        print(execute('plan',rows))
        return
    check(git('rev-parse','HEAD')==REV,'version')
    if args[0]=='apply':
        check(execute('plan',rows)['pin']==args[1],'plan changed')
        backup()
        check(rows==parse(source()),'sheet changed')
        print(execute('apply',rows,args[1]),flush=True)
        backup()
    print(execute('verify',rows))

if __name__=='__main__':
    try: main()
    except HTTPError as e: sys.exit('Drive read failed: HTTP '+str(e.code))
    except Exception as e: sys.exit('Stopped: '+type(e).__name__)
