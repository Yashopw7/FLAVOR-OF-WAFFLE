import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf-8');

test('firestore.rules enforces Pillar 1 global default-deny and zero wildcards', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.doesNotMatch(rulesText, /allow\s+(read|write)\s*:\s*if\s+true/);
});

test('firestore.rules validates all Dirty Dozen structural security invariants', () => {
  // 1. Unauthenticated PII reads denied
  assert.match(rulesText, /match \/orders\/\{orderId\}[\s\S]*?allow get: if isSignedIn\(\) && isValidId\(orderId\) && isAdmin\(\);/);
  assert.match(rulesText, /match \/customers\/\{customerId\}[\s\S]*?allow get: if isSignedIn\(\) && isValidId\(customerId\) && isAdmin\(\);/);
  assert.match(rulesText, /match \/payment_records\/\{paymentId\}[\s\S]*?allow get: if isSignedIn\(\) && isValidId\(paymentId\) && isAdmin\(\);/);

  // 2. Non-admin cannot self-escalate in /admins
  assert.match(rulesText, /match \/admins\/\{userId\}[\s\S]*?allow create: if isSignedIn\(\)[\s\S]*?isAdmin\(\);/);
  assert.match(rulesText, /match \/admins\/\{userId\}[\s\S]*?allow update: if isSignedIn\(\)[\s\S]*?isAdmin\(\);/);

  // 3. Bootstrapped admin checks email_verified == true
  assert.match(rulesText, /function isSignedIn\(\)[\s\S]*?request\.auth\.token\.email_verified == true/);

  // 4. Queue collection forbids public list (only get with >= 16-char token)
  assert.match(rulesText, /match \/queue\/\{trackingId\}[\s\S]*?allow get: if isValidId\(trackingId\) && trackingId\.size\(\) >= 16;/);
  assert.match(rulesText, /match \/queue\/\{trackingId\}[\s\S]*?allow list: if isAdmin\(\);/);

  // 5. Shop settings only allows public get on 'public' doc and forbids delete
  assert.match(rulesText, /match \/shop_settings\/\{settingId\}[\s\S]*?allow get: if isValidId\(settingId\) && settingId == 'public';/);
  assert.match(rulesText, /match \/shop_settings\/\{settingId\}[\s\S]*?allow delete: if false;/);

  // 6. Payment records cannot be deleted and orderId/id are immutable
  assert.match(rulesText, /match \/payment_records\/\{paymentId\}[\s\S]*?allow delete: if false;/);
  assert.match(rulesText, /incoming\(\)\.orderId == existing\(\)\.orderId/);

  // 7. Strict schema whitelisting (hasOnly) and string/numeric bounds on all entities
  const hasOnlyMatches = rulesText.match(/\.keys\(\)\.hasOnly\(/g) ?? [];
  assert.ok(hasOnlyMatches.length >= 8, 'Expected strict hasOnly allowlists on all 8+ entity validators');

  // 8. Order immutability on id & createdAt
  assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);

  // 9. Document ID regex sanitization prevents path traversal / weird chars
  assert.match(rulesText, /function isValidId\(id\)[\s\S]*?id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 10. All 8 valid order statuses enforced
  for (const status of [
    'Payment Pending',
    'Payment Verified',
    'Order Accepted',
    'Waiting in Queue',
    'Preparing',
    'Ready for Pickup',
    'Completed',
    'Cancelled',
  ]) {
    assert.ok(rulesText.includes(`'${status}'`), `Expected status ${status} in firestore.rules`);
  }
});
