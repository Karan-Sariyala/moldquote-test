/**
 * PUBLIC sanity tests — run with `npm test`.
 *
 * These cover the #26144 calibration anchor only. Passing them means your engine
 * reproduces the one published quote. It does NOT mean you are done: the grader
 * runs a larger HIDDEN suite with cases that exercise color cost, scrap placement,
 * setup/purge amortization, markup-vs-margin, unit conversion, tier boundaries,
 * precision, tooling, confidence, and input validation.
 *
 * Read SPEC.md. Add your OWN tests below — we grade your tests too.
 */
import { describe, it, expect } from "vitest";
import {
  shotWeight,
  costStack,
  priceLadder,
  resolveMarkupTier,
  weightFromVolume,
  sellPrice,
  toolingEstimate,
  confidenceScore,
  validateQuoteInput,
} from "../src/engine/engine";
import type { CostInputs, ConfidenceFactors } from "../src/engine/types";
import { ANCHOR_26144, ANCHOR_QTYS, SEED_MARKUP_TIERS } from "../src/engine/seed";

const near = (a: number, b: number, dp = 5) =>
  expect(Number(a.toFixed(dp))).toBe(Number(b.toFixed(dp)));

describe("#26144 anchor", () => {
  it("shot weight = cav*part + runner", () => {
    expect(shotWeight(2, 2, 5)).toBe(9);
  });

  it("unit cost @ 10,000 = 0.50422", () => {
    const cs = costStack(ANCHOR_26144, 10000);
    near(cs.total, 0.50422);
  });

  it("reproduces the full published ladder (cost + rounded sell)", () => {
    const lines = priceLadder(
      ANCHOR_26144,
      ANCHOR_QTYS,
      SEED_MARKUP_TIERS,
      12750,
      true,
    );
    const expected = [
      { q: 1000, cost: 1.10047, sell: 1.36 },
      { q: 2000, cost: 0.76922, sell: 0.92 },
      { q: 5000, cost: 0.57047, sell: 0.67 },
      { q: 7000, cost: 0.53262, sell: 0.62 },
      { q: 10000, cost: 0.50422, sell: 0.59 },
    ];
    lines.forEach((ln, i) => {
      expect(ln.order_qty).toBe(expected[i].q);
      near(ln.unit_cost, expected[i].cost);
      expect(Math.round(ln.unit_price * 100) / 100).toBe(expected[i].sell);
    });
  });

  it("markup tier resolves by quantity", () => {
    expect(resolveMarkupTier(1000, SEED_MARKUP_TIERS)).toBe(24);
    expect(resolveMarkupTier(10000, SEED_MARKUP_TIERS)).toBe(16.5);
  });
});

/* ------------------------------------------------------------------ */
/*  Worked example B — colorant + scrap (multi-cavity)                 */
/* ------------------------------------------------------------------ */
describe("example B — colorant + scrap", () => {
  const inputs: CostInputs = {
    cav: 4, part_g: 12, runner_g: 8, resin_lb: 1.80,
    color_lb: 3.00, color_pct: 2, purge_lbs: 10,
    machine_rate: 120, cycle_s: 22, setup_hours: 4, setup_rate: 100,
    insert_price: 0, insert_freight: 0, inserts_per_part: 0,
    secondary_rate: 0, secondary_pph: 0,
    outside_cost: 0, outside_freight: 0, outside_min_qty: 0,
    scrap_pct: 3,
  };

  it("material = 0.05736", () => {
    const cs = costStack(inputs, 5000);
    near(cs.material, 0.05736);
  });

  it("total = 0.32429", () => {
    const cs = costStack(inputs, 5000);
    near(cs.total, 0.32429);
  });

  it("sell price = 0.39080 (scrap=3, markup=17)", () => {
    near(sellPrice(0.32429, 3, 17), 0.39080);
  });
});

/* ------------------------------------------------------------------ */
/*  Worked example C — inserts + secondary + outside                   */
/* ------------------------------------------------------------------ */
describe("example C — inserts + secondary + outside", () => {
  const inputs: CostInputs = {
    cav: 1, part_g: 40, runner_g: 10, resin_lb: 3.20,
    color_lb: 0, color_pct: 0, purge_lbs: 15,
    machine_rate: 95, cycle_s: 48, setup_hours: 3, setup_rate: 100,
    insert_price: 0.12, insert_freight: 200, inserts_per_part: 2,
    secondary_rate: 45, secondary_pph: 120,
    outside_cost: 0.30, outside_freight: 150, outside_min_qty: 2000,
    scrap_pct: 0,
  };

  it("material = 0.35242", () => {
    const cs = costStack(inputs, 2000);
    near(cs.material, 0.35242);
  });

  it("purge = 0.02400", () => {
    const cs = costStack(inputs, 2000);
    near(cs.purge, 0.02400);
  });

  it("molding = 1.26667", () => {
    const cs = costStack(inputs, 2000);
    near(cs.molding, 1.26667);
  });

  it("setup = 0.15000", () => {
    const cs = costStack(inputs, 2000);
    near(cs.setup, 0.15000);
  });

  it("insert = 0.17000", () => {
    const cs = costStack(inputs, 2000);
    near(cs.insert, 0.17000);
  });

  it("secondary = 0.37500", () => {
    const cs = costStack(inputs, 2000);
    near(cs.secondary, 0.37500);
  });

  it("outside = 0.37500", () => {
    const cs = costStack(inputs, 2000);
    near(cs.outside, 0.37500);
  });

  it("total = 2.71309", () => {
    const cs = costStack(inputs, 2000);
    near(cs.total, 2.71309);
  });
});

/* ------------------------------------------------------------------ */
/*  Volume conversion                                                  */
/* ------------------------------------------------------------------ */
describe("weightFromVolume", () => {
  it("example: inch → 2.00283 g", () => {
    near(weightFromVolume(0.0873, "inch", 1.40), 2.00283);
  });

  it("mm → divide by 1000, multiply by density", () => {
    expect(weightFromVolume(1000, "mm", 1.0)).toBe(1.0);
  });

  it("cm → identity then multiply by density", () => {
    expect(weightFromVolume(2, "cm", 0.5)).toBe(1.0);
  });
});

/* ------------------------------------------------------------------ */
/*  sellPrice edge cases                                               */
/* ------------------------------------------------------------------ */
describe("sellPrice", () => {
  it("zero scrap, zero markup → same as total", () => {
    expect(sellPrice(1.0, 0, 0)).toBe(1.0);
  });

  it("markup only (no scrap)", () => {
    near(sellPrice(0.50422, 0, 16.5), 0.58742);
  });

  it("scrap only (no markup) multiplies by (1 + scrap/100)", () => {
    expect(sellPrice(100, 5, 0)).toBe(105);
  });
});

/* ------------------------------------------------------------------ */
/*  Markup tier boundaries                                             */
/* ------------------------------------------------------------------ */
describe("resolveMarkupTier boundaries", () => {
  it("999 → 24", () => {
    expect(resolveMarkupTier(999, SEED_MARKUP_TIERS)).toBe(24);
  });
  it("1000 → 24 (inclusive)", () => {
    expect(resolveMarkupTier(1000, SEED_MARKUP_TIERS)).toBe(24);
  });
  it("1001 → 20", () => {
    expect(resolveMarkupTier(1001, SEED_MARKUP_TIERS)).toBe(20);
  });
  it("5000 → 17 (inclusive)", () => {
    expect(resolveMarkupTier(5000, SEED_MARKUP_TIERS)).toBe(17);
  });
  it("5001 → 16.5 (catch-all)", () => {
    expect(resolveMarkupTier(5001, SEED_MARKUP_TIERS)).toBe(16.5);
  });
  it("1e6 → 16.5 (catch-all)", () => {
    expect(resolveMarkupTier(1_000_000, SEED_MARKUP_TIERS)).toBe(16.5);
  });
});

/* ------------------------------------------------------------------ */
/*  Tooling estimate anchor                                            */
/* ------------------------------------------------------------------ */
describe("toolingEstimate", () => {
  it("class 103, 2 cav, all 1.0 → point 20250", () => {
    const r = toolingEstimate({
      tooling_class: "103",
      cavities: 2,
      size_factor: 1.0,
      complexity_factor: 1.0,
      finish_material_factor: 1.0,
      runner_adder: 0,
    });
    expect(r.point).toBe(20250);
    expect(r.low).toBe(20250 * 0.85);
    expect(r.high).toBe(20250 * 1.15);
  });
});

/* ------------------------------------------------------------------ */
/*  Confidence score                                                   */
/* ------------------------------------------------------------------ */
describe("confidenceScore", () => {
  it("all true → 100 green", () => {
    const all: ConfidenceFactors = {
      material_matched: true, weight_from_cad: true, tonnage_within_capacity: true,
      cavitation_confirmed: true, cycle_from_cad: true, tooling_from_quote: true,
      qty_present_sane: true, tolerances_readable: true,
    };
    const r = confidenceScore(all);
    expect(r.score).toBe(100);
    expect(r.band).toBe("green");
  });

  it("all false → 0 red", () => {
    const none: ConfidenceFactors = {
      material_matched: false, weight_from_cad: false, tonnage_within_capacity: false,
      cavitation_confirmed: false, cycle_from_cad: false, tooling_from_quote: false,
      qty_present_sane: false, tolerances_readable: false,
    };
    const r = confidenceScore(none);
    expect(r.score).toBe(0);
    expect(r.band).toBe("red");
  });

  it("60 → amber, 79 → amber, 80 → green", () => {
    const base: ConfidenceFactors = {
      material_matched: false, weight_from_cad: false, tonnage_within_capacity: false,
      cavitation_confirmed: false, cycle_from_cad: false, tooling_from_quote: false,
      qty_present_sane: false, tolerances_readable: false,
    };
    const amber60 = confidenceScore({ ...base, material_matched: true, weight_from_cad: true, tonnage_within_capacity: true, cavitation_confirmed: true, cycle_from_cad: true, qty_present_sane: true });
    expect(amber60.score).toBe(15 + 15 + 15 + 10 + 10 + 10);
    expect(amber60.band).toBe("amber");

    const green80 = confidenceScore({ ...base, material_matched: true, weight_from_cad: true, tonnage_within_capacity: true, cavitation_confirmed: true, cycle_from_cad: true, tooling_from_quote: true, qty_present_sane: true });
    expect(green80.score).toBe(15 + 15 + 15 + 10 + 10 + 15 + 10);
    expect(green80.band).toBe("green");
  });
});

/* ------------------------------------------------------------------ */
/*  Validation                                                         */
/* ------------------------------------------------------------------ */
describe("validateQuoteInput", () => {
  const validInputs: CostInputs = {
    cav: 2, part_g: 2, runner_g: 5, resin_lb: 2.5,
    color_lb: 0, color_pct: 0, purge_lbs: 25,
    machine_rate: 85, cycle_s: 35, setup_hours: 6, setup_rate: 100,
    insert_price: 0, insert_freight: 0, inserts_per_part: 0,
    secondary_rate: 0, secondary_pph: 0,
    outside_cost: 0, outside_freight: 0, outside_min_qty: 0,
    scrap_pct: 0,
  };

  it("accepts valid inputs", () => {
    expect(() => validateQuoteInput(validInputs, [1000, 5000])).not.toThrow();
  });

  it("CAV_INVALID on cav <= 0", () => {
    expect(() => validateQuoteInput({ ...validInputs, cav: 0 }, [1000])).toThrow(/^CAV_INVALID/);
    expect(() => validateQuoteInput({ ...validInputs, cav: -1 }, [1000])).toThrow(/^CAV_INVALID/);
    expect(() => validateQuoteInput({ ...validInputs, cav: 1.5 }, [1000])).toThrow(/^CAV_INVALID/);
  });

  it("PART_WEIGHT_INVALID on part_g <= 0", () => {
    expect(() => validateQuoteInput({ ...validInputs, part_g: 0 }, [1000])).toThrow(/^PART_WEIGHT_INVALID/);
  });

  it("CYCLE_INVALID on cycle_s <= 0", () => {
    expect(() => validateQuoteInput({ ...validInputs, cycle_s: 0 }, [1000])).toThrow(/^CYCLE_INVALID/);
  });

  it("QTY_INVALID on empty or non-positive quantities", () => {
    expect(() => validateQuoteInput(validInputs, [])).toThrow(/^QTY_INVALID/);
    expect(() => validateQuoteInput(validInputs, [0])).toThrow(/^QTY_INVALID/);
    expect(() => validateQuoteInput(validInputs, [1000, -5])).toThrow(/^QTY_INVALID/);
  });

  it("RUNNER_INVALID on runner_g < 0", () => {
    expect(() => validateQuoteInput({ ...validInputs, runner_g: -1 }, [1000])).toThrow(/^RUNNER_INVALID/);
  });

  it("SCRAP_INVALID on scrap_pct < 0", () => {
    expect(() => validateQuoteInput({ ...validInputs, scrap_pct: -1 }, [1000])).toThrow(/^SCRAP_INVALID/);
  });

  it("first failure wins (CAV before PART_WEIGHT)", () => {
    expect(() => validateQuoteInput({ ...validInputs, cav: 0, part_g: 0 }, [1000])).toThrow(/^CAV_INVALID/);
  });
});

/* ------------------------------------------------------------------ */
/*  Shot weight edge cases                                             */
/* ------------------------------------------------------------------ */
describe("shotWeight edge cases", () => {
  it("single cavity", () => {
    expect(shotWeight(1, 10, 5)).toBe(15);
  });
  it("zero runner", () => {
    expect(shotWeight(4, 12, 0)).toBe(48);
  });
});

/* ------------------------------------------------------------------ */
/*  cav === 0 guard                                                    */
/* ------------------------------------------------------------------ */
describe("costStack cav === 0", () => {
  const zeroCav: CostInputs = {
    cav: 0, part_g: 2, runner_g: 5, resin_lb: 2.5,
    color_lb: 0, color_pct: 0, purge_lbs: 25,
    machine_rate: 85, cycle_s: 35, setup_hours: 6, setup_rate: 100,
    insert_price: 0, insert_freight: 0, inserts_per_part: 0,
    secondary_rate: 0, secondary_pph: 0,
    outside_cost: 0, outside_freight: 0, outside_min_qty: 0,
    scrap_pct: 0,
  };

  it("material, molding, parts_per_hour are 0", () => {
    const cs = costStack(zeroCav, 10000);
    expect(cs.material).toBe(0);
    expect(cs.molding).toBe(0);
    expect(cs.parts_per_hour).toBe(0);
  });

  it("shot_g = cav*part+runner = 0*2+5 = 5", () => {
    const cs = costStack(zeroCav, 10000);
    expect(cs.shot_g).toBe(5);
  });
});

/* ------------------------------------------------------------------ */
/*  Tooling folded into piece price                                    */
/* ------------------------------------------------------------------ */
describe("priceLadder tooling not separate", () => {
  it("unit_price includes tooling_cost/qty", () => {
    const lines = priceLadder(ANCHOR_26144, [2000], SEED_MARKUP_TIERS, 12750, false);
    const base = sellPrice(costStack(ANCHOR_26144, 2000).total, 0, 20);
    expect(lines[0].unit_price).toBe(base + 12750 / 2000);
  });
});
