"""Direct-kernel boot test of a disposable restored Ubuntu tree, no host disks/network."""
import os, pwd, shutil, subprocess, tempfile
from pathlib import Path
from vault import STATE, GIB, free, require, log

def inspect_os(root):
    # Static archive check for daily jobs. This does not allocate a VM or guest disk.
    kernel=sorted((root/'boot').glob('vmlinuz-*'))[-1]
    initrd=kernel.with_name(kernel.name.replace('vmlinuz-', 'initrd.img-'))
    require(kernel.is_file() and initrd.is_file(),'restored kernel or initrd missing')
    listing=subprocess.check_output(['lsinitramfs',initrd],timeout=60,stderr=subprocess.DEVNULL).splitlines()
    require(any(x in listing for x in [b'init', b'./init']) and any(b'systemd' in x for x in listing),'incomplete initramfs')
    log('Recovered kernel and initramfs archive checked')
    return kernel

def drill(root):
    require(root.is_relative_to(STATE) and root!=STATE,'isolated directory required')
    kernel=inspect_os(root)
    # The production initramfs was built for the provider's storage. Check its
    # archive separately. Only direct-boot if this kernel has all necessary drivers.
    config=kernel.with_name(kernel.name.replace('vmlinuz-', 'config-')).read_text().splitlines()
    require(all('CONFIG_'+x+'=y' in config for x in ['VIRTIO_BLK','VIRTIO_PCI','EXT4_FS']),'direct-boot driver missing')
    for name in ('dev','sys','proc','run','tmp','var/tmp','var/log','var/cache','var/lib','home','root','mnt','media','srv'):
        (root/name).mkdir(exist_ok=True)
    require(root.is_relative_to(STATE) and root!=STATE,'isolated directory required')
    unit=root/'etc/systemd/system/nmbc-boot-test.service'
    with unit.open('x') as dst:
        dst.write("""[Unit]
Description=NMBC recovery test
DefaultDependencies=no
[Service]
Type=oneshot
StandardOutput=null
StandardError=null
ExecStart=/bin/sh /nmbc-boot-test
ExecStartPost=/usr/bin/systemctl --force --force poweroff
""")
    with (root/'nmbc-boot-test').open('x') as dst:
        dst.write("""set -eu
echo NMBC_GUEST_UNIT_STARTED >/dev/console
test -d /run/systemd/system
test -s /opt/nmbc-global-lms/docker-compose.yml
test -s /usr/bin/docker
test -s /usr/bin/restic
test -s /etc/fstab
test -s /var/lib/nmbc-material/lms/db/lms.db
echo NMBC_GUEST_BOOT_PASSED >/dev/console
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
        # Unprivileged TCG. Only this private temporary directory can be used as cwd.
        uid=pwd.getpwnam('nobody')
        for f in (t/'linux',t/'root.raw',t):
            os.chown(f,uid.pw_uid,uid.pw_gid)
        args=['qemu-system-x86_64','-machine','pc,accel=tcg','-cpu','max','-smp','1','-m','768',
              '-display','none','-monitor','none','-serial','stdio','-nic','none','-no-reboot',
              '-sandbox','on,obsolete=deny,elevateprivileges=deny,spawn=deny,resourcecontrol=deny',
              '-drive','if=virtio,file=root.raw,format=raw','-kernel','linux',
              '-object','rng-random,id=random0,filename=/dev/urandom','-device','virtio-rng-pci,rng=random0',
              '-append','root=/dev/vda rootfstype=ext4 rootwait rw init=/usr/lib/systemd/systemd fstab=no console=ttyS0 panic=2 noresume systemd.log_target=console systemd.show_status=yes cloud-init=disabled systemd.unit=nmbc-boot-test.service']
        log('Starting offline direct kernel/ext4/systemd boot drill')
        try:
            res=subprocess.run(args,cwd=t,user=uid.pw_uid,group=uid.pw_gid,extra_groups=[],
                env={'PATH':'/usr/bin:/bin','HOME':'.'},stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,timeout=180)
            out=res.stdout
        except subprocess.TimeoutExpired as exc:
            out=exc.stdout or b''
        if b'NMBC_GUEST_BOOT_PASSED' not in out:
            stages=[x for x in (b'Permission denied',b'No such file',b'Could not open',b'Invalid',
                  b'Linux version',b'Kernel panic',b'ALERT!',b'VFS:',b'EXT4-fs',b'systemd[1]',b'virtio_blk',b'vda:',b'sysroot',b'NMBC_GUEST_UNIT_STARTED',
                  b'emergency mode',b'Timed out',b'Welcome to',b'initrd',b'Switching root',b'Dependency failed',
                  b'Failed to start',b'failed to boot',b'No space',b'qemu-system') if x in out]
            log('Boot diagnostic markers',stages,len(out))
            import re
            lines=[line[:155] for line in out.decode('ascii','ignore').splitlines()
                    if re.search(r'Failed to (mount|start|execute|locate)|root device|waiting for .*device|Timed out waiting|Unable to mount|Dependency failed for|Start request repeated|failed with result|nmbc-boot-test.service:|Reached target (Initrd|Basic)',line,re.I)]
            for line in lines[-6:]:
                log('guest',re.sub('[^ -~]','',line))
            raise RuntimeError('offline guest did not report success')
        log('GUEST BOOT OK: restored kernel, ext4, systemd, system files')
