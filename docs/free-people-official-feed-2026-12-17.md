# Free People: official product-data route

17 December 2026

## Current CAPONE state

- The published Free People catalog has 955 model cards. Its latest product check in the live catalog is 24 August 2026. The 16 December automated attempt recorded `access`; the browser collector encountered a challenge on page 2. No new Free People data was admitted from that attempt.
- `collectFreePeopleWithBrowser` stops on a denial or challenge. The refresh runner records a retry window and preserves the previous delivery. Do not retry during the recorded access pause or publish a first-page-only snapshot as a complete catalog.

## Authorized access route to evaluate

Free People's [affiliate page](https://www.freepeople.com/help/affiliates/) directs publishers to Rakuten Advertising. This confirms an affiliate application route, **not** that Free People currently offers an accessible Product Catalog feed or that CAPONE LAB has permission to use it.

Rakuten's [Product Catalog implementation guide](https://pubhelp.rakutenadvertising.com/hc/en-us/articles/11258487715981-Product-Catalog-Data-Feed-Implementation-Guidelines) describes three separate steps:

1. Register a free **individual publisher** account with the person's country of residence, CAPONE LAB website, truthful traffic description, and accepted publisher terms; see Rakuten's [publisher signup process](https://pubhelp.rakutenadvertising.com/hc/en-us/articles/20898125890573-Publisher-Sign-Up-Process). Payment details concern any commission Rakuten would pay the publisher, not a registration charge. Tax and payment details are handled in the account when applicable to payouts.
2. Obtain Rakuten Product Catalog technical access, including a publisher SFTP account.
3. Confirm in the publisher dashboard that Free People participates in Product Catalog, form the advertiser partnership, and request separate approval for its feed and intended CAPONE LAB display use. An affiliate link partnership alone is insufficient for feed access. Check whether a trend-research site without a commission goal is an approved use before importing any data.

The feed format can be compressed XML or pipe-delimited text, with a header timestamp, product rows, and a trailer record count. Rakuten documents optional delta files for changed products. Feed freshness depends on the advertiser's update frequency, so a daily download is not proof of daily new products.

## Implementation gate after approval

- Inspect an authorized sample and the advertiser's usage terms before writing an adapter. Keep credentials in deployment secrets, never in the repository.
- Filter the approved feed to women's footwear using source category and product evidence. Reconcile the trailer count, source product IDs, canonical product URLs, image URLs, and full/delta semantics.
- Stage through the existing marketplace candidate and delivery gates. Preserve all archived family IDs, product URLs, variants, and genuine galleries; reject an incomplete or malformed feed and keep the last good delivery.
- Record the actual check and feed timestamps separately. A newly observed CAPONE model is not `VERIFIED_NEW` without independent source evidence.
- Require full tests, production build, same-head Vercel Preview, and production verification before publishing.

If Free People does not offer Product Catalog or does not approve this use, retain the access-aware browser collector and its cooldown. Record the precise blocker rather than inferring a fresh catalog from a partial listing.
