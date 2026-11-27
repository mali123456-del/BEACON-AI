import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('BEACON Security Rules & Blueprint Integrity', () => {
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'),
  );
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('defines a match block for every collection in firebase-blueprint.json', () => {
    const collections = Object.keys(blueprint.firestore);
    for (const collectionPath of collections) {
      const segment = collectionPath.split('/').filter(Boolean).slice(-2, -1)[0];
      expect(rules).toContain(`match /${segment}/`);
    }
  });

  it('enforces global default-deny, email_verified, and isValidId primitives', () => {
    expect(rules).toContain('match /{document=**} {\n      allow read, write: if false;');
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
  });

  it('blocks list queries without ownerId filtering and locks terminal task states', () => {
    expect(rules).not.toMatch(/allow\s+list:\s*if\s*isSignedIn\(\)\s*;/);
    expect(rules).toContain("!(existing().status in ['completed', 'cancelled'])");
    expect(rules).toContain('match /audit_logs/{logId}');
    expect(rules).toContain('allow update: if false;\n      allow delete: if false;');
  });
});
