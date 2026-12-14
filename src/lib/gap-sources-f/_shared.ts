/**
 * _shared.ts — gap-sources-f modules reuse gap-sources-e's boilerplate verbatim.
 *
 * Same contract: `url_root` is the publisher's LANDING page and the adapter's
 * `source_url(iso3)` must be strictly more specific (fail-closed
 * `check-source-links`); trilingual methodology/cadence are required.
 */
export { srcMeta, type SourceModule } from "../gap-sources-e/_shared";
