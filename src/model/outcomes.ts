import type { CountryYear, Salary, ProjectionView } from './types';

/** Match the occupation mix of employees where surveys are available. */
export function worldPay(rows: CountryYear[], basis: 'gross' | 'net' = 'gross'): Salary {
  let total = 0, office = 0, physical = 0, people = 0, thinkers = 0, makers = 0;
  for (const r of rows) {
    const n = r.payroll.employees, o = r.payroll.officeEmployees, m = n - o;
    const amount = basis === 'gross' ? r.salary : r.payroll.net;
    total += n * amount.mean;
    office += o * amount.office;
    physical += m * amount.physical;
    people += n;
    thinkers += o;
    makers += m;
  }
  return { mean: total / people, office: thinkers > 0 ? office / thinkers : 0, physical: makers > 0 ? physical / makers : 0 };
}

export function countryRows(result: ProjectionView, iso: string | null, t: number) {
  return iso ? [result.countries[iso]![t]!] : result.inputs.map((c) => result.countries[c.iso3]![t]!);
}

/** Origins of income before redistribution. Credit the state once, at
 * collection. UBI subsequently moves part of that account to households.
 * Deflate each country's income before summing across the population. */
export function perPersonIncome(rows: CountryYear[]) {
  let people = 0, labor = 0, owners = 0, wear = 0, publicRevenue = 0, national = 0, foreign = 0;
  for (const r of rows) {
    const price = r.priceIndex;
    people += r.pop;
    labor += r.income.human * (1 - r.payroll.effective) / price;
    owners += r.business.earnings / price;
    wear += r.business.depreciation / price;
    publicRevenue += Object.values(r.revenue).reduce((a, b) => a + b, 0) / price;
    foreign += (r.foreignIncome - r.revenue.foreignIncome - r.revenue.sovereignFund) / price;
    national += r.gni / price;
  }
  return {
    total: national / people, labor: labor / people, owners: owners / people, wear: wear / people,
    publicRevenue: publicRevenue / people, foreign: foreign / people,
    other: (national - labor - owners - wear - publicRevenue - foreign) / people,
  };
}


/** Weight capability and actual use by the same occupation-specific
 * workforce so that a changing job mix cannot reverse their ordering. */
export function taskShares(rows: CountryYear[]) {
  let office = 0, physical = 0, officeReady = 0, physicalReady = 0, officeDone = 0, physicalDone = 0;
  for (const r of rows) {
    const o = r.jobs.employed * r.thinkerShare, m = r.jobs.employed * (1 - r.thinkerShare);
    office += o;
    physical += m;
    officeReady += o * r.cognitiveAdoption;
    physicalReady += m * r.physicalAdoption;
    officeDone += o * r.officeAutomated;
    physicalDone += m * r.physicalAutomated;
  }
  return {
    officeReady: office ? officeReady / office : 0, physicalReady: physical ? physicalReady / physical : 0,
    officeDone: office ? officeDone / office : 0, physicalDone: physical ? physicalDone / physical : 0,
  };
}

/** Unemployment uses the whole labor force. Hours and hourly gross
 * earnings use employee counts for the corresponding occupation. */
export function jobOutcomes(rows: CountryYear[]) {
  let active = 0, employed = 0, seeking = 0, hired = 0, started = 0, continued = 0;
  let potential = 0, inactive = 0, left = 0, returned = 0, resumedSearch = 0, stoppedSearch = 0;
  let toOffice = 0, toPhysical = 0, exposed = 0, office = 0;
  let hoursO = 0, hoursH = 0, workersO = 0, workersH = 0, payO = 0, payH = 0;
  for (const r of rows) {
    const j = r.jobs, f = j.flows, p = r.payroll, n = j.potential;
    potential += n;
    active += r.laborForce;
    inactive += j.inactive;
    left += n * (f.office.outside + f.physical.outside + f.seeking.outside);
    returned += n * (f.outside.office + f.outside.physical + f.outside.seeking);
    resumedSearch += n * f.outside.seeking;
    stoppedSearch += n * f.seeking.outside;
    employed += j.employed;
    office += j.employed * r.thinkerShare;
    seeking += r.laborForce * j.unemployment;
    hired += n * (f.seeking.office + f.seeking.physical);
    started += n * (f.office.seeking + f.physical.seeking);
    continued += n * f.seeking.seeking;
    exposed += n * j.exposed;
    toOffice += n * f.physical.office;
    toPhysical += n * f.office.physical;
    const o = p.officeEmployees, h = p.employees - o;
    workersO += o;
    workersH += h;
    hoursO += o * j.officeHours;
    hoursH += h * j.physicalHours;
    payO += o * r.salary.office;
    payH += h * r.salary.physical;
  }
  return {
    active, employed, office, physical: employed - office, seeking, unemployment: seeking / active,
    hired, started, continued, exposed, toOffice, toPhysical,
    potential, inactive, left, returned, resumedSearch, stoppedSearch,
    weekOffice: workersO ? hoursO / workersO : 0, weekPhysical: workersH ? hoursH / workersH : 0,
    hourlyOffice: hoursO ? payO / (52 * hoursO) : 0, hourlyPhysical: hoursH ? payH / (52 * hoursH) : 0,
  };
}
