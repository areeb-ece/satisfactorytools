// The equipment symbols, drawn for this site in a 96 by 60 box: outline, where the count
// sits, and where belts meet it. Plain data, so the page and saved pictures draw the same.
const P = (...pts) => pts;
const stubs = (ys) => (n) => Array.from({ length: n }, (_, i) => P(2, ys[Math.min(i, ys.length - 1)]));
// n belts spread down a side between two heights, with the outline's x at each.
const spread = (y1, y2, x = () => 2) => (n) => Array.from({ length: n }, (_, i) => { const y = n === 1 ? (y1 + y2) / 2 : y1 + ((y2 - y1) * (i + 0.5)) / n; return P(x(y), y); });
const mirror = (f) => (n) => f(n).map(([x, y]) => P(96 - x, y));
const round = (y) => 2 + 4.5 * ((y - 30) / 19) ** 2;

const S = (d, cx, cy, ins, outs = mirror(ins)) => ({ d, cx, cy, ins, outs });
const smelter = spread(18, 38), block = spread(26, 56), wide = spread(18, 42, round), octagon = spread(18, 42), waist = spread(6, 54, (y) => 12 - Math.abs(y - 30) * (10 / 28)), point = spread(4, 56, (y) => 2 + Math.abs(y - 30) * (16 / 28));
const gen = S("M10 30H20M76 30H86M20 30A28 28 0 0 1 76 30A28 28 0 0 1 20 30Z", 48, 31, () => [P(10, 30)]);

export const SYMBOLS = {
  SmelterMk1: S("M2 18H64V2H82V18H94V38L82 58H14L2 38Z", 48, 38, smelter),
  FoundryMk1: S("M2 18H14V2H30V18H66V2H82V18H94V38L82 58H14L2 38Z", 48, 38, smelter),
  ConstructorMk1: S("M10 2H86V14H70V24H94V58H2V24H26V14H10Z", 48, 42, block),
  AssemblerMk1: S("M18 2H94V58H18V51H2V35H18V25H2V9H18Z", 56, 31, stubs([17, 43]), () => [P(94, 30)]),
  ManufacturerMk1: S("M18 2H94V58H18V56H2V46H18V42H2V32H18V28H2V18H18V14H2V4H18Z", 56, 31, stubs([9, 23, 37, 51]), () => [P(94, 30)]),
  OilRefinery: S("M2 58V24H30V14C30 -2 62 -2 62 14V24H94V58Z", 48, 42, block),
  Packager: S("M2 16L16 2H80L94 16V58H2ZM2 16H94", 48, 38, spread(18, 58)),
  Blender: S("M20 2H76C100 2 100 58 76 58H20C-4 58 -4 2 20 2Z", 48, 31, (n) => (n < 3 ? wide(n) : spread(4, 56, round)(n))),
  HadronCollider: S("M26 2H70L94 20V40L70 58H26L2 40V20Z", 48, 31, octagon),
  Converter: S("M2 2H94L84 30L94 58H2L12 30Z", 48, 31, waist),
  QuantumEncoder: S("M2 30L18 2H78L94 30L78 58H18Z", 48, 31, point),
  Miner: S("M10 2H86V32L48 58L10 32Z", 48, 21, () => [P(10, 20)]),
  WaterPump: S("M10 2H86V44C74 58 61 32 48 44C35 56 22 34 10 44Z", 48, 22, () => [P(10, 20)]),
  OilPump: S("M2 2H94V16H74L86 58H10L22 16H2Z", 48, 38, () => [P(2, 9)]),
  Well: S("M34 2H62V12H86V58H10V12H34Z", 48, 35, () => [P(10, 35)]),
  GeneratorBiomass: gen, GeneratorCoal: gen, GeneratorFuel: gen, GeneratorNuclear: gen, GeneratorGeoThermal: gen,
};
// The Particle Accelerator's inner ring is a second outline, left out when drawn small.
SYMBOLS.HadronCollider.inner = "M30 9H66L85 23V37L66 51H30L11 37V23Z";
for (const k of ["MinerMk1", "MinerMk2", "MinerMk3"]) SYMBOLS[k] = SYMBOLS.Miner;
SYMBOLS.FrackingExtractor = SYMBOLS.Well;
const ANY = SYMBOLS.ConstructorMk1;
export const symbolOf = (key) => SYMBOLS[key] ?? (/^Generator/.test(key) ? gen : ANY);
/** The count's size in the 96 by 60 box: 27, and smaller the longer it is. */
export const countSize = (text) => (String(text).length > 7 ? 16 : String(text).length > 4 ? 21 : String(text).length > 3 ? 24 : 27);
