# Schema annotations: field-usage notes

Which columns the agents use, what they mean, and what the actual data does that the
handbook doesn't mention. Facts marked **(data)** were checked against the imported tables.

## rets_property: active listings (55,212 rows, all `L_Status = 'Active'`) (data)

| Column | Type | Meaning | Used by | Notes |
|---|---|---|---|---|
| `L_ListingID` | varchar(255) | Listing key | all | Numeric strings of 9–10 digits (data). Compared as strings. |
| `L_DisplayId` | varchar | MLS number shown to users | search, recommend | Accepted as an alternative ID for recommendations. |
| `L_Address`, `L_City`, `L_Zip` | varchar | Address parts | search, cards | `L_City` is the city filter; exact match. |
| `L_SystemPrice` | int | List price | search, recommend, market inventory | Max-price filter, price points, sort key. |
| `L_Keyword2` | int | Bedrooms | search, recommend | Handbook calls it "min bedrooms"; already an int, so no CAST. |
| `LM_Dec_3` | decimal(4,1) | Bathrooms | search | mysql2 returns DECIMAL as a string; converted with `toNum()`. |
| `LM_Int2_3` | int | Living area (sq ft) | search, recommend, comps | Basis for $/sq ft and the ±20% comp band. |
| `L_Type_` | varchar | Property type | search, comps | Same values as `california_sold.PropertySubType` (`Condominium`, `SingleFamilyResidence`, `Townhouse`, …) (data). |
| `PoolPrivateYN`, `ViewYN` | varchar | Pool / view flags | search | **Stored as `"1"` for yes, `""` or NULL otherwise, not `"True"` as the handbook says (data).** |
| `L_Status` | varchar | Listing status | all | Always bound as a parameter (a double-quoted `"Active"` breaks under `ANSI_QUOTES`). |
| `L_Remarks` | text (FULLTEXT) | Listing description | semantic search, recommend | 321 active listings have no remarks (data); they're embedded from their facts only. |
| `YearBuilt`, `AssociationFee`, `DaysOnMarket` | int | Year, monthly HOA, DOM | cards, embeddings | RESO-standard names (also in the Trestle docs). |
| `LMD_MP_Latitude`, `LMD_MP_Longitude` | decimal | Map position | cards | `0,0` is treated as missing. |

Legacy IDX names (`L_*`, `LM_*`) are not in the Trestle/RESO documentation; that's why
`knowledge/rets-property-schema.md` is indexed for the RAG assistant.

## california_sold: closed sales (RESO / Trestle names)

| Column | Meaning | Used by | Notes |
|---|---|---|---|
| `ClosePrice` | Sale price | market, comps | Rows with `ClosePrice <= 0` are excluded. |
| `ListPrice`, `OriginalListPrice` | Final and original asking price | list-to-close | Ratios outside 0.5–2 are skipped: some list prices are off by 10× (data). |
| `LivingArea` | Sq ft | $/sq ft, comp band | `NULLIF(LivingArea, 0)` avoids divide-by-zero. |
| `CloseDate` | Close date | windows, trends | **VARCHAR `YYYY-MM-DD`, not DATE (data).** Month = `LEFT(CloseDate, 7)`. A few rows are in the far future (e.g. 2072), so windows also require `CloseDate <= CURDATE()`. |
| `DaysOnMarket` | DOM | market | Averaged per city and month. |
| `PropertyType` | `Residential`, … | all sold queries | Filtered to `Residential`. |
| `PropertySubType` | Condominium, SingleFamilyResidence, … | comps, market by type | Matches `rets_property.L_Type_` values (data). |
| `City`, `PostalCode` | Location | market scope, comps | ZIP must be 5 digits. |
| `BedroomsTotal`, `BathroomsTotalInteger`, `YearBuilt` | Facts | sold cards | |

Coverage: closed sales from 2026-03-18 to 2026-09-17 (data). Year-over-year comparisons
stay empty until there are 13+ months of history, and the first and last months are partial.

## Derived tables and files

| Name | What | Created by |
|---|---|---|
| `listing_embeddings` | float32 vectors (1536 dims, 6 KB each) + SHA-256 of the embedded text | `npm run embed` |
| `data/rag-index.json` | embedded knowledge chunks | `npm run rag-index` |
| `data/sessions/*.json` | per-user conversation memory (hashed user ID) | orchestrator |
| `data/drafts/*.json` | email drafts and their approval status | email agent |

All of `data/` is git-ignored.
