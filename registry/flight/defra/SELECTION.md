# DEFRA flight methodology: selection record (T045)

Status: **user selected 2026-12-31. Release is `review`; see ../DECISIONS.md. Awaiting final approval.**

- Methodology: UK Government GHG Conversion Factors for Company Reporting, sheet `Business travel- air`.
- Release: **2026** (published 2026-06-11; flat file revised 2026-07-31; next publication June 2027). Rule from user: always use the latest release found.
- Publisher: UK DESNZ / DEFRA.
- License: Open Government Licence v3.0, attribution required (publication page footer). User accepted attribution in API results.
- Factor set: **Without RF** (direct CO2, CH4, N2O only). Chosen by user.
- Scope: passenger flights, per passenger.km, TTW. Scope 3 business travel.
- Sources (checksums in `sources/manifests/defra-2026-*.yaml`): full set xlsx, flat revised xlsx, methodology PDF, publication page.
- Published numeric worked example: none (narrative only). Golden tests will be derived (factor x distance), labelled derived. User approved.
