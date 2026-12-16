// 本番リリース: `npm run release` / 確認のみ: `npm run release -- --dry-run`
// 事前条件を満たさなければエラーで止まる。push / deploy は --dry-run では行わない。
import { execSync } from "child_process";
import fs from "fs";

const dryRun = process.argv.includes("--dry-run");
const PROD_CLASP = ".clasp.prod.json";
const CLASP = `npx clasp -u prod -P ${PROD_CLASP}`;

const sh = (cmd) => execSync(cmd, { encoding: "utf8" }).trim();
const run = (cmd) => execSync(cmd, { stdio: "inherit" });
const tail = (s) => (s ? `...${s.slice(-6)}` : "(none)");

try {
  process.loadEnvFile(".env");
} catch {
  // .env が無い場合は下のチェックで検出する
}

// 1. 事前条件
const checks = [];
const check = (name, ok, hint) => checks.push({ name, ok, hint });

const branch = sh("git rev-parse --abbrev-ref HEAD");
const dirty = sh("git status --porcelain");
const deploymentId = process.env.DEPLOYMENT_ID || "";
let scriptId = "";
try {
  scriptId = JSON.parse(fs.readFileSync(PROD_CLASP, "utf8")).scriptId || "";
} catch {
  // 読めない場合は下のチェックで検出する
}

check("branch is main", branch === "main", `current: ${branch}`);
check("working tree is clean", dirty === "", "commit or stash your changes");
check(
  `${PROD_CLASP} has a scriptId`,
  /^[A-Za-z0-9_-]{20,}$/.test(scriptId),
  `set the production scriptId in ${PROD_CLASP}`,
);
check(
  "DEPLOYMENT_ID is set in .env",
  /^[A-Za-z0-9_-]+$/.test(deploymentId),
  "copy .env.sample to .env",
);

console.log("\n=== release checks ===");
for (const c of checks) {
  console.log(`[ ${c.ok ? " OK " : " NG "} ] ${c.name}${c.ok ? "" : `  (${c.hint})`}`);
}
const failed = checks.some((c) => !c.ok);

const commit = sh("git rev-parse --short HEAD");
console.log("\n=== target ===");
console.log(`project      : ${JSON.parse(fs.readFileSync("package.json", "utf8")).name}`);
console.log(
  `scriptId     : ${/^[A-Za-z0-9_-]{20,}$/.test(scriptId) ? tail(scriptId) : "(not set)"}`,
);
console.log(`deploymentId : ${tail(deploymentId)}`);
console.log(`clasp user   : prod`);
console.log(`commit       : ${commit} (${branch})`);

if (failed) {
  console.error("\nrelease aborted: fix the [ NG ] items above.");
  process.exit(1);
}

// 2. 検証とビルド
for (const step of ["npm run typecheck", "npm test", "npm run build"]) {
  console.log(`\n--- ${step} ---`);
  run(step);
}

if (dryRun) {
  console.log("\n[dry-run] checks and build passed. push / deploy were NOT executed.");
  process.exit(0);
}

// 3. push -> deploy (既存デプロイを更新し URL を維持する)
const date = new Date().toISOString().slice(0, 10);
console.log("\n--- clasp push (prod) ---");
run(`${CLASP} push`);
console.log("\n--- clasp deploy (prod) ---");
run(`${CLASP} deploy -i ${deploymentId} -d "release ${date} ${commit}"`);

// 4. ローカルタグ（push は人間が行う）
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
const tag = `release/${stamp}`;
try {
  run(`git tag ${tag}`);
  console.log(`\ntagged ${tag} (not pushed. run: git push origin ${tag})`);
} catch {
  console.warn(`\nwarning: could not create tag ${tag}. the release itself succeeded.`);
}
console.log("\nrelease completed.");
