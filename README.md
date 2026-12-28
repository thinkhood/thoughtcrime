# Thoughtcrime

**A discussion forum with no application server: posts live in Gno.land realms, the app has no way to edit or delete them, and its logic can be upgraded only behind a public 72-hour timelock.**

> *Decentralized discussion beyond centralized control.*

Threads, replies, votes, tips, nicknames and tags are stored in Gno realms. Anyone can read the forum in GnoWeb or in the web app without a wallet or tokens. Anyone with a Gno.land address can write with a signed transaction. The project runs no backend or database of its own.

| | |
|---|---|
| **Web app** | https://thinkhood.github.io/thoughtcrime/ |
| **Live on mainnet (GnoWeb)** | https://gno.land/r/nym-thoughtcrime001/tc/v1 |
| **Demo video** | https://thoughtcrime.protonpages.com/throughtcrime.mp4 |
| **Source** | https://github.com/thinkhood/thoughtcrime (MIT) |
| Logic realm | [`gno.land/r/nym-thoughtcrime001/tc/v1`](https://gno.land/r/nym-thoughtcrime001/tc/v1) |
| Storage realm | [`gno.land/r/nym-thoughtcrime001/tc/storage`](https://gno.land/r/nym-thoughtcrime001/tc/storage) |
| Config realm | [`gno.land/r/nym-thoughtcrime001/tc/config`](https://gno.land/r/nym-thoughtcrime001/tc/config) |
| Network | Gno.land mainnet **gnoland-1** (RPC `https://rpc.gno.land:443`) |
| Earlier testnet deployment | same paths on [onyx-1](https://onyx.testnets.gno.land/r/nym-thoughtcrime001/tc/v1), where the costs in [TESTING.md](TESTING.md) were measured |

Built for the **Gnome Tavern** hackathon (DoraHacks, 2026).

### In short

Thoughtcrime is a forum where the site owner does not control the discussion.

Posts are written to the Gno.land blockchain, not to an operator's database. There is no delete button: neither an admin nor the author can remove a post. No hidden ranking, no shadow bans. Threads are sorted openly, by newest or by votes, and the code is public.

Anyone can read without a wallet or an account. You post from a pseudonymous blockchain address. Every post is a transaction with a small fee, so spam is limited by cost instead of by moderators.

The same data is visible in this app, in GnoWeb and in any other client. The rules can change only one way: a new logic version, announced publicly 72 hours before it takes effect.

## Try it in 60 seconds

1. **Read, with no wallet:** open the [web app](https://thinkhood.github.io/thoughtcrime/), then [the same forum in GnoWeb](https://gno.land/r/nym-thoughtcrime001/tc/v1). Both read the same realm.
2. **Write:** install [Adena](https://adena.app), have some GNOT on Gno.land mainnet (a new thread needs about 1.3 GNOT, a reply about 0.4 GNOT; there is no mainnet faucet), open the [web app](https://thinkhood.github.io/thoughtcrime/) and click **New thread**. The dialog shows the full cost before you sign. After signing, the app shows the block number and refreshes once the public RPC node has caught up.
3. **Check the chain:** [`storage`](https://gno.land/r/nym-thoughtcrime001/tc/storage) shows which logic realm may write and any pending change. [TESTING.md](TESTING.md) lists real transactions from two accounts, with hashes and balance checks.

---

## Why

Forums die in two ways: the operator stops paying for servers, or the operator (or someone pressuring them) decides what may be said. Thoughtcrime takes away what an operator usually controls:

- **No server to keep paying for.** Data and logic are Gno realms, and GnoWeb renders them via `Render()`. The web app is one static file that any static host can serve.
- **No app-level removal.** The storage realm has no delete, edit, ban or pause function, and its code is immutable.
- **No daily administration.** The realm's banker collects and forwards fees automatically. The config owner can make only bounded changes, and switching the logic is delayed and public (see [Trust model](#trust-model-and-limitations)).
- **Built-in fees and tips.** Small posting fees add friction for spam and go to a fee recipient in the same transaction, with no payment processor.

## Features

- Threads, replies with quotes, Markdown bodies.
- Free-form, optional tags (up to 5 per thread) with a "popular tags" index, without fixed categories.
- Up/down votes (toggle and switch direction), "new" and "top" sorting, pagination everywhere.
- Tips in GNOT straight to the author (1% fee).
- Unique nicknames and profile bios, per-user pages.
- Simple full-text search over recent threads.
- Read-only **JSON API** (`vm/qeval`) for independent clients.
- **Upgradeable logic without data migration**: a new logic realm (`v2`, `v3`, …) takes over the same storage after a public 72 h timelock.

### Static frontend ([`index.html`](index.html))

A single HTML file with no build step and no framework, talking directly to the chain RPC:

- A familiar video-site layout: side menu, centred search, tag chips, a grid of covers, and a thread page with replies as comments and more threads beside it. A thread's cover is the first image, YouTube still or video frame in its opening post, otherwise a generated one (with "Load external media automatically" off, only allow-listed hosts are used).
- Reads only through the JSON API (never by parsing `Render()` text, which malicious posts could spoof).
- Writes through the **Adena** wallet, or shows a ready-to-paste `gnokey` command for every action.
- Shows the cost before signing, line by line: forum fee, gas limit (not refunded), estimated storage deposit, the total needed and the connected wallet's balance. Gas limits and deposits are measured on the chain, not simulated per transaction.
- Tracks each transaction: confirmed in a block (looked up by hash if the wallet returns none), or "outcome unknown" after a timeout, with no retry button, since the first attempt may still land. After a confirmed transaction it waits until the RPC node reaches that block, then refreshes.
- Shows your own vote on each post (read from `storage.VoteOf`) and labels a repeated vote as "withdraw", because sending the same vote again removes it.
- Keeps drafts of new threads and replies on the device until the transaction is confirmed or the draft is discarded.
- Shows in the footer which logic realm storage accepts writes from (`config.Writer`) and any scheduled upgrade (`config.PendingWriter`); if that is not the realm this page sends to, it warns and blocks signing with Adena.
- If the RPC is unreachable, it says so and offers a retry and the same page in GnoWeb.
- **9 languages** (EN, PL, KO, DE, FR, JA, ZH, ES, PT), light and dark themes, mobile layout, keyboard and screen-reader accessibility.
- Media linked from posts (images, video, audio, YouTube/Vimeo, PDF, `ipfs://`) with a custom player. External media load right away (YouTube/Vimeo embed inline); readers who would rather not reveal their IP to media hosts can untick "Load external media automatically" and then load each item by click or allow-list its host. Media are linked, not stored on-chain.
- Deep links to replies, a "new replies" banner, remembered tag and sort, a "This week" ranking (newest 100 threads of the past 7 days, by score). Search covers titles and opening posts of the 500 newest threads, and says so.
- Covered by 34 Playwright scenarios with a mocked RPC (no network or wallet needed).

## Architecture: data separated from logic

```
             users / GnoWeb / static frontend
                          │  calls, Render(), JSON
                          ▼
┌──────────────────────────────────────────┐
│ v1   (logic, replaceable)                │  validation, fees, Render(), JSON API
└──────────────────────────────────────────┘
          │ cross-realm writes (only the current writer)
          ▼
┌──────────────────────────────────────────┐   reads ┌───────────────────────────────┐
│ storage (data, immutable code)           │ ◀────── │ config (fees + writer)        │
│ AVL trees: threads, replies, votes, tips,│         │ owner-only, hard limits,      │
│ profiles + indexes (new/top/tag/author)  │         │ 72 h timelock on writer       │
│ no delete, no edit                       │         └───────────────────────────────┘
└──────────────────────────────────────────┘
```

| Package | Role |
|---|---|
| [`storage/`](storage/storage.gno) | All forum data as typed structs in AVL trees with indexes (newest, top score, per tag, per author, tag popularity). Accepts writes **only** from the realm returned by `config.Writer()` (checked with `cur.Previous().PkgPath()`). Guarantees consistency (ids, indexes, scores, unique nicknames); anyone can read. |
| [`v1/`](v1/) | First logic version: input validation, fees, voting rules, GnoWeb pages and the JSON API. Users and frontends talk to this realm. |
| [`config/`](config/config.gno) | Fees (bounded by constants in code: thread ≤ 5 GNOT, reply ≤ 1 GNOT, tip ≤ 5%) and the address of the active logic realm. |

**Upgrading the logic** (e.g. to add features or fix a bug) never touches the data:

1. Deploy `…/v2` (`bash deploy.sh <key> <namespace> v2 logic`).
2. The owner calls `config.SetWriter("…/v2")`, which schedules the switch, emits an event and is shown on the storage realm's page.
3. After 72 h, v2 can write and v1 can no longer write. Users have time to inspect v2's code and leave if they disagree. Calling `SetWriter` with the current writer cancels.

This was chosen over a generic version manager because it keeps the trust model explicit: the only privileged action is choosing the writer, and it is delayed and public.

## Gno.land techniques used

- Gno 0.9 **interrealm** model: `cur realm` crossing functions, `cross(cur)` calls, caller identification with `cur.Previous()`, read-only cross-realm objects.
- **Realm banker** (`BankerTypeRealmSend`) to forward fees and tips in the same transaction; `OriginSend` to verify exact payment.
- Bounded-gas reads: every query scans a capped window (`MaxSortScan`, `MaxSearchScan`), so pages stay within query gas limits no matter how large the forum grows.
- Zero-padded composite AVL keys (`score:id`, `count:tag`) for ordered "top" indexes updated in O(log n).
- Lazy timelock: a pending writer becomes active automatically on first use after its time, with no keeper or cron.
- `Render()` routes (`tag/<tag>`, `t/<id>`, `u/<addr>`, `search?q=`) with escaping of user-controlled titles and nicknames.

## Use it from the command line

To run the web app locally: `python3 -m http.server` in the repository root, then open http://localhost:8000.

**Write with gnokey** (v1.7.1+ required; older versions fail with `non-canonical encoding of std.Tx`):

```sh
R=https://rpc.gno.land:443
P=gno.land/r/nym-thoughtcrime001/tc/v1

gnokey maketx call -pkgpath $P -func CreateThread \
  -args "Hello" -args "First post in **markdown**" -args "gno,test" \
  -send 100000ugnot -gas-fee 130000ugnot -gas-wanted 65000000 \
  -broadcast -chainid gnoland-1 -remote $R mykey

gnokey maketx call -pkgpath $P -func Reply -args 1 -args 0 -args "A reply" \
  -send 10000ugnot -gas-fee 30000ugnot -gas-wanted 15000000 \
  -broadcast -chainid gnoland-1 -remote $R mykey
```

**Read the JSON API:**

```sh
gnokey query vm/qeval --data "$P.ThreadsJSON(\"\",\"new\",1)" -remote $R
```

## API (logic realm)

| Write | Payment |
|---|---|
| `CreateThread(title, body, tags)`: tags optional, comma-separated | exactly `FeeThread` (0.1 GNOT) |
| `Reply(threadID, quoteOf, body)` | exactly `FeeReply` (0.01 GNOT) |
| `Vote(threadID, replyID, up)`: `replyID=0` votes on the thread | free |
| `Tip(threadID, replyID)`: to the author, 1% fee | ≥ 100 ugnot |
| `SetNickname(nick)`, `SetBio(bio)` | free |

Read: `Render(path)`, `ThreadsJSON(tag, sort, page)`, `ThreadJSON(id, sort, page)`, `UserJSON(addr, page)`, `SearchJSON(q)`, `TagsJSON()`, `FeesJSON()`, `ThreadCount()`, `DisplayName(addr)`.

Limits: body 4096 B, title 120 B, nickname 24 chars, bio 512 B, 5 tags × 24 chars. Authors cannot vote for or tip themselves.

### What it costs (measured on onyx-1)

| Action | Forum fee | Gas offered | Storage deposit |
|---|---:|---:|---:|
| New thread | 0.1 GNOT | 0.09 GNOT | ≈ 1.06 GNOT, plus ≈ 0.8 GNOT for each tag never used before (up to ≈ 5.4 GNOT with 5 new tags and a full body) |
| Reply | 0.01 GNOT | 0.03 GNOT | ≈ 0.2–0.35 GNOT |
| Vote | — | 0.03 GNOT | ≈ 0.1–0.25 GNOT for a first vote, 0 when changing it |
| Tip | 1% of the amount | 0.026 GNOT | 0 |

The storage deposit is the chain's charge for the state a transaction adds (100 ugnot per byte, on onyx-1 and on gnoland-1 alike). Gas limits were measured on onyx-1 and are being re-checked on mainnet. Details and transaction hashes are in [TESTING.md](TESTING.md).

## Trust model and limitations

- **Config owner.** The key that deployed the realms (`g1x5m2…9lm3r`) owns `config`. It can change fees within limits fixed in code and schedule a new writer. The same address is currently the `FeeRecipient`.
- **Writer switch.** A new logic realm becomes the writer only 72 hours after it is scheduled. The switch emits an event and is shown on the [storage page](https://gno.land/r/nym-thoughtcrime001/tc/storage). The writer passes the author's address to storage, so a malicious future writer could post or vote in someone else's name. The delay exists so users can read the new code first. The current `v1` always uses the real signer.
- **No edit or delete.** Posts cannot be removed through the forum, not even by the owner. That is a property of this code, not a guarantee about the chain: posts depend on the Gno.land network. Mainnet is in beta, and the earlier testnet copy can be reset at any time.
- **Public by design.** Posts, addresses, votes and tips are public. The RPC endpoint, GitHub Pages and media hosts can see requests made to them.
- **Availability.** The web app depends on a reachable RPC endpoint (configurable in the footer). GnoWeb works without the app.
- **Costs.** The storage deposit is the largest cost of posting (see above). Reducing it needs a new storage version.

## Development

```sh
# unit tests (GNOROOT pointing at a gno checkout)
for d in config storage v1; do (cd $d && gno test .); done

# frontend tests (Chromium + mocked RPC, 34 scenarios)
cd frontend/test && npm install && npx playwright install chromium && npm test

# deploy all three realms under your namespace (rewrites paths, runs lint + tests, then addpkg)
bash deploy.sh <key> gno.land/r/<namespace>/<subpath> [v1] [all|logic]   # mainnet gnoland-1
SIMULATE=only bash deploy.sh ...                                          # dry run: gas, nothing sent
NET=onyx bash deploy.sh ...                                               # testnet onyx-1
```

On mainnet a new package is first checked by the [package status service](https://gpas.gno.land) and enabled automatically about an hour later; the storage deposit is taken from the deploying key at that moment, so keep it funded until the package shows up in `vm/qpaths`.

Live results on onyx-1 (two accounts, fees, tips, rejected calls) are in [TESTING.md](TESTING.md).

Sources use the canonical paths `gno.land/r/thoughtcrime/{config,storage,v1}`. `deploy.sh` rewrites module paths, package names and imports for the target namespace in a temporary directory.

## Status and roadmap

Done:
- data/logic split with timelocked upgrades;
- threads, replies, tags, votes, tips, profiles, search;
- GnoWeb UI and JSON API, multilingual web app;
- deployment on testnet, with costs measured and a live test from two accounts;
- deployment on Gno.land mainnet (`gnoland-1`) under the same paths.

Next:
1. Storage v2 with less per-object overhead (cheaper posts).
2. Move `FeeRecipient` into `config`.
3. Request the `thoughtcrime` namespace from GovDAO (vanity names on mainnet are granted only through `ProposeNewName` in `r/sys/namereg/v0`).
4. Publish the web app on IPFS.
5. Open questions: editing or deleting one's own posts, spam moderation without censorship, and continuity if the config owner key is lost.

## Credits

- [Gno.land](https://gno.land) and its standard packages (`gno.land/p/nt/avl`, `ufmt`, `uassert`, …).
- [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0), loaded on demand with an SRI hash only to play HLS streams in browsers without native support.
- [Playwright](https://playwright.dev) (Apache-2.0) for frontend tests.

## License

[MIT](LICENSE)

Thoughtcrime is an independent project and is not affiliated with or endorsed by Gno.land.
