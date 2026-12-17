# Real Estate Data Glossary

Terminology used in MLS data analysis and by the IDX Exchange agents. Stand-in for the
Real Estate Data Analyst Primer: replace or extend this file with the Primer's text and
re-run `npm run rag-index`.

## Days on Market (DOM)

DOM (Days on Market) is the number of days a listing has been actively marketed, counted
from the date it was listed (the on-market or listing contract date) until it went under
contract or was taken off the market. Low DOM means homes are selling quickly, which
usually signals strong buyer demand; high DOM suggests weak demand or overpricing.
In the data, DOM is the `DaysOnMarket` column in both california_sold and rets_property.

## Cumulative Days on Market (CDOM)

CDOM (Cumulative Days on Market) adds up the days on market across relistings of the
same property, so withdrawing and relisting a home does not reset the clock. Column:
`CumulativeDaysOnMarket` in rets_property.

## List-to-Close Ratio (Sale-to-List Ratio)

The list-to-close ratio (also called the sale-to-list ratio or list-to-sale ratio) is
the close price divided by the list price, usually shown as a percentage:
list-to-close ratio = ClosePrice ÷ ListPrice × 100. A ratio of 100% means the home sold
at asking price; above 100% means it sold over asking (often a sign of multiple offers
and a seller's market); below 100% means it sold under asking (buyers have negotiating
room). Using OriginalListPrice instead of ListPrice gives the original-list-to-close
ratio, which also captures price reductions made while the home was on the market. The
Week 5 market statistics agent reports both as listToClosePct and origListToClosePct.

## Comparable Sales (Comps)

Comps are recently sold properties similar to a subject property in location, size,
type, age and condition, used to estimate its market value. A common approach averages
the comps' price per square foot and multiplies by the subject's living area. The Week 7
recommendations skill uses closed sales in the same city, within ±20% of the living
area, closed in the last 6 months.

## Price per Square Foot

Price per square foot ($/sq ft) is the price divided by the finished living area. It
lets homes of different sizes be compared. For sold homes it is ClosePrice ÷ LivingArea.

## Median Sale Price

The median sale price is the middle close price of all sales in a period: half sold for
more, half for less. It is preferred over the average because a few very expensive sales
don't distort it.

## Months of Supply (Absorption)

Months of supply is the number of active listings divided by the average number of sales
per month. It estimates how long current inventory would take to sell. Under about 4
months is generally a seller's market, 4–6 months balanced, over 6 months a buyer's
market. The absorption rate is the inverse: the share of inventory that sells per month.

## Inventory

Inventory is the number of homes actively for sale at a point in time (status Active).

## Buyer's Market and Seller's Market

In a seller's market demand exceeds supply: low inventory, low DOM, list-to-close ratios
at or above 100%, and rising prices. In a buyer's market supply exceeds demand: high
inventory, rising DOM, price reductions and list-to-close ratios below 100%.

## Escrow

Escrow is the period between an accepted offer and closing, during which a neutral third
party (the escrow company or agent) holds the buyer's deposit, documents and funds until
all contract conditions (inspections, appraisal, loan approval, title) are met. When
escrow closes, money is paid out and the deed is recorded. In MLS data the listing
status is Pending or Active Under Contract while in escrow, and the close date is when
escrow closed.

## Earnest Money Deposit

The earnest money deposit is the good-faith money a buyer puts into escrow when an offer
is accepted, usually 1–3% of the price in California. It is applied to the down payment
at closing.

## Contingency

A contingency is a condition in a purchase contract that must be met before closing,
such as an inspection, appraisal or loan contingency. If it isn't met, the buyer can
usually cancel without losing the deposit.

## Cap Rate (Capitalization Rate)

The cap rate is a measure of an income property's return: net operating income (NOI)
divided by the property's value or purchase price. cap rate = NOI ÷ price × 100. NOI is
annual rental income minus operating expenses (taxes, insurance, maintenance,
management), not counting mortgage payments. Higher cap rates mean more income per
dollar invested but usually higher risk.

## Gross Rent Multiplier (GRM)

GRM is the price divided by the gross annual rent. Lower GRM means the property costs
less relative to the rent it produces.

## Closing Costs

Closing costs are fees paid at the close of escrow: escrow and title fees, loan fees,
transfer taxes, recording fees and prepaid items. In California they are often 2–5% of
the price for buyers.

## HOA (Homeowners Association) Fee

An HOA fee is a recurring charge paid to a homeowners association for shared amenities
and maintenance, common in condos, townhomes and planned communities. Column:
`AssociationFee`, with its frequency in `AssociationFeeFrequency`.

## Listing Statuses

Active: for sale. Active Under Contract / Pending: an offer has been accepted and the
sale is in escrow. Closed / Sold: the sale completed. Withdrawn, Expired, Canceled:
off the market without selling. Coming Soon: not yet shown. The RESO-standard field is
`StandardStatus`; rets_property also has the legacy `L_Status`.

## MLS, IDX and RESO

An MLS (Multiple Listing Service) is a database where brokers share listings. IDX
(Internet Data Exchange) is the policy and data feed that lets brokers show other
brokers' MLS listings on their websites. RESO (Real Estate Standards Organization)
publishes the Data Dictionary of standard field names such as ListPrice, ClosePrice and
DaysOnMarket; Trestle is a CoreLogic platform that delivers MLS data in RESO format.

## Original List Price and Price Reductions

The original list price is the first asking price. The difference between the original
and the final list price shows how much the seller reduced the price before selling.

## Year-over-Year (YoY) and Month-over-Month (MoM)

YoY compares a metric with the same period a year earlier, which removes seasonal
effects. MoM compares with the previous month and is noisier.
