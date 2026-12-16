import type { CountryInput, Salary } from './types';

/** The production function is normalized in worker units. Its opening
 * elasticity must be the payroll share, which differs from head counts. */
export function officeWeight(c: CountryInput) {
  const office = c.pay.premium * c.cognitiveShare;
  return office / (office + 1 - c.cognitiveShare);
}

/** Convert the model's factor payments to employee earnings. The two
 * denominators differ because the production function includes self-employed
 * workers. Carry forward the initial relative odds of employee status. */
export function employeeEarnings(
  c: CountryInput, officeShare: number, officePay: number, physicalPay: number, initialPhysical: number, basket: number,
): Salary {
  const f = c.pay.employeeOfficeFraction;
  const relativeOffice = f * officeShare / c.cognitiveShare;
  const relativeOther = (1 - f) * (1 - officeShare) / (1 - c.cognitiveShare);
  const employeeShare = relativeOffice / (relativeOffice + relativeOther);
  const basePhysical = c.pay.mean / (1 - f + f * c.pay.premium);
  const conversion = basePhysical / initialPhysical / basket;
  const office = officePay * conversion;
  const physical = physicalPay * conversion;
  return { office, physical, mean: employeeShare * office + (1 - employeeShare) * physical };
}


/** A given robot or AI service supplies the same task units everywhere.
 * Solve Y = K^a L^(1−a) for the starting effective labour L. This folds
 * pre-existing know-how, sector mix and measured productivity into the
 * local workforce instead of cloning them with each imported machine.
 * Scale the two occupations separately so their world worker counts
 * and the original payroll shares both survive the change of units. */
export function taskUnits(inputs: CountryInput[], output: number[], a: number) {
  const scale = inputs.map((c, i) => output[i]! * (output[i]! / c.capitalStock) ** (a / (1 - a)));
  const group = (office: boolean) => {
    const people = inputs.map((c) => c.laborForce * (1 - c.work.unemployment) * (office ? c.cognitiveShare : 1 - c.cognitiveShare));
    const weighted = inputs.map((c, i) => scale[i]! * (office ? officeWeight(c) : 1 - officeWeight(c)));
    const unit = people.reduce((s, v) => s + v, 0) / weighted.reduce((s, v) => s + v, 0);
    return weighted.map((v, i) => ({ initial: v * unit, perPerson: v * unit / people[i]! }));
  };
  return { office: group(true), physical: group(false) };
}
