#!/usr/bin/env node
// Usage: npm run hash-password -- "your-password"
import { hashPassword } from '../server/auth.js';

const password = process.argv[2];
if (!password || password.length < 10) {
  console.error('Usage: npm run hash-password -- "a-strong-password"  (minimum 10 characters)');
  process.exit(1);
}
console.log(hashPassword(password));
