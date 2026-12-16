/**
 * The modeled country set. A deliberate selection covering every region
 * (~94% of world population); adding a country = adding a row here and
 * letting `npm run data:check` list what data it still needs.
 */

export type Region =
  | 'North America'
  | 'Central America & Caribbean'
  | 'South America'
  | 'Western Europe'
  | 'Eastern Europe'
  | 'Middle East & North Africa'
  | 'Sub-Saharan Africa'
  | 'Central & South Asia'
  | 'East & Southeast Asia'
  | 'Oceania';

export type Bloc = 'EU';

export interface CountryDef {
  iso3: string;
  name: string;
  region: Region;
  blocs: Bloc[];
}

const rows: Array<[string, string, Region, Bloc[]?]> = [
  ['USA', 'United States', 'North America'],
  ['CAN', 'Canada', 'North America'],
  ['MEX', 'Mexico', 'North America'],

  ['GTM', 'Guatemala', 'Central America & Caribbean'],
  ['CRI', 'Costa Rica', 'Central America & Caribbean'],
  ['PAN', 'Panama', 'Central America & Caribbean'],
  ['CUB', 'Cuba', 'Central America & Caribbean'],
  ['HTI', 'Haiti', 'Central America & Caribbean'],
  ['DOM', 'Dominican Republic', 'Central America & Caribbean'],

  ['BRA', 'Brazil', 'South America'],
  ['ARG', 'Argentina', 'South America'],
  ['CHL', 'Chile', 'South America'],
  ['COL', 'Colombia', 'South America'],
  ['PER', 'Peru', 'South America'],
  ['VEN', 'Venezuela', 'South America'],
  ['URY', 'Uruguay', 'South America'],
  ['PRY', 'Paraguay', 'South America'],
  ['BOL', 'Bolivia', 'South America'],
  ['ECU', 'Ecuador', 'South America'],
  ['GUY', 'Guyana', 'South America'],

  ['DEU', 'Germany', 'Western Europe', ['EU']],
  ['FRA', 'France', 'Western Europe', ['EU']],
  ['GBR', 'United Kingdom', 'Western Europe'],
  ['ITA', 'Italy', 'Western Europe', ['EU']],
  ['ESP', 'Spain', 'Western Europe', ['EU']],
  ['NLD', 'Netherlands', 'Western Europe', ['EU']],
  ['BEL', 'Belgium', 'Western Europe', ['EU']],
  ['CHE', 'Switzerland', 'Western Europe'],
  ['AUT', 'Austria', 'Western Europe', ['EU']],
  ['SWE', 'Sweden', 'Western Europe', ['EU']],
  ['NOR', 'Norway', 'Western Europe'],
  ['DNK', 'Denmark', 'Western Europe', ['EU']],
  ['FIN', 'Finland', 'Western Europe', ['EU']],
  ['IRL', 'Ireland', 'Western Europe', ['EU']],
  ['PRT', 'Portugal', 'Western Europe', ['EU']],
  ['GRC', 'Greece', 'Western Europe', ['EU']],
  ['ISL', 'Iceland', 'Western Europe'],

  ['POL', 'Poland', 'Eastern Europe', ['EU']],
  ['CZE', 'Czechia', 'Eastern Europe', ['EU']],
  ['HUN', 'Hungary', 'Eastern Europe', ['EU']],
  ['ROU', 'Romania', 'Eastern Europe', ['EU']],
  ['EST', 'Estonia', 'Eastern Europe', ['EU']],
  ['SRB', 'Serbia', 'Eastern Europe'],
  ['UKR', 'Ukraine', 'Eastern Europe'],
  ['RUS', 'Russia', 'Eastern Europe'],

  ['TUR', 'Türkiye', 'Middle East & North Africa'],
  ['SAU', 'Saudi Arabia', 'Middle East & North Africa'],
  ['ARE', 'United Arab Emirates', 'Middle East & North Africa'],
  ['QAT', 'Qatar', 'Middle East & North Africa'],
  ['KWT', 'Kuwait', 'Middle East & North Africa'],
  ['IRN', 'Iran', 'Middle East & North Africa'],
  ['IRQ', 'Iraq', 'Middle East & North Africa'],
  ['ISR', 'Israel', 'Middle East & North Africa'],
  ['JOR', 'Jordan', 'Middle East & North Africa'],
  ['YEM', 'Yemen', 'Middle East & North Africa'],
  ['EGY', 'Egypt', 'Middle East & North Africa'],
  ['MAR', 'Morocco', 'Middle East & North Africa'],
  ['DZA', 'Algeria', 'Middle East & North Africa'],

  ['NGA', 'Nigeria', 'Sub-Saharan Africa'],
  ['ETH', 'Ethiopia', 'Sub-Saharan Africa'],
  ['COD', 'DR Congo', 'Sub-Saharan Africa'],
  ['ZAF', 'South Africa', 'Sub-Saharan Africa'],
  ['KEN', 'Kenya', 'Sub-Saharan Africa'],
  ['TZA', 'Tanzania', 'Sub-Saharan Africa'],
  ['UGA', 'Uganda', 'Sub-Saharan Africa'],
  ['RWA', 'Rwanda', 'Sub-Saharan Africa'],
  ['GHA', 'Ghana', 'Sub-Saharan Africa'],
  ['CIV', "Côte d'Ivoire", 'Sub-Saharan Africa'],
  ['SEN', 'Senegal', 'Sub-Saharan Africa'],
  ['MLI', 'Mali', 'Sub-Saharan Africa'],
  ['AGO', 'Angola', 'Sub-Saharan Africa'],
  ['MOZ', 'Mozambique', 'Sub-Saharan Africa'],
  ['ZMB', 'Zambia', 'Sub-Saharan Africa'],
  ['NAM', 'Namibia', 'Sub-Saharan Africa'],
  ['BWA', 'Botswana', 'Sub-Saharan Africa'],
  ['MDG', 'Madagascar', 'Sub-Saharan Africa'],
  ['SOM', 'Somalia', 'Sub-Saharan Africa'],
  ['SDN', 'Sudan', 'Sub-Saharan Africa'],

  ['KAZ', 'Kazakhstan', 'Central & South Asia'],
  ['UZB', 'Uzbekistan', 'Central & South Asia'],
  ['MNG', 'Mongolia', 'Central & South Asia'],
  ['IND', 'India', 'Central & South Asia'],
  ['PAK', 'Pakistan', 'Central & South Asia'],
  ['BGD', 'Bangladesh', 'Central & South Asia'],
  ['LKA', 'Sri Lanka', 'Central & South Asia'],
  ['NPL', 'Nepal', 'Central & South Asia'],
  ['AFG', 'Afghanistan', 'Central & South Asia'],

  ['CHN', 'China', 'East & Southeast Asia'],
  ['JPN', 'Japan', 'East & Southeast Asia'],
  ['KOR', 'South Korea', 'East & Southeast Asia'],
  ['TWN', 'Taiwan', 'East & Southeast Asia'],
  ['IDN', 'Indonesia', 'East & Southeast Asia'],
  ['VNM', 'Vietnam', 'East & Southeast Asia'],
  ['THA', 'Thailand', 'East & Southeast Asia'],
  ['PHL', 'Philippines', 'East & Southeast Asia'],
  ['MYS', 'Malaysia', 'East & Southeast Asia'],
  ['SGP', 'Singapore', 'East & Southeast Asia'],
  ['MMR', 'Myanmar', 'East & Southeast Asia'],
  ['KHM', 'Cambodia', 'East & Southeast Asia'],

  ['AUS', 'Australia', 'Oceania'],
  ['NZL', 'New Zealand', 'Oceania'],
  ['PNG', 'Papua New Guinea', 'Oceania'],
];

export const COUNTRIES: CountryDef[] = rows.map(([iso3, name, region, blocs]) => ({
  iso3,
  name,
  region,
  blocs: blocs ?? [],
}));

export const COUNTRY_BY_ISO3: ReadonlyMap<string, CountryDef> = new Map(
  COUNTRIES.map((c) => [c.iso3, c]),
);

export const ISO3_LIST: string[] = COUNTRIES.map((c) => c.iso3);
