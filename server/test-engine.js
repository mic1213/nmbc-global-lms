import assert from 'node:assert/strict';
import { mergeSegments, sumSegments } from './creditEngine.js';
import { extractGoogleDriveFileId } from './gdrive.js';

// 1. Test segment merging & deduplication (rewatching 0-10s repeatedly must not exceed 10s unique!)
let segs = mergeSegments([], 0, 10, 100);
segs = mergeSegments(segs, 0, 10, 100);
segs = mergeSegments(segs, 2, 8, 100);
assert.equal(sumSegments(segs), 10, 'Rewatching same segment must not inflate unique watch time');

// 2. Test continuous and adjacent merging
segs = mergeSegments(segs, 10.5, 25, 100);
assert.deepEqual(segs, [[0, 25]], 'Adjacent segments within 1.5s jitter should merge cleanly');

// 3. Test disjoint segments
segs = mergeSegments(segs, 40, 55, 100);
assert.deepEqual(segs, [[0, 25], [40, 55]]);
assert.equal(sumSegments(segs), 40);

// 4. Test Google Drive URL & File ID parser
assert.equal(
  extractGoogleDriveFileId('https://drive.google.com/file/d/1S7IRhCClDBXbfnB2z99r-4SsEF8Qaom8/view?usp=sharing'),
  '1S7IRhCClDBXbfnB2z99r-4SsEF8Qaom8'
);
assert.equal(
  extractGoogleDriveFileId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345'),
  '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'
);
assert.equal(
  extractGoogleDriveFileId('1S7IRhCClDBXbfnB2z99r-4SsEF8Qaom8'),
  '1S7IRhCClDBXbfnB2z99r-4SsEF8Qaom8'
);

console.log('ALL CREDIT ENGINE & GOOGLE DRIVE PARSER TESTS PASSED!');
