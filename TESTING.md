# Testing

Three layers: Gno unit tests, browser tests against a mocked RPC, and live transactions on the Onyx testnet.

## 1. Gno unit tests

```sh
for d in config storage v1; do (cd $d && gno test .); done
```

They cover:

- **config:** default values, owner-only changes, fee limits, and the writer timelock (schedule, cancel, activation after 72 h).
- **storage:** non-writer realms are rejected; indexes (newest, top, tag, author); replies; vote scores and top order; tips; unique nicknames.
- **v1:** validation, fees, voting rules (toggle, switch direction, no self-votes), tips, profiles, JSON output, and `Render()` routes. These tests run real cross-realm writes into `storage`.

## 2. Frontend tests (mocked RPC)

```sh
cd frontend/test && npm install && npx playwright install chromium && npm test
```

33 Playwright scenarios run in Chromium. They need no network, wallet or funds. They cover:

- reading through the JSON API, pagination, and posts with hostile content;
- deep links, language detection, external media (loaded by default, gated when autoload is off), YouTube embeds and the media player;
- dialogs, error mapping, the "new replies" banner, the mobile layout and accessibility;
- the transaction dialog: gas limits, the cost breakdown and balance, the gnokey command;
- mocked Adena transactions: waiting for the RPC node to reach the block, looking the result up by hash, and the "outcome unknown" state after a timeout;
- your own vote and the "withdraw" label, drafts, the active/pending writer realm and the mismatch warning, the "This week" ranking and the search scope note;
- the screen shown when the RPC is down (retry button and GnoWeb link).

## 3. Live test on Onyx (onyx-1), 9 December 2026

Realm: `gno.land/r/nym-thoughtcrime001/tc/v1`. Second user: `g1nfqy0c6ue96zhl97v7psa7ufyhmpmxh4gqd790` ("wanderer"). Every transaction used a gas price of 2 ugnot per 1000 gas, with a 30 M gas limit for threads and 12–15 M for other calls. Later seeding from three more accounts showed that a thread with several new tags needs about 33 M gas, so the web app allowed 45 M for `CreateThread`. A later batch of threads needed up to about 52 M, so the limit is now 65 M.

| Action | Block | Gas used | Storage added | Total cost | Tx hash |
|---|---:|---:|---:|---:|---|
| `SetNickname("wanderer")` | 1744292 | 6.23 M | 2 999 B | 0.324 GNOT | `HWbnVGswJ+yJvkv0P1FR3sH4GEIGePRCw9FLLAJ6Qi8=` |
| `SetBio(…)` | 1744293 | 5.84 M | 107 B | 0.035 GNOT | `6jFf4KAVkYH+oNZkHI+D47l5L4Z3nW9eF9E8SxcV0FI=` |
| `CreateThread` (2 new tags), [thread 3](https://onyx.testnets.gno.land/r/nym-thoughtcrime001/tc/v1:t/3) | 1744294 | 18.44 M | 26 992 B | 2.759 GNOT | `YthVGQsjaO6AsIDSUAtjruM5kHcwZJyWkpCdftQhwlo=` |
| `Reply` to thread 1, quoting reply 1 | 1744298 | 9.53 M | 3 174 B | 0.347 GNOT | `vX6fkQoHkxSu0JMvqWs9nRdYu0zX2SIp9TSmVjd6gsU=` |
| `Reply` to thread 3 | 1744299 | 8.73 M | 2 232 B | 0.253 GNOT | `ixEguwfPxpO4JQLBw53rCFciUQXgKzVGyZDx8f95yT8=` |
| `Vote` up, thread 1 | 1744300 | 9.73 M | 1 061 B | 0.136 GNOT | `STnMxasPrlxzelF4rC9Rj/dbyui+GLHw3bYJTU6ng0Q=` |
| `Vote` down, thread 2 | 1744301 | 10.23 M | 2 056 B | 0.236 GNOT | `IdCjmQAwBaEzK+5mix7nV3gLsgdxZft+KYC/s5xQ7lo=` |
| `Vote` up, thread 2 (switches direction) | 1744302 | 10.42 M | 0 | gas only | `W3pEuHoPugPxG8VNKKh86wY+n+4kBODz7trtdX1h2g0=` |
| `Tip` 1 GNOT, thread 2 (author is another account) | 1744303 | 7.79 M | 0 | gas only | `DHZcCNsZIxnSQvXQR6xflstYRYD/38iKvBvXP+FaEng=` |

"Total cost" is the gas fee plus the storage deposit. It does not include the forum fee or the tip amount.

### Results

| Check | Result |
|---|---|
| Fees reach `FeeRecipient` (`g1x5m2…9lm3r`) | +130 000 ugnot = 0.1 thread fee + 2 × 0.01 reply fees + 0.01 (1% of the tip) ✅ |
| Tip author (`g1amzr…jql3`) | +990 000 ugnot (99% of 1 GNOT) ✅ |
| Balance left in the logic realm | 0 (nothing is held by the contract) ✅ |
| Score after switching a vote from down to up | thread 2: −1 → +1 ✅ |
| Thread, reply, nickname and bio visible in GnoWeb and the JSON API | ✅ |

### Rejected calls (run with `-simulate only`, same chain state)

| Call | Error returned |
|---|---|
| `CreateThread` sending 5000 instead of 100000 ugnot | `send exactly 100000ugnot` |
| `Reply` without the fee | `send exactly 10000ugnot` |
| `Vote` on one's own thread | `cannot vote on your own post` |
| `Tip` on one's own thread | `cannot tip yourself` |
| `Reply` to thread 999 | `no such thread` |
| Tag `Bad Tag!` | `tags may contain only a-z, 0-9, - and _` |
| Coins sent with a free call (`Vote`) | rejected by the VM: `coins were sent but the called function never read them` |

### What it costs to post

| Action | Forum fee | Gas | Storage deposit |
|---|---:|---:|---:|
| New thread | 0.1 GNOT | 0.09 GNOT | ≈ 1.06 GNOT; ≈ 0.8 GNOT more for each tag never used before (worst case, 5 new tags and a 4 KB body: ≈ 5.4 GNOT) |
| Reply | 0.01 GNOT | 0.03 GNOT | ≈ 0.2–0.35 GNOT |
| Vote | — | 0.03 GNOT | ≈ 0.1–0.25 GNOT for a first vote, 0 when changing it |
| Tip | 1% of the amount | 0.026 GNOT | 0 |

The gas column is the fee the app offers: its gas limit for that call at 2 ugnot per 1000 gas, twice the chain minimum. Unused gas is not refunded. Before these changes the app offered 1 GNOT for every transaction. Most of the cost is the storage deposit: every AVL node is a separate stored object, so a new tag or a first post by an author creates a whole subtree. Shrinking this overhead is planned for the next storage version.
