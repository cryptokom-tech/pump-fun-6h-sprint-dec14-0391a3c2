# Strategy: selective launch sniper + paced probes

## The entry rule (main buys)

A fresh launch earns a 0.2 SOL buy only if, inside its first three trades:

- its real SOL reserve already sits between **8 and 25 SOL**;
- at most **2 distinct non-creator buyers** have traded it so far;
- the creator has bought at most **0.5 SOL** in total;
- the creator has **never sold**.

The stake is capped at 1% of the launch's real reserve (the harness cap), so on
an 8 SOL launch the real stake is 0.08 SOL, not 0.2. At most 5 positions are
open at once; buys decided in the same batch count against that cap themselves.

## Exits

- **Take profit:** sell the whole position when its mark value (tokens priced
  off the curve's virtual reserves) reaches **+25%** over cost.
- **Max hold:** sell after **30 slots** regardless of price.
- **Creator sell:** sell at once if the creator sells any amount.
- No stop loss: a launch that dips is held until the hold expires or the
  creator sells, because cutting early on this data threw away the runners
  that pay for the losers.

## Probes (the guardrail)

The competition needs round trips of at least 0.01 SOL on at least 20 distinct
coins. Probes are 0.02 SOL buys (sized down to the 1% reserve cap, never below
0.01 SOL) on fresh launches that missed the main filter but still look sane
(2–50 SOL real reserve, at most 5 early buyers, creator bought at most 1 SOL,
no creator sale). They use the same exits as main buys.

Probes are **paced**: the bot only starts a new coin while its distinct-coin
count is below `min(25, floor(25 * elapsed_slots / 54000))`, so it reaches 25
coins gradually over the 6h window instead of spraying probes at everything
in the first minutes and bleeding fees.

## Honest limits

- This is a positive-shaped lottery ticket, not a forecast. The dev window is
  one sample of coins; the final window is a fresh 6h of launches. The design
  was chosen because it measured best on the dev window, and a stress test
  (rebuilt copies of the same bot) shows how much of that score leans on this
  window's particular coins.
- Most of the gain comes from a handful of runners; without the top 3 coins
  the dev score is much smaller. Expect high variance.
- The bot never reads the clock, the environment, or randomness, so its two
  grading runs produce identical action logs.
