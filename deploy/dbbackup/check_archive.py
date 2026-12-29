"""Read only /boot from the verified host snapshot. No guest, disk image or site writes."""
import tempfile,json
from pathlib import Path
from vault import locked, STATE, require
from boot import inspect_os

if __name__ == '__main__':
    with locked('host') as repo, tempfile.TemporaryDirectory(dir=STATE) as tmp:
        snap=json.loads((STATE/'host.ok').read_text())['snapshot']
        repo.restore(snap,tmp,['/boot'])
        root=Path(tmp)
        require(list(root.iterdir())==[root/'boot'],'unexpected scope')
        require(any(p.suffix.lower()=='.efi' for p in (root/'boot/efi').rglob('*')),'missing EFI')
        kernel=inspect_os(root)
        print('BOOT ARCHIVE VERIFIED (static only)',snap[:10],kernel.name)
