"""Boot only the OS subset of a previously verified snapshot. No new backup."""
import datetime,json,tempfile
from pathlib import Path
from vault import locked, STATE, GIB, free, require,log
from boot import drill

def main():
    free(8*GIB)
    with locked('host') as vault:
        current=json.loads((STATE/'host.ok').read_text())
        snap=current['snapshot']
        parts=['/boot','/usr','/etc','/bin','/lib','/lib64','/sbin',
               '/opt/nmbc-global-lms/docker-compose.yml','/var/lib/nmbc-material/lms/db/lms.db']
        with tempfile.TemporaryDirectory(dir=STATE) as path:
            log('Read-only OS retrieval',snap[:10])
            vault.restore(snap,path,parts)
            free(5*GIB)
            root=Path(path)
            require(not (root/'etc/nmbc-backup/key').exists(),'unexpected key')
            require(not (root/'var/lib/nmbc-material/images.tar').exists(),'scope exceeded')
            drill(root)
        (STATE/'boot.ok').write_text(json.dumps(dict(snapshot=snap,boot=True,mode="kernel-ext4-systemd",
            utc=datetime.datetime.now(datetime.timezone.utc).isoformat())))
        log('BOOT VERIFIED',snap[:10])
if __name__=='__main__':
    main()
