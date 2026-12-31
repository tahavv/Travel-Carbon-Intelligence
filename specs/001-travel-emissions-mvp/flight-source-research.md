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

### Corrected findings (supersedes earlier draft)

1. The earlier "broken values" concern was **my error**: the data.ademe.fr API returned a wrong total for per-passenger rows.
   The raw CSV (`Base_Carbone_V23.6.csv`, md5 `39583fac…f693f25c793`) is correct, e.g. id 43741
   (101-220 seats, 1000-2000 km, AVEC trainées) = 0.185 kgCO2e/passager.km (combustion 0.083 + upstream 0.0183 + contrails 0.083 + manufacturing 0.000361).
2. Two families exist. Use only category `Transport de personnes > Aérien > Par capacité d'avion` (unit kgCO2e/passager.km).
   Ignore `Transport de marchandises` rows (kgCO2e/t.km). No passenger-mass assumption is needed.
3. Factors split by post: Combustion, Amont (upstream fuel), Fabrication (aircraft manufacturing), and for AVEC trainées an extra contrails post.
4. Row comment on AVEC rows: not for the regulatory transport GHG information. The "without contrails" (SANS trainées) rows are the comparable set to DEFRA "without RF".
5. Geography: "France continentale". No cabin-class dimension was seen. Applicability to non-French routes is a methodology scope question.
6. Still unknown: ADEME methodology document and published worked examples.

## 3. Decisions (answered 2026-12-31 by user)

1. DEFRA: **without RF**. ADEME: matching "SANS trainées".
2. ADEME: start with what is available (the raw CSV above).
3. Always use the latest release found (DEFRA 2026, ADEME V23.6).
4. Derived "factor × distance" tests allowed, labelled derived.
5. Attribution shown in API results.

Source files are uploaded to local object storage (bucket `source-documents`), manifests in `sources/manifests/`.

## 4. Gaps (not checked)

- DEFRA methodology PDF numeric examples; the DEFRA flat file was not parsed.
- ADEME methodology/boundary docs.
- Airport country alpha-2 to ISO3 mapping for DEFRA haul: OurAirports `countries.csv` has no ISO3 column. Needs another cited source.
