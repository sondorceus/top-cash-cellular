// Offline check of app/lib/lock-verdict.ts: npx tsx scripts/test-lock-verdict.mts
import { stripLockVerdicts } from "../app/lib/lock-verdict";

const cases: [string, string][] = [
  // cut
  ["that looks clean", ""],
  ["got it — that looks clean. what storage is it?", "got it. what storage is it?"],
  ["Serial looks clean 👍", ""],
  ["the IMEI came back clean, you're good to go", ""],
  ["it's not stolen or anything, we're good", ""],
  ["everything checks out. drop your number and we'll set it up", "drop your number and we'll set it up"],
  ["no red flags on it.\nwhat's the storage?", "what's the storage?"],
  // kept
  ["what kind of shape is it in — any cracks, or clean?", "what kind of shape is it in — any cracks, or clean?"],
  ["we buy cracked too — the number is lower than a clean one, but we still buy it.", "we buy cracked too — the number is lower than a clean one, but we still buy it."],
  ["that price holds 14 days — drop your number so we can follow up", "that price holds 14 days — drop your number so we can follow up"],
  ["send the IMEI and you're good", "send the IMEI and you're good"],
  ["screen has a crack on the top left, the back has no visible damage.", "screen has a crack on the top left, the back has no visible damage."],
];

let fail = 0;
for (const [input, want] of cases) {
  const got = stripLockVerdicts(input);
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${JSON.stringify(input)} → ${JSON.stringify(got)}${ok ? "" : `  (want ${JSON.stringify(want)})`}`);
}
console.log(fail ? `${fail} failed` : "all passed");
process.exit(fail ? 1 : 0);
