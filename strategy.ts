// Selective launch sniper + paced probes for the Pump.fun 6H Paper Sprint.
//
// Idea: most fresh pump.fun launches die fast, but the ones that already hold
// real SOL in their first few trades — with almost no early buyers and a
// creator who is not dumping — sometimes run. This bot only buys those, banks
// the whole position at +25%, and never chases. A second, much smaller probe
// stream buys sane-looking launches that missed the main filter, purely to
// clear the competition's 20-distinct-coin guardrail, paced evenly across the
// 6h window so fees do not pile up early.
//
// Everything here is deterministic: no clock, no environment, no randomness.
// The same input stream always produces the same orders.

import type { Batch, BotState, OrderInput } from './vendor/makefun-bot.ts';
import { LAMPORTS_PER_SOL } from './vendor/makefun-bot.ts';

const SOL = LAMPORTS_PER_SOL;

// --- main-buy filter -------------------------------------------------------
const MAIN_MIN_RESERVE = 8n * SOL;
const MAIN_MAX_RESERVE = 25n * SOL;
const MAIN_MAX_BUYERS = 2;
const MAIN_MAX_CREATOR_BUY = SOL / 2n; // 0.5 SOL
const MAIN_STAKE = SOL / 5n; // 0.2 SOL nominal (the 1%-of-reserve cap binds first)

// --- exits -----------------------------------------------------------------
const TAKE_PROFIT_BPS = 12_500n; // sell whole position at +25% over cost
const MAX_HOLD_SLOTS = 30;

// --- probe stream (guardrail) ----------------------------------------------
const PROBE_TARGET_COINS = 25;
const WINDOW_SLOTS = 54_000; // ~6h at 400 ms/slot
const PROBE_MIN_RESERVE = 2n * SOL;
const PROBE_MAX_RESERVE = 50n * SOL;
const PROBE_MAX_BUYERS = 5;
const PROBE_MAX_CREATOR_BUY = 1n * SOL;
const PROBE_STAKE = SOL / 50n; // 0.02 SOL nominal
const PROBE_MIN_STAKE = SOL / 100n; // 0.01 SOL: the round-trip floor

const SLIPPAGE_BPS = 500;

interface Launch {
  creator: string;
  tradesSeen: number;
  buyers: Set<string>;
  creatorBuyLamports: bigint;
  creatorSold: boolean;
  decided: boolean; // a buy order was already sent for this mint
  bought: boolean;
  buySlot: number; // slot the position was first seen held
}

export function createSniperBot() {
  const launches = new Map<string, Launch>();
  const boughtMints = new Set<string>();
  let firstSlot = -1;

  function launchFor(mint: string, creator: string): Launch {
    let launch = launches.get(mint);
    if (launch === undefined) {
      launch = {
        creator,
        tradesSeen: 0,
        buyers: new Set<string>(),
        creatorBuyLamports: 0n,
        creatorSold: false,
        decided: false,
        bought: false,
        buySlot: -1,
      };
      launches.set(mint, launch);
    }
    return launch;
  }

  /** Mark value of a holding in lamports, priced off virtual reserves. */
  function markValue(state: BotState, mint: string, tokens: bigint): bigint | null {
    const curve = state.curves.get(mint);
    if (curve === undefined) return null;
    if (curve.virtual_token_reserves <= 0n) return null;
    return (tokens * curve.virtual_quote_reserves) / curve.virtual_token_reserves;
  }

  function hasPendingSell(state: BotState, mint: string): boolean {
    for (const pending of state.pending.values()) {
      if (pending.order.side === 'sell' && pending.order.mint === mint) return true;
    }
    return false;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      if (firstSlot < 0) firstSlot = batch.slot;
      const orders: OrderInput[] = [];
      const txFee = state.txFeeLamports();
      let spentThisBatch = 0n;
      let buysThisBatch = 0;

      // --- fold this batch's events into per-launch stats ------------------
      for (const event of batch.events) {
        if (event.event === 'CreateEvent') {
          launchFor(event.mint, event.creator);
        } else if (event.event === 'TradeEvent') {
          const launch = launchFor(event.mint, event.creator);
          launch.tradesSeen += 1;
          if (event.user === launch.creator) {
            if (event.is_buy) {
              launch.creatorBuyLamports += BigInt(event.sol_amount);
            } else {
              launch.creatorSold = true;
            }
          } else if (event.is_buy) {
            launch.buyers.add(event.user);
          }
        }
      }

      // --- exits: TP, max hold, creator sell -------------------------------
      for (const [mint, holding] of state.positions) {
        const launch = launches.get(mint);
        if (launch !== undefined && launch.buySlot < 0) launch.buySlot = batch.slot;
        if (hasPendingSell(state, mint)) continue;
        const value = markValue(state, mint, holding.token_amount);
        if (value === null) continue;
        const cost = holding.cost_lamports;
        const tookProfit = (value * 10_000n) / cost >= TAKE_PROFIT_BPS;
        const heldTooLong =
          launch !== undefined && launch.buySlot >= 0 && batch.slot - launch.buySlot >= MAX_HOLD_SLOTS;
        const creatorDumped = launch !== undefined && launch.creatorSold;
        if (tookProfit || heldTooLong || creatorDumped) {
          orders.push({
            side: 'sell',
            mint,
            token_amount: holding.token_amount,
            max_slippage_bps: SLIPPAGE_BPS,
          });
        }
      }

      // --- entries: only launches still inside their first 3 trades --------
      const elapsed = batch.slot - firstSlot;
      const paceTarget = Math.min(
        PROBE_TARGET_COINS,
        Math.floor((PROBE_TARGET_COINS * elapsed) / WINDOW_SLOTS),
      );
      const maxOpen = state.hello.caps.max_open_positions;

      for (const [mint, curve] of state.curves) {
        if (curve.complete) continue;
        const launch = launches.get(mint);
        if (launch === undefined || launch.decided || launch.bought) continue;
        if (launch.tradesSeen < 1 || launch.tradesSeen > 3) continue;
        if (state.committedPositionCount() + buysThisBatch >= maxOpen) break;

        const reserve = curve.real_quote_reserves;
        const cap = state.maxBuyLamports(mint);
        if (cap <= 0n) continue;

        const sane =
          !launch.creatorSold && launch.creatorBuyLamports <= PROBE_MAX_CREATOR_BUY;
        const mainShape =
          reserve >= MAIN_MIN_RESERVE &&
          reserve <= MAIN_MAX_RESERVE &&
          launch.buyers.size <= MAIN_MAX_BUYERS &&
          launch.creatorBuyLamports <= MAIN_MAX_CREATOR_BUY &&
          !launch.creatorSold;

        let stake = 0n;
        if (mainShape) {
          stake = MAIN_STAKE < cap ? MAIN_STAKE : cap;
        } else if (
          sane &&
          reserve >= PROBE_MIN_RESERVE &&
          reserve <= PROBE_MAX_RESERVE &&
          launch.buyers.size <= PROBE_MAX_BUYERS &&
          boughtMints.size < paceTarget
        ) {
          stake = PROBE_STAKE < cap ? PROBE_STAKE : cap;
          if (stake < PROBE_MIN_STAKE) continue;
        } else {
          continue;
        }

        const free = state.freeCashLamports() - spentThisBatch;
        if (free < stake + txFee) continue;

        orders.push({
          side: 'buy',
          mint,
          quote_lamports: stake,
          max_slippage_bps: SLIPPAGE_BPS,
        });
        launch.decided = true;
        launch.bought = true;
        boughtMints.add(mint);
        spentThisBatch += stake + txFee;
        buysThisBatch += 1;
      }

      return orders;
    },
  };
}
