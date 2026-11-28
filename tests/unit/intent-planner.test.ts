import { test, describe } from 'node:test';
import assert from 'node:assert';
import { LanguageDetector } from '@deskpilot/voice-engine';
import { MissionPlanner } from '../../apps/api/src/planner.js';
import { AppState } from '../../apps/api/src/state.js';

describe('Language Engine & Mission Planner Tests', () => {
  const state = new AppState();
  const planner = new MissionPlanner(state);

  test('should detect Hinglish and normalize action target', () => {
    const text = 'VS Code open karo';
    const lang = LanguageDetector.detect(text);
    assert.strictEqual(lang, 'hinglish');

    const normalized = LanguageDetector.normalizeIntent(text);
    assert.strictEqual(normalized.normalizedAction, 'launch');
    assert.strictEqual(normalized.target.toLowerCase(), 'vs code');
  });

  test('should plan multi-step mission for "VS Code open karo" with project folder', async () => {
    const plan = await planner.plan('VS Code open karo');

    assert.ok(plan.steps.length >= 2);
    assert.strictEqual(plan.steps[0]?.toolId, 'windows.discover_apps');
    assert.strictEqual(plan.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(plan.steps[1]?.parameters.appNameOrPath, 'code');
    assert.ok(Array.isArray(plan.steps[1]?.parameters.args));
    assert.ok(plan.steps[1]?.parameters.args.length > 0);
    assert.ok(plan.steps[1]?.dependencies.includes('step_discover'));
  });

  test('should plan project folder launch when user says "mera project open karo" or "folder open karo"', async () => {
    const plan1 = await planner.plan('Trinax, mera project open karo');
    assert.strictEqual(plan1.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(plan1.steps[1]?.parameters.appNameOrPath, 'code');
    assert.ok(plan1.steps[1]?.parameters.args.length > 0);

    const plan2 = await planner.plan('Trinex, folder open karo');
    assert.strictEqual(plan2.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(plan2.steps[1]?.parameters.appNameOrPath, 'code');
  });

  test('should plan web navigation for "well found open karo" and web services', async () => {
    const wellfoundPlan = await planner.plan('Trinex, well found open karo');
    assert.strictEqual(wellfoundPlan.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(wellfoundPlan.steps[0]?.parameters.appNameOrPath, 'https://wellfound.com');

    const chatgptPlan = await planner.plan('chatgpt open karo');
    assert.strictEqual(chatgptPlan.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(chatgptPlan.steps[0]?.parameters.appNameOrPath, 'https://chatgpt.com');
  });

  test('should plan secret generation for "JWT secret generate karke env file mein save karo"', async () => {
    const plan = await planner.plan('JWT secret generate karke env file mein save karo');

    assert.strictEqual(plan.overallRiskLevel, 'MEDIUM');
    assert.strictEqual(plan.steps[0]?.toolId, 'security.generate_secret');
  });

  test('should plan job search and auto-apply on Wellfound', async () => {
    const plan = await planner.plan('Trinex, Wellfound par frontend developer job search karo aur auto apply karo');

    assert.strictEqual(plan.overallRiskLevel, 'HIGH');
    assert.strictEqual(plan.steps.length, 2);
    assert.strictEqual(plan.steps[0]?.toolId, 'browser.search_jobs');
    assert.strictEqual(plan.steps[0]?.parameters.platform, 'wellfound');
    assert.match(plan.steps[0]?.parameters.roleQuery, /frontend/i);

    assert.strictEqual(plan.steps[1]?.toolId, 'browser.auto_apply_job');
    assert.strictEqual(plan.steps[1]?.riskLevel, 'HIGH');
    assert.ok(plan.steps[1]?.dependencies.includes('step_job_search'));
  });

  test('should plan job search on LinkedIn', async () => {
    const plan = await planner.plan('Trinex, LinkedIn par react developer job search karo');

    assert.strictEqual(plan.steps[0]?.toolId, 'browser.search_jobs');
    assert.strictEqual(plan.steps[0]?.parameters.platform, 'linkedin');
    assert.match(plan.steps[0]?.parameters.roleQuery, /react/i);
  });

  test('should plan universal web button click interaction', async () => {
    const plan = await planner.plan('Trinex, Apply button par click karo');

    assert.strictEqual(plan.steps[0]?.toolId, 'browser.interact');
    assert.strictEqual(plan.steps[0]?.parameters.action, 'click');
    assert.match(plan.steps[0]?.parameters.target, /apply/i);
  });

  test('should plan windows.open_folder for "mera es project ka folder open karo"', async () => {
    const plan = await planner.plan('Trinex, mera es project ka folder open karo');

    assert.strictEqual(plan.steps[0]?.toolId, 'windows.open_folder');
    assert.strictEqual(plan.steps[0]?.parameters.inVsCode, false);
    assert.ok(
      typeof plan.steps[0]?.parameters.folderPath === 'string' &&
        (plan.steps[0].parameters.folderPath.includes('TRINEX') ||
          plan.steps[0].parameters.folderPath.includes('DESKPILOT AI'))
    );
  });

  test('should plan market demand analysis for "pura project read karo aur batao market demand par kya add karna chahiye"', async () => {
    const plan = await planner.plan('Trinex, pura project read karo aur batao market demand par kya add karna chahiye');

    assert.strictEqual(plan.steps[0]?.toolId, 'architect.analyze_market_demand');
    assert.strictEqual(plan.overallRiskLevel, 'LOW');
  });

  test('should plan autonomous project evolution for "project me market demand features add karo"', async () => {
    const plan = await planner.plan('Trinex, project me market demand features add karo');

    assert.strictEqual(plan.steps[0]?.toolId, 'architect.analyze_market_demand');
    assert.strictEqual(plan.steps[1]?.toolId, 'architect.evolve_project');
    assert.strictEqual(plan.steps[1]?.riskLevel, 'MEDIUM');
  });

  test('BrowserController safely resolves web apps and prevents ENOENT injection', async () => {
    const { BrowserController } = await import('../../agents/browser-agent/src/browser-controller.js');
    const controller = new BrowserController();

    assert.strictEqual(controller.resolveSafeWebUrl('well found'), 'https://wellfound.com');
    assert.strictEqual(controller.resolveSafeWebUrl('wellfound'), 'https://wellfound.com');
    assert.strictEqual(controller.resolveSafeWebUrl('linkedin'), 'https://www.linkedin.com');
    assert.strictEqual(controller.resolveSafeWebUrl('github.com'), 'https://github.com');
    assert.strictEqual(controller.resolveSafeWebUrl('https://custom.site/api'), 'https://custom.site/api');
    assert.ok(controller.resolveSafeWebUrl('search react jobs').startsWith('https://www.google.com/search?q='));
  });

  test('should NOT falsely route words containing "x" (e.g. excel, text) to x.com', async () => {
    const excelPlan = await planner.plan('Excel open karo');
    assert.strictEqual(excelPlan.steps[1]?.toolId, 'windows.launch_app');
    assert.notStrictEqual(excelPlan.steps[0]?.parameters.appNameOrPath, 'https://x.com');

    const xPlan = await planner.plan('open x');
    assert.strictEqual(xPlan.steps[0]?.parameters.appNameOrPath, 'https://x.com');
  });

  test('should plan parallel multi-target launch for compound commands ("open notepad and chrome", "youtube aur github kholo")', async () => {
    const compoundApps = await planner.plan('Trinex, open notepad and chrome');
    assert.strictEqual(compoundApps.steps.length, 2);
    assert.strictEqual(compoundApps.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(compoundApps.steps[0]?.parameters.appNameOrPath, 'Notepad');
    assert.strictEqual(compoundApps.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(compoundApps.steps[1]?.parameters.appNameOrPath, 'chrome');
    assert.deepStrictEqual(compoundApps.steps[0]?.dependencies, []);
    assert.deepStrictEqual(compoundApps.steps[1]?.dependencies, []);

    const compoundSites = await planner.plan('Trinex, youtube aur github kholo');
    assert.strictEqual(compoundSites.steps.length, 2);
    assert.strictEqual(compoundSites.steps[0]?.parameters.appNameOrPath, 'https://www.youtube.com');
    assert.strictEqual(compoundSites.steps[1]?.parameters.appNameOrPath, 'https://github.com');
  });

  test('should NOT attempt to launch bare action verb like "open" or "open karo"', async () => {
    const barePlan = await planner.plan('open');
    assert.notStrictEqual(barePlan.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(barePlan.steps[0]?.toolId, 'windows.discover_apps');

    const bareHinglish = await planner.plan('open karo');
    assert.ok(bareHinglish.steps.every((s) => s.toolId !== 'windows.launch_app'));
  });

  test('should open social sites, web apps in Chrome, and handle STT wake-word mishearings', async () => {
    const insta = await planner.plan('Run Instagram');
    assert.strictEqual(insta.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(insta.steps[0]?.parameters.appNameOrPath, 'https://www.instagram.com');

    const fb = await planner.plan('run facebook');
    assert.strictEqual(fb.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(fb.steps[0]?.parameters.appNameOrPath, 'https://www.facebook.com');

    const instaChrome = await planner.plan('open instagram from chrome');
    assert.strictEqual(instaChrome.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(instaChrome.steps[0]?.parameters.appNameOrPath, 'chrome');
    assert.deepStrictEqual(instaChrome.steps[0]?.parameters.args, ['https://www.instagram.com']);

    const sttDrift = await planner.plan('hair trimex open Instagram');
    assert.strictEqual(sttDrift.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(sttDrift.steps[0]?.parameters.appNameOrPath, 'https://www.instagram.com');

    const customChromeSite = await planner.plan('open perplexity from chrome');
    assert.strictEqual(customChromeSite.steps[0]?.parameters.appNameOrPath, 'chrome');
    assert.deepStrictEqual(customChromeSite.steps[0]?.parameters.args, ['https://www.perplexity.ai']);

    const amazonFlipkart = await planner.plan('Trinex open amazon and flipkart');
    assert.strictEqual(amazonFlipkart.steps.length, 2);
    assert.strictEqual(amazonFlipkart.steps[0]?.parameters.appNameOrPath, 'https://www.amazon.in');
    assert.strictEqual(amazonFlipkart.steps[1]?.parameters.appNameOrPath, 'https://www.flipkart.com');
  });

  test('should plan launch for "ms word" and "open ms word"', async () => {
    const bareWord = await planner.plan('ms word');
    assert.strictEqual(bareWord.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(bareWord.steps[1]?.parameters.appNameOrPath, 'ms word');

    const openWord = await planner.plan('open ms word');
    assert.strictEqual(openWord.steps[1]?.toolId, 'windows.launch_app');
    assert.ok(String(openWord.steps[1]?.parameters.appNameOrPath).toLowerCase().includes('word'));
  });
});
