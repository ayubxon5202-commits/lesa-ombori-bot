// Ilova kodidan bot uchun kerakli fayllarni nusxalaydi (hisob va yozish qoidalari ilova bilan BIR XIL bo'lsin).
// Ishlatish: ilova papkasi ichida turgan bot papkasida  ->  node scripts/copy-app.mjs ..
// Ilovadagi db.ts / calc.ts o'zgarsa, shu skriptni qayta ishga tushirib, botni qayta joylang.
import { cpSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
const root = resolve(process.argv[2] || '..');
const out = resolve('src/app');
const files = ['core/calc.ts', 'core/types.ts', 'lib/db.ts', 'lib/supplier.ts', 'lib/util.ts', 'lib/deposit.ts', 'config.ts'];
for (const f of files) {
  const from = join(root, 'src', f);
  if (!existsSync(from)) { console.error('Topilmadi: ' + from); process.exit(1); }
  mkdirSync(join(out, f, '..'), { recursive: true });
  cpSync(from, join(out, f));
}
// Brauzer o'rniga: bot har bir xodim nomidan kiradi va shu ulanishni beradi
writeFileSync(join(out, 'lib/firebase.ts'),
  "// BOT UCHUN (ilovadagi firebase.ts o'rniga). db — hozir qaysi xodim nomidan ishlanayotgan bo'lsa, o'sha ulanish.\n" +
  "import type { Firestore } from 'firebase/firestore';\nexport let db: Firestore;\nexport function setDb(x: Firestore) { db = x; }\n");
console.log('Nusxalandi: ' + files.join(', '));
