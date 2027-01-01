-- Firecrawl search is estimated from recorded credits. The account plan rate
-- is not stored in this repository. Leave the Firecrawl credit price unset
-- until an admin enters the current USD-per-credit value. A missing rate stays
-- unpriced; it is never treated as free.
-- Admin path: Usage & cost estimates → provider firecrawl, model search,
-- unit searchCredits. This migration is intentionally a no-op on price rows.
select 1;
