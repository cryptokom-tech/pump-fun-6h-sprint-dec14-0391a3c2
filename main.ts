// Entry point: wire the selective launch sniper into the replay harness.
import { runBot } from './vendor/makefun-bot.ts';
import { createSniperBot } from './strategy.ts';

await runBot(createSniperBot());
