# Flight methodology source research (T045–T048 input)

Status: **DISCOVERY ONLY. Nothing here is approved. No registry release exists.**
Researched 2026-12-31. Original files live in gitignored `sources/files/`.
A human (the user) must approve each choice before any registry release is written.

## 1. DEFRA / DESNZ — UK GHG Conversion Factors for Company Reporting

| Item | Finding |
|---|---|
| Latest release | **2026**, published 2026-06-11; flat file revised 2026-07-31. Next: June 2027 |
| License | Open Government Licence v3.0 (page footer). Attribution required. |
| Full set | `https://assets.publishing.service.gov.uk/media/6a29392bade52dc0882218a8/ghg-conversion-factors-2026-full-set.xlsx` sha256 `b5c4f2f8…ae0205` |
| Flat (revised) | `https://assets.publishing.service.gov.uk/media/6a6c9748862aaf18d9c62ac9/ghg-conversion-factors-2026-flat-format-revised.xlsx` sha256 `a9a455ab…ecd5e` |
| Methodology report | `https://assets.publishing.service.gov.uk/media/6a2940543b15d05a7ce3202e/2026-GHG-conversion-factors-methodology-report.pdf` sha256 `e15e575e…d7d7` |
| Sheet | `Business travel- air` (per passenger.km); WTT is a separate sheet `WTT- business travel- air` |
| Dimensions | haul (Domestic / Short-haul / Long-haul / International) × cabin (average, economy, premium economy, business, first) × RF (with / without radiative forcing) |
| Stated in sheet | factors include an 8% distance uplift; direct (non-stop) flights only; unknown class → "average passenger" |
| Haul lookup | sheet `Haul definition`: territory ISO3 → haul. Our airports carry ISO **alpha-2**, so an alpha-2→ISO3 table is needed (source: OurAirports `countries.csv`, not yet fetched) |
| Worked example | Sheet has a narrative example only, no numbers. Methodology PDF **not yet read** for numeric examples |

## 2. ADEME — Base Carbone® (Base Empreinte)

| Item | Finding |
|---|---|
| Dataset | `https://data.ademe.fr/datasets/base-carboner` (API id `base-carboner`), 18,616 lines |
| Release | **Base carbone V23.6**; portal metadata updated 2026-12-02, data updated 2025-07-03 |
| License | Licence Ouverte / Open Licence (Etalab) — attribution required |
| Metadata file | `sources/files/ademe/dataset-meta.json` sha256 `5d2dc7aa…742f7` |
| Change log | `…/metadata-attachments/Tableau-de-suivi-v23-5-a-v23-6.xlsx` (not downloaded) |

Current ("Valide générique", 2023 factors) flight rows are "Avion passagers":
aircraft seat band (20-50, 51-100, 101-220, >220) × distance band
(<500, 500-1000, 1000-2000, 2000-5000, >5000 km) × **AVEC / SANS trainées** (with / without contrails).

### Problems found — must be resolved before any ADEME release

1. **Unit mismatch.** The valid rows are published in `kgCO2e/t.km`, not per passenger.km.
   Converting needs a mass-per-passenger assumption. I found no source for it. I will not guess it.
2. **Per-passenger.km valid rows look broken.** Values like `0.000361` are identical with and without contrails,
   and one row (id 43754) is `0`. Real flight factors are roughly 0.1–0.3 kgCO2e/pkm. Treat as unreliable until ADEME confirms.
3. Older passenger.km rows ("Avion (voyageurs)", 2018 and earlier) are **Archivé**, so they are not usable.
4. Row comment: AVEC trainées data is "not to be used for the transport GES information" (regulatory disclosure). The usage context matters.
5. Not yet found: official ADEME methodology doc and worked examples.

## 3. Decisions only the user can make

1. **DEFRA factor set:** with RF or without RF? (Default proposal: report both, calculate "without RF" as primary, since RF is the contested part. Needs your call.)
2. **ADEME unit problem:** do you have an ADEME-published passenger mass (kg per passenger for t.km → pkm), or should ADEME wait? Or do you want to email `base-empreinte@ademe.fr` for the correct pkm values?
3. **Release:** DEFRA 2026 and ADEME V23.6 as above?
4. **Worked examples:** DEFRA publishes no numeric example. OK to use tests derived as "cited factor × distance", marked as derived (not published) examples?
5. **Attribution:** OGL v3.0 and Licence Ouverte both require attribution. Confirm we show it in API results.

## 4. Gaps in this research (not checked)

- DEFRA methodology PDF numeric examples; the flat file was not parsed.
- ADEME release notes, boundary definition document, contrail guidance.
- Alpha-2 → ISO3 country mapping for DEFRA haul.
