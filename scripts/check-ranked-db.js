import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [packagePath] = process.argv.slice(2);
assert.ok(packagePath, "Pass the path to the installed PGlite dist/index.js module");
const { PGlite } = await import(pathToFileURL(resolve(packagePath)));
const db = new PGlite();
const ids = Array.from({ length: 5 }, (_, i) => "00000000-0000-0000-0000-" + String(i + 1).padStart(12, "0"));
const [alice, bob, teacher, outsider, otherTeacher] = ids;
const unit = "week-01";
const first = "week-01-patient-a";
const second = "week-01-patient-b";
const read = (name) => readFile(new URL("../" + name, import.meta.url), "utf8");
const sql = async (text, params = []) => (await db.query(text, params)).rows;
const as = async (id, operation) => db.transaction(async (tx) => {
  await tx.exec("set local role authenticated");
  await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
  return operation(tx);
});
const call = (id, rpc, args = []) => as(id, async (tx) => {
  const placeholders = args.map((_, i) => "$" + (i + 1)).join(",");
  return (await tx.query("select public.trail_" + rpc + "(" + placeholders + ") as result", args)).rows[0].result;
});
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  await db.exec(await read("public/setup/supabase/202612030001_ranked_trail.sql"));
  for (const id of ids) await sql("insert into auth.users values ($1)", [id]);
  for (const [id, cohort, role] of [[alice,"dev-pilot","student"],[bob,"dev-pilot","student"],
    [teacher,"dev-pilot","instructor"],[otherTeacher,"dev-other","instructor"]]) {
    await sql("insert into trail_private.members values ($1,$2,$3,null)", [id, cohort, role]);
  }
  const seed = fileURLToPath(new URL("./prepare-ranked-seed.js", import.meta.url));
  for (const cohort of ["dev-pilot","dev-other"]) {
    await db.exec(execFileSync(process.execPath, [seed, cohort, unit], { encoding: "utf8" }));
  }
  await sql("update trail_private.cases set enabled = true where cohort_id = 'dev-pilot'");

  await assert.rejects(call(outsider, "dashboard"), /not on the roster/);
  await assert.rejects(call(teacher, "open_case", [unit, first]), /student account/);
  for (const id of [alice, bob]) await call(id, "set_nickname", ["  Island Student  "]);
  const opened = await call(alice, "open_case", [unit, first]);
  assert.equal(opened.stage, "base");
  assert.equal(opened.challenge, null);
  assert.ok(opened.questions.every((q) => !("answer" in q || "explanation" in q)));

  const definitions = await sql("select case_id,questions,challenge from trail_private.cases where cohort_id = 'dev-pilot'");
  const authored = (id) => definitions.find((r) => r.case_id === id);
  const answers = (id) => Object.fromEntries(authored(id).questions.map((q) => [q.id, q.answer]));
  await assert.rejects(call(alice, "submit_base", [unit, first, { diagnosis: "invalid" }]), /invalid|Answer every/);
  const lockedBase = await call(alice, "submit_base", [unit, first, answers(first)]);
  assert.equal(lockedBase.stage, "challenge");
  assert.equal(lockedBase.baseXp, 300);
  assert.equal(lockedBase.challenge.xp, 60);
  assert.ok(!("answer" in lockedBase.challenge));
  assert.deepEqual(await call(alice, "open_case", [unit, first]), lockedBase);
  const solution = authored(first).challenge.answer;
  const wrong = authored(first).challenge.choices.find(({ id }) => id !== solution).id;
  const [accepted, retry] = await Promise.all([
    call(alice, "submit_challenge", [unit, first, solution]), call(alice, "submit_challenge", [unit, first, wrong]),
  ]);
  assert.deepEqual(accepted, retry);
  assert.equal(accepted.challengeXp, 60);
  assert.equal(accepted.challengeResult.answer, solution);
  assert.deepEqual(accepted.newAchievements, ["challenge-solved", "first-case", "mechanism-mastery"]);
  assert.deepEqual(await call(alice, "submit_base", [unit, first, {}]), accepted);

  await call(bob, "open_case", [unit, first]);
  const bobAnswers = answers(first);
  bobAnswers.mechanism = [...bobAnswers.mechanism].reverse();
  const bobBase = await call(bob, "submit_base", [unit, first, bobAnswers]);
  const bobResult = await call(bob, "submit_challenge", [unit, first, wrong]);
  assert.equal(bobBase.baseXp, 225);
  assert.equal(bobResult.challengeXp, 0);
  assert.deepEqual(bobResult.newAchievements, ["first-case"]);
  assert.deepEqual(await call(bob, "submit_challenge", [unit, first, solution]), bobResult);

  await call(alice, "open_case", [unit, second]);
  const pending = await call(alice, "submit_base", [unit, second, answers(second)]);
  assert.equal(pending.stage, "challenge");
  const secondChallenge = authored(second).challenge;
  assert.equal(pending.challenge.xp, secondChallenge.xp);
  const secondResult = await call(alice, "submit_challenge", [unit, second, secondChallenge.answer]);
  assert.equal(secondResult.stage, "complete");
  assert.equal(secondResult.challengeXp, secondChallenge.xp);
  assert.deepEqual(secondResult.newAchievements, ["chapter:week-01"]);
  const aliceTotal = 660 + secondChallenge.xp;
  const own = await call(alice, "dashboard");
  assert.equal(own.units[0].totalXp, aliceTotal);
  assert.equal((await call(bob, "dashboard")).units[0].totalXp, 225);
  await assert.rejects(call(alice, "standings", [unit]), /Instructor access/);
  await assert.rejects(as(alice, (tx) => tx.query("select * from trail_private.runs where student_id = $1", [bob])), /permission denied/);
  await assert.rejects(as(alice, (tx) => tx.query("update trail_private.runs set base_xp = 999")), /permission denied/);
  await assert.rejects(db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    return tx.query("select public.trail_dashboard()");
  }), /permission denied/);
  assert.deepEqual((await call(teacher, "standings", [unit])).map((row) => [row.nickname, row.totalXp]),
    [["Island Student",aliceTotal],["Island Student",225]]);
  await call(alice, "set_nickname", ["A New Name"]);
  assert.equal((await call(alice, "dashboard")).units[0].totalXp, aliceTotal);
  assert.equal((await call(teacher, "standings", [unit]))[0].nickname, "A New Name");
  assert.deepEqual(await call(otherTeacher, "standings", [unit]), []);

  await sql("update trail_private.cases set challenge = null where cohort_id = 'dev-pilot' and case_id = $1", [second]);
  await call(bob, "open_case", [unit, second]);
  const legacy = await call(bob, "submit_base", [unit, second, answers(second)]);
  assert.equal(legacy.stage, "complete");
  assert.deepEqual(legacy.newAchievements, ["chapter:week-01", "mechanism-mastery"]);
  console.log("PostgreSQL checks passed for seed, first-attempt grading, reopens, idempotent submissions, Challenge outcomes, achievements, RLS and instructor standings.");
} finally {
  await db.close();
}
