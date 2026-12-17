# california_sold Table: RESO / Trestle Field Definitions

The california_sold table holds closed (sold) residential sales in California. Its
columns use RESO Data Dictionary names as delivered by Trestle. Stand-in for the Trestle
metadata documentation: add the Trestle docs to this folder and re-run
`npm run rag-index` for fuller definitions.

## Columns in california_sold

california_sold has 46 columns.
Identity and location: ListingKey, UnparsedAddress, City, StateOrProvince, PostalCode,
Latitude, Longitude, SubdivisionName.
Price and dates: ListPrice, OriginalListPrice, ClosePrice, CloseDate,
ListingContractDate, PurchaseContractDate, DaysOnMarket.
Property: PropertyType, PropertySubType, LivingArea, LotSizeAcres, LotSizeSquareFeet,
YearBuilt, BedroomsTotal, BathroomsTotalInteger, MainLevelBedrooms, Stories, Levels,
NewConstructionYN.
Features: ViewYN, WaterfrontYN, BasementYN, PoolPrivateYN, FireplaceYN,
AttachedGarageYN, GarageSpaces, ParkingTotal, AssociationFee.
Schools: MiddleOrJuniorSchool, HighSchool, HighSchoolDistrict.
Agents and offices: ListAgentFirstName, ListAgentLastName, ListAgentFullName,
ListOfficeName, BuyerAgentFirstName, BuyerAgentLastName, BuyerOfficeName.

## Identity and location fields

- ListingKey (bigint): unique system key of the listing in the MLS.
- UnparsedAddress (text): full street address as one string.
- City, StateOrProvince, PostalCode (text): city, state (CA) and ZIP code.
- Latitude, Longitude (double): map coordinates of the property.
- SubdivisionName (text): the subdivision, tract or community name.

## Price and date fields

- ListPrice (double): the final asking price before the sale.
- OriginalListPrice (double): the asking price when first listed.
- ClosePrice (double): the price the property actually sold for.
- CloseDate (text, YYYY-MM-DD): the date escrow closed and the sale was recorded.
- ListingContractDate (text date): the date the listing agreement started.
- PurchaseContractDate (text date): the date the buyer's offer was accepted (went into
  escrow).
- DaysOnMarket (bigint): days the listing was on the market before going under contract.

## Property fields

- PropertyType (text): broad category, e.g. Residential.
- PropertySubType (text): e.g. SingleFamilyResidence, Condominium, Townhouse.
- LivingArea (double): finished living area in square feet.
- LotSizeAcres, LotSizeSquareFeet (double): lot size in acres and in square feet.
- YearBuilt (double): year construction was completed.
- BedroomsTotal (double): number of bedrooms.
- BathroomsTotalInteger (double): total bathrooms as a whole number.
- MainLevelBedrooms (double): bedrooms on the entry level.
- Stories (double), Levels (text): number of stories, and a description such as One or
  Two.
- NewConstructionYN (text flag): newly built home.

## Feature fields

Fields ending in YN are yes/no flags; in this data "1" means yes and empty or NULL
means no or unknown.
- ViewYN, WaterfrontYN, BasementYN, PoolPrivateYN, FireplaceYN, AttachedGarageYN.
- GarageSpaces (double): garage parking spaces. ParkingTotal (double): all parking
  spaces.
- AssociationFee (double): HOA fee amount.

## School fields

- MiddleOrJuniorSchool, HighSchool (text): assigned schools.
- HighSchoolDistrict (text): school district.

## Agent and office fields

- ListAgentFirstName, ListAgentLastName, ListAgentFullName: the listing (seller's)
  agent.
- ListOfficeName: the listing brokerage.
- BuyerAgentFirstName, BuyerAgentLastName: the buyer's agent.
- BuyerOfficeName: the buyer's brokerage.

## Derived metrics from california_sold

- Price per square foot = ClosePrice ÷ LivingArea.
- List-to-close ratio = ClosePrice ÷ ListPrice; original-list-to-close ratio =
  ClosePrice ÷ OriginalListPrice.
- Days in escrow = CloseDate − PurchaseContractDate.
