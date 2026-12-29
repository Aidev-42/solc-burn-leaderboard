# SOLC Burn Leaderboard

Which wallets have burned $SOLC on Solana mainnet, checked transaction by transaction. A small website and server, no database, no dependencies.

![The page: one flame for each of the first wallets](docs/preview.jpg)

The tallest flame in the middle is the first wallet, the others stand left and right of it. The picture shows 58 of about 3,260 burns.

- **Reading is free and open.** No account, no wallet.
- **A public name is optional.** You sign a short message to prove the address is yours. The site never asks for a transaction and has no burn button.
- **It says what it knows.** The page shows which slots are covered, when it was updated and how much burned $SOLC is still missing from the list. When the node does not answer, it says "Data unavailable".

Unofficial community project. It is separate from the game Classic City, and burning changes nothing in the game.

Token: `9Dhqtqn6CbMobNBcEZVDD6MUNJjsxdx4RNrtKWAUSoLC`, the mint named on [solanaclassic.io](https://solanaclassic.io). It belongs to the Token-2022 program and has 6 decimals.

## Start it

You need [Node.js 22](https://nodejs.org) or newer. There is nothing to install. In PowerShell:

```powershell
git clone https://github.com/Aidev-42/solc-burn-leaderboard
cd solc-burn-leaderboard
npm.cmd run check
npm.cmd start
```

Then open http://localhost:8787. `check` asks the node about ten questions: is it the right token, how much is burned in total, and do three known burns look as expected.

Without this project, the total can be read with one command (what was made minus what is left):

```powershell
$b = '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["9Dhqtqn6CbMobNBcEZVDD6MUNJjsxdx4RNrtKWAUSoLC",{"encoding":"jsonParsed","commitment":"finalized"}]}'
(Invoke-RestMethod https://api.mainnet-beta.solana.com -Method Post -ContentType application/json -Body $b).result.value | ConvertTo-Json -Depth 8
```

## Find the old burns

New burns are found by themselves. For the ones from before the first start there are two ways:

1. **A list of signatures (fast).** Open the [burns on Solscan](https://solscan.io/token/9Dhqtqn6CbMobNBcEZVDD6MUNJjsxdx4RNrtKWAUSoLC?activity_type=ACTIVITY_SPL_BURN&exclude_amount_zero=false&remove_spam=false#transfers), use Export CSV, and run `npm.cmd run import -- "C:\path\export.csv"`. The list is only a hint where to look: the server reads every transaction from the chain before it counts. A wrong or missing line cannot put a wrong number on the page, and a missing one shows up as missing SOLC. About 3,260 burns take 20 minutes on the public node.
2. **Walk through everything (slow).** `HISTORY=on` in `.env` reads every transaction of the token, more than a million, until nothing is missing. It goes on after a restart. On the public node this takes days, so use your own node address for it.

`npm.cmd run report` prints the interval, the number of burns and wallets, and links to three transactions.

## How it knows that nothing is missing

Nobody can make new SOLC, so the supply can only fall, and only through a burn.

| What the server sees | What it means |
| --- | --- |
| The supply is the same as before | There was no burn in between. No transaction has to be read |
| The supply fell | The transactions of that stretch are read until the burns add up to exactly that amount |
| The supply now, against the 1,000,000,000 at the start | How much the old burns must add up to |

The list is called complete only when every one of these sums fits, to the last 0.000001 SOLC.

## What counts

- `Burn` and `BurnChecked` of this mint, in successful and finalized transactions, on the top level and inside other programs. Several burns in one transaction are several entries, each with its own place in the transaction, so nothing is counted twice.
- A burn belongs to the **owner of the token account at that moment**. A delegate may sign and somebody else may pay the fee. If the owner changes inside the transaction, the server follows it. If the owner is not certain, the burn is "Unattributed" and has no place in the ranking.
- **Pools and programs have their own list.** An address without a private key whose account belongs to a program is not a person. Smart wallets (System Program or Swig) count as wallets. The program is looked up when the burn is found, not at the time of the burn.
- Not counted: tokens sent to a dead address, and failed transactions.

## Settings

Copy `.env.example` to `.env`. The most useful ones: `RPC_URL` (a node of your own is faster), `RPC_PER_SECOND`, and `DOMAIN`, which people read in the message they sign. Set it to the real domain before the site goes online. Keep the folder `data` on a disk that stays: the burns found and the names are in it.

## Put it online

Any place that runs Node.js 22 and keeps a folder works. On Railway: a service from this repository, a volume at `/data`, and the variables `DATA_DIR=/data`, `DOMAIN` (your domain) and, better than the public node, `RPC_URL`. The command is `npm start`, the health check `/health`.

## The code

| File | What it does |
| --- | --- |
| `src/parse.js` | Reads the burns and their owners out of a transaction |
| `src/sync.js` | Watches the supply, finds what is missing |
| `src/rpc.js` | Talks to the node, slowly enough |
| `src/store.js` | Keeps everything in plain files |
| `src/board.js` | The ranking and how complete it is |
| `src/names.js` | Public names: message, one-time nonce, 5 minutes, signature |
| `src/server.js` | The web server |
| `public` | The page. `fire.js` draws the flames on the graphics card, without one there are plain bars |
| `candidates` | Signatures to check |

`npm.cmd test` runs the tests against a pretend node that lives in the test folder. The site itself has no demo data.

## Licence

[MIT](LICENSE). The typefaces are Saira and JetBrains Mono, SIL Open Font License ([licence](public/FONT-LICENSE.txt)).
