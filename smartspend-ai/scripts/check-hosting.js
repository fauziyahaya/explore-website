// Stops `firebase deploy --only hosting` while the legal pages still contain placeholders.
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'hosting');
const left = fs.readdirSync(dir).filter((f) => f.endsWith('.html') && fs.readFileSync(path.join(dir, f), 'utf8').includes('{{'));
if (left.length) {
  console.error(`\n  Fill in your name and contact email first:  bash scripts/set-legal-details.sh\n  (placeholders found in: ${left.join(', ')})\n`);
  process.exit(1);
}
