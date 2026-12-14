# Pump.fun 6H Paper Sprint bot (Dec 14)

[![make.fun](https://make.fun/badge/competition/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)](https://make.fun/c/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![make.fun](https://make.fun/badge/entrant/cryptokom-tech)](https://make.fun/u/cryptokom-tech)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A deterministic paper-trading bot for make.fun's
[Pump.fun 6H Paper Sprint (Dec 14)](https://make.fun/c/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2):
a selective launch sniper that only buys fresh launches already holding
8–25 SOL of real reserve with almost no early buyers and a creator who has
not sold, banks the whole position at +25%, and paces small probe buys to
clear the 20-coin guardrail. See [STRATEGY.md](STRATEGY.md) for the full
design and its honest limits.

Paper money only — no real funds are traded.

## Run

```sh
node main.ts
```

`main.ts` speaks `agent-fun/replay/v2` on stdin/stdout via the kit's shim in
`vendor/makefun-bot.ts`. It needs no dependencies and no build step.
