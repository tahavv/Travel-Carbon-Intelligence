# DEFRA flight rules (T047)

All items quote `full-set.xlsx`, sheet `Business travel- air` unless noted. Row numbers are sheet rows.
Anything not stated by the source is listed under "Unknown" and must be rejected, not guessed.

## Formula

`emissions_kgCO2e = distance_km x factor(haul, cabin_class) x passengers` (row 18).

## Factor dimensions (rows 23-36, "Without RF" total kg CO2e per passenger.km)

- haul: domestic, short_haul, long_haul, international
- cabin: average, economy, premium_economy, business, first
- Published combinations only (14):
  - domestic: average
  - short_haul: average, economy, business
  - long_haul: average, economy, premium_economy, business, first
  - international: average, economy, premium_economy, business, first

## Haul assignment

- Table `Haul definition` rows 6-220: ISO3 country -> Domestic / Short Haul / Long Haul, relative to the UK.
- Headings are "to/from UK" for domestic, short-haul, long-haul, and "to/from non-UK" for international (rows 23-36).
- **Interpretation (needs your review):** if both ends are in {GBR, GGY, IMN, JEY} -> domestic; if exactly one end is -> haul of the other end; if neither -> international.
  Source text (row 41): "Territories ... haul length relative to the UK ... international flights are those between non-UK destinations."

## Distance

- Factors already include an 8% uplift for indirect routing (row 49). Do not add another. The great-circle distance is used as is.

## Fallbacks stated by the source

- Haul known, cabin unknown -> `average` (row 18).

## Unknown (reject, no guess)

- Requested cabin not published for the haul (e.g. domestic economy, short-haul first).
- Country not in the haul table (e.g. AD, MC, LI, SM, VA and others).
- Airport country alpha-2 -> ISO3: the sheet uses ISO3. Mapping comes from a separate source (see `sources/manifests/country-codes.yaml`, license review pending). Kosovo airports use `XK` in OurAirports and `XKX` in DEFRA: needs an explicit mapping decision.
- Multi-leg itineraries: source covers direct flights only (row 53); each leg is calculated separately.
- Well-to-tank: separate sheet `WTT- business travel- air`, not included.
- Result for with-RF: excluded by user decision.
