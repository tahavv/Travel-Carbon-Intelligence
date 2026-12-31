# Google Travel Impact Model (TIM) provider review (T078)

Researched 2026-12-31 from developers.google.com/travel/impact-model and the API discovery document
(`https://travelimpactmodel.googleapis.com/$discovery/rest?version=v1`, revision 20261216).

## Access
- Public, "free of charge". Needs an API key (Google Cloud API key), sent as `?key=`. Key is a secret: env `TIM_API_KEY`, never committed or logged.
- No quota or rate-limit numbers published on the pages read.
- Coverage: worldwide commercial flights departing within the next 11 months. No charter, private, cargo or past flights.

## Method used: `POST https://travelimpactmodel.googleapis.com/v1/flights:computeFlightEmissions`
- Request: `{ flights: [{ origin, destination, operatingCarrierCode, flightNumber (int), departureDate {year, month, day} }] }` (all required, up to 1000 legs).
- Response: `modelVersion {major, minor, patch, dated}`, `flightEmissions[]` each with `flight`, `source` (TIM or EASA), `errors[]`,
  `contrailsImpactBucket`, `emissionsGramsPerPax {first, business, premiumEconomy, economy}` (grams per passenger).
- Per-item errors: `Status.code` 3 = INVALID_ARGUMENT (bad airport/carrier), 5 = NOT_FOUND (no estimate). A leg without emissions fields means no estimate.
- Documented example (overview page): LX 52 ZRH-BOS on 2027-06-22, model 3.0.0 dated 20260727: first 1590510, business 1272408, premiumEconomy 477153, economy 318102 g per pax, source TIM. Used as the success fixture in `tim-provider.spec.ts`.

## Boundaries
- Lifecycle (well-to-wake = WTT + TTW) CO2e, including short-lived climate pollutants (contrails, NOx...) and SAF mandate adjustments. Mapped to `gas_basis: CO2e`, `lifecycle_scope: WTW`, `non_co2_included: true`.
- Not comparable with DEFRA/ADEME totals: the aggregator keeps them apart.

## Licence and terms
- Data licence stated as **CC BY-SA 4.0**. Attribution required: every result includes "Google Travel Impact Model (CC BY-SA 4.0)".
- **Not found:** a terms-of-service page, caching/storage rules, rate limits.
- Decision (maintainers, 2026-12-31): provider numbers are returned to the caller only; they are **not persisted or cached** until terms are confirmed. ShareAlike could bind any stored derived dataset, so persistence (Phase 9/10) must revisit this.

## Our contract mapping
- Needs per leg `operating_carrier` and `flight_number`, plus item `travel_date` and `cabin_class`. Missing: `INVALID_INPUT`. TIM gives no distance and no factor list.
- Provenance: provider `google-tim`, `provider_version` = `major.minor.patch (dated)`. Never an internal registry release.
- No fallback: a failed provider request is never recalculated with DEFRA/ADEME.

## Unverified
- Only the discovery document's first 40k characters were read verbatim. Batch limits quoted above are from a summary of the rest.
- Real API was not called (no key). Fixtures come from the documentation, not live responses.
