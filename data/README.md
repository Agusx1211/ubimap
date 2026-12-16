# Inputs and provenance

The 102 economies below are the common sample. A modeled 2026 value can start from an observation in a different year. A projected year, a current-price national account, constant purchasing power and a traded dollar are different quantities. The app shows data dates and marks estimates. Each indicator has a source and unit in [the registry](../src/data/registry.ts). The auxiliary panels are documented here.

* `indicators/<id>.json` contains observations. `patches/<name>.json` adds corrections or fills gaps, with a source and explanation for each override.
* `build/dataset.json` is the generated join, with values, dates, source links, flags, coordinates and map IDs. Use `npm run data:build` after changing inputs.
* `projections/`, `trade/` and `benchmarks/` hold the other model inputs, imported separately. Their [loaders](../src/data/) check the sample, units, years and relevant totals. Both `data:check` and `data:build` run the checks.
* `npm run data:check` lists problems and coverage. Warnings include old values, imputations and unusual sector totals. A warning does not make an observation more certain. Inspect the specific country, indicator and source before relying on it.

## Reproducing a vintage

The application and tests use the included extracts offline. To rebuild an extract, run the corresponding command below with `npm run` from the project root. For example, `npm run data:work -- /tmp/ubi-market` reads the original files from that container directory, downloading any missing ones. The Python importers use the standard library and accept one optional directory. The geography command uses Node. The full public sources, particularly the world population and energy files, can be large.

A live provider can revise an existing series or replace a download. For mutable files, archive the exact raw input and compare its date and SHA-256 with the saved metadata. Some importers pin a particular upstream file and will stop on a changed digest. Review new units, rows, classifications and coverage before updating a pin. Run `data:build`, the tests and the scenario matrix after a refresh. The application build makes a new edition of the saved scenarios when the input files or model change.

| Command | Files and use |
| --- | --- |
| `data:fetch` | Refreshes the supported country indicators in the registry. Hand-researched inputs and patches have separate provenance. |
| `data:projections` | `projections/wpp2024.json` contains annual population, ages 15–64, ages 65+ and deaths for 2026–2100. |
| `data:food` and `data:food-trade` | Historical food supply, retail costs and the origin of farm income. See [food inputs](#food-supply-and-retail-prices). |
| `data:partners` | `trade/imts2025.json` contains 8,864 positive directed merchandise links. |
| `data:corridors` | `trade/corridors.json` contains 5,151 country pairs with land and sea distances. |
| `data:benchmarks` | `benchmarks/pay.json`, `equity.json`, `tax.json`, `payroll.json`. |
| Manual observations | `benchmarks/multiples.json` records same-date trailing P/E and dividend yield, each linked to its public index profile. |
| `data:swings` | `benchmarks/swings.json` holds 213 centered monthly real log returns, their source checksums and a reference loss. |
| `data:stocks` | `history/us-equities.json` holds 80 annual accounts. `model:backtest -- --save` writes `benchmarks/credit.json` and `benchmarks/market-tests.json`. |
| `data:distribution` | `history/dispersion.json` holds wage ratios, inequality and employee counts. `model:backtest -- --save` produces `benchmarks/dispersion.json` and the checks. |
| `data:wages` | `history/wages.json` preserves compatible survey levels and breaks. `model:backtest -- --save` writes `benchmarks/wage-tests.json`. |
| `data:history` | `history/wdi.json` freezes annual historical inputs. `model:backtest -- --save` produces `benchmarks/growth.json` for the map. |
| `data:work` | `benchmarks/work.json` contains weekly hours and unemployment. |
| `data:ownership` | `benchmarks/ownership.json` contains income flows and international financial positions. `benchmarks/funding.json` records the equity mix. `history/external.json` feeds the backtest for `benchmarks/external.json`. |
| `data:capital` | `benchmarks/capital.json` and `history/capital.json` contain opening capital accounts and decadal real stock changes. |
| `data:buildings` | `history/buildings.json` contains nonresidential footprint and volume. The backtest produces `benchmarks/buildings.json`. |
| `data:power` | `benchmarks/construction.json` contains the electricity projects already being built. |
| `data:wind` | `benchmarks/wind.json` contains 3,108 wind resource tiers and onshore and offshore seasonal profiles. |
| `data:solar` | `benchmarks/solar.json` contains screened land, rooftops, grid distances and monthly solar profiles. |
| `data:geothermal` | `benchmarks/geothermal.json` contains finite heat-resource bands. |
| `data:lithium` | `benchmarks/lithium.json` contains 2025 production, reserves, broader resources and conversion benchmarks. |
| `data:metals` | `benchmarks/metals.json` contains 2020–24 primary production and 2026 benchmark prices. |
| `data:equipment` | `benchmarks/equipment.json` contains the physical bills of materials. |
| `data:fuels` | `benchmarks/fuels.json` contains production, reserves, resources, use and fuel prices. |

### Historical growth

[World Development Indicators](https://databank.worldbank.org/source/world-development-indicators) supply [real GDP](https://databank.worldbank.org/metadataglossary/world-development-indicators/series/NY.GDP.MKTP.KD), [population](https://data.worldbank.org/indicator/SP.POP.TOTL), [population aged 15–64](https://databank.worldbank.org/metadataglossary/world-development-indicators/series/SP.POP.1564.TO) and [capital formation](https://data.worldbank.org/indicator/NE.GDI.TOTL.ZS) for testing candidate growth formulas. The archive covers 1960–2025 with gaps. [The loader](../src/cli/history.py) records the release date and verifies the SHA-256 of each original CSV inside the World Bank ZIP. Pass a directory containing files named by indicator code, such as `NY.GDP.MKTP.KD.zip`, to reproduce the pinned inputs.

The current working-age estimate uses 2025 for 97 economies and 2024 for Afghanistan, Cuba and the UAE. World Bank data omits Taiwan and Yemen’s GDP series ends in 2018. Their fallback applies the same fitted relationship to the opening GDP trend net of population growth. These countries lack a local ten-year comparison. A complete case is required to score each horizon, without imputing its final output. The [historical evaluation](../docs/assumptions.md#checking-the-background-growth-estimate) uses the bundled panel and runs offline.

### Population, trade and government

[UN DESA, World Population Prospects 2024](https://population.un.org/wpp/) provides the medium projection. The model uses the population path directly. Births, deaths and migration are already reflected in that trajectory. The life-extension scenario adds survivors explicitly. Labor-force participation starts from the measured labor force relative to working-age population. For historical public debt, overall balance and primary balance see the [IMF World Economic Outlook](https://www.imf.org/external/datamapper/datasets/WEO) and its [definitions](https://www.imf.org/en/publications/weo/frequently-asked-questions).

[IMF International Trade in Goods](https://data.imf.org/Datasets/IMTS) gives 2025 export values in USD millions at the export border. For Taiwan the importer reports the value including freight and insurance. Relative weights affect simulated partners, then fade. The model estimates partners for net sector sales. Farm income can travel both ways and electricity uses actual simulated contracts.

The [corridor generator](../src/cli/corridors.ts) uses country centers and 1:50m Natural Earth land shapes distributed by [world-atlas](https://github.com/topojson/world-atlas). Least-cost paths over a quarter-degree grid estimate overland and subsea distances for HVDC. These are engineering cost proxies. Rights of way, political borders, local grid topology and bathymetry can make the actual route quite different.

### Food supply and retail prices

`npm run data:food -- /tmp/ubi-market` refreshes `history/food.json` from the pinned archives. Run `npm run model:backtest -- --save` to reproduce `benchmarks/food.json`. Both files are checked in. The [calibration and tests](../docs/assumptions.md#food-supply-and-groceries) describe how the model uses them.

* [Food balance sheets](https://www.fao.org/statistics/highlights-archive/highlights-detail/food-balance-sheets-2010-2024/en) give daily retail availability per person in [kcal](https://ourworldindata.org/grapher/daily-per-capita-caloric-supply) and [grams of protein](https://ourworldindata.org/grapher/daily-per-capita-protein-supply) via Our World in Data. Use the latest observations through 2024 in 101 countries. Omit changes spanning the 2009–10 data break when fitting.
* The [FAO and World Bank cost of a healthy diet](https://ourworldindata.org/grapher/cost-healthy-diet) covers a reference diet from low-cost foods available locally. Use the latest daily cost for 96 economies in constant 2021 international dollars. Multiply by 1.1959, the ratio of US [CPI-U](https://fred.stlouisfed.org/series/CPIAUCNS) in December 2025 to its 2021 mean, to approximate the start of 2026.
* [FAOSTAT food value shares](https://data.fao.org/catalog/dataset/f5513fec-704e-4d20-adbf-74b44959bc96) give agriculture's share of food at home for 10 economies. For 48 others divide the all-food share by one minus the accommodation and food services share, following the [adjustment in Chen et al., Fig. 4b](https://pmc.ncbi.nlm.nih.gov/articles/PMC11772223/). The proxy has 4.95 percentage points mean absolute error across 35 comparable country-years. Using the [2015 world estimate of 27%](https://www.nature.com/articles/s43016-021-00279-9) gives 8.50.
* Match [World Bank household consumption](https://data.worldbank.org/indicator/NE.CON.PRVT.PP.KD) per person to the available series. For the other 44 farm shares fit log odds against log spending in the 56 countries with both. Leaving each country out in turn gives mean absolute error of 6.98 points versus 11.92 at 27%. Missing spending uses opening model consumption converted to 2021 purchasing power. Missing retail prices and supply stay blank.
* Use the [World Bank food production index](https://data.worldbank.org/indicator/AG.PRD.FOOD.XD) per person and the [FAO real international food price index](https://www.fao.org/worldfoodsituation/foodpricesindex/en/) for the world market check.

### Farm income in trade

Use `env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy npm run data:food-trade -- /tmp/ubi-market` and then `npm run model:backtest -- --save`. The [importer](../src/cli/food_trade.py) reads a 274 MB FAO archive, two OECD extracts and a World Bank archive. For the reproducible input, hash the FAO archive, the embedded WDI table and sorted OECD rows. The order of rows from the OECD service can vary.

* [FAOSTAT trade of agrifood products](https://www.fao.org/statistics/highlights-archive/highlights-detail/trade-of-agrifood-products---2000-2024/) gives gross food exports and imports excluding fish in all 102 economies for 2020–24. The crop and livestock file uses item 1982, export value 5922 and import value 5622 in thousands of US dollars. Use mainland China and Taiwan separately.
* [OECD TiVA 2025, origin of value added in final demand](https://data-explorer.oecd.org/vis?df%5Bag%5D=OECD.STI.PIE&df%5Bid%5D=DSD_TIVA_FDVA%40DF_FDVA&df%5Bvs%5D=1.1) gives income in millions of US dollars across 64 sample economies in 2020–22. Take income from crops and livestock (A01) embodied in primary agricultural products (A01), food, beverages and tobacco (C10T12) and accommodation and food services (I). This captures processing and catering but includes some non-food products, omits fish, and counts the final location of demand after re-export. Divide by all agricultural income (A, including forestry and fisheries) to estimate the food-related part of agricultural value added.
* [World Bank agricultural value added](https://data.worldbank.org/indicator/NV.AGR.TOTL.CD) in current dollars supplies the scale for countries outside TiVA. Use the most recent observation from 2020 through the year in question. Three economies have no such observation and no TiVA record. Somalia, Venezuela and Yemen use the pooled ratios.
* [Validation and reconciliation](../docs/assumptions.md#who-supplies-the-food) report the uncertainty in transferring these ratios and estimating bilateral routes. Users can inspect the inputs in `history/food-trade.json` and the fitted table in `benchmarks/food-trade.json`.

### Historical pay

[ILOSTAT bulk files](https://ilostat.ilo.org/data/bulk/) provide monthly employee earnings and counts by ISCO occupation. The [importer](../src/cli/wage_history.py) preserves source identifiers and reported breaks. It skips medians, net and already deflated values, and flags changes to employee, working-time or currency coverage. For euro reports outside the euro area convert to local currency using [annual exchange rates](https://data.worldbank.org/indicator/PA.NUS.FCRF). Use the ratio of domestic to German rates per US dollar. Deflate the change in pay with [local consumer prices](https://data.worldbank.org/indicator/FP.CPI.TOTL).

A pair needs the same survey in both years with no break after the starting date. The occupation comparisons also require wages and employee counts for all nine groups in the same survey and year. Where more than one survey qualifies prefer labor force surveys and then longer histories at the origin. [Real GDP per employed person](https://data.worldbank.org/indicator/SL.GDP.PCAP.EM.KD) is a retrospective benchmark only. No observation after the forecast origin enters the prediction. Revisions and missing reports still affect the results.

The same vintage includes annual ILO [unemployment rates](https://ilostat.ilo.org/databases/iloest/) and the share searching for at least 12 months. Occupation share comparisons require both at the origin. Check that the three spell lengths add up to within 2% of total searchers before taking the median across available surveys. Only the next year's share is used to score each prediction.

### New hires and experience

[The 1982 US EOPP employer survey in Bishop (1994), Table 1](https://ecommons.cornell.edu/server/api/core/bitstreams/93be8173-a94c-4761-826e-171bc213fa9f/content#page=19) reports early productivity and real wage gains for seven broad job groups. [Training assumptions](../src/data/training.ts) weight these within fields using the counts of employees by ISCO group from the 72 detailed earnings surveys. Other countries use the study's job counts. Professionals and technicians share the professional estimate. Sales and service use the study's mix of three categories. Other hands-on jobs share the blue-collar estimate. This mapping applies old US differences between new and experienced employees to other countries. It cannot establish the causal effect of training.

### Employee pay distributions

[`wage_distribution.py`](../src/cli/wage_distribution.py) checks seven [ILOSTAT](https://ilostat.ilo.org/topics/wages/) files and the [OECD gross earnings deciles](https://data-explorer.oecd.org/s/1v6) against their checksums. The ILO series are EAR_EMTA, EAR_EMTM and EAR_EMTG by sex, also by occupation, and EES_TEES counts by sex and occupation. Monthly wages use local currency within a survey. Ratios cancel the currency and scale. The full import contains 1,242 national surveys from 1990 to 2025, including 487 with all nine occupations and employee counts from the same survey. Newer reports may change results. The historical five-year check requires the same source, a complete six-year sequence, no reported break after the opening observation and stable coverage and currency flags.

The baseline prefers nine reported occupations. Within a year the wage survey supplies the counts where possible. If it lacks counts, the model uses another employee survey from the same year, marked in the app. In all, 72 countries have an occupational distribution, 70 since 2019. Seven more have only national distributions. Six of these 79 ILO profiles predate 2019. Israel, Japan, South Korea and New Zealand use the OECD full-time percentile ratios. The remaining 19 countries use the median relative pay in each percentile bin among the 70 recent profiles, normalized to preserve each field's mean. A pay level and a distribution can come from different sources or years. The app identifies the source of each.

### Work, household income and taxes

* [ILOSTAT earnings](https://ilostat.ilo.org/databases/cond/description/) supply 78 starting pay levels at current private-consumption PPP. Skip known net, inflation-adjusted and median values, and flag full-time-only estimates. Nine additional [national reports](history/earnings.json) use [World Bank private consumption parity](https://data.worldbank.org/indicator/PA.NUS.PRVT.PP). Annualize and rebase with [BLS CPI-U](https://www.bls.gov/regions/mid-atlantic/data/consumerpriceindexhistorical_us_table.htm). Use available months, including January–November 2026. October 2025 is missing. In the other 15 economies apply median observed pay as a share of output per worker. No real growth is assumed between the observation year and the starting estimate.
* [Australia](https://www.abs.gov.au/statistics/labour/earnings-and-working-conditions/average-weekly-earnings-australia/nov-2025) uses the average of original weekly pay in May and November 2025 times 52. [China](https://www.stats.gov.cn/english/PressRelease/202605/t20260518_1963740.html) uses urban private employers as a partial proxy. [Japan](https://www.mhlw.go.jp/toukei/itiran/roudou/monthly/r07/25cr/dl/pdf25cr.pdf#page=1) covers establishments with at least five regular employees. [Malaysia](https://www.dosm.gov.my/uploads/release-content/file_20260922154346.pdf#page=11) includes noncitizens. [Singapore](https://data.gov.sg/datasets/d_5d2a513a20f58239f8c449ea6c9b6ecd/view) covers employees contributing to the Central Provident Fund. [Uzbekistan](https://siat.stat.uz/data/500/?lang=en) uses the annual national series.
* [Iraq](https://www.ilo.org/sites/default/files/wcmsp5/groups/public/%40arabstates/%40ro-beirut/documents/publication/wcms_850359.pdf) uses table T16 of the 2021 survey. For [Madagascar](https://instat.mg/documents/upload/main/INSTAT_Epm21-22_06-2024.pdf#page=149) use section 4.10 on gross cash earnings in 2021–22. The ILOSTAT level of 0.43 PPP dollars per month has unresolved units. In [Qatar](https://beta.npc.qa/EN/statistics/Publications/Labor%20Report%202024%20-%202.pdf#page=42) the simple weighted average of nine reported cell means differs from the headline. Use the [published overall average](https://beta.npc.qa/EN/statistics/Publications/Labor_Force_Sample_Survey_2024_AE.pdf#page=45) of QAR 12,656. Use occupational wages and counts for the relative premium alone.
* [ILOSTAT occupation tables](https://ilostat.ilo.org/data/) give the employee-weighted office premium in 73 countries, bringing coverage to 74 with Qatar, the share of workers in office occupations in 84, and employees as a fraction of all employed people in 83. ISCO-08 major groups 1–4 form the office category and 5–9 the hands-on category. The pay comparison uses all nine groups in the same year, preferring identical surveys. Median premiums and employee fractions fill gaps. Employment composition can fall back to a sector-based estimate. The two broad categories each include many different tasks.
* [ILO hours](https://ilostat.ilo.org/databases/cond/) are matched to employee counts by survey and occupation in 78 countries. Use a national week for the others. All 102 have 2025 [modeled unemployment](https://ilostat.ilo.org/databases/iloest/). The 12-month-or-longer share in [duration-of-unemployment data](https://ilostat.ilo.org/topics/unemployment-and-labour-underutilization/) is available in 59. In the rest use the sample median. The share of long spells in a cross-section is a proxy for persistence, not a directly observed matching probability.
* [OECD Taxing Wages 2026](https://www.oecd.org/en/publications/taxing-wages-2026_3a5169ef-en/full-report/effective-tax-rates-on-labour-income-in-2025_b7bb1854.html) supplies 2025 gross wage, national and local personal income tax and employee social contributions for a single person with no children. There are 201 observations per country across 33 economies, at 50–250% of average earnings. Interpolate rates against the current simulated mean. Extrapolate toward contributions at the low end and hold the last effective rate above the grid. The other 69 economies use a blended ordinary-tax proxy. Household size changes transfers and total income. It does not create tax credits, joint filing or benefit eligibility.
* The corporate rate is the combined statutory rate, preferably the [OECD corporate income tax series](https://data-explorer.oecd.org/vis?df%5Bag%5D=OECD.CTP.TPS&df%5Bds%5D=dsDisseminateFinalDMZ&df%5Bid%5D=DSD_TAX_CIT%40DF_CIT&df%5Bvs%5D=2.0) in 2026 or 2025. Remaining values use the 2025 column of [Tax Foundation's country table](https://taxfoundation.org/data/all/global/corporate-tax-rates-by-country-2026/). Coverage is 102/102. Collection and applicable income are modeled separately.

### Funds, companies and international income

The [iShares MSCI ACWI ETF](https://www.ishares.com/us/products/239600/ishares-msci-acwi-etf) holding file dated 14 December 2026 supplies only starting geography. Sum equity market values by location and normalize over the 47 covered markets, representing 99.61% of reported equity value. Exclude cash and derivatives. The 102 individual country series are synthetic baskets. A zero starting weight keeps that market outside the all-world basket. The [MSCI ACWI](https://www.msci.com/indexes/index/892400/msci-acwi-index) reference at 30 November 2026 has a P/E of 19.52 and trailing dividend yield of 1.66%. [Sixty-two national profiles](benchmarks/multiples.json) provide their own trailing ratios on that date, covering 46 basket markets and over 99.99% of its modeled value. For example, the [US profile](https://www.msci.com/indexes/index/984000/msci-usa-index) gives 23.13 and 1.16%. The other 40 modeled economies use the global reference. Fund-level earnings and dividends sum over underlying positions, so they differ slightly from the index. In the [New Zealand profile](https://www.msci.com/indexes/index/955400/msci-new-zealand-index), trailing dividends exceed earnings. Preserve the observed initial yield but limit regular future payouts to positive earnings. The simulation defines its own share units and treatment of new issuance. See [method and limits](../README.md).

[IMF Balance of Payments](https://data.imf.org/Datasets/BOP) annual investment income provides separate receipts and outflows for 93 economies, using direct and portfolio equity income where available. Broader categories and imputed investment yields fill gaps. Gross positions are available in 101 economies. Absent counterparties outside the sample require reconciliation. Bilateral ownership, indirect pass-through and the split of listed profits across parent countries are estimates. A company can produce in one country, report profits in a second and pay owners in a third.

Gross positions are from Gian Maria Milesi-Ferretti (2026), [The External Wealth of Nations Database](https://www.brookings.edu/articles/the-external-wealth-of-nations-database/), The Brookings Institution, based on Philip R. Lane and Gian Maria Milesi-Ferretti (2018), “The External Wealth of Nations Revisited: International Financial Integration in the Aftermath of the Global Financial Crisis,” *IMF Economic Review* 66, 189–222. The importer takes the latest complete 2020–25 positions and converts millions of US dollars to dollars.

The same source supplies 3,547 current accounts in 101 countries between 1990 and 2025. The importer divides the negative of column W by positive current-dollar GDP in column Q and retains nulls. The [external funding check](../src/analysis/external.ts) uses the 2,140 deficit years and reports the error in predicting a large absorption of foreign funding. Changes to the value of existing holdings are separate.

[IMF International Investment Position](https://data.imf.org/Datasets/IIP) annual liabilities in USD use the latest common year from 2020 through 2025. The target equity share is direct and portfolio equity (`D_F5` and `P_F5_MV`) divided by direct, portfolio and other liabilities (`D`, `P_MV`, `O`). This keeps intra-company loans on the debt side. We omit financial derivatives from both sides of this calculation. For 84 economies the IMF supplies these components. For 17 others the EWN proxy uses the portfolio equity position plus the estimated equity part of direct investment over total liabilities. Across the 84 reporters, equity accounts for about 78.3% of direct liabilities by value. One remaining economy uses the cross-country median. Both proxies are labelled. Applying opening liability weights to new issues is a scenario choice.

Run `npm run data:ownership -- /tmp/ubi-market` and then `npm run model:backtest -- --save`. The optional cache directory holds `EWN.xlsx`, `iipmix.csv` and `income.csv`.

### New public companies

[`listings.py`](../src/cli/listings.py) extracts the annual number of deals, proceeds and total first-close equity value in millions of dollars from [Jay Ritter, IPO Statistics, Table 1a](https://site.warrington.ufl.edu/ritter/files/IPO-Statistics.pdf#page=4). It uses the 1980–2025 cohorts and the preceding year-end [US domestic market value from WFE via the World Bank](https://data.worldbank.org/indicator/CM.MKT.LCAP.CD?locations=US). The published sample excludes several classes of offerings, including funds, ADRs and low offer prices. The [history](history/listings.json) includes the source URLs and file hashes. The PDF at that address changes over time.

Use `npm run data:listings -- /tmp/ubi-market` with the original `IPO-Statistics.pdf` and `historical/CM.MKT.LCAP.CD.zip` in the cache. The importer requires `pdftotext`. Then `npm run model:backtest -- --save` joins those rows to US investment, operating capital, inflation and after-tax earnings, recomputes [ownership estimates](benchmarks/listings.json), and replays share returns. See the [method, validation and coverage limits](../docs/assumptions.md#who-owns-new-growth).

### Valuation and borrowing history

[`swings.py`](../src/cli/swings.py) reads the [iShares MSCI ACWI ETF](https://www.ishares.com/us/products/239600/ishares-msci-acwi-etf) growth chart, net of expenses with dividends and gains reinvested. It pins the 214 monthly observations from the first month-end after inception through December 2025. The checksum covers the selected dates and values because the page also has daily quotes. The historical [CPI-U](https://fred.stlouisfed.org/series/CPIAUCNS) file also supplies the annual equity replay. Only [October 2025](https://www.bls.gov/cpi/additional-resources/2025-federal-government-shutdown-impact-cpi-faq.htm) uses interpolation between adjacent CPI levels. The importer removes the full-period growth trend. The checker adds it back to reproduce the peak and trough independently.

[`market_history.py`](../src/cli/market_history.py) records URLs and SHA-256 checksums in the frozen history. Use the original four downloads (`z1.zip`, `cpi-dec.csv`, `gs10.csv`, `ebp.csv`) with `npm run data:stocks -- /path/to/inputs` when the online vintages change. The offline checks use the stored extract. A later update to the research spread file may revise earlier observations.

* [US Financial Accounts, December 10, 2026](https://www.federalreserve.gov/releases/z1/20261210/z1_csv_files.zip) tables S11.1.i.a and S11.1.b. Net saving plus dividends paid represents after-tax business income. The fixed asset proxy sums the preceding fourth quarter’s historical-cost structures, equipment and intellectual property. The nonfinancial equity revaluation, net issues and year-end liability levels are distinct. Changes not explained by flows or revaluation are below 0.2% of opening value in all 80 observations.
* [BLS CPI-U](https://fred.stlouisfed.org/series/CPIAUCNS) and [Federal Reserve GS10](https://fred.stlouisfed.org/series/GS10) monthly observations via FRED, using December levels. The [Federal Reserve economic research file](https://www.federalreserve.gov/econres/economic-research-data.htm) supplies December `gz_spread` values, the full corporate spread. The [research note](https://www.federalreserve.gov/econresdata/notes/feds-notes/2016/recession-risk-and-the-excess-bond-premium-20160408.html) distinguishes the full spread from the component associated with risk appetite. Both GS10 and the full spread are expressed in percentage points.

### Fixed assets and buildings

[Feenstra, Inklaar and Timmer, Penn World Table 11.0](https://www.rug.nl/ggdc/productivity/pwt/?lang=en) and [the data release](https://doi.org/10.34894/FABVLR) are used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [The importer](../src/cli/capital.py) joins the checked main, national accounts and capital detail workbooks on country and year. These are derived ratios and indices. The reference publication is [The Next Generation of the Penn World Table](https://doi.org/10.1257/aer.20130954).

For each of 97 economies the opening estimate takes 2021–23 medians of total current-cost net assets divided by nominal GDP, the share accounted for by structures, the reported depreciation rate and nominal fixed capital formation divided by GDP. The output-to-peak adjustment uses the same three years and national real GDP. The other five economies, Afghanistan, Cuba, Guyana, Papua New Guinea and Somalia, use sample medians of the active ratio, depreciation and structure share and their aggregate investment indicator for the initial pipeline. The history file retains changes in capital, deflated structures and output relative to 2020 for a separate historical check.

Martino Pesaresi and Panagiotis Politis (2023), European Commission Joint Research Centre, [GHS-BUILT-S R2023A](https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA) and [GHS-BUILT-V R2023A](https://doi.org/10.2905/AB2F107A-03CD-47A3-85E5-139D8EC63283). [The importer](../src/cli/buildings.py) aggregates nonresidential built surface in m² for 1980, 1990, 2000, 2010 and 2020 and volume in m³ for 2020, using the WGS84 30 arc-second rasters. The source values are already totals per cell. Rasterizing Natural Earth at the exact source grid offset assigns cell centers to countries. Boundaries, coastal pixels and mixed-use buildings add measurement error, especially in small economies. Some years interpolate from the same imagery. These numbers represent predominantly nonresidential buildings of all kinds, including public buildings.

The capital refresh accepts a cache directory. The raster job uses the same Python environment as the solar job. Save the six original archives under the names printed by `--sources` in `.cache/geodata` or pass a different directory. Each file has a pinned SHA-256 digest. Large transfers should bypass proxy settings. After generating both histories, rerun the backtest to update the compact footprint model and check the holdout.

```sh
npm run data:capital -- /tmp/ubi-market
-e PYTHONPATH=/tmp/ubi-solar npm run data:buildings -- --sources
-e PYTHONPATH=/tmp/ubi-solar -e GDAL_CACHEMAX=320 npm run data:buildings
npm run model:backtest -- --save
```

### Electricity and heat

[Global Energy Monitor, Global Integrated Power Tracker](https://globalenergymonitor.org/projects/global-integrated-power-tracker/), August 2026 release. The extract aggregates construction by modeled country, fuel and reported start year. Exclude pumped storage, assign shared hydropower to the receiving grids, and model delivery dates where absent. The sample covers about 1,498 GW under construction in 95 economies. This is nameplate capacity. The model separately computes firm output, build time and carrying value. See the workbook for source-specific credits, including TransitionZero Solar Asset Mapper. Respect the applicable [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) source terms.

D. Franzmann, H. Heinrichs and D. Stolten (2025), [Global geothermal potential dataset, version 2](https://data.mendeley.com/datasets/sbs8k66bwf/2), DOI 10.17632/sbs8k66bwf.2, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [extract](../src/cli/geothermal.py) aggregates technical potential to country bands by euro cents per kWh, totaling 11.89 TW in 93 modeled economies. The [underlying study](https://publications.rwth-aachen.de/record/1012258/files/1012258.pdf?version=1) motivates 90% availability and the conversion from a levelized cost to an overnight-cost floor. The model uses a 30-year life, 8% cost of capital, annual operations at 2% of capital and an assumed $1.10 per euro for that conversion. A site may be technically suitable even if investment never pays.

### Solar sites and calendars

[Global Photovoltaic Power Potential by Country](https://datacatalog.worldbank.org/search/dataset/0038379/global-photovoltaic-power-potential-by-country), © 2020 The World Bank, financed by ESMAP and provided by Solargis. Adapted under [CC BY 4.0 with mandatory additional dispute resolution terms](https://globalsolaratlas.info/support/terms-of-use). The [study](https://documents1.worldbank.org/curated/en/466331592817725242/pdf/Global-Photovoltaic-Power-Potential-by-Country.pdf#page=25) describes the exclusions. The original mask package contains the full license notice. The additional terms provide for WIPO mediation and then UNCITRAL arbitration.

The [importer](../src/cli/solar.py) sums the 30 arcsecond cells in the World Bank Level 2 mask inside the Natural Earth boundaries used on the map. It checks the component layers against the published mask. A second pass admits sites more than 25 km from settlements, preserving exclusions for dense forest, urban areas, water, cropland, terrain and protected land. Satellite classification and country boundaries are approximate. Area is spherical and scaled down where mapped coverage exceeds national land statistics. The extra line is an area-weighted great-circle estimate from a remote site to the nearest cluster, using the existing buffer at 1/8° resolution. It does not measure an actual route or guarantee access across a border.

Daily yield by month comes from the same World Bank workbook for 99 economies. [JRC PVGIS 5.3](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/using-pvgis-5/api-non-interactive-service_en) supplies three representative locations each for Finland, Iceland and Taiwan. Their average fixed-array output with optimal orientation and 14% system losses sets seasonal variation. National mean annual yield remains the `pv_potential` observation. Site coordinates and response checksums are embedded in the extract. For the reflectivity calculation, column K of the first workbook sheet supplies global horizontal irradiation in kWh/m²/day. For the same three missing economies the second PVGIS request uses zero panel tilt. Divide the three-site mean annual horizontal irradiation by 365. The script separately checks the digest of all nine annual values.

[Joshi et al. (2024), global rooftop data](https://doi.org/10.5281/zenodo.11085013), [methods](https://www.nature.com/articles/s41597-024-03378-x). A single 2020 baseline from the SSP2 series provides gross rooftop area. Border cells are split by mapped land coverage. The usable fraction, module density, siting permission and treatment of a typical day are assumptions described in [the model notes](../docs/assumptions.md). Future SSP projections are excluded.

The solar generator needs Python 3.12 and the packages pinned in [solar-requirements.txt](../src/cli/solar-requirements.txt). After `data:build`, use an isolated package directory. The script downloads the necessary byte ranges, checks SHA-256 and caches them under `.cache/geodata` or the supplied directory.

```sh
python3 -m pip install --target=/tmp/ubi-solar -r src/cli/solar-requirements.txt
-e PYTHONPATH=/tmp/ubi-solar -e GDAL_CACHEMAX=480 npm run data:solar
```

### Wind sites and timing

[NREL / US Department of Energy, CFDDA wind supply curves](https://data.openei.org/submissions/273), June 2013 workbook, adapted under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [importer](../src/cli/wind.py) pairs the reported GW and annual TWh for each productive distance, depth and resource class. It retains 3,108 classes in 102 economies, including marine sites in 83. The sample contains about 734 PWh a year of technical energy before local transmission, storage and site-access assumptions. These engineering estimates use older turbine designs. The survey excludes protected, urban and high-elevation areas and screens land cover. Offshore cells are 5–100 nautical miles from land and assigned by economic zone. Alaska and Hawaii remain outside the continental US entry. Sudan and Serbia use the ratio of modern to historical land area where borders changed, with no Serbian offshore sites.

The `wind50` field uses the area-weighted mean over national land, averaging the 24 local hours and weighting months by days. It keeps the original m/s at 50 m, before the turbine height and power transformations. This approximates ventilation for the local heat experiment.

[NASA POWER](https://registry.opendata.aws/nasa-power/) provides 2001–2020 [MERRA-2](https://power.larc.nasa.gov/docs/methodology/data/sources_meteorology/) 50 m wind-speed normals, 24 hours in local solar time for each month, at 0.5° × 0.625°. The [download script](../src/cli/wind_data.py) gets the 288 required chunks of `power_merra2_climatology_spatial_lst.zarr`. The importer checks the inventory hash and each object. At 1/8° it uses the map boundaries for the land profile and nearby marine cells within 100 nautical miles for the sea profile. Iraq uses a northern Gulf cell because its short coastline is missing at this resolution. This approximation affects timing only. The quantity and jurisdiction of offshore generation come from NREL.

The representative power curve uses the [NREL reference turbine](https://www.nrel.gov/docs/fy23osti/84795.pdf#page=2) operating speeds of 3, 11.4 and 25 m/s. Mean speeds scale to 90 m with an assumed 1/7 shear exponent. Rather than evaluating one turbine at the average wind speed, the importer integrates a cubic ramp and flat rated section over a Rayleigh distribution. It normalizes the day-weighted annual mean for each country and location type. The profiles are climatological averages. They do not model changing weather, individual sites or cross-country storm correlation.

After `data:build`, the import can be repeated in an isolated Python 3.12 environment. The inventory and completed chunks persist across interruptions.

```sh
python3 -m pip install --target=/tmp/ubi-wind -r src/cli/wind-requirements.txt
env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy python3 src/cli/wind_data.py .cache/geodata/merra
-e PYTHONPATH=/tmp/ubi-wind -e OPENBLAS_NUM_THREADS=1 npm run data:wind
```

### Fuel and emissions

Production, reserves and additional resources come from Bundesanstalt für Geowissenschaften und Rohstoffe (2026), [BGR Energiedaten 2025](https://doi.org/10.25928/es-2025-tab), Hannover, tables A-3, A-8, A-15, A-23 and A-30. Use 2024 flows, with distinct energy densities for hard coal and lignite. The sample captures about 95.3% of world oil production, 94.4% of gas and 99.3% of coal. Resources exclude reserves. Discovery transfers energy between the categories.

[US EIA International Energy Statistics](https://www.eia.gov/international/data/) provides 2024 primary consumption and electricity generated by fuel. The [bulk file](https://api.eia.gov/bulk/INTL.zip) series are 4411, 4413, 4415, 30-12, 31-12 and 32-12. The importer converts to EJ, uses a midpoint for small censored values, and records missing and revised observations. Afghanistan has no reported gas use in the extract and receives zero. Botswana hard-coal reserves use EIA 7-6. Where reserves are below one observed year of production, count only that year as the minimum and subtract the difference from resources. This applies to Belgium gas, Ethiopia coal and Bangladesh oil. The closed sample matches suppliers to users separately by fuel.

The [World Bank December 2026 Pink Sheet](https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Pink-Sheet-December-2026.pdf) supplies January–November 2026 reference prices. The [fuel importer](../src/cli/fuels.py) weights the first three quarters and October and November by month, averages coal benchmarks and takes the geometric mean across gas regions. Approximate prices in US dollars per GJ are 14.54 for oil, 9.16 for gas and 4.60 for coal. International fuel is pooled by type. The current model omits pipeline-specific and refinery-specific bottlenecks.

Historical territorial emissions come from [Our World in Data](https://github.com/owid/co2-data). Changes in the mix use crude oil, natural gas and other bituminous coal as proxies, respectively 73.3, 56.1 and 94.6 kg CO₂/GJ from [IPCC 2006, volume 2, table 2.2](https://www.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_2_Ch2_Stationary_Combustion.pdf#page=16). A country-specific factor preserves the opening total, including process emissions. This approximation cannot separate future cement or other noncombustion sources.

### Lithium and battery storage

Run `npm run data:lithium -- /tmp/ubi-market` to use an archive or omit the directory for a fresh download. [The extraction script](../src/cli/lithium.py) pins the two-page [USGS MCS 2026 lithium table](https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-lithium.pdf) by SHA-256. The numerical transcription was checked against the publication. Estimates are contained lithium, in tonnes. The Australian reserve figure is 8.4 million tonnes under the table's definition. The leading 6 is a footnote marker.

* National reports give 260,380 tonnes of 2025 mine output in the sample. Zimbabwe falls outside it. US output is withheld. The model starts the USA with disclosed deposits and no identified production. The sample covers about 90% of the rounded global total excluding the US. Explicit resource figures cover 25 economies. Deposits total 145.031 million tonnes **including** 35.97 million tonnes of reserves. USGS footnote 7 identifies ten countries with 2.4 million tonnes of collective reserves. Their disaggregation by measured resources is an estimate. Unassigned global rounding differences stay outside the sample.
* The table's $9,000 per tonne of battery-grade carbonate is the 2025 reference. Rebase by US CPI, then convert to contained lithium using the ratio 73.89 / 13.88. Neither a spot quote nor a measured mine-gate price is available for every country. [IRENA's storage review, p. 24](https://www.irena.org/-/media/Files/IRENA/Agency/Presentations/Technology/2026/Oct/IRENAInsights_RPGC2025.pdf#page=24) reports 307 GWh added in 2025. USGS gives total use of 263,000 tonnes and 88% of use in batteries. Subtract the estimated stationary segment once before estimating competing use and the portion that can later return from vehicle and consumer batteries.
* Reference capital for brine is based on [Cauchari-Olaroz, section 18](https://www.sec.gov/Archives/edgar/data/1440972/000106299326005797/exhibit99-1.htm), $1,013,675,846 for 40,000 tonnes of lithium carbonate per year. For hard rock use [Carolina Lithium's 2021 feasibility study](https://www.sec.gov/Archives/edgar/data/1728205/000114036121041474/brhc10031818_ex99-1.htm), $988 million for 30,000 tonnes of lithium hydroxide monohydrate annually. Rebase the latter project by US CPI, convert by product composition and include chemical processing. These examples imply about $135,000 and $245,000 per annual tonne of contained lithium, without claiming representative international project quotes.
* [The input tables for concentration and chemical processing, pp. 36–37](https://cdnbbsr.s3waas.gov.in/s3716e1b8c6cd17b771da77391355749f3/uploads/2023/10/202310122133423479.pdf#page=36) give MJ per tonne of material. For one tonne of carbonate multiply the product-process allocation for concentrated brine by 4, or the energy per tonne of spodumene concentrate by 7.30. Add conversion energy, scale fuels on the usual useful-energy basis, then convert to MWh per tonne Li. The country incurs both stages, even if a real producer might export the concentrate. Argentina, Bolivia and Chile use the brine proxy, China an even mixture, and the rest the hard rock proxy. These proxies affect project economics and electricity, with no reserve multiplier.

The sodium battery is a constructed engineering comparison. [Degen et al., figures 3 and 4](https://chemistryforsustainability.org/sites/default/files/2024-12/j-of-industrial-ecology-2024-degen-comparative-life-cycle-assessment-of-lithium-ion-sodium-ion-and-solid-state.pdf#page=5) estimate 374 g of copper and 170 g of aluminium foil per kWh for a high-energy LFP cell. Their high-energy sodium design uses two aluminium collectors. Assume 195 g per collector, retaining pack wiring and housing from the lithium pack. The collector geometry uses a layered-oxide example. The assumed cathode is nickel-free [sodium iron pyrophosphate (NFPP), table 1](https://juser.fz-juelich.de/record/1054291/files/1-s2.0-S2666248525000241-main.pdf#page=5). At 128 Ah/kg, 3.1 V and a 0.2 V hard-carbon anode, one kWh requires 1000 / (128 × 2.9) kg of cathode. Use the iron fraction of Na₄Fe₃(PO₄)₂P₂O₇. Together with the pack housing that gives 0.76 kg iron, 1.226 kg aluminium and 0.100 kg copper per kWh before further material substitution. This is a proxy for stationary cells. Actual designs and future densities will vary.

### Mine capacity and production history

Run `npm run data:mine-history -- /tmp/ubi-market` against the local archive, then `npm run model:backtest -- --save`. The [importer](../src/cli/mining_history.py) verifies the releases and checksums for annual aggregates. A run with no archive path fetches the source files.

* [British Geological Survey World Mineral Statistics](https://www.bgs.ac.uk/mineralsuk/statistics/world-mineral-statistics/world-mineral-statistics-data-download/) provides production by commodity from [the BGS API](https://ogcapi.bgs.ac.uk/collections/world-mineral-statistics). Aggregate each year across all reporting economies for 1970–2024. The yearbook distinguishes withheld, missing and nil entries. Missing quantities make no contribution to the aggregate. Use each metal's own year-over-year change. Iron ore is gross ore in this comparison. The production accounts below use WMD contained Fe.
* [World Bank Pink Sheet](https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/world-bank-commodities-price-data-the-pink-sheet), annual workbook, real 2010 USD. The importer takes the seven individual metal prices through 2025, including iron ore. Historical prices are deflated by the manufactures unit value index. Production and prices before 1980 provide lagged observations only.
* USGS reports 2025 production and year-end capacity for [aluminium smelters, p. 2](https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-aluminum.pdf#page=2) and [copper mines, figures 3 and 4](https://doi.org/10.5066/P13AAVLS). Output and capacity use the same national definition within each pair. The importer folds small individually reported copper producers into the rest of the world when USGS provides only a joint capacity estimate. Ratios preserve WMD's geography and physical opening totals. Capacity also covers the highest reported output of the past five observations. Other metals employ only those recent peaks.
* World copper capacity is 29,774.9 kt/yr in 2025 and is projected at 32,603.1 in 2030. The earlier [USGS outlook through 2029](https://www.usgs.gov/data/world-minerals-outlook-2029-cobalt-gallium-helium-lithium-magnesium-palladium-platinum-and-titanium) has gross [lithium capacity](https://www.sciencebase.gov/catalog/item/67b8b168d34e1a2e835b7e6c) of 348.7 kt/yr in 2025 and 561.7 in 2029. Each release supplies annual points. These are engineering estimates. The allocation of later additions to current producers and the assumption that a share of these projects has already secured funding are scenario choices. The model exposes that share in Construction.

### Where new mines can be built

Run `npm run data:deposits` and `npm run model:backtest -- --save`. The [importer](../src/cli/deposits.py) verifies both input files by SHA-256. The [history](history/deposits.json) contains the observations before allocating locations. The [benchmark](benchmarks/deposits.json) contains the allocation and test scores.

* [USGS Mineral Commodity Summaries 2026](https://www.usgs.gov/data/mineral-commodity-summaries-2026-data-release), [data release](https://doi.org/10.5066/P1WKQ63T), [commodities table](https://www.sciencebase.gov/catalog/file/get/69837e43b66b01367d7ec7c7?name=MCS2026_Commodities_Data.csv). Use the 2025 world production, world reserves, national reserves and “Other countries” rows for seven minerals. Compare like units of mine output and reserves, including ore by iron content and bauxite in dry tonnes. Convert thousand and million tonnes to tonnes before calculating shares. The stock to flow ratios in years are 54.4 for iron, 65.9 for bauxite, 42.6 for copper, over 35.9 for nickel, 21.1 for lead, over 20.7 for tin and 18.5 for zinc. The calculation uses the reported lower bounds where marked, including the nickel residual. [Reserve definitions](https://pubs.usgs.gov/periodicals/mcs2026/mcs2026.pdf#page=221) depend on economics and knowledge at a given date.
* [World Mining Data 2026, table 6.4](https://www.world-mining-data.info/wmd/downloads/XLS/6.4.%20Production_of_Mineral_Raw_Materials_of_individual_Countries_by_Minerals.xlsx) gives recent annual production. Take the mean from 2020 through 2024. The location model uses bauxite mines, while opening aluminium output in the equipment market uses smelters.
* Preserve the 79 national figures within the sample. Named locations outside it retain their shares, including 9.4 billion tonnes of bauxite in Guinea and Jamaica, 4.4 billion tonnes of iron content in Mauritania and 7.1 million tonnes of nickel in New Caledonia. Use the sum of named and pooled stocks to normalize shares because published world totals are rounded. The only pool distributed among other modeled countries is “Other countries”. Further unmodeled deposits in that pool remain an upward bias.
* [Location test](../src/analysis/deposits.ts). Among countries with known reserves, predict shares from a weighted mean of their production shares and land shares. Optimize in steps of 0.01 for the smallest mean fraction of tonnage that must move to match reported locations, half the sum of absolute share errors. Fit on six metals at a time and score the seventh. Error averaged 23.11% compared with 26.68% using output and 44.11% using land. Refitting on all seven gives 81% weight on output and 19% on land. This tests allocation across reporting countries. Smaller unknown sites can be less predictable, and a land-based share is no evidence of a discovery.

### Metals and equipment

The Austrian [World Mining Data 2026](https://www.world-mining-data.info/wmd/downloads/PDF/WMD%202026.pdf), [table 6.4](https://www.world-mining-data.info/?World_Mining_Data___Data_Section), gives the 2020–24 country series. Use 2024 production of iron, aluminium, copper, nickel, lead, tin and zinc, with each price fixed initially at the January–November 2026 [World Bank benchmark](https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Pink-Sheet-December-2026.pdf). Divide the 62% grade ore quote by 0.62 to price iron content. About 98% of global production by this valuation is represented across 71 producers in the sample. Mineral revenue is estimated from physical production. The model computes resource rents separately. Reserve indicators and observed output inform the regional opportunities for new extraction. Land and exclusive economic zone area are speculative exploration proxies.

National Laboratory of the Rockies (NLR), U.S. Department of Energy, [Energy Materials Properties Database](https://apps.openei.org/EMPD/resources), 2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [The equipment importer](../src/cli/equipment.py) reads the [version 1.0 material CSV](https://apps.openei.org/EMPD/public/zip/empd-v1.0.csv.zip) from July 2023, selects technologies and aggregates component quantities into seven metals. Structural steel is an iron proxy. Design substitutions and other sources are explained in the [assumptions](../docs/assumptions.md). The bills track major metals, not the complete mass, chemistry or cost of every component.

### Transmission materials

[Line bills](../src/model/line-metals.ts) use representative high-voltage direct-current designs. Actual routes can require different voltages, conductors and station layouts.

* [NLR’s transmission supply-chain study](https://www.govinfo.gov/content/pkg/GOVPUB-E9-PURL-gpo253902/pdf/GOVPUB-E9-PURL-gpo253902.pdf#page=15), Tables 1, 3 and 5 and Section 2.2.2, supplies the US inputs. Use 55,650 lb of aluminium and 10,800 lb of steel per mile of 525 kV overhead conductors, scaled from a 4 GW circuit. For the 500 kV lattice tower design use 3.5, 0.5, 0.25 and 0.25 structures per mile at 13.5, 19.9, 23 and 29.7 short tons each. At each end allow 1.1 MVA of transformers per MW, the midpoint of the reported range for voltage-source converters. Use 600 kg/MVA and count 60% as steel including electrical steel and 30% as copper.
* [RWTH Aachen, Table B1](https://publications.rwth-aachen.de/record/1017976/files/1017976.pdf#page=11) gives 22.02 kg copper, 12.25 kg lead and 19.88 kg steel per metre of one 525 kV XLPE subsea cable. Assume two main conductors per [2 GW bipolar connection](https://incose.nl/wp-content/uploads/2025/11/INCOSE25-TenneT.pdf#page=5). For a 100 km route the cables alone require 4,404 tonnes of copper. Both stations add another 792 tonnes.
* Steel uses the model's iron-content proxy. Exclude foundations, auxiliary conductors, metallic returns, communications, insulation and elements outside the seven-metal account. The cost and loss assumptions are documented under [sunlight and storage](../docs/assumptions.md#sunlight-and-storage).

## Indicator file

```json
{
  "id": "eez_area_km2",
  "unit": "km²",
  "source": { "name": "Sea Around Us EEZ areas", "url": "https://…", "retrieved": "2026-12-15" },
  "values": {
    "ARG": { "v": 1159063, "y": 2020 },
    "BOL": { "v": 0, "y": 2020, "note": "landlocked" },
    "SOM": { "v": 825052, "y": 2020, "src": "https://…", "est": true, "note": "claimed EEZ; boundary disputed" }
  }
}
```

- `id` and `unit` must match the registry exactly (copy the unit string).
- `v` is a plain number in the registry unit. Convert before writing: billions
  → full dollars, hectares → km², shares → percent. No strings, no thousands separators.
- `y` is the year the figure refers to (not the year it was published or retrieved).
- `src` — only when a value comes from a different page than the file-level `source.url`.
- `est: true` — the value is an estimate, a proxy or derived by you rather than a
  published figure. Always explain in `note`.
- Countries are ISO 3166-1 alpha-3 codes. Only the modeled set (below) is used.
- `coverage: 'full'` indicators need a value for every modeled country.
  `coverage: 'sparse'` indicators list only the countries where the value is
  material; everyone else takes the registry fallback (usually 0).

## Patch file

```json
{
  "author": "gaps-core",
  "values": {
    "services_va_pct": { "VEN": { "v": 52.1, "y": 2022, "src": "https://…", "est": true, "note": "…" } }
  }
}
```

Every patched value needs its own `src` URL. A patch overrides the indicator file.

Record observation years and machine-readable units. A proxy or derived number needs `est: true`, a source and an explanation. The country list below defines the current sample. Adding a country also requires the corresponding projection series and data-loader coverage.

## Modeled countries (ISO3)

- **North America**: USA United States, CAN Canada, MEX Mexico
- **Central America & Caribbean**: GTM Guatemala, CRI Costa Rica, PAN Panama, CUB Cuba, HTI Haiti, DOM Dominican Republic
- **South America**: BRA Brazil, ARG Argentina, CHL Chile, COL Colombia, PER Peru, VEN Venezuela, URY Uruguay, PRY Paraguay, BOL Bolivia, ECU Ecuador, GUY Guyana
- **Western Europe**: DEU Germany, FRA France, GBR United Kingdom, ITA Italy, ESP Spain, NLD Netherlands, BEL Belgium, CHE Switzerland, AUT Austria, SWE Sweden, NOR Norway, DNK Denmark, FIN Finland, IRL Ireland, PRT Portugal, GRC Greece, ISL Iceland
- **Eastern Europe**: POL Poland, CZE Czechia, HUN Hungary, ROU Romania, EST Estonia, SRB Serbia, UKR Ukraine, RUS Russia
- **Middle East & North Africa**: TUR Türkiye, SAU Saudi Arabia, ARE United Arab Emirates, QAT Qatar, KWT Kuwait, IRN Iran, IRQ Iraq, ISR Israel, JOR Jordan, YEM Yemen, EGY Egypt, MAR Morocco, DZA Algeria
- **Sub-Saharan Africa**: NGA Nigeria, ETH Ethiopia, COD DR Congo, ZAF South Africa, KEN Kenya, TZA Tanzania, UGA Uganda, RWA Rwanda, GHA Ghana, CIV Côte d'Ivoire, SEN Senegal, MLI Mali, AGO Angola, MOZ Mozambique, ZMB Zambia, NAM Namibia, BWA Botswana, MDG Madagascar, SOM Somalia, SDN Sudan
- **Central & South Asia**: KAZ Kazakhstan, UZB Uzbekistan, MNG Mongolia, IND India, PAK Pakistan, BGD Bangladesh, LKA Sri Lanka, NPL Nepal, AFG Afghanistan
- **East & Southeast Asia**: CHN China, JPN Japan, KOR South Korea, TWN Taiwan, IDN Indonesia, VNM Vietnam, THA Thailand, PHL Philippines, MYS Malaysia, SGP Singapore, MMR Myanmar, KHM Cambodia
- **Oceania**: AUS Australia, NZL New Zealand, PNG Papua New Guinea
