"""Direct-kernel boot test of a disposable restored Ubuntu tree, no host disks/network."""
import os, pwd, shutil, subprocess, tempfile
from pathlib import Path
from vault import STATE, GIB, free, require, log

def drill(root):
    # The recovery target is synthetic. No restored network services, timers or login sessions.
    kernel=sorted((root/'boot').glob('vmlinuz-*'))[-1]
    initrd=kernel.with_name(kernel.name.replace('vmlinuz-', 'initrd.img-'))
    require(kernel.is_file() and initrd.is_file(),'restored kernel or initrd missing')
    for name in ('dev','sys','proc','run','tmp','var/tmp','var/log','var/cache'):
        (root/name).mkdir(exist_ok=True)
    unit=root/'etc/systemd/system/nmbc-boot-test.service'
    with unit.open('x') as dst:
        dst.write("""[Unit]
Description=NMBC recovery test
DefaultDependencies=no
[Service]
Type=oneshot
StandardOutput=tty
TTYPath=/dev/ttyS0
ExecStart=/bin/sh /nmbc-boot-test
ExecStartPost=/usr/bin/systemctl --force --force poweroff
""")
    with (root/'nmbc-boot-test').open('x') as dst:
        dst.write("""set -eu
test -d /run/systemd/system
test -s /opt/nmbc-global-lms/docker-compose.yml
test -s /usr/bin/docker
test -s /usr/bin/restic
test -s /etc/fstab
test -s /var/lib/nmbc-material/lms/db/lms.db
echo NMBC_GUEST_BOOT_PASSED
""")
    with tempfile.TemporaryDirectory(dir=STATE) as d:
        t=Path(d)
        # A sparse freshly formatted file, never a physical or mounted disk.
        used=int(subprocess.check_output(['du','-s','-B1',root]).split()[0])
        free(used+GIB)
        with (t/'root.raw').open('xb') as f:
            f.truncate(used+2*GIB)
        subprocess.run(['mkfs.ext4','-q','-F','-d',root,t/'root.raw'],check=True,timeout=240)
        shutil.copy(kernel,t/'linux')
        shutil.copy(initrd,t/'ramdisk')
        # Unprivileged TCG. Only this private temporary directory can be used as cwd.
        uid=pwd.getpwnam('nobody')
        for f in (t/'linux',t/'ramdisk',t/'root.raw',t):
            os.chown(f,uid.pw_uid,uid.pw_gid)
        args=['qemu-system-x86_64','-machine','pc,accel=tcg','-cpu','max','-smp','1','-m','768',
              '-display','none','-monitor','none','-serial','stdio','-nic','none','-no-reboot',
              '-sandbox','on,obsolete=deny,elevateprivileges=deny,spawn=deny,resourcecontrol=deny',
              '-drive','if=virtio,file=root.raw,format=raw','-kernel','linux','-initrd','ramdisk',
              '-append','root=/dev/vda rw console=ttyS0 panic=2 fstab=no rd.fstab=no cloud-init=disabled systemd.unit=nmbc-boot-test.service']
        log('Starting offline kernel/initramfs/systemd boot drill')
        try:
            res=subprocess.run(args,cwd=t,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[],
                env={'PATH':'/usr/bin:/bin','HOME':'.'},stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,timeout=180)
            out=res.stdout
        except subprocess.TimeoutExpired as exc:
            out=exc.stdout or b''
        if b'NMBC_GUEST_BOOT_PASSED' not in out:
            stages=[x for x in (b'Permission denied',b'No such file',b'Could not open',b'Invalid',
                  b'Linux version',b'Kernel panic',b'ALERT!',b'VFS:',b'EXT4-fs',b'systemd[1]',
                  b'Failed to start',b'failed to boot',b'No space',b'qemu-system') if x in out]
            log('Boot diagnostic markers',stages,len(out))
            raise RuntimeError('offline guest did not report success')
        log('GUEST BOOT OK: restored kernel, initrd, ext4, systemd, system files')
