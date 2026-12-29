"""Offline synthetic backup/drill tests. Never touch Drive or the production volume."""
import os, sqlite3, tempfile, unittest
from pathlib import Path
import host, vault

class RestoreTests(unittest.TestCase):
    def setUp(self):
        self.work=tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        root=Path(self.work.name)
        self.src=root/'example'
        self.out=root/'restored'
        (self.src/'db').mkdir(parents=True)
        (self.src/'uploads').mkdir()
        (self.src/'uploads/one.pdf').write_bytes(b'PDF!')
        (self.src/'uploads/orphan').write_bytes(b'orphan')
        conn=sqlite3.connect(self.src/'db/lms.db')
        self.addCleanup(conn.close)
        conn.execute('pragma journal_mode=wal')
        for name in ['users','courses','course_enrollments','lesson_progress','course_credits']:
            conn.execute('create table '+name+' (id integer)')
        conn.executescript("create table assignment_submissions (file_path text,file_size integer); insert into assignment_submissions values ('one.pdf',4),('',0);")
    def test_verify(self):
        proof=host.stage_data(self.src,self.out)
        self.assertEqual(host.verify_data(self.out,proof),dict(uploads=2,references=1,upload_bytes=10))
        (self.out/'uploads/one.pdf').write_bytes(b'FAIL')
        with self.assertRaises(RuntimeError): host.verify_data(self.out,proof)
    def test_missing(self):
        (self.src/'uploads/one.pdf').rename(self.src/'uploads/other')
        with self.assertRaises(RuntimeError): host.stage_data(self.src,self.out)
    def test_bad_size(self):
        (self.src/'uploads/one.pdf').write_bytes(b'')
        with self.assertRaises(RuntimeError): host.stage_data(self.src,self.out)
    def test_symlink(self):
        (self.src/'uploads/linked').symlink_to(self.src/'db/lms.db')
        with self.assertRaises(RuntimeError): host.stage_data(self.src,self.out)
    def test_separation(self):
        k=os.urandom(32)
        self.assertEqual(len({vault.password(k,n) for n in ['files','video','host']}),3)
if __name__=='__main__':
    unittest.main()
