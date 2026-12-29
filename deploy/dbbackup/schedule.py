import sys
import host, vault

if __name__=='__main__':
    if sys.argv[1:]==['host']:
        host.host()
    elif sys.argv[1:]==['video']:
        vault.video()
    else:
        raise SystemExit('host or video required')
