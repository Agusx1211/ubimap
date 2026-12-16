# UBI Map

[![World map of simulated monthly UBI per person in 2036](docs/cover.png)](https://agusx1211.github.io/ubimap/)

**[Open the live map](https://agusx1211.github.io/ubimap/)**

Explore how automation might affect public budgets, jobs, salaries and a household's savings across **102 economies from 2026 to 2100**. Each economy can buy machines or sell them, pay for new power, trade materials and own businesses abroad. The model calculates what could reach residents after taxes, public services, interest and investment.

The paths are conditional scenarios. They show what follows from the selected assumptions. The fast and slow lines vary the pace of automation and carry no probability weights. Results far into the future are particularly sensitive to engineering costs, resources, competitive entry and public policy.

## Use the map

* **Explore** jumps to a section of the current report. Copy the address to share the selected year, region, assumptions and section.
* **UBI** shows monthly payments per resident, including children. The default unit is purchasing power at 2026 US prices. Hatched countries pay zero. The world headline is a population-weighted median. Switch off **Fit year** to use the same color scale throughout the timeline.
* **Salaries** splits gross and estimated take-home pay for office and hands-on jobs. Compare two dates to see how productivity, hours, task demand, machine use, job competition and prices changed the pay packet. Check weekly hours, unemployment, exits and returns to the labor force. **Household** combines selected earners, other residents, UBI and optional all-world cash distributions. Selected jobs are assumed to be held.
* **Median** in Salaries maps annual gross pay at the middle of the employee distribution. The chart also shows the 10th and 90th percentiles. Open **Pay at different levels** to compare office and hands-on pay, how much the median worker keeps after tax, and where the estimates come from.
* **Pay while learning a job** compares first-year pay, second-year pay and experienced pay. Open `#m=pay&c=USA&y=2036&detail=new-hires`. Under **Scenario → Jobs & pay**, set the new hire gaps to zero to test immediate proficiency.
* **Jobs** follows workers from their starting field through up to ten annual job changes. In **Household**, pick an average, 10th percentile, median or 90th percentile paycheck. See how take-home income changes if today's jobs differ from the starting ones.
* **Grocery costs & food supply** compares UBI and take-home pay with one local reference basket per person. Try `#m=household&c=USA&y=2036&hh=1.1.2&earn=median&detail=groceries`. Prices are available for 96 economies. The world view weights the comparison by population.
* **Food from electricity** in Scenario settings lets new plants bid for power, equipment and funding. Compare the 10% [reference efficiency](docs/assumptions.md#food-from-electricity) with `#y=2036&t=energyToCalories&diet=30&detail=groceries`. The cost comparison shows why the cheapest site might still receive no orders.
* **Can savings cover living costs?** in Household compares monthly pay and UBI with your budget. A world fund can cover a shortfall or receive a deposit from surplus income. Compare the same twelve weak months early and late. Try `#m=household&c=USA&cash=100000&earn=median&y=2036&spend=3800&stop=2029&detail=spending`. Remove `c=USA` to compare all 102 places.
* **ETFs** follows a hypothetical investment. Each synthetic share starts at $100 in 2026. Choose the purchase year, initial amount, deposits each year and annual fee. Compare gains, cash distributions and reinvested value. The map shows growth per dollar invested at the chosen date, while the chart includes all your deposits. Country funds follow companies attributed to that market. The all-world portfolio starts with measured geography and drifts with market values.
* **Who owns new growth?** compares the same investment when firms join the fund after expanding their assets, when earnings set records or at a steady historical pace. Open `#m=return&y=2036&cash=100000&detail=ownership`. Compare the three balances with identical company accounts, save every year or rerun the model to include changes in foreign ownership and investment. The [calibration](docs/assumptions.md#who-owns-new-growth) uses US listings. How much future AI value stays private is highly uncertain.
* **How far could this fund fall?** in ETFs lets you replay monthly swings from a real all-world fund across the last one, five or ten funded years. Compare balances and losses, choose a historical start month and download that path.
* **Robots 99% by 2031** changes which physical tasks a frontier machine can perform. In **Explore** select **What if robots reach 99% by 2031?** or use `#m=pay&c=USA&y=2036&detail=robots-2031`. The two columns keep the same pace, rate history, taxes and portfolio. Compare deployment, employee pay, monthly UBI, installed robots, production and a reinvested fund. Select a year on the order chart. Follow requests through local financing, power reservations, factory offers, payment and delivery. The report identifies which delivery year still contributes the most to the fleet difference. Country views show how tax receipts and service costs change. **Download both runs** saves 150 annual rows. Fund prices and portfolio balances use 2026 USD. Equipment budgets use opening output prices. Earnings, fiscal flows and UBI use 2026 US purchasing power. Shares and fractions run from 0 to 1.
* **Electricity** lets you restrict which solar and wind sites may be built on, and vary landowners’ asking prices. All screened sites can receive bids by default. In each country, open **Solar sites & seasons** to compare leased land, rent paid and rent received.
* **Power for new equipment** separates the electricity needed when a machine starts running from the energy needed to build it. Follow the supply from existing connections, earlier projects and new orders, see the remaining gap and compare expected with actual purchases. Try `#y=2036&c=USA&detail=power-orders`.
* **Temperature change** maps warming since 2026. Rising temperatures feed back into power demand, farming and work. A warning flags extreme heat. The map also charts automation, robot use, energy supply and living costs over time.
* **Mines & smelters** separates operating capacity, planned shifts, tonnes lost to power shortages and investment in new sites. Mines and recyclers can bid away hours from other electricity users when metal is scarce. Select a metal to trace its use in power plants, wires and robots. The same view shows new mine proposals, the countries purchasing capacity, when it opens and the USGS evidence for local deposits. Try `#c=CHL&y=2036&detail=mine-output&metal=copper`. Construction settings let you test the outlook for earlier projects and the response of idle plant to higher prices.
* In **Trade & foreign ownership**, filter routes to **Food** to see how much of a country's food comes from abroad and who buys its production. Farm income can cross in both directions. Try `#c=BRA&y=2036&trade=food&detail=trade`.
* **Trade & foreign ownership** shows who pays for new projects, who owns the shares and how much returns to residents as interest and dividends. Open `#c=ZMB&y=2036&detail=trade` and compare it with `&flows=0` appended to see what happens if countries rely on domestic saving. **Scenario settings → Markets** varies the response of [cross-border investment](docs/assumptions.md#who-finances-new-projects) to differences in returns.
* **Storage & lithium** shows what battery makers pay, their competition with other buyers, when they switch chemistry, and how mine openings and recycling affect supply.
* Select a country to compare it with another, inspect who gets additional income, trace trade, examine local bottlenecks and see where inputs came from. Scenario changes, country, metric, year, comparison, household and investment persist in the URL. The download exports all years for the selected economy or all 7,650 country-years from the world view.

Open `#m=median&c=USA&y=2036` for the US median salary, `#y=2036&detail=mine-output` for copper use or `#m=return&y=2027&detail=swings&span=1&swing=low` for the weakest historical finish on a one-year investment.

Other examples to append to the page address include `#m=return&y=2036&cash=100000`, `#m=household&c=USA&y=2036&hh=1.1.2&earn=median&div=1&detail=household-jobs` and `#t=earlyRobots&y=2031`. The household link selects one office earner, one hands-on earner, two other residents and dividends.

## Run locally

Install the dependencies, check and build the data, then build and serve the app:

```sh
npm ci
npm run data:check
npm run data:build
npm run build
npm run preview -- --host 0.0.0.0 --port 5173 --strictPort
```

Open `http://localhost:5173/`. For live editing, use `npm run dev` on an available port. The application uses the bundled input files. No API credentials, network queries to the original data providers or server-side simulation are required.

For example, `#m=return&y=2036&buy=2031&cash=17500&add=4000&fee=25` invests $17,500 at the end of 2031 plus $4,000 at each later close with a 0.25% annual expense ratio. The URL encodes fees in basis points. The household page uses the cash choice for the world fund if distributions are enabled.

Open **Scenario settings → Markets** to [replay four years of borrowing conditions](docs/assumptions.md#replaying-borrowing-costs). The `#m=return&rates=2007&y=2032` link uses the 2007–10 shifts starting in 2031. The model calculates new business earnings, financing, debt interest and valuations under these conditions.

The production build runs the three standard paces, each with the 2031 switch off and on. It caches the results by model and data version in `.cache/` and ships compressed annual accounts in `dist/assets/`. The UBI map loads the selected year and three small trend files. Pay and fund histories load when you open Salaries or ETFs. The matched robot trial adds both deployment histories on demand. Switching views reuses the annual accounts. Custom scenarios and missing saved pages run through the same engine in a web worker. CSV export can require the remaining annual pages. Serve the `.json.gz` files as binary assets without an extra HTTP content-encoding transformation.

## Inspect a run

```sh
npm run model:backtest
npm run model:run -- --food-efficiency 30 --year 2036
npm run model:trace -- --country USA --rates 2007 --shock 2031 --year 2032
npm run model:run -- --year 2036
npm run model:run -- --pace fast --early-robots --fusion --year 2075
npm run model:trace -- --country USA --investment 100000 --year 2031
npm run model:trace -- --country USA --investment 100000 --year 2036 --entry profits --entrants 50
npm run model:run -- --year 2036 --entry steady
npm run --silent model:trace -- --country NOR --csv > .cache/norway.csv
```

`model:backtest` reproduces the [historical check](docs/assumptions.md#checking-the-background-growth-estimate) on output per working-age adult. The map shows a 2015–25 comparison for 97 economies. The Salaries view also checks how well the same growth estimate tracked inflation-adjusted pay across 83 country-period observations. A further test checks job-share predictions against 188 survey comparisons. Relative pay alone predicts little of the next year's shift between occupations. For shares, the [historical replay](docs/assumptions.md#how-much-the-pricing-rule-misses) tests the valuation rule against 80 years of US nonfinancial business accounts. At steady rates it missed 15 of 17 years with real losses, even with actual profits supplied. No historical check can verify future automation or investment returns.

`model:run` ranks countries for one year and reports the global prices and checks. `model:trace` runs the two physical-capability paths side by side and reports the binding constraints, portfolio, pay and UBI. Omit its year to print the full paths. Both accept `--pace slow|base|fast`, `--fusion`, `--calories`, `--life`, `--pool` and `--ai-premium`. The trace always includes both robot settings.

Annual national accounts use a common output unit calibrated to the opening purchasing-power accounts. Real household figures divide by local consumption prices. Fund values use 2026 US purchasing power. A percentage change in nominal output alone tells little about living standards. Inspect real consumption per person, after-tax income and distributions separately.

## Check the results

```sh
npm run typecheck
npm test
npm run test:matrix
npx playwright install chromium
npm run test:ui
```

The browser test serves the production build on a temporary local port. An existing preview can be checked with `UBIMAP_URL=http://127.0.0.1:5173/ npm run test:ui`. Use `UBIMAP_SHOTS` for screenshots. Chromium installation is only needed if the container lacks the Playwright browser.

The matrix combines every on/off switch at all three paces, four credit replays, alternative ownership rules, individual slider endpoints and mixed stress cases. Set `MATRIX_JOBS` to choose concurrency and `MATRIX_VERBOSE=1 MATRIX_DETAIL=1` to inspect warnings per scenario. The printed scenario keys can be pasted after `#` in the URL. Accounting failures block display. Warnings call out large moves in real consumption or rationing of essential power. Passing the checks establishes internal consistency. Historical evidence and alternative assumptions matter for predictive accuracy.

## Further reading

* [Model assumptions and interpretation](docs/assumptions.md) gives the annual sequence, units, main equations, evidence and simplifications.
* [Data and provenance](data/README.md) lists the sample, source and vintage of each input family, missing-value handling and optional refresh commands.
* [Scenario controls](src/app/scenario.ts), [baseline parameters](src/model/params.ts) and [annual simulation](src/model/engine.ts) define a run. [Diagnostics](src/model/diagnostics.ts) and [accounting checks](src/model/invariants.ts) describe the outputs used to investigate it.
