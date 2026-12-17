# rets_property Table: Schema Reference

The rets_property table holds current MLS listings (active, pending and off-market) as
replicated by IDX Exchange. It has 128 columns. Its core search fields use IDX's legacy
RETS naming (L_, LM_, LA1_, LO1_ prefixes), which is not in the Trestle/RESO
documentation; many other fields (YearBuilt, AssociationFee, PoolPrivateYN,
StandardStatus, DaysOnMarket and so on) use RESO standard names. Stand-in for the
handbook schema reference table (pages 4–5).

## Core legacy search fields in rets_property

- L_ListingID: system ID of the listing (primary key used by the agents).
- L_DisplayId: MLS number shown to users (MLS #).
- L_Address, L_AddressStreet, L_City, L_State, L_Zip: address, street, city, state, ZIP.
- L_SystemPrice: the search price, i.e. the current list price in dollars.
- L_Keyword2: number of bedrooms (# Beds).
- LM_Dec_3: number of bathrooms (# Baths, decimal such as 2.5).
- LM_Int2_3: approximate finished square footage (Apx Fin SQFT).
- L_Type_: property type, e.g. SingleFamilyResidence or Condominium.
- L_Class: property class.
- L_Status: listing status, e.g. Active, Pending, Closed.
- L_Keyword1: land size. L_Keyword5: garage capacity. L_Keyword7: level.
- LM_char10_70: subdivision.
- LMD_MP_Latitude, LMD_MP_Longitude: map latitude and longitude.
- L_Remarks: the public listing description (free text, used for semantic search).
- L_Photos, PhotoCount, PhotoTime, PhotosChangeTimestamp: photos.
- LA1_UserFirstName, LA1_UserLastName: listing agent's name.
- LO1_OrganizationName: listing office name.

## Agent search filter to column mapping

City → L_City; max price → L_SystemPrice; beds → L_Keyword2; baths → LM_Dec_3;
square feet → LM_Int2_3; property type → L_Type_; status → L_Status (Active);
pool → PoolPrivateYN = '1'; view → ViewYN = '1'.

## RESO-standard fields in rets_property

- Status and dates: StandardStatus, PreviousStandardStatus, ListingContractDate,
  OnMarketDate, BackOnMarketDate, StatusChangeTimestamp, MajorChangeTimestamp,
  PriceChangeTimestamp, OriginalEntryTimestamp, ModificationTimestamp.
- Days on market: DaysOnMarket, CumulativeDaysOnMarket, DaysOnMarketReplication,
  DaysOnMarketReplicationDate, DaysOnMarketReplicationIncreasingYN.
- Price: PreviousListPrice.
- Structure: YearBuilt, BathroomsHalf, MainLevelBedrooms, StoriesTotal, EntryLevel,
  EntryLocation, NumberOfUnitsTotal, StructureType, PropertyCondition,
  ArchitecturalStyle, PropertySubTypeAdditional, PropertyAttachedYN, CommonWalls,
  NewConstructionYN, LivingAreaUnits, LivingAreaSource.
- Lot: LotSizeAcres, LotSizeSquareFeet, LotSizeArea, LotSizeUnits, LotFeatures,
  ElevationUnits, Fencing, ParcelNumber, UniversalParcelId, TaxLot, LandLeaseYN,
  AdditionalParcelsYN.
- Location: CountyOrParish, PostalCity, CountrySubdivision, SubdivisionName,
  HighSchoolDistrict.
- Features (YN flags use "1" for yes): ViewYN, View, PoolPrivateYN, PoolFeatures,
  SpaYN, SpaFeatures, FireplaceYN, FireplaceFeatures, HeatingYN, Heating, CoolingYN,
  Cooling, GarageYN, AttachedGarageYN, OpenParkingSpaces, Flooring, Roof, WaterSource,
  Appliances, InteriorFeatures, PatioAndPorchFeatures, SecurityFeatures, RoomType,
  CommunityFeatures, SeniorCommunityYN.
- HOA: AssociationYN, AssociationFee, AssociationFeeFrequency, AssociationFee2Frequency,
  AssociationName, AssociationAmenities, CommonInterest.
- Agents: ListAgentFullName, CoListAgentFullName, ListAgentKey, ListAgentEmail,
  ListAgentDirectPhone, ListAgentOfficePhone, ListAgentAOR, ListOfficeEmail.
- Sale terms: SpecialListingConditions, ListingTerms, Disclosures, OccupantType.

## Internal IDX columns

id (row ID), up_date, active_check, latlonfill, HumanModifiedYN: replication
bookkeeping, not listing data.

## rets_property versus california_sold

rets_property is current listings with legacy search names (price is L_SystemPrice,
beds L_Keyword2); california_sold is closed sales with RESO names (price is ClosePrice,
beds BedroomsTotal, sq ft LivingArea). Sold comps and market statistics use
california_sold; listing search and inventory use rets_property.
