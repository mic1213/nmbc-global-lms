#!/usr/bin/env python3
"""Read-only export of a selected NMBC snapshot to a new, private directory.

Use only on an isolated recovery machine. The repo is a local copy of the
complete Restic repository, or an already-configured rclone remote.
"""
import argparse,json,os,re,subprocess
from pathlib import Path
from vault import password,require
import host

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('kind',choices=('host','video','files'))
    p.add_argument('repo',help='repository directory or rclone:NAME:path')
    p.add_argument('key',type=Path,help='private recovered key file, mode 0600')
    p.add_argument('--snapshot',help='explicit snapshot ID from list')
    p.add_argument('--target',type=Path,help='absolute path that does not exist')
    p.add_argument('--only-lms',action='store_true',help='extract only db and attachments from host')
    args=p.parse_args()
    require(args.key.is_file() and not args.key.is_symlink() and not args.key.stat().st_mode & 0o077,'protect key first')
    if not args.repo.startswith('rclone:'):
        require(Path(args.repo).is_dir(),'not a local repository')
    env=dict(os.environ,RESTIC_PASSWORD=password(args.key.read_bytes(),args.kind),RESTIC_REPOSITORY=args.repo)
    def run(*params):
        return subprocess.check_output(['restic','--no-lock',*map(str,params)],env=env)
    snaps=json.loads(run('snapshots','--host','nmbc-lms','--tag',args.kind,'--json'))
    if not args.snapshot and not args.target:
        for s in snaps:
            print(s['time'],s['id'])
        return
    require(args.snapshot and re.fullmatch('[a-f0-9]{8,64}',args.snapshot),'explicit snapshot id required')
    candidates=[s for s in snaps if s['id'].startswith(args.snapshot)]
    require(len(candidates)==1,'unknown or ambiguous id')
    require(args.target and args.target.is_absolute() and not args.target.is_symlink(),'select an unused absolute path')
    require(not args.only_lms or args.kind=='host','only-lms is a host option')
    args.target.mkdir(mode=0o700,exist_ok=False)
    tree=args.target/'tree'
    tree.mkdir(mode=0o700)
    extra=['--include',host.MATERIAL/'lms'] if args.only_lms else []
    run('restore',candidates[0]['id'],'--verify','--target',tree,*extra)
    if args.kind!='video':
        staged=host.within(tree,host.MATERIAL)
        data=staged/'lms'
        proof=json.loads((data/'proof.json').read_text())
        print('LMS checks',host.verify_data(data,proof))
        if args.kind=='host' and not args.only_lms:
            meta=json.loads((staged/'inventory.json').read_text())
            host.verify_images(staged/'images.tar',meta['images'],meta['tar_sha256'])
            print('Images verified, site revision',meta['version'][:7])
    print('ISOLATED RESTORE OK. Keep the output private. Nothing was activated.')

if __name__=='__main__':
    main()
