#!/usr/bin/env node
import { Command } from 'commander';
import pc from 'picocolors';
import { closeDb } from '../db/connection.js';
import { loadConfig, saveConfig, hasApiKey, resolveOpenRouterKey, resolveDeepSeekKey, resolveCareerjetAffid, resolveCareerjetApiKey, resolveJoobleKey, type JudgeProviderPreference } from '../config/config.js';
import { listJobs, searchJobs, countJobs, getJob, listJudgedJobs, purgeStaleAndOffMarket, setJobApplied } from '../db/jobs-repo.js';
import { seedFromSnapshot } from '../db/seed.js';
import { storeJudgment, listJudgments, getJudgment } from '../db/judgments-repo.js';
import { createTab, listTabs, addToTab, getTabJobs, deleteTab, getTab } from '../db/tabs-repo.js';
import { scanCompanies } from '../sources/scan.js';
import { DEFAULT_COMPANIES } from '../sources/companies.js';
import { readFileSync, readdirSync, existsSync, writeFileSync, renameSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { getPaths, ensureDirs } from '../storage/paths.js';
import { importCvPdf, readCvText, readProfileDoc, writeProfileDoc, profileFiles } from '../profile/cv.js';
import { inspectProfile } from '../profile/doctor.js';
import { judgePosting, extractJobMetadata, classifyCompany } from '../judge/openrouter.js';
import { boxTable, verdictColor, dim } from './ui.js';
import { loadJobsConfig, saveJobsConfig, toJobSpec, jobsConfigPath, type JobSpec } from '../jobs/config.js';
import { runJob, runAllJobs } from '../jobs/run.js';
import { exportToHtmlFile, exportJobsToJsonFile, mergeSnapshotRows, inSnapshotScope, flagThinRows, sortRowsByPostedAt, snapshotMetadata, type HtmlRow } from '../export/html.js';
import { pendingSnapshotRows, pendingMetadataRows, applyMetadataToRow, snapshotTarget, type SnapshotRow } from '../export/backfill.js';
import { isJudgeable, isJudgeFresh, JUDGE_MAX_AGE_DAYS } from "../market.js";
import { groupRows } from '../export/group.js';
import { boardRoi } from '../export/roi.js';
import { boardProposals, demoteBoards, restoreBoards, activeCompanies, type BoardState } from '../export/board-state.js';
import { splitRejected, mergeLedger, reviveFromLedger, type LedgerEntry } from '../export/rejected.js';
import { resolveLogos, logoFile, isPng, type LogoIndex } from '../export/logos.js';
import { FEATURES, trainRanker, type RankerModel, type RankRow } from '../ranker.js';
import { resolveCompanies, attachClass, type CompanyRegistry, type CompanyClass } from '../export/companies.js';
import { buildCalibrationSet, renderRatingPage, scoreVerdicts, importRatings, type CalibrationRow, type ImportedRating } from '../export/calibration.js';
import { stripHtml } from '../sources/html.js';
import { startWebServer } from './serve.js';
import { watch as watchJobs } from '../watch.js';
import { resolveJudgeProvider } from '../judge/provider.js';
import { parseCv } from '../cv/schema.js';
import { renderCvPdf } from '../cv/render.js';
import { checkFacts } from '../cv/facts.js';
import { tailorCv } from '../cv/tailor.js';
import { lintCvDocument } from '../cv/lint.js';
import { artifactStem } from '../cv/text.js';
import { writeCoverLetter, lintLetter } from '../cv/letter.js';
import { renderLetterPdf } from '../cv/letter-render.js';
import { fillerFor } from '../apply/fillers.js';
import { loadApplicant, questionsFor } from '../apply/applicant.js';
import { resolveAts, SUPPORTED } from '../apply/ats.js';
import { resolveBrowser } from '../apply/browser.js';
import { artifactDir, readPlan } from '../apply/prep.js';
import { createInterface } from 'node:readline/promises';


const program = new Command();

program
  .name('jobhopper')
  .description('Local-first job search & evaluation CLI for EU software engineers')
  .version('0.1.0');

function requireKey(): void {
  const config = loadConfig();
  if (!hasApiKey(config)) {
    console.error(
      pc.red('No judge API key set.') +
        '\nRun ' +
        pc.cyan('jobhopper config set-deepseek-key') +
        ' or ' +
        pc.cyan('config set-openrouter-key') +
        ', or export DEEPSEEK_API_KEY / OPENROUTER_API_KEY.',
    );
    process.exit(1);
  }
}

/* ------------------------------------------------------------------ *
 * config
 * ------------------------------------------------------------------ */
const config = program.command('config').description('Manage judge provider keys and model settings');

config
  .command('set-openrouter-key')
  .description('Set the OpenRouter API key (stored locally in config.json)')
  .argument('[key]', 'the API key; if omitted, read from OPENROUTER_API_KEY')
  .action((keyArg?: string) => {
    const cwd = loadConfig();
    const key = keyArg?.trim() || process.env['OPENROUTER_API_KEY']?.trim() || '';
    if (!key) {
      console.error(pc.red('No key provided. Pass it as an argument or set OPENROUTER_API_KEY.'));
      process.exit(1);
    }
    cwd.openrouterKey = key;
    saveConfig(cwd);
    console.log(pc.green('OpenRouter API key saved locally.'));
  });

config
  .command('set-deepseek-key')
  .description('Set the DeepSeek direct API key (stored locally in config.json)')
  .argument('[key]', 'the API key; if omitted, read from DEEPSEEK_API_KEY')
  .action((keyArg?: string) => {
    const cwd = loadConfig();
    const key = keyArg?.trim() || process.env['DEEPSEEK_API_KEY']?.trim() || '';
    if (!key) {
      console.error(pc.red('No key provided. Pass it as an argument or set DEEPSEEK_API_KEY.'));
      process.exit(1);
    }
    cwd.deepseekKey = key;
    saveConfig(cwd);
    console.log(pc.green('DeepSeek API key saved locally.'));
  });

config
  .command('set-provider')
  .description('Choose auto (OpenRouter first, then DeepSeek), openrouter, or deepseek')
  .argument('<provider>', 'auto | openrouter | deepseek')
  .action((provider: string) => {
    const value = provider.trim().toLowerCase();
    if (value !== 'auto' && value !== 'openrouter' && value !== 'deepseek') {
      console.error(pc.red("Provider must be 'auto', 'openrouter' or 'deepseek'."));
      process.exit(1);
    }
    const cwd = loadConfig();
    cwd.judgeProvider = value as JudgeProviderPreference;
    saveConfig(cwd);
    console.log(pc.green(`Judge provider set to ${value}.`));
  });

config
  .command('set-deepseek-model')
  .description('Set the DeepSeek model used for full judgments')
  .argument('<model>', 'DeepSeek model id, e.g. deepseek-v4-pro')
  .action((model: string) => {
    const cwd = loadConfig();
    cwd.deepseekModel = model;
    saveConfig(cwd);
    console.log(pc.green(`DeepSeek full-judgment model set to ${model}.`));
  });

config
  .command('set-deepseek-quick-model')
  .description('Set the DeepSeek model used for quick judgments')
  .argument('<model>', 'DeepSeek model id, e.g. deepseek-flash')
  .action((model: string) => {
    const cwd = loadConfig();
    cwd.deepseekQuickModel = model;
    saveConfig(cwd);
    console.log(pc.green(`DeepSeek quick model set to ${model}.`));
  });

config
  .command('set-careerjet-affid')
  .description('Set the Careerjet affiliate id (legacy API)')
  .argument('[affid]', 'the affiliate id; if omitted, read from CAREERJET_AFFID')
  .action((arg?: string) => {
    const cwd = loadConfig();
    const key = arg?.trim() || process.env['CAREERJET_AFFID']?.trim() || '';
    if (!key) {
      console.error(pc.red('No affiliate id provided. Pass it as an argument or set CAREERJET_AFFID.'));
      process.exit(1);
    }
    cwd.careerjetAffid = key;
    saveConfig(cwd);
    console.log(pc.green('Careerjet affiliate id saved locally.'));
  });

config
  .command('set-careerjet-api-key')
  .description('Set the Careerjet v4 publisher API key (Basic auth)')
  .argument('[key]', 'the API key; if omitted, read from CAREERJET_API_KEY')
  .action((arg?: string) => {
    const cwd = loadConfig();
    const key = arg?.trim() || process.env['CAREERJET_API_KEY']?.trim() || '';
    if (!key) {
      console.error(pc.red('No API key provided. Pass it as an argument or set CAREERJET_API_KEY.'));
      process.exit(1);
    }
    cwd.careerjetApiKey = key;
    saveConfig(cwd);
    console.log(pc.green('Careerjet API key saved locally.'));
  });

config
  .command('set-jooble-key')
  .description('Set the Jooble REST API key (use the Italy-domain key)')
  .argument('[key]', 'the API key; if omitted, read from JOOBLE_API_KEY')
  .action((arg?: string) => {
    const cwd = loadConfig();
    const key = arg?.trim() || process.env['JOOBLE_API_KEY']?.trim() || '';
    if (!key) {
      console.error(pc.red('No Jooble key provided. Pass it as an argument or set JOOBLE_API_KEY.'));
      process.exit(1);
    }
    cwd.joobleKey = key;
    saveConfig(cwd);
    console.log(pc.green('Jooble API key saved locally.'));
  });

config
  .command('set-model')
  .description('Set the model used for full judgments')
  .argument('<model>', 'OpenRouter model id, e.g. openai/gpt-4o-mini')
  .action((model: string) => {
    const cwd = loadConfig();
    cwd.model = model;
    saveConfig(cwd);
    console.log(pc.green(`Full-judgment model set to ${model}.`));
  });

config
  .command('set-quick-model')
  .description('Set the model used for quick judgments')
  .argument('<model>', 'OpenRouter model id')
  .action((model: string) => {
    const cwd = loadConfig();
    cwd.quickModel = model;
    saveConfig(cwd);
    console.log(pc.green(`Quick model set to ${model}.`));
  });

config
  .command('show')
  .description('Show current configuration (keys masked)')
  .action(() => {
    const c = loadConfig();
    const mask = (key: string) => (key ? `${key.slice(0, 6)}…${key.slice(-4)}` : '(not set)');
    const openrouter = resolveOpenRouterKey(c);
    const deepseek = resolveDeepSeekKey(c);
    console.log(`Provider      : ${c.judgeProvider}`);
    try {
      const effective = resolveJudgeProvider(c);
      console.log(`Effective     : ${effective.name} (${effective.model})`);
    } catch {
      console.log('Effective     : (no key)');
    }
    console.log(`OpenRouter key: ${mask(openrouter)}`);
    console.log(`DeepSeek key  : ${mask(deepseek)}`);
    console.log(`OpenRouter    : ${c.model} / ${c.quickModel}`);
    console.log(`DeepSeek      : ${c.deepseekModel} / ${c.deepseekQuickModel}`);
    console.log(`Careerjet     : ${mask(resolveCareerjetAffid(c))} / ${mask(resolveCareerjetApiKey(c))}`);
    console.log(`Jooble        : ${mask(resolveJoobleKey(c))}`);
    console.log(`Config file   : ${getPaths().configFile}`);
  });

/* ------------------------------------------------------------------ *
 * profile
 * ------------------------------------------------------------------ */
const profile = program.command('profile').description('Manage your local, private profile');

profile
  .command('import-cv')
  .description('Extract text from a PDF CV and store it locally')
  .argument('<path>', 'path to the PDF file')
  .action(async (pdfPath: string) => {
    try {
      const r = await importCvPdf(pdfPath);
      console.log(pc.green(`CV imported: ${r.pages} page(s), ${r.charCount} chars -> ${r.file}`));
    } catch (err) {
      console.error(pc.red('Could not import CV: ') + (err instanceof Error ? err.message : String(err)));
      process.exit(1);
    }
  });

profile
  .command('set')
  .description('Set a profile document from a file or piped stdin')
  .argument('<name>', 'document name: preferences, constraints, background (or custom)')
  .argument('[file]', 'optional file path; defaults to stdin')
  .action((name: string, file?: string) => {
    let text = '';
    if (file) {
      if (!existsSync(file)) {
        console.error(pc.red(`File not found: ${file}`));
        process.exit(1);
      }
      text = readFileSync(file, 'utf8');
    } else {
      if (process.stdin.isTTY) {
        console.error(
          pc.yellow('Running in an interactive terminal. Please supply a file path: ') +
            pc.cyan(`jobhopper profile set ${name} <path/to/file.md>`) +
            pc.dim(' or pipe into standard input.'),
        );
        process.exit(1);
      }
      text = readFileSync(process.stdin.fd, 'utf8');
    }
    writeProfileDoc(name, text);
    console.log(pc.green(`Saved profile document '${name}' (${text.length} chars).`));
  });

profile
  .command('show')
  .description('Show your stored profile')
  .action(() => {
    const cv = readCvText();
    console.log(pc.bold('Stored profile:'));
    for (const f of profileFiles()) {
      const size = existsSync(join(getPaths().profileDir, f)) ? statSync(join(getPaths().profileDir, f)).size : 0;
      console.log(dim(`  ${f} (${size} bytes)`));
    }
    console.log(`\n${pc.bold('CV')} (${cv.length} chars):`);
    console.log(dim(cv.slice(0, 600)) + (cv.length > 600 ? pc.dim('\n…') : ''));
  });

profile
  .command('doctor')
  .description('Check cv.json, cv.txt, preferences, constraints, background and applicant.json for drift')
  .option('--strict', 'exit non-zero when warnings are present')
  .action((opts: { strict?: boolean }) => {
    const findings = inspectProfile();
    console.log(pc.bold('Profile doctor'));
    for (const finding of findings) {
      const icon =
        finding.level === 'error' ? pc.red('✗') : finding.level === 'warn' ? pc.yellow('⚠') : pc.green('✓');
      console.log(`${icon} ${finding.message}`);
      if (finding.detail) console.log(dim(`   ${finding.detail}`));
    }
    const errors = findings.filter((finding) => finding.level === 'error').length;
    const warnings = findings.filter((finding) => finding.level === 'warn').length;
    if (!errors && !warnings) console.log(pc.green('\nNo drift found.'));
    else console.log(dim(`\n${errors} error(s), ${warnings} warning(s).`));
    if (errors || (opts.strict && warnings)) process.exitCode = 1;
  });

profile
  .command('get')
  .description('Print the text of a profile document')
  .argument('<name>', 'document name')
  .action((name: string) => {
    const text = readProfileDoc(name);
    if (!text && name !== 'cv') console.error(pc.yellow(`No profile document '${name}' found.`));
    process.stdout.write(text + (text ? '\n' : ''));
  });

/* ------------------------------------------------------------------ *
 * companies
 * ------------------------------------------------------------------ */
const companies = program.command('companies').description('Manage the company scan registry');

companies
  .command('list')
  .description('List configured companies')
  .action(() => {
    const table: unknown[][] = DEFAULT_COMPANIES.map((c, i) => [i + 1, c.name, c.ats, c.token]);
    process.stdout.write(boxTable(['#', 'Company', 'ATS', 'Token'], table) + '\n');
  });

companies
  .command('verify')
  .description('Live-check which configured board tokens actually respond')
  .action(async () => {
    const { filterLiveCompanies } = await import('../sources/verify.js');
    console.log(pc.cyan('Checking board tokens…'));
    const { live, dead, throttled } = await filterLiveCompanies(DEFAULT_COMPANIES);
    console.log(`\n${pc.green('Live')}: ${live.length} · ${pc.red('Dead')}: ${dead.length} · Rate limited (counted as live): ${throttled.length}`);
    if (live.length) {
      const t: unknown[][] = live.map((c, i) => [i + 1, c.name, c.ats, c.token]);
      process.stdout.write(boxTable(['#', 'Company', 'ATS', 'Token'], t) + '\n');
    }
    if (dead.length) {
      console.log(dim('\nThese tokens did not respond — consider fixing or removing:'));
      for (const c of dead) console.log(dim(`  ${c.name} (${c.ats}/${c.token}): ${c.reason}`));
    }
  });

/* ------------------------------------------------------------------ *
 * scan
 * ------------------------------------------------------------------ */
program
  .command('scan')
  .description('Fetch job postings from configured company boards (and optionally open aggregators)')
  .option('-c, --company <name>', 'scan only one company by name')
  .option('-a, --aggregators', 'also pull whole-market remote aggregators (Remotive, RemoteOK)')
  .option('--verify', 'check board tokens first and skip dead ones')
  .option('--no-judge', 'skip the auto quick-judge/auto-reject pass on new postings')
  .option('--days <n>', 'only ingest postings newer than n days (default: the 30-day floor)', Number)
  .action(async (opts: { company?: string; aggregators?: boolean; verify?: boolean; judge?: boolean; days?: number }) => {
    ensureDirs();
    let list = activeCompanies(DEFAULT_COMPANIES, loadBoardState(join(getPaths().exportsDir, 'board-state.json')));
    if (!opts.company && list.length < DEFAULT_COMPANIES.length) console.log(dim(`  ${DEFAULT_COMPANIES.length - list.length} demoted board(s) skipped (jobhopper boards proposals).`));
    if (opts.company) {
      const hit = DEFAULT_COMPANIES.find((c) => c.name.toLowerCase() === opts.company!.toLowerCase());
      if (!hit) {
        console.error(pc.red(`Unknown company '${opts.company}'. `) + 'Run `jobhopper companies list`.');
        process.exit(1);
      }
      list = [hit];
    }
    console.log(pc.cyan(`Scanning ${list.length} company board(s)${opts.aggregators ? ' + open aggregators' : ''}…`));
    // The DB is ephemeral in CI. Seed it from the committed snapshot first so a
    // scan only judges genuinely new identities instead of the whole retained
    // window (freshness is now a 30-day floor, not a 3-day delete).
    const seeded = seedFromSnapshot(join(getPaths().exportsDir, 'jobs.json'));
    // Rejected postings live in a ledger so they are not re-judged (see export/rejected.ts).
    const seededRejected = seedFromSnapshot(join(getPaths().exportsDir, 'rejected.json'));
    seeded.rows += seededRejected.rows;
    seeded.inserted += seededRejected.inserted;
    seeded.judgments += seededRejected.judgments;
    if (seeded.rows) {
      console.log(
        dim(
          `  seeded ${seeded.rows} snapshot row(s): ${seeded.inserted} new to this DB, ` +
            `${seeded.judgments} verdict(s) and ${seeded.metadata} metadata block(s) restored.`,
        ),
      );
    }
    const result = await scanCompanies(list, {
      verifyBoards: opts.verify,
      includeAggregators: opts.aggregators,
      judge: opts.judge,
      maxAgeDays: opts.days && Number.isFinite(opts.days) && opts.days > 0 ? opts.days : undefined,
    });
    console.log(
      pc.green(`\nDone: ${result.fetched} postings fetched, ${result.inserted} new, total in DB: ${countJobs()}.`),
    );
    console.log(
      dim(
      `  filtered out ${result.skippedOffMarket} off-market, ${result.skippedStale} stale, ${result.skippedOffRole} unrelated roles at ingestion.`,
      ),
    );
    if (result.judged || result.rejected) {
      console.log(dim(`  quick-judged ${result.judged}, auto-rejected (verdict "no") ${result.rejected}.`));
    }
    if (result.deadBoards.length) console.log(dim(`  skipped ${result.deadBoards.length} dead board(s): ${result.deadBoards.join(', ')}`));
    if (result.workday) {
      const { boards, read, full, paused } = result.workday;
      console.log(dim(`  Workday: ${read} of ${boards} board(s) read, ${full} in full${paused.length ? `; paused after HTTP 429: ${paused.join(', ')}` : ''}`));
    }
    for (const line of result.heldBoards) console.log(dim(`  ${line}`));
    if (result.throttledBoards.length) console.log(dim(`  ${result.throttledBoards.length} board(s) were rate limited (HTTP 429) while checking and were fetched anyway: ${result.throttledBoards.join(', ')}`));
    if (result.cappedBoards.length) {
      const shown = result.cappedBoards.slice(0, 4).join(', ');
      console.log(
        dim(`  ${result.cappedBoards.length} board(s) stopped short, unfetched rows kept: ${shown}${result.cappedBoards.length > 4 ? '…' : ''}`),
      );
    }
    if (result.judgeFailed) console.log(dim(`  ${result.judgeFailed} judge call(s) failed; those rows are still unjudged.`));
    if (result.judgeDeferred > 0) {
      console.log(dim(`  ${result.judgeDeferred} new row(s) left unjudged; run backfill when you want them judged.`));
    }
    if (result.errors.length) {
      console.log(dim(`\n${result.errors.length} source(s) failed:`));
      for (const e of result.errors) console.log(dim(`  ${e.company}: ${e.message}`));
    }
  });

/* ------------------------------------------------------------------ *
 * cleanup
 * ------------------------------------------------------------------ */
program
  .command('cleanup')
  .description('Purge noise: off-market postings, rows their board stopped returning, and ones past the ingest floor that were never judged or applied. Judged/applied history is always kept.')
  .action(() => {
    const before = countJobs();
    const { removedStale, removedOffMarket, removedUnseen } = purgeStaleAndOffMarket();
    console.log(
      pc.green(
        `Removed ${removedOffMarket} off-market, ${removedUnseen} unseen, ${removedStale} stale posting(s). ${before} -> ${countJobs()} jobs.`,
      ),
    );
  });
/* ------------------------------------------------------------------ *
 * search
 * ------------------------------------------------------------------ */
program
  .command('search')
  .description('Full-text search the local job database')
  .argument('[query...]', 'keywords to search')
  .option('-c, --country <country>', 'filter by country substring (e.g. "Netherlands")')
  .option('-r, --remote', 'only remote postings')
  .option('-k, --contract', 'only contract postings')
  .option('-u, --unjudged', 'only postings not yet judged')
  .option('-l, --limit <n>', 'max results', '30')
  .option('--source <source>', 'only postings from this source (e.g. aggregator-remoteok)')
  .option('--json', 'output JSON')
  .action((query: string[], opts: Record<string, unknown>) => {
    const q = query.join(' ');
    if (!q) {
      console.error(pc.yellow('Provide a search query, e.g. jobhopper search java fullstack'));
      process.exit(1);
    }
    const rows = searchJobs({
      query: q,
      country: opts.country as string | undefined,
      remote: opts.remote as boolean,
      contract: opts.contract as boolean,
      source: opts.source as string | undefined,
      unjudged: opts.unjudged as boolean,
      limit: Number(opts.limit),
    });
    if ((opts.json as boolean) === true) {
      process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
      return;
    }
    if (!rows.length) {
      console.log(dim('No matches.'));
      return;
    }
    const table: unknown[][] = rows.map((r) => [
      r.id,
      r.company,
      r.title,
      r.location,
      r.source,
      r.verdict ? verdictColor(r.verdict) : dim('—'),
      r.posted_at ? r.posted_at.slice(0, 10) : dim('?'),
    ]);
    process.stdout.write(boxTable(['ID', 'Company', 'Title', 'Location', 'Source', 'Verdict', 'Posted'], table) + '\n');
  });

/* ------------------------------------------------------------------ *
 * list
 * ------------------------------------------------------------------ */
program
  .command('list')
  .description('List jobs from the local database')
  .option('-c, --country <country>', 'filter by country substring')
  .option('-r, --remote', 'only remote postings')
  .option('-k, --contract', 'only contract postings')
  .option('-u, --unjudged', 'only postings not yet judged')
  .option('-l, --limit <n>', 'max results', '30')
  .option('--source <source>', 'only postings from this source (e.g. aggregator-remoteok)')
  .option('--json', 'output JSON')
  .action((opts: Record<string, unknown>) => {
    const rows = listJobs({
      country: opts.country as string | undefined,
      remote: opts.remote as boolean,
      contract: opts.contract as boolean,
      source: opts.source as string | undefined,
      unjudged: opts.unjudged as boolean,
      limit: Number(opts.limit),
    });
    if ((opts.json as boolean) === true) {
      process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
      return;
    }
    if (!rows.length) {
      console.log(dim('No jobs stored. Run `jobhopper scan` first.'));
      return;
    }
    const table: unknown[][] = rows.map((r) => [
      r.id,
      r.company,
      r.title,
      r.location,
      r.source,
      r.verdict ? verdictColor(r.verdict) : dim('—'),
      r.posted_at ? r.posted_at.slice(0, 10) : dim('?'),
    ]);
    process.stdout.write(boxTable(['ID', 'Company', 'Title', 'Location', 'Source', 'Verdict', 'Posted'], table) + '\n');
  });

/* ------------------------------------------------------------------ *
 * judge
 * ------------------------------------------------------------------ */
program
  .command('judge')
  .description('Judge poster(s) against your profile via OpenRouter or DeepSeek')
  .argument('[id]', 'job id to judge')
  .option('-t, --tab <name>', 'judge unjudged jobs in a tab')
  .option('--rejudge', 'include jobs that already have a verdict (default: judge only unjudged)')
  .option('--all', 'judge all unjudged jobs in the DB')
  .option('--quick', 'use the cheaper quick model')
  .option('--model <model>', 'override the model')
  .option('--limit <n>', 'max to judge when --all', '20')
  .action(async (id: string | undefined, opts: Record<string, unknown>) => {
    requireKey();
    const targets: number[] = [];
    if (id) {
      const job = getJob(Number(id));
      if (!job) {
        console.error(pc.red(`No job with id ${id}.`));
        process.exit(1);
      }
      targets.push(job.id);
    } else if (opts.tab) {
      const tabJobs = getTabJobs(opts.tab as string);
      const rejudge = opts.rejudge as boolean;
      const pending = tabJobs.filter((j) => isJudgeable(j) && (rejudge || (!getJudgment(j.id) && isJudgeFresh(j))));
      if (!rejudge && pending.length < tabJobs.length) {
        console.log(dim(`Skipping ${tabJobs.length - pending.length} job(s) already judged or past the ${JUDGE_MAX_AGE_DAYS}-day window; pass --rejudge to redo them.`));
      }
      targets.push(...pending.map((j) => j.id));
    } else if (opts.all) {
      // Stubs are rare, so over-fetch and trim: the limit must count judgeable rows only.
      targets.push(...listJobs({ unjudged: true, direct: true, limit: 5000 }).filter((j) => isJudgeable(j) && isJudgeFresh(j)).slice(0, Number(opts.limit)).map((j) => j.id));
    } else {
      console.error(pc.red('Provide a job <id>, --tab <name>, or --all.'));
      process.exit(1);
    }
    if (!targets.length) {
      console.log(dim('Nothing to judge.'));
      return;
    }
    const quick = opts.quick as boolean;
    console.log(pc.cyan(`Judging ${targets.length} posting(s)…`));
    let failed = 0;
    for (const jid of targets) {
      const job = getJob(jid)!;
      try {
        const result = await judgePosting(job, { model: opts.model as string | undefined, quick });
        storeJudgment({ jobId: jid, verdict: result.verdict, reasoning: result.reasoning, score: quick ? undefined : result.score, model: result.model, quick }); // a quick-model score is on another scale: ranking needs one
        console.log(`${verdictColor(result.verdict.toUpperCase())}  ${job.company} — ${job.title}  ${dim(`[${result.model}]`)}`);
        if (result.matches.length) console.log(dim(`   ✓ ${result.matches.join(' · ')}`));
        if (result.gaps.length) console.log(dim(`   ✗ ${result.gaps.join(' · ')}`));
      } catch (err) {
        failed += 1;
        console.error(pc.red(`  failed ${job.title}: `) + (err instanceof Error ? err.message : String(err)));
      }
    }
    // A provider that fails every call (bad key, exhausted credit, wrong model)
    // must not exit 0: the scheduled scan would go green with zero verdicts.
    if (failed && failed === targets.length) {
      console.error(pc.red(`All ${failed} judgment(s) failed - the judge provider is not working.`));
      process.exit(1);
    }
  });

/* ------------------------------------------------------------------ *
 * backfill
 * ------------------------------------------------------------------ */
program
  .command('backfill')
  .description('Judge snapshot rows with no verdict (roles older than the scan window)')
  .option('--snapshot <path>', 'snapshot JSON to update', '.jobhopper/exports/jobs.json')
  .option('--limit <n>', 'max rows to judge', '50')
  .option('--rejudge', 'also re-judge rows that already have a verdict')
  .option('--since-days <n>', 'only rows posted (or first seen) in the last n days')
  .option('--unscored', 'only strong and fair rows that have no score yet (full model, so it cannot be combined with --quick)')
  .option('--quick', 'use the cheaper quick model')
  .action(async (opts: { snapshot: string; limit: string; rejudge?: boolean; sinceDays?: string; quick?: boolean; unscored?: boolean }) => {
    requireKey();
    if (opts.unscored && opts.quick) {
      console.error(pc.red('--unscored needs the full model: a quick score is never stored.'));
      process.exit(1);
    }
    const path = resolve(opts.snapshot);
    if (!existsSync(path)) {
      console.error(pc.red(`No snapshot at ${path}.`));
      process.exit(1);
    }
    const rows = JSON.parse(readFileSync(path, 'utf8')) as SnapshotRow[];
    const limit = Number(opts.limit);
    const pending = pendingSnapshotRows(rows, {
      rejudge: Boolean(opts.rejudge),
      unscored: Boolean(opts.unscored),
      limit,
      since: opts.sinceDays ? new Date(Date.now() - Number(opts.sinceDays) * 86_400_000).toISOString().slice(0, 10) : undefined,
    });
    // The extractor's fields are what the board's filters run on, so rows that
    // predate them get enriched here, a capped batch per run.
    const missing = pendingMetadataRows(rows, limit);
    if (!pending.length && !missing.length) {
      console.log(dim('Nothing to backfill.'));
      return;
    }
    let judged = 0;
    let failed = 0;
    if (pending.length) {
      console.log(pc.cyan(`${opts.rejudge ? 'Re-judging' : 'Judging'} ${pending.length} snapshot row(s)…`));
      for (const row of pending) {
        try {
          const result = await judgePosting(snapshotTarget(row), { quick: Boolean(opts.quick) });
          const was = row.verdict;
          row.verdict = result.verdict;
          row.reasoning = result.reasoning;
          // A quick score is not comparable, so it is never stored, and a quick verdict that moved the row leaves no stale score behind.
          if (!opts.quick) row.score = result.score;
          else if (was !== result.verdict) row.score = null;
          if (was && was !== result.verdict) console.log(dim(`  ${was} -> ${result.verdict}`));
          judged += 1;
          console.log(`${verdictColor(result.verdict.toUpperCase())}  ${row.company} — ${row.title}  ${dim(`[${result.model}]`)}`);
        } catch (err) {
          failed += 1;
          console.error(pc.red(`  failed ${row.title}: `) + (err instanceof Error ? err.message : String(err)));
        }
      }
    }

    let enriched = 0;
    let enrichFailed = 0;
    if (missing.length) {
      console.log(pc.cyan(`Extracting metadata for ${missing.length} snapshot row(s)…`));
      // Sequential extraction cost ~7s/row: 200 rows made a scheduled scan run
      // 24 minutes. Four in flight brings the catch-up back under the 15-minute
      // budget (same pattern as scan.ts's extractMetadata).
      const queue = [...missing];
      const worker = async () => {
        while (queue.length) {
          const row = queue.shift();
          if (!row) return;
          try {
            const metadata = await extractJobMetadata(snapshotTarget(row));
            applyMetadataToRow(row, metadata);
            enriched += 1;
          } catch (err) {
            enrichFailed += 1;
            console.error(pc.red(`  metadata failed ${row.title}: `) + (err instanceof Error ? err.message : String(err)));
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
    }

    if (judged > 0 || enriched > 0) {
      // Rows rejected here go to the ledger, not back into the public snapshot.
      const { shown, ledger } = splitRejected(rows);
      writeFileSync(path, `${JSON.stringify(shown, null, 2)}\n`);
      if (ledger.length) {
        const ledgerPath = join(dirname(path), 'rejected.json');
        const before = existsSync(ledgerPath) ? (JSON.parse(readFileSync(ledgerPath, 'utf8')) as LedgerEntry[]) : [];
        exportJobsToJsonFile(mergeLedger(before, ledger), ledgerPath);
      }
    }
    const still = rows.filter((row) => !row.verdict).length;
    const stillMissing = pendingMetadataRows(rows, Infinity).length;
    console.log(
      dim(
        `judged ${judged} (${failed} failed, ${still} still unjudged), enriched ${enriched} (${enrichFailed} failed, ${stillMissing} still missing metadata)`,
      ),
    );
    // Same guard as `judge`: successes are already written, but a provider that
    // fails every call must fail the run instead of producing a green no-op.
    if ((failed && !judged) || (enrichFailed && !enriched)) {
      console.error(pc.red('Every judge call failed - the judge provider is not working.'));
      process.exit(1);
    }
  });

/* ------------------------------------------------------------------ *
 * judgments
 * ------------------------------------------------------------------ */
program
  .command('judgments')
  .description('List stored judgments')
  .option('-v, --verdict <verdict>', 'filter by verdict (strong/fair/weak/no)')
  .option('-l, --limit <n>', 'max results', '30')
  .action((opts: Record<string, unknown>) => {
    const rows = listJudgments({
      limit: Number(opts.limit),
      verdict: (opts.verdict as 'strong' | 'fair' | 'weak' | 'no' | undefined) ?? null,
    });
    if (!rows.length) {
      console.log(dim('No judgments stored yet.'));
      return;
    }
    const table: unknown[][] = rows.map((r) => [
      r.job_id,
      r.company,
      r.title,
      verdictColor(r.verdict),
      r.model,
      r.judged_at.slice(0, 10),
    ]);
    process.stdout.write(boxTable(['Job', 'Company', 'Title', 'Verdict', 'Model', 'Judged'], table) + '\n');
  });
/* ------------------------------------------------------------------ *
 * tab
 * ------------------------------------------------------------------ */
const tab = program.command('tab').description('Manage shortlists (saved lists of jobs)');

tab
  .command('create')
  .description('Create a tab')
  .argument('<name>', 'tab name')
  .option('-d, --description <text>', 'optional description')
  .action((name: string, opts: { description?: string }) => {
    createTab(name, opts.description);
    console.log(pc.green(`Created tab '${name}'.`));
  });

tab
  .command('list')
  .description('List tabs')
  .action(() => {
    const tabs = listTabs();
    if (!tabs.length) {
      console.log(dim('No tabs. Create one with `jobhopper tab create`.'));
      return;
    }
    const table: unknown[][] = tabs.map((t) => [t.name, t.item_count, t.description ?? '']);
    process.stdout.write(boxTable(['Tab', 'Jobs', 'Description'], table) + '\n');
  });

tab
  .command('add')
  .description('Add a job to a tab')
  .argument('<tab>', 'tab name')
  .argument('<id>', 'job id')
  .action((name: string, id: string) => {
    const r = addToTab(name, Number(id));
    console.log(r.added ? pc.green(`Added job ${id} to '${name}'.`) : dim(`Job ${id} already in '${name}'.`));
  });

tab
  .command('get')
  .description('Show jobs in a tab')
  .argument('<name>', 'tab name')
  .option('--json', 'output JSON')
  .action((name: string, opts: { json?: boolean }) => {
    if (!getTab(name)) {
      console.error(pc.red(`Tab '${name}' does not exist.`));
      process.exit(1);
    }
    const jobs = getTabJobs(name);
    if ((opts.json as boolean) === true) {
      process.stdout.write(JSON.stringify(jobs, null, 2) + '\n');
      return;
    }
    if (!jobs.length) {
      console.log(dim(`Tab '${name}' is empty.`));
      return;
    }
    const table: unknown[][] = jobs.map((j) => [j.id, j.company, j.title, j.location, j.url ?? '']);
    process.stdout.write(boxTable(['ID', 'Company', 'Title', 'Location', 'URL'], table) + '\n');
  });

tab
  .command('rm')
  .description('Delete a tab')
  .argument('<name>', 'tab name')
  .action((name: string) => {
    deleteTab(name) ? console.log(pc.green(`Deleted tab '${name}'.`)) : console.error(pc.red(`Tab '${name}' not found.`));
  });

/* ------------------------------------------------------------------ *
 * export
 * ------------------------------------------------------------------ */
program
  .command('export')
  .description('Generate a clickable HTML dashboard of a tab (or all jobs)')
  .argument('[tab]', 'tab name to export; omit to export all jobs')
  .option('-o, --output <path>', 'output html path', 'shortlist.html')
  .action((tabName: string | undefined, opts: { output: string }) => {
    const rows = tabName ? getTabJobs(tabName) : listJobs({ limit: 1000 });
    if (!rows.length) {
      console.log(dim('Nothing to export.'));
      return;
    }
    const htmlRows: HtmlRow[] = rows.map((r) => ({
      company: r.company,
      title: r.title,
      location: r.location,
      url: r.url,
      description: r.description,
      source: r.source,
      posted_at: r.posted_at,
    }));
    exportToHtmlFile(htmlRows, opts.output);
    console.log(pc.green(`Wrote ${rows.length} posting(s) to ${opts.output}`));
  });

/* ------------------------------------------------------------------ *
 * jobs & run
 * ------------------------------------------------------------------ */
program
  .command('jobs')
  .description('Show configured named jobs, or write a starter jobs.json')
  .option('--init', 'write a starter jobs.json with examples (does not overwrite)')
  .action((opts: { init?: boolean }) => {
    const path = jobsConfigPath();
    const existing = loadJobsConfig();
    if (opts.init) {
      if (existing.jobs.length) {
        console.log(dim(`jobs.json already has ${existing.jobs.length} job(s): ${path}`));
        return;
      }
      const samples: JobSpec[] = [
        { name: 'netherlands-fullstack', query: 'fullstack java', country: 'Netherlands', limit: 20 },
        { name: 'eu-remote-software', query: 'software engineer', remote: true, limit: 30 },
        { name: 'eu-remote-contracts', remote: true, contract: true, limit: 20 },
      ];
      saveJobsConfig({ jobs: samples });
      console.log(pc.green(`Wrote starter jobs.json to ${path}`));
      console.log('Edit it to add your own filters, then run `jobhopper run`.');
      return;
    }
    if (!existing.jobs.length) {
      console.log(dim('No jobs configured. Run `jobhopper jobs --init` to scaffold, then edit jobs.json.'));
      return;
    }
    const table: unknown[][] = existing.jobs.map((j, i) => [
      i + 1,
      j.name,
      j.query ?? '—',
      j.country ?? '—',
      j.output ?? `exports/${j.name}.html`,
    ]);
    process.stdout.write(boxTable(['#', 'Job', 'Query', 'Country', 'HTML output'], table) + '\n');
  });

program
  .command('run')
  .description('Run every named job in jobs.json: find -> refresh tab -> judge -> export HTML')
  .option('--job <name>', 'run only this named job')
  .option('--no-judge', 'skip judging even for jobs marked judge:true')
  .option('-j, --json <path>', 'also write a JSON jobs snapshot (default: exports/jobs.json)')
  .action(async (opts: { job?: string; noJudge?: boolean; json?: string }) => {
    const cfg = loadJobsConfig();
    if (!cfg.jobs.length) {
      console.log(dim('No jobs configured. Run `jobhopper jobs --init` to scaffold, then edit jobs.json.'));
      return;
    }
    let specs = cfg.jobs;
    if (opts.job) {
      specs = specs.filter((s) => s.name === opts.job);
      if (!specs.length) {
        console.error(pc.red(`No job named '${opts.job}'. Run \`jobhopper jobs\` to list them.`));
        process.exit(1);
      }
    }
    if (opts.noJudge) specs = specs.map((s) => ({ ...s, judge: false }));

    console.log(pc.cyan(`Running ${specs.length} job(s)…`));
    const results = await runAllJobs(specs);
    for (const r of results) {
      const suffix = r.error ? pc.red(` error: ${r.error}`) : ` (judged ${r.judged})`;
      console.log(`${r.found > 0 ? pc.green(`${r.found} found`) : dim('0 found')}  ${dim(r.name)}  ${r.output ? dim('->') + ` ${r.output}` : ''}${suffix}`);
    }

    // Write a JSON snapshot of the full local DB (with verdicts) so the React
    // web UI can show the same data via a committed file when no local DB exists.
    if (opts.json !== undefined) {
      const jsonPath = opts.json && opts.json !== 'true' ? opts.json : join(getPaths().exportsDir, 'jobs.json');
      // Newest postings first, capped so the committed file stays sane. Undated
      // rows (SuccessFactors) sort last, so a tight cap silently truncates them;
      // the warning below makes that visible instead.
      const SNAPSHOT_LIMIT = 2000;
      const newest = listJobs({ limit: SNAPSHOT_LIMIT });
      // A judged posting must never be dropped just because it falls outside the
      // cutoff, so merge the judged rows in too.
      const withJudgments = listJudgedJobs(5000);
      const byId = new Map<number, (typeof newest)[number]>();
      newest.forEach((j) => byId.set(j.id, j));
      withJudgments.forEach((j) => {
        if (!byId.has(j.id)) byId.set(j.id, j);
      });
      if (newest.length >= SNAPSHOT_LIMIT) {
        const dropped = Math.max(0, countJobs() - byId.size);
        console.log(
          dim(`-> snapshot hit its ${SNAPSHOT_LIMIT}-row cap; ${dropped} oldest/undated row(s) not exported`),
        );
      }
      const rows = Array.from(byId.values()).map((j) => ({
        id: j.id,
        external_id: j.external_id,
        source: j.source,
        company: j.company,
        title: j.title,
        location: j.location,
        workplace_type: j.workplace_type,
        employment_type: j.employment_type,
        url: j.url,
        description: j.description,
        posted_at: j.posted_at,
        tags: j.tags ?? null,
        verdict: j.verdict ?? null,
        reasoning: j.reasoning ?? null,
        score: j.score ?? null,
        model: j.model || null,
        applied_at: j.applied_at ?? null,
        last_seen: j.last_seen ?? null,
        ...snapshotMetadata(j),
        first_seen: null as string | null, // set below from the previous snapshot
      }));
      // Merge rather than overwrite: committed rows that the local DB no longer
      // holds (e.g. postings from an earlier CI run) must survive a re-export.
      let existing: typeof rows = [];
      // The previous listed rows plus the rejected ledger: both are cross-run memory.
      const ledgerPath = join(dirname(jsonPath), 'rejected.json');
      for (const file of [jsonPath, ledgerPath]) {
        if (!existsSync(file)) continue;
        try {
          const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
          if (Array.isArray(parsed)) existing = existing.concat(parsed as typeof rows);
        } catch {
          // A corrupt file contributes nothing; the next export rewrites it.
        }
      }
      // First-seen tracking: the previous committed snapshot is the only
      // cross-run memory (the DB is rebuilt on every CI runner). Rows the
      // last snapshot already knew keep their original first_seen; everything
      // else is stamped with this run's time.
      const prevFirstSeen = new Map<string, string | null>(
        existing.map((r) => [`${r.source}:${r.external_id}`, r.first_seen ?? null]),
      );
      const nowISO = new Date().toISOString();
      for (const row of rows) {
        const key = `${row.source}:${row.external_id}`;
        if (prevFirstSeen.has(key)) {
          // Old rows whose first_seen predates the field keep an old value;
          // stamping them with nowISO would make them look newly discovered.
          row.first_seen = prevFirstSeen.get(key) ?? row.posted_at ?? '';
        } else {
          row.first_seen = nowISO;
        }
      }
      // Rejected rows leave the public snapshot for the ledger; the rest is flagged and grouped.
      const { shown, ledger } = splitRejected(sortRowsByPostedAt(mergeSnapshotRows(existing, rows).filter((r) => inSnapshotScope(r))));
      const logoIndex = readLogoIndex(join(dirname(jsonPath), 'logos', 'index.json'));
      const registry = readJson<CompanyRegistry>(join(dirname(jsonPath), 'companies.json'), {});
      // The learned order stays on this machine (the local server adds it on the fly): a per-row score is a
      // function of public fields, so publishing it would let anyone fit the private weights back.
      const merged = groupRows(flagThinRows(shown)).map((row) => {
        const { learned: _local, ...current } = row as typeof row & { learned?: number | null };
        return attachClass({ ...current, logo: logoFile(logoIndex, row.company) }, registry);
      });
      exportJobsToJsonFile(merged, jsonPath);
      exportJobsToJsonFile(ledger, ledgerPath);
      writeFileSync(join(dirname(jsonPath), 'summary.json'), `${JSON.stringify({ listed: merged.length, rejected: ledger.length }, null, 2)}\n`, 'utf8');
      const newCount = merged.filter((r) => !prevFirstSeen.has(`${r.source}:${r.external_id}`)).length;
      console.log(dim('->') + ` ${dim('wrote JSON snapshot')} ${pc.cyan(jsonPath)}` + (existing.length ? dim(` (${newCount} new since last snapshot)`) : ''));
    }
  });

/* ------------------------------------------------------------------ *
 * logos
 * ------------------------------------------------------------------ */
function readJson<T>(path: string, fallback: T): T {
  try {
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback;
  } catch {
    return fallback;
  }
}
const readLogoIndex = (path: string) => readJson<LogoIndex>(path, {});

/** Retry a flaky request; a favicon is nice to have, so failure is a null, never an error. */
async function fetchRetry(url: string, tries = 2): Promise<Response | null> {
  for (let i = 0; i < tries; i++) {
    try {
      // The signal covers reading the body too, so a server that stalls after its headers cannot hang the run.
      return await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; jobhopper)' }, signal: AbortSignal.timeout(8000) });
    } catch {
      // try again
    }
  }
  return null;
}

program
  .command('logos')
  .description('Download company favicons for the snapshot (served from our own site, not a third party)')
  .option('--snapshot <path>', 'snapshot JSON the cards come from', '.jobhopper/exports/jobs.json')
  .action(async (opts: { snapshot: string }) => {
    const path = resolve(opts.snapshot);
    if (!existsSync(path)) return console.log(dim('No snapshot yet; nothing to do.'));
    const rows = JSON.parse(readFileSync(path, 'utf8')) as Array<{ company: string; url?: string | null }>;
    const dir = join(dirname(path), 'logos');
    mkdirSync(dir, { recursive: true });
    const indexPath = join(dir, 'index.json');
    const index = readLogoIndex(indexPath);
    const before = Object.keys(index).length;
    // Corrections kept in the repo (a company's real domain, or null for "no logo").
    const overridesPath = join(dir, 'overrides.json');
    let overrides: Record<string, string | null> = {};
    try {
      if (existsSync(overridesPath)) overrides = JSON.parse(readFileSync(overridesPath, 'utf8')) as Record<string, string | null>;
    } catch {
      console.warn(pc.yellow('logos/overrides.json is not valid JSON; ignoring it.'));
    }
    try {
      await resolveLogos(rows, index, {
        fetchIcon: async (domain) => {
          const res = await fetchRetry(`https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${domain}&size=64`);
          const bytes = res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
          return bytes && isPng(bytes) ? bytes : null;
        },
        fetchTitle: async (domain) => {
          const res = await fetchRetry(`https://${domain}`, 1);
          const html = res?.ok ? (await res.text()).slice(0, 60_000) : '';
          const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
          return title ? stripHtml(title) : null;
        },
        save: async (domain, png) => writeFileSync(join(dir, `${domain}.png`), png),
        overrides,
        // A slow network must not eat the scan's time: what is left is checked next run.
        deadline: Date.now() + 5 * 60_000,
      });
    } finally {
      // Progress survives a kill or an error.
      writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);
    }
    const found = Object.values(index).filter((e) => e.domain).length;
    console.log(`${dim('->')} logos: ${Object.keys(index).length - before} new compan${Object.keys(index).length - before === 1 ? 'y' : 'ies'} checked, ${found}/${Object.keys(index).length} have a logo`);
  });

/* ------------------------------------------------------------------ *
 * companies
 * ------------------------------------------------------------------ */
program
  .command('classify-companies')
  .description('Classify each employer once (product / consultancy / recruiter / public) into companies.json')
  .option('--snapshot <path>', 'snapshot JSON the companies come from', '.jobhopper/exports/jobs.json')
  .option('--limit <n>', 'max companies to classify this run', '150')
  .action(async (opts: { snapshot: string; limit: string }) => {
    requireKey();
    const path = resolve(opts.snapshot);
    if (!existsSync(path)) return console.log(dim('No snapshot yet; nothing to do.'));
    const rows = JSON.parse(readFileSync(path, 'utf8')) as Array<{ company: string; title?: string; description?: string; employer_type?: string; group_lead?: boolean }>;
    const registryPath = join(dirname(path), 'companies.json');
    const registry = readJson<CompanyRegistry>(registryPath, {});
    const overrides = readJson<Record<string, CompanyClass>>(join(dirname(path), 'company-overrides.json'), {});
    // A capped run: the biggest employers without a hand-set class first (one card per posting), the rest next run.
    const counts = new Map<string, number>();
    for (const row of rows) if (row.group_lead !== false && !Object.hasOwn(overrides, row.company)) counts.set(row.company, (counts.get(row.company) ?? 0) + 1);
    const unknown = new Set([...counts].sort((a, b) => b[1] - a[1]).slice(0, Number(opts.limit)).map(([name]) => name));
    const before = Object.keys(registry).length;
    try {
      await resolveCompanies(rows.filter((row) => unknown.has(row.company) || Object.hasOwn(overrides, row.company)), registry, { classify: classifyCompany, overrides });
    } finally {
      writeFileSync(`${registryPath}.tmp`, `${JSON.stringify(registry, null, 2)}\n`);
      renameSync(`${registryPath}.tmp`, registryPath);
    }
    console.log(`${dim('->')} companies: ${Object.keys(registry).length - before} new, ${Object.keys(registry).length} classified`);
  });

const boards = program.command('boards').description('Decide which company boards stay in the scan (propose first, a human approves)');

function loadBoardState(path: string): BoardState {
  let parsed: { demoted?: unknown } | null = null;
  try {
    parsed = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  } catch {
    console.error(pc.yellow(`${path} is not valid JSON; treating every board as active.`));
  }
  return parsed && typeof parsed === 'object' && parsed.demoted && typeof parsed.demoted === 'object' ? (parsed as BoardState) : { demoted: {} };
}

boards
  .command('proposals')
  .description('Companies with enough judged postings and none strong or fair, plus demoted boards due a re-check')
  .option('--snapshot <path>', 'current snapshot', '.jobhopper/exports/jobs.json')
  .option('--ledger <path>', 'rejected ledger', '.jobhopper/exports/rejected.json')
  .option('--min <n>', 'judged postings a company needs before it can be proposed', '10')
  .action((opts: { snapshot: string; ledger: string; min: string }) => {
    const min = Number(opts.min);
    if (!Number.isInteger(min) || min < 1) {
      console.error(pc.red('--min must be a positive whole number'));
      process.exit(1);
    }
    const read = (path: string): never[] => {
      const parsed: unknown = existsSync(resolve(path)) ? JSON.parse(readFileSync(resolve(path), 'utf8')) : [];
      return Array.isArray(parsed) ? (parsed as never[]) : [];
    };
    const { silent } = boardRoi(read(opts.snapshot), read(opts.ledger), { minJudged: min });
    const state = loadBoardState(join(dirname(resolve(opts.snapshot)), 'board-state.json'));
    const p = boardProposals(silent, DEFAULT_COMPANIES, state, new Date());
    console.log(pc.bold(`Propose to demote (${min}+ judged, none strong or fair): ${p.demote.length}`));
    for (const r of p.demote) console.log(`  ${r.name.slice(0, 32).padEnd(32)} ${String(r.judged).padStart(3)} judged`);
    if (p.demote.length) console.log(dim('  Approve with: jobhopper boards demote "<name>" ...'));
    if (p.recheck.length) console.log(pc.bold(`\nDemoted 30+ days ago, due a re-check: ${p.recheck.join(', ')}`) + dim('\n  Put one back for another month with: jobhopper boards restore "<name>"'));
    if (p.unknown.length) console.log(dim(`\nSilent but not in the registry, so not demotable by name: ${p.unknown.join(', ')}`));
  });

boards
  .command('demote <names...>')
  .description('Stop scanning these companies (reversible: jobhopper boards restore)')
  .option('--state <path>', 'board state file', join(getPaths().exportsDir, 'board-state.json'))
  .option('--snapshot <path>', 'current snapshot, for the judged count', '.jobhopper/exports/jobs.json')
  .option('--ledger <path>', 'rejected ledger', '.jobhopper/exports/rejected.json')
  .action((names: string[], opts: { state: string; snapshot: string; ledger: string }) => {
    const read = (path: string): never[] => {
      const parsed: unknown = existsSync(resolve(path)) ? JSON.parse(readFileSync(resolve(path), 'utf8')) : [];
      return Array.isArray(parsed) ? (parsed as never[]) : [];
    };
    const { byCompany } = boardRoi(read(opts.snapshot), read(opts.ledger));
    const { state, refused } = demoteBoards(loadBoardState(resolve(opts.state)), names, DEFAULT_COMPANIES, byCompany, new Date());
    if (refused.length === names.length) {
      for (const name of refused) console.error(pc.red(`Not a registered company: ${name}`));
      process.exit(1);
    }
    mkdirSync(dirname(resolve(opts.state)), { recursive: true });
    writeFileSync(resolve(opts.state), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    for (const name of names.filter((n) => !refused.includes(n))) console.log(pc.green(`Demoted ${name}.`));
    for (const name of refused) console.error(pc.red(`Not a registered company: ${name}`));
    if (refused.length) process.exitCode = 1;
  });

boards
  .command('restore <names...>')
  .description('Scan these companies again')
  .option('--state <path>', 'board state file', join(getPaths().exportsDir, 'board-state.json'))
  .action((names: string[], opts: { state: string }) => {
    const state = restoreBoards(loadBoardState(resolve(opts.state)), names, new Date());
    mkdirSync(dirname(resolve(opts.state)), { recursive: true });
    writeFileSync(resolve(opts.state), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    console.log(pc.green(`Restored ${names.join(', ')}.`));
  });

program
  .command('board-roi')
  .description('Which boards and companies produce strong or fair roles, among the in-market postings that were judged (rejected ones count as misses)')
  .option('--snapshot <path>', 'current snapshot', '.jobhopper/exports/jobs.json')
  .option('--ledger <path>', 'rejected ledger', '.jobhopper/exports/rejected.json')
  .option('--min <n>', 'judged rows a company needs before it can be called silent', '10')
  .action((opts: { snapshot: string; ledger: string; min: string }) => {
    const min = Number(opts.min);
    if (!Number.isInteger(min) || min < 1) {
      console.error(pc.red('--min must be a positive whole number'));
      process.exit(1);
    }
    const read = <T>(path: string): T[] => {
      const parsed: unknown = existsSync(resolve(path)) ? JSON.parse(readFileSync(resolve(path), 'utf8')) : [];
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    };
    const { bySource, byCompany, silent } = boardRoi(read(opts.snapshot), read(opts.ledger), { minJudged: min });
    const pct = (n: number) => `${Math.round(n * 100)}%`;
    console.log(pc.bold('By source'));
    for (const r of bySource) console.log(`  ${r.name.padEnd(22)} ${String(r.judged).padStart(4)} judged  ${String(r.useful).padStart(3)} useful (${String(r.strong)} strong)  ${pct(r.yield).padStart(4)}`);
    console.log(pc.bold('\nBest companies'));
    for (const r of byCompany.filter((c) => c.judged >= 3).slice(0, 12)) console.log(`  ${r.name.slice(0, 28).padEnd(28)} ${String(r.judged).padStart(3)} judged  ${String(r.useful).padStart(3)} useful  ${pct(r.yield).padStart(4)}`);
    console.log(pc.bold(`\nSilent (${min}+ judged, none useful): ${silent.length}`));
    for (const r of silent.slice(0, 20)) console.log(`  ${r.name.slice(0, 28).padEnd(28)} ${String(r.judged).padStart(3)} judged`);
    if (silent.length) console.log(dim('Candidates to stop scanning (or to check that the rubric is not too strict for them).'));
  });

program
  .command('rejected')
  .description('Look at the rejected ledger and, with --revive, put entries back so the next scan judges them again')
  .option('--ledger <path>', 'rejected ledger', '.jobhopper/exports/rejected.json')
  .option('--match <regex>', 'only entries whose "company | title | location" matches (case-insensitive)')
  .option('--workplace <type>', 'only entries with this workplace type (remote, hybrid, onsite)')
  .option('--revive', 'remove the matching entries from the ledger (default: just list them)')
  .action((opts: { ledger: string; match?: string; workplace?: string; revive?: boolean }) => {
    const path = resolve(opts.ledger);
    if (!existsSync(path)) {
      console.error(pc.red(`No ledger at ${path}.`));
      process.exit(1);
    }
    const ledger = JSON.parse(readFileSync(path, 'utf8')) as LedgerEntry[];
    let match: RegExp | undefined;
    try {
      match = opts.match ? new RegExp(opts.match, 'i') : undefined;
    } catch {
      console.error(pc.red(`--match is not a valid regular expression: ${opts.match}`));
      process.exit(1);
    }
    if (!match && !opts.workplace) {
      const byWork = new Map<string, number>();
      for (const e of ledger) byWork.set(e.workplace_type ?? 'unknown', (byWork.get(e.workplace_type ?? 'unknown') ?? 0) + 1);
      console.log(`${ledger.length} rejected. By workplace: ${[...byWork].map(([k, v]) => `${k} ${v}`).join(', ')}`);
      console.log(dim('Narrow it with --match <regex> and/or --workplace <type>; add --revive to put the matches back.'));
      return;
    }
    const { revived, kept } = reviveFromLedger(ledger, { match, workplace: opts.workplace });
    for (const e of opts.revive ? revived : revived.slice(0, 40)) console.log(`${e.company} — ${e.title}  ${dim(`${e.location} [${e.workplace_type ?? '?'}]`)}`);
    if (!opts.revive && revived.length > 40) console.log(dim(`…and ${revived.length - 40} more`));
    console.log(`${revived.length} match.`);
    if (opts.revive && revived.length) {
      exportJobsToJsonFile(kept, path);
      console.log(pc.green('Removed from the ledger.'));
      console.log(dim('They are judged again only if their posting is still on its board (a gone posting is not recovered), and only on a scan whose database does not already hold them, so run it in CI or on a fresh database. A scan judges about 20 new postings at a time (JOBHOPPER_JUDGE_LIMIT).'));
    }
  });

program
  .command('calibration-import <ratings>')
  .description('Add ratings downloaded from the app ("Download ratings") to a calibration folder that calibrate-score can read')
  .option('--snapshot <path>', 'current snapshot', '.jobhopper/exports/jobs.json')
  .option('--history <path>', 'an older snapshot that still has the text of rejected jobs')
  .option('--out <dir>', 'calibration folder (kept out of git)', '.jobhopper/calibration-app')
  .action((file: string, opts: { snapshot: string; history?: string; out: string }) => {
    const read = <T>(path: string, fallback: T): T => (existsSync(resolve(path)) ? (JSON.parse(readFileSync(resolve(path), 'utf8')) as T) : fallback);
    const byKey = new Map<string, CalibrationRow>();
    for (const row of [...(opts.history ? read<CalibrationRow[]>(opts.history, []) : []), ...read<CalibrationRow[]>(opts.snapshot, [])]) byKey.set(`${row.source}:${row.external_id}`, row);
    const out = resolve(opts.out);
    // Earlier imports stay: this file's answers come last, so they win for a job answered twice.
    const earlier = read<ImportedRating[]>(join(out, 'ratings.json'), []);
    const earlierSet = read<CalibrationRow[]>(join(out, 'set.json'), []);
    for (const row of earlierSet) if (!byKey.has(`${row.source}:${row.external_id}`)) byKey.set(`${row.source}:${row.external_id}`, row);
    if (!existsSync(resolve(file))) {
      console.error(pc.red(`No ratings file at ${file}.`));
      process.exit(1);
    }
    const merged = importRatings([...byKey.values()], [...earlier, ...read<ImportedRating[]>(file, [])]);
    // An earlier answer whose job is in no snapshot any more is kept, never silently dropped.
    const kept = new Set(merged.ratings.map((r) => r.job));
    const orphans = (Array.isArray(earlier) ? earlier : []).filter((r) => typeof r?.job === 'string' && !kept.has(r.job) && Object.hasOwn({ no: 0, weak: 0, fair: 0, strong: 0 }, r.rating));
    merged.ratings.push(...orphans.map((r) => ({ job: r.job, rating: r.rating, note: typeof r.note === 'string' ? r.note : '', ...(typeof r.at === 'string' ? { at: r.at } : {}) })));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'set.json'), `${JSON.stringify(merged.set, null, 2)}\n`, 'utf8');
    writeFileSync(join(out, 'ratings.json'), `${JSON.stringify(merged.ratings, null, 2)}\n`, 'utf8');
    console.log(`${dim('->')} ${merged.ratings.length} rated job(s) in ${out}${merged.skipped ? pc.yellow(` (${merged.skipped} skipped: unknown job or bad rating)`) : ''}`);
    console.log(dim(`Measure the judge on them: jobhopper calibrate-score --dir ${opts.out}`));
  });

program
  .command('train-ranker')
  .description("Train the tiny re-ranker on your hand ratings; a model is saved only if it beats the judge on held-out ratings")
  .option('--snapshot <path>', 'current snapshot', '.jobhopper/exports/jobs.json')
  .option('--dirs <list>', 'calibration folders holding set.json and ratings.json, comma separated (default: every .jobhopper/calibration*)')
  .action((opts: { snapshot: string; dirs: string }) => {
    const read = <T>(path: string, fallback: T): T => (existsSync(resolve(path)) ? (JSON.parse(readFileSync(resolve(path), 'utf8')) as T) : fallback);
    type Keyed = RankRow & { source: string; external_id: string };
    const rows = new Map<string, Keyed>();
    const levels = new Map<string, number>();
    const LEVELS: Record<string, number> = { no: 0, weak: 1, fair: 2, strong: 3 };
    const home = resolve('.jobhopper');
    // Sorted, so a job rated in two folders always resolves the same way (the later folder wins).
    const dirs = opts.dirs ? opts.dirs.split(',') : (existsSync(home) ? readdirSync(home) : []).filter((name) => /^calibration(-\w+)?$/.test(name)).sort().map((name) => join(home, name));
    for (const dir of dirs) {
      for (const row of read<Keyed[]>(join(dir, 'set.json'), [])) rows.set(`${row.source}:${row.external_id}`, row);
      for (const r of read<Array<{ job: string; rating: string | null }>>(join(dir, 'ratings.json'), [])) if (r.rating && Object.hasOwn(LEVELS, r.rating)) levels.set(r.job, LEVELS[r.rating]!);
    }
    // The current snapshot has the freshest score and facts; a set row only covers a job that left it.
    for (const row of read<Keyed[]>(opts.snapshot, [])) if (levels.has(`${row.source}:${row.external_id}`)) rows.set(`${row.source}:${row.external_id}`, row);
    // A job that left the snapshot only has its old set.json row: no employer class or eligibility, so it would
    // teach the model "no information". Attach the class; leave out rows that still lack the facts.
    const registry = readJson<CompanyRegistry>(join(dirname(opts.snapshot), 'companies.json'), {});
    let stale = 0;
    const samples = [...levels].filter(([job]) => rows.has(job)).flatMap(([job, level]) => {
      const row = attachClass(rows.get(job)! as never, registry) as Keyed & { company?: string; title?: string; eligibility?: unknown };
      if (!row.eligibility) {
        stale++;
        return [];
      }
      return [{ row, level, group: `${row.company}|${row.title}`.toLowerCase() }];
    });
    if (stale) console.log(dim(`${stale} rated job(s) left out: no eligibility facts (they left the snapshot before extraction).`));
    const { model, reason } = trainRanker(samples);
    console.log(`${samples.length} rated jobs found in ${dirs.join(', ')}`);
    const target = join(getPaths().profileDir, 'ranker.json');
    const old = readJson<RankerModel | null>(target, null);
    if (!model) {
      console.log(pc.yellow(`No new model. ${reason}`));
      if (old) console.log(dim(`The existing model stays (trained on ${old.trained}, held-out ${old.cv.model.toFixed(3)} vs judge ${old.cv.baseline.toFixed(3)}).`));
      return;
    }
    if (old) console.log(dim(`Replacing a model trained on ${old.trained} ratings (held-out ${old.cv.model.toFixed(3)} vs judge ${old.cv.baseline.toFixed(3)}).`));
    writeFileSync(target, `${JSON.stringify(model, null, 2)}\n`, 'utf8');
    console.log(pc.green(`Model saved to ${target}`));
    console.log(`  held-out pairwise accuracy: model ${model.cv.model.toFixed(3)} vs judge ${model.cv.baseline.toFixed(3)}`);
    for (const [i, name] of FEATURES.entries()) console.log(dim(`  ${name.padEnd(14)} ${model.weights[i]!.toFixed(2)}`));
    console.log(dim('The model stays on this machine: `jobhopper ui` adds a "learned" score to the board it serves. CI and the public snapshot never carry it.'));
  });

/* ------------------------------------------------------------------ *
 * calibrate
 * ------------------------------------------------------------------ */
program
  .command('calibrate')
  .description('Build the set of jobs you rate by hand, to measure the judge against (writes set.json and a blind rate.html)')
  .option('--snapshot <path>', 'current snapshot', '.jobhopper/exports/jobs.json')
  .option('--history <path>', 'an older snapshot that still has the text of rejected jobs')
  .option('--out <dir>', 'output folder (kept out of git)', '.jobhopper/calibration')
  .option('--seed <n>', 'sampling seed', '1')
  .option('--exclude <path>', 'set.json file(s) from earlier batches (comma separated) whose jobs must not be sampled again')
  .option('--applied <n>', 'how many applied jobs to include', '17')
  .option('--sizes <list>', 'strong,fair,weak,no sample sizes', '6,12,12,13')
  .action((opts: { snapshot: string; history?: string; out: string; seed: string; exclude?: string; applied: string; sizes: string }) => {
    const load = (file: string) => JSON.parse(readFileSync(resolve(file), 'utf8')) as CalibrationRow[];
    // The current snapshot wins; the history only supplies rows it no longer lists.
    const byKey = new Map<string, CalibrationRow>();
    for (const row of [...(opts.history ? load(opts.history) : []), ...load(opts.snapshot)]) byKey.set(`${row.source}:${row.external_id}`, row);
    const sizes = opts.sizes.split(',').map(Number);
    if (sizes.length !== 4 || ![...sizes, Number(opts.applied)].every((n) => Number.isInteger(n) && n >= 0)) {
      console.error(pc.red('--sizes needs four whole numbers (strong,fair,weak,no) and --applied a whole number.'));
      process.exit(1);
    }
    const [strong = 0, fair = 0, weak = 0, no = 0] = sizes;
    const exclude = new Set((opts.exclude ?? '').split(',').filter(Boolean).flatMap((path) => load(path)).map((row) => `${row.source}:${row.external_id}`));
    const set = buildCalibrationSet([...byKey.values()], { applied: Number(opts.applied), perBucket: { strong, fair, weak, no }, seed: Number(opts.seed), exclude });
    const out = resolve(opts.out);
    mkdirSync(out, { recursive: true });
    // set.json keeps the judge's verdict for scoring later; the page never shows it.
    writeFileSync(join(out, 'set.json'), `${JSON.stringify(set, null, 2)}\n`, 'utf8');
    writeFileSync(join(out, 'rate.html'), renderRatingPage(set), 'utf8');
    const count = (pick: (r: CalibrationRow) => boolean) => set.filter(pick).length;
    console.log(`${pc.green(`${set.length} jobs`)} (${count((r) => Boolean(r.applied_at))} applied, ${count((r) => !r.applied_at && r.verdict === 'strong')} strong, ${count((r) => !r.applied_at && r.verdict === 'fair')} fair, ${count((r) => !r.applied_at && r.verdict === 'weak')} weak, ${count((r) => !r.applied_at && r.verdict === 'no')} no)`);
    console.log(`Open ${pc.cyan(join(out, 'rate.html'))} in your browser, rate, then press "Download ratings.json".`);
  });

program
  .command('calibrate-score')
  .description('Run the judge on the rated set and compare with your ratings (the eval for any prompt or model change)')
  .option('--dir <dir>', 'calibration folder (set.json + ratings.json)', '.jobhopper/calibration')
  .option('--model <model>', 'override the judge model')
  .option('--quick', 'use the cheaper quick model')
  .action(async (opts: { dir: string; model?: string; quick?: boolean }) => {
    requireKey();
    const dir = resolve(opts.dir);
    const set = readJson<Array<CalibrationRow & { eligibility?: unknown }>>(join(dir, 'set.json'), []);
    const ratings = readJson<Array<{ job: string; rating: string | null }>>(join(dir, 'ratings.json'), []);
    const rated = new Map(ratings.map((r) => [r.job, r.rating]));
    const queue = set.filter((row) => ['no', 'weak', 'fair', 'strong'].includes(rated.get(`${row.source}:${row.external_id}`) ?? ''));
    let firstError = '';
    const pairs: Array<{ job: string; rating: string | null; verdict: string | null; score?: number }> = [];
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        const job = `${row.source}:${row.external_id}`;
        try {
          const result = await judgePosting(snapshotTarget(row as SnapshotRow), { model: opts.model, quick: opts.quick });
          pairs.push({ job, rating: rated.get(job) ?? null, verdict: result.verdict, score: result.score });
        } catch (error) {
          firstError ||= error instanceof Error ? error.message : String(error);
          pairs.push({ job, rating: rated.get(job) ?? null, verdict: null });
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    const score = scoreVerdicts(pairs);
    const failed = pairs.filter((p) => p.verdict === null).length;
    const rubric = readProfileDoc('rubric').trim().length > 0;
    writeFileSync(join(dir, 'last-score.json'), `${JSON.stringify({ ...score, failed, rubric, model: opts.model ?? (opts.quick ? 'quick' : 'default'), at: new Date().toISOString() }, null, 2)}\n`);
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    console.log(`${pc.green(`${score.n} jobs`)}: exact ${pc.bold(pct(score.exact))}, within one ${pct(score.withinOne)}, bias ${score.bias >= 0 ? '+' : ''}${score.bias.toFixed(2)} (+ = judge too generous)${failed ? pc.yellow(`, ${failed} judge call(s) failed`) : ''}`);
    for (const [verdict, s] of Object.entries(score.spread)) console.log(dim(`  ${verdict}: scores ${s.min}-${s.max}, median ${s.median} (n=${s.n})`));
    if (firstError) console.log(pc.yellow(`first error: ${firstError.slice(0, 200)}`));
    if (rubric) console.log(dim('A rubric is in play: if it was written from these same ratings, the numbers are optimistic. Rate a fresh batch to test it.'));
    const byJob = new Map(set.map((r) => [`${r.source}:${r.external_id}`, r]));
    for (const w of score.worst.slice(0, 8)) console.log(`  you ${w.rating} / judge ${w.verdict}  ${byJob.get(w.job)?.title} @ ${byJob.get(w.job)?.company}`);
  });

/* ------------------------------------------------------------------ *
 * watch (local 15-minute loop)
 * ------------------------------------------------------------------ */
program
  .command('watch')
  .description('Scan every N minutes, judge new postings, and optionally publish the fresh snapshot')
  .option('--interval <minutes>', 'minutes between cycles', '15')
  .option('--publish', 'commit and push the snapshot when it changes (keeps the hosted board aligned)')
  .option('--once', 'run one cycle then exit')
  .action(async (opts: { interval: string; publish?: boolean; once?: boolean }) => {
    await watchJobs({ interval: opts.interval, publish: Boolean(opts.publish), once: Boolean(opts.once) });
  });

/* ------------------------------------------------------------------ *
 * ui (web)
 * ------------------------------------------------------------------ */
program
  .command('ui')
  .description('Start the local minimalist React frontend and API server')
  .option('-p, --port <port>', 'Port to listen on', '3333')
  .action((opts: { port: string }) => {
    startWebServer(parseInt(opts.port, 10) || 3333);
  });

/* ------------------------------------------------------------------ *
 * status
 * ------------------------------------------------------------------ */
program
  .command('status')
  .description('Show local database status')
  .action(() => {
    const jobs = countJobs();
    const config = loadConfig();
    console.log(pc.bold('JobHopper'));
    console.log(`  Database   : ${dim(getPaths().db)}`);
    console.log(`  Jobs stored: ${jobs}`);
    console.log(`  API key    : ${hasApiKey(config) ? pc.green('set') : pc.red('NOT SET')}`);
    console.log(`  Provider   : ${config.judgeProvider}`);
    console.log(`  Full model : ${config.model}`);
    console.log(`  Quick model: ${config.quickModel}`);
    console.log(`  Profile    : ${dim(join(getPaths().profileDir))}`);
  });

/* ------------------------------------------------------------------ *
 * welcome / guide
 * ------------------------------------------------------------------ */
program
  .command('welcome')
  .description('Print a quick getting-started guide')
  .action(() => {
    console.log(`${pc.bold('Welcome to jobhopper — local-first EU job search.')}

Your data stays on this machine. Nothing is uploaded to a middleman.

Quick start:
  1. jobhopper config set-deepseek-key <your_key>   (or set-openrouter-key)
  2. jobhopper profile import-cv /path/to/cv.pdf
  3. jobhopper profile set preferences          (paste preferences; Ctrl-D to send)
  4. jobhopper scan                              (fetch jobs from Dutch/EU boards)
  5. jobhopper search fullstack --country Netherlands
  6. jobhopper judge 1 --quick                  (judge job id 1 against your profile)
  7. jobhopper export netherlands-roles         (clickable HTML dashboard)

See 'jobhopper guide' for the full command reference.`);
  });

program
  .command('guide')
  .description('Show the full command reference')
  .action(() => {
    console.log(`${pc.bold('jobhopper guide')}

Commands:
  config set-openrouter-key [key]    set OpenRouter API key (local)
  config set-deepseek-key [key]      set DeepSeek direct API key (local)
  config set-provider <p>            auto | openrouter | deepseek
  config set-model <id>              set OpenRouter full-judgment model
  config set-quick-model <id>        set OpenRouter quick-judgment model
  config set-deepseek-model <id>     set DeepSeek full-judgment model
  config set-deepseek-quick-model <id> set DeepSeek quick-judgment model
  config show                        show config (keys masked)
  profile doctor                     check profile consistency
  profile import-cv <pdf>            extract CV text locally from a PDF
  profile set <name> [file]          set a profile doc (preferences/constraints/background)
  profile show / get <name>          view stored profile docs
  companies list                     list configured boards
  scan [-c <name>] [-a] [--no-judge] fetch postings from configured boards (IT/ES/NL only, <=30d)
  cleanup                            purge stored jobs outside IT/ES/NL or older than 30 days
  search <words> [filters]           full-text search local DB
  list [filters]                     list jobs
  judge <id> | --tab <t> | --all     judge postings against your profile (OpenRouter/DeepSeek)
  judgments [--verdict <v>]          list stored verdicts
  tab create/list/add/get/rm         manage shortlists
  export [tab] [-o out.html]         build a clickable HTML dashboard
  cv render | cv tailor <id>         render or tailor your CV from profile/cv.json
  status                             show DB / config status

Common filters: --country <name> --remote --contract --unjudged --limit <n>`);
  });


// ---------- cv: render and tailor from profile/cv.json ----------

const cvPath = () => join(getPaths().profileDir, 'cv.json');

function loadCv() {
  const file = cvPath();
  if (!existsSync(file)) throw new Error(`No CV found at ${file}. Write your structured CV there first.`);
  const { doc, errors } = parseCv(readFileSync(file, 'utf8'));
  if (errors.length) throw new Error(`Invalid ${file}:\n  - ${errors.join('\n  - ')}`);
  return doc;
}

function writeCvPdf(bytes: Uint8Array, target: string): void {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
}

function reportCvCheck(doc: ReturnType<typeof loadCv>, rendered: string): void {
  const check = checkFacts(rendered, doc);
  for (const warning of check.warnings) console.log(pc.yellow('warn: ') + warning);
  if (!check.ok) {
    for (const error of check.errors) console.error(pc.red('fact check: ') + error);
    throw new Error('CV failed the fact check, refusing to write it');
  }
}

const cv = program.command('cv').description('Render and tailor your CV from profile/cv.json');

cv.command('render')
  .description('Render profile/cv.json to a one-page PDF')
  .option('-o, --out <path>', 'output PDF path')
  .action(async (opts: { out?: string }) => {
    const doc = loadCv();
    const result = await renderCvPdf(doc);
    const target = opts.out ?? join(getPaths().profileDir, 'cv.pdf');
    reportCvCheck(doc, result.text);
    writeCvPdf(result.bytes, target);
    console.log(pc.green('Wrote ') + target);
    if (result.dropped.length) console.log(dim(`trimmed ${result.dropped.length} bullet(s) to fit one page`));
  });

cv.command('tailor <id>')
  .description('Tailor the CV to a stored posting and render it next to the job')
  .option('-o, --out <dir>', 'output directory')
  .option('-m, --model <id>', 'model id override for the active provider')
  .action(async (id: string, opts: { out?: string; model?: string }) => {
    const job = getJob(Number(id));
    if (!job) throw new Error(`No job with id ${id}. Try \`jobhopper list\`.`);
    const doc = loadCv();
    const tailored = await tailorCv(
      {
        company: job.company,
        title: job.title,
        location: job.location,
        description: job.description,
        url: job.url,
      },
      doc,
      { model: opts.model },
    );
    const result = await renderCvPdf(doc, tailored.plan);
    const dir =
      opts.out ?? join(getPaths().root, 'applications', artifactStem(job.source, job.external_id, job.company, job.title));
    const pdfPath = join(dir, 'cv.pdf');
    reportCvCheck(doc, result.text);
    writeCvPdf(result.bytes, pdfPath);
    writeFileSync(
      join(dir, 'plan.json'),
      JSON.stringify(
        {
          job: { id: job.id, source: job.source, external_id: job.external_id, company: job.company, title: job.title },
          model: tailored.model,
          rationale: tailored.rationale,
          plan: tailored.plan,
        },
        null,
        2,
      ) + '\n',
    );

    for (const rejected of tailored.warnings) console.log(pc.yellow('rejected: ') + rejected);
    for (const fixed of tailored.fixes) console.log(dim('fixed: ' + fixed));
    console.log(pc.green('Wrote ') + pdfPath);
    if (tailored.rationale) console.log(dim('angle: ' + tailored.rationale));
    if (tailored.keywords.length) console.log(dim('keywords: ' + tailored.keywords.join(', ')));
    if (result.dropped.length) console.log(dim(`trimmed ${result.dropped.length} bullet(s) to fit one page`));
  });


// ---------- cv letter + apply ----------

/** Per-application answers. A malformed file is a hard error: skipping it would
 * submit a form with required answers silently blank. */
function readAnswers(dir: string): Array<{ match: string; answer: string }> {
  const file = join(dir, 'answers.json');
  if (!existsSync(file)) return [];
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
    questions?: Array<{ match?: string; answer?: string }>;
  };
  const questions = parsed.questions ?? [];
  if (questions.some((q) => !q.match || !q.answer)) {
    throw new Error(`${file}: every question needs a match and an answer.`);
  }
  return questions as Array<{ match: string; answer: string }>;
}

async function askVerificationCode(): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(pc.bold('Verification code from your email: '));
  } finally {
    rl.close();
  }
}

cv.command('lint')
  .description('Flag boilerplate words and constructions in profile/cv.json (summary and every bullet)')
  .action(() => {
    const findings = lintCvDocument(loadCv());
    for (const f of findings) console.log(`${pc.yellow(f.where)}: ${f.issues.join(', ')}`);
    console.log(findings.length ? `${findings.length} place(s) to reword.` : pc.green('No boilerplate found.'));
  });

cv.command('letter <id>')
  .description('Write the cover letter for a stored posting next to its tailored CV')
  .option('-o, --out <dir>', 'output directory')
  .option('-m, --model <id>', 'model id override for the active provider')
  .action(async (id: string, opts: { out?: string; model?: string }) => {
    const job = getJob(Number(id));
    if (!job) throw new Error(`No job with id ${id}. Try \`jobhopper list\`.`);
    const doc = loadCv();
    const dir = opts.out ?? artifactDir(job);
    const plan = readPlan(dir);
    if (!plan) throw new Error(`No tailoring plan in ${dir}. Run \`jobhopper cv tailor ${id}\` first.`);

    const letter = await writeCoverLetter(
      { company: job.company, title: job.title, location: job.location, description: job.description, url: job.url },
      doc,
      plan,
      { model: opts.model },
    );
    for (const fixed of letter.fixes) console.log(dim('fixed: ' + fixed));
    for (const problem of letter.errors) console.log(pc.yellow('letter: ') + problem);

    const styleIssues = lintLetter([letter.salutation, ...letter.paragraphs].join(' '));
    for (const issue of new Set(styleIssues)) console.log(pc.yellow('style: ') + issue);

    const rendered = await renderLetterPdf(doc, letter);
    // The letter prints its own date; that year is not a CV claim.
    const body = rendered.text.split(rendered.date).join(' ');
    const check = checkFacts(body, doc, { requireEmployers: false });
    for (const warning of check.warnings) console.log(pc.yellow('warn: ') + warning);
    if (!check.ok) {
      for (const error of check.errors) console.error(pc.red('fact check: ') + error);
      throw new Error('cover letter failed the fact check, refusing to write it');
    }

    writeCvPdf(rendered.bytes, join(dir, 'letter.pdf'));
    writeFileSync(
      join(dir, 'letter.txt'),
      [letter.salutation, ...letter.paragraphs, letter.signoff, doc.name].join('\n\n') + '\n',
    );
    console.log(pc.green('Wrote ') + join(dir, 'letter.pdf'));
  });

program
  .command('apply <id>')
  .description('Fill the application form for a stored posting (Greenhouse, Ashby and Lever supported)')
  .option('--submit', 'click Submit, prompting for the emailed code when asked')
  .option('--review', 'fill, then leave the window open for you to review and submit yourself')
  .option('--headed', 'show the browser window')
  .option('--browser <path>', 'browser executable')
  .option('-o, --out <dir>', 'artifacts directory')
  .action(async (id: string, opts: { submit?: boolean; review?: boolean; headed?: boolean; browser?: string; out?: string }) => {
    const job = getJob(Number(id));
    if (!job) throw new Error(`No job with id ${id}. Try \`jobhopper list\`.`);

    const doc = loadCv();
    const { applicant: base, errors } = loadApplicant();
    if (errors.length) throw new Error(errors.join('\n'));

    const dir = opts.out ?? artifactDir(job);
    // Board-specific answers are per application, not per person: "what appeals
    // to you about this job" cannot live in a static profile. They sit next to
    // plan.json so a bad answer is inspectable and diffable like the rest.
    const answersFile = join(dir, 'answers.json');
    const applicant = {
      ...base,
      questions: [...questionsFor(base, job.location), ...readAnswers(dir)],
    };
    const cvPath = join(dir, 'cv.pdf');
    if (!existsSync(cvPath)) throw new Error(`No tailored CV in ${dir}. Run \`jobhopper cv tailor ${id}\` first.`);
    const letterPath = existsSync(join(dir, 'letter.pdf')) ? join(dir, 'letter.pdf') : undefined;

    const ats = resolveAts(job.url, job.source);
    if (!ats) throw new Error(`Could not tell which ATS ${job.url} uses.`);
    if (!SUPPORTED.includes(ats)) {
      throw new Error(`${ats} is detected but has no adapter yet. Supported: ${SUPPORTED.join(', ')}.`);
    }

    const submit = Boolean(opts.submit);
    const review = Boolean(opts.review);
    if (review && submit) throw new Error('--review and --submit are mutually exclusive: review mode never clicks Submit.');
    const headed = review || Boolean(opts.headed);
    console.log(pc.bold(`${job.company} · ${job.title}`));
    console.log(
      dim(
        `ats: ${ats}  ·  artifacts: ${dir}  ·  ${
          submit ? 'will submit' : review ? 'fill, then you review and submit' : 'fill only'
        }`,
      ),
    );
    if (review) {
      console.log(pc.bold('A browser window opens with the form filled.'));
      console.log(dim('Check every field, then click Submit Application yourself. Close the window when you are done.'));
    }

    const context = {
      url: job.url,
      doc,
      applicant,
      cvPath,
      letterPath,
      browserPath: resolveBrowser(opts.browser),
      headless: !headed,
      submit,
      review,
      outDir: dir,
      askCode: submit && process.stdin.isTTY ? askVerificationCode : undefined,
    };
    const filler = fillerFor(ats);
    const result = await filler(context);

    console.log(pc.green('filled: ') + result.filled.join(', '));
    if (result.missing.length) console.log(pc.yellow('left blank: ') + result.missing.join(', '));
    console.log(dim('screenshot: ' + result.screenshot));

    // Only a confirmed submission counts: a form left open, or one the reviewer
    // closed, must not show up in the dashboard as applied.
    if (result.submitted) {
      setJobApplied(job.source, job.external_id, new Date().toISOString());
      console.log(dim('recorded as applied in the local database'));
    }

    if (review) {
      if (result.submitted) console.log(pc.green('submitted: ') + result.confirmation);
      else console.log(pc.yellow('not submitted: ') + (result.confirmation ?? 'no confirmation'));
    } else if (!submit) {
      console.log(dim('form not submitted. Re-run with --review to finish it yourself, or --submit to send it.'));
    } else if (result.submitted) {
      console.log(pc.green('submitted: ') + result.confirmation);
    } else if (result.needsCode) {
      console.log(
        pc.yellow('Submission needs the emailed security code. ') +
          'Re-run with --submit from an interactive terminal to enter it, or finish in a browser.',
      );
    } else {
      console.log(pc.yellow('No confirmation detected. ') + 'Check ' + result.screenshot);
    }
  });

program.parseAsync().then(() => closeDb()).catch((err) => {
  console.error(pc.red(String(err?.message ?? err)));
  // A failed command must fail the process, otherwise CI steps report success
  // while doing nothing (e.g. judging a tab that no longer exists).
  process.exitCode = 1;
});