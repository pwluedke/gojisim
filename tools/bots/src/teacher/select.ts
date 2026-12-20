// Teacher labels, between steps 1 and 2: from the screened candidates, up to half the sample
// where Hard and 3x Hard disagree (all of them if there are fewer), the rest from agreements,
// each part a seeded random pick.
//
//   pnpm teacher-select <screened.jsonl> <out.jsonl> <count>
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pick, type Screened } from "./sample";

export function select(screened: Screened[], count: number): Screened[] {
  const disagree = screened.filter((s) => s.disagree);
  const agree = screened.filter((s) => !s.disagree);
  const fromDisagree = pick(
    disagree,
    Math.floor(count / 2),
    "teacher-select-d",
  );
  const fromAgree = pick(
    agree,
    count - fromDisagree.length,
    "teacher-select-a",
  );
  return [...fromDisagree, ...fromAgree];
}

function main(): void {
  const root = process.env["INIT_CWD"] ?? process.cwd();
  const [inArg, outArg, countArg] = process.argv.slice(2);
  if (!inArg || !outArg || !countArg)
    throw new Error(
      "Usage: teacher-select <screened.jsonl> <out.jsonl> <count>",
    );
  const screened = readFileSync(resolve(root, inArg), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Screened);
  const chosen = select(screened, Number(countArg));
  writeFileSync(
    resolve(root, outArg),
    chosen.map((s) => JSON.stringify(s)).join("\n") + "\n",
  );
  console.log(
    `${screened.length} screened (${screened.filter((s) => s.disagree).length} disagree) → ${chosen.length} chosen (${chosen.filter((s) => s.disagree).length} disagree)`,
  );
}

if (process.argv[1] && /teacher[\\/]select\.ts$/.test(process.argv[1])) main();
