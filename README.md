# Thoughtcrime

**An autonomous, censorship-resistant discussion forum that lives entirely on-chain on [Gno.land](https://gno.land).**

> *Decentralized discussion beyond centralized control.*

No backend, no database, no server, no domain. Threads, replies, votes, tips, nicknames and tags are stored in Gno realms; the forum is readable by anyone through GnoWeb (no wallet, no tokens) and writable by anyone with a signed transaction. Nobody, including the deployer, can delete or edit a post.

| | |
|---|---|
| **Web app** | https://thinkhood.github.io/thoughtcrime/ |
| **Live on testnet (GnoWeb)** | https://onyx.testnets.gno.land/r/nym-thoughtcrime001/tc/v1 |
| **Demo video** | _coming soon_ |
| **Source** | https://github.com/thinkhood/thoughtcrime (MIT) |
| Logic realm | [`gno.land/r/nym-thoughtcrime001/tc/v1`](https://onyx.testnets.gno.land/r/nym-thoughtcrime001/tc/v1) |
| Storage realm | [`gno.land/r/nym-thoughtcrime001/tc/storage`](https://onyx.testnets.gno.land/r/nym-thoughtcrime001/tc/storage) |
| Config realm | [`gno.land/r/nym-thoughtcrime001/tc/config`](https://onyx.testnets.gno.land/r/nym-thoughtcrime001/tc/config) |
| Network | Gno.land testnet **onyx-1** (RPC `https://rpc.onyx.testnets.gno.land:443`) |

Built for the **Gnome Tavern** hackathon (DoraHacks, 2026).

### In short

Thoughtcrime is a public forum with no operator. Anyone can read it in a browser without a wallet; anyone with a Gno.land address can post, reply, vote and tip. Posts are permanent: the storage realm has no delete or edit functions, and its code cannot change. The forum logic can still be upgraded, because data and logic live in separate realms, and every switch is announced 72 hours in advance. A zero-dependency web app in 9 languages sits on top, and the forum is just as usable straight from GnoWeb.

---

## Why

Forums die in two ways: the operator stops paying for servers, or the operator (or someone pressuring them) decides what may be said. Thoughtcrime removes the operator:

- **Nothing to host.** Data and logic are Gno realms; GnoWeb renders them via `Render()`.
- **Nothing to censor with.** The storage realm has *no* delete, edit, ban or pause functions, and its code is immutable.
- **Nothing to administer.** Fees are collected and forwarded automatically by the realm's banker. The owner can only make rare, bounded, publicly announced changes.
- **Pays for itself.** Small posting fees discourage spam and go straight to a fee recipient, without any payment processor.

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

A zero-dependency, zero-build single HTML file that talks directly to the chain RPC:

- Reads only through the JSON API (never by parsing `Render()` text, which malicious posts could spoof).
- Writes through the **Adena** wallet, or shows a ready-to-paste `gnokey` command for every action.
- **9 languages** (EN, PL, KO, DE, FR, JA, ZH, ES, PT), light and dark themes, mobile layout, keyboard and screen-reader accessibility.
- Media linked from posts (images, video, audio, YouTube/Vimeo, PDF, `ipfs://`) with a custom player. **Privacy-first:** nothing from third-party hosts loads until the reader clicks "Load" or allow-lists the host.
- Deep links to replies, a "new replies" banner, remembered tag and sort.
- Covered by a Playwright test suite with a mocked RPC (21 checks, no network or wallet needed).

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

## Try it

**Read:** open https://onyx.testnets.gno.land/r/nym-thoughtcrime001/tc/v1 in a browser.

**Write with the web app:** open https://thinkhood.github.io/thoughtcrime/, connect [Adena](https://adena.app) on testnet onyx-1 (free tokens from the [faucet](https://faucet.gno.land)) and post. To run it locally: `python3 -m http.server` in the repository root, then open http://localhost:8000.

**Write with gnokey** (v1.7.1+ required; older versions fail with `non-canonical encoding of std.Tx`):

```sh
R=https://rpc.onyx.testnets.gno.land:443
P=gno.land/r/nym-thoughtcrime001/tc/v1

gnokey maketx call -pkgpath $P -func CreateThread \
  -args "Hello" -args "First post in **markdown**" -args "gno,test" \
  -send 100000ugnot -gas-fee 1000000ugnot -gas-wanted 50000000 \
  -broadcast -chainid onyx-1 -remote $R mykey

gnokey maketx call -pkgpath $P -func Reply -args 1 -args 0 -args "A reply" \
  -send 10000ugnot -gas-fee 1000000ugnot -gas-wanted 50000000 \
  -broadcast -chainid onyx-1 -remote $R mykey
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

## Development

```sh
# unit tests (GNOROOT pointing at a gno checkout)
for d in config storage v1; do (cd $d && gno test .); done

# frontend tests (Chromium + mocked RPC)
cd frontend/test && npm install && npx playwright install chromium && npm test

# deploy all three realms under your namespace (rewrites paths, runs lint + tests, then addpkg)
bash deploy.sh <key> gno.land/r/<namespace>/<subpath> [v1] [all|logic]
```

Sources use the canonical paths `gno.land/r/thoughtcrime/{config,storage,v1}`. `deploy.sh` rewrites module paths, package names and imports for the target namespace in a temporary directory.

## Status and roadmap

Done: data/logic split with timelocked upgrades, threads, replies, tags, votes, tips, profiles, search, GnoWeb UI, JSON API, multilingual static frontend, deployment on testnet.

Next:
1. Measure real write costs (gas and storage deposit) and run a security review.
2. Move `FeeRecipient` into `config` in `v2`.
3. Publish the frontend on IPFS and Arweave.
4. Request the `thoughtcrime` namespace from GovDAO for mainnet.
5. Open questions: editing or deleting one's own posts, spam moderation without censorship, and continuity if the config owner key is lost.

## Credits

- [Gno.land](https://gno.land) and its standard packages (`gno.land/p/nt/avl`, `ufmt`, `uassert`, …).
- [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0), loaded on demand with an SRI hash only to play HLS streams in browsers without native support.
- [Playwright](https://playwright.dev) (Apache-2.0) for frontend tests.

## License

[MIT](LICENSE)

Thoughtcrime is an independent project and is not affiliated with or endorsed by Gno.land.
