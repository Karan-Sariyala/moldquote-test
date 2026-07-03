/**
 * MoldQuote AI — Quote Engine.
 *
 * THIS IS THE FILE YOU IMPLEMENT.
 *
 * Every function below currently throws. Replace the bodies so that the engine
 * reproduces the behavior described in SPEC.md. Keep the signatures exactly as
 * written — the grader calls these by name.
 *
 * Hard rules (see SPEC.md §"Engineering rules"):
 *   - Pure functions only. No I/O, no randomness, no Date.now(), no network, no LLM calls.
 *   - Compute in full floating point. Do NOT round intermediate values.
 *     Rounding to cents is a DISPLAY concern only (see the UI), never inside the engine.
 *   - `unit_cost` and `unit_price` are returned at full precision; the grader
 *     checks them to 5 decimal places.
 */

import type {
  CostInputs,
  CostStack,
  MarkupTier,
  LadderLine,
  LengthUnit,
  ToolingParams,
  ToolingResult,
  ConfidenceFactors,
  ConfidenceResult,
} from "./types";

/** Shot weight in grams for one cycle. */
export function shotWeight(cav: number, part_g: number, runner_g: number): number {
  return cav * part_g + runner_g;
}

/**
 * Convert a CAD solid volume to a part weight in grams.
 * `units` is the CAD file's length unit — NEVER assume millimeters.
 * density is g/cm^3.
 */
export function weightFromVolume(volume: number, units: LengthUnit, density_g_cm3: number): number {
  const cm3 = units === "inch" ? volume * 16.387064 : units === "mm" ? volume / 1000 : volume;
  return cm3 * density_g_cm3;
}

/** The itemized per-part cost breakdown for one order quantity. */
export function costStack(inputs: CostInputs, order_qty: number): CostStack {
  const {
    cav, part_g, runner_g, resin_lb, color_lb, color_pct,
    purge_lbs, machine_rate, cycle_s, setup_hours, setup_rate,
    insert_price, insert_freight, inserts_per_part,
    secondary_rate, secondary_pph,
    outside_cost, outside_freight, outside_min_qty,
  } = inputs;

  const shot_g = shotWeight(cav, part_g, runner_g);
  const parts_per_hour = cav === 0 ? 0 : (3600 / cycle_s) * cav;
  const partWeightShare = cav === 0 ? 0 : shot_g / cav;

  const material = cav === 0 ? 0 : (
    partWeightShare * resin_lb +
    partWeightShare * (color_pct / 100) * color_lb
  ) / 454;

  const purge = purge_lbs * resin_lb / order_qty;
  const molding = cav === 0 ? 0 : machine_rate / parts_per_hour;
  const setup = setup_hours * setup_rate / order_qty;

  const insert = (insert_price === 0 || inserts_per_part === 0)
    ? 0
    : insert_price + (insert_freight / (order_qty * inserts_per_part));

  const secondary = (secondary_rate === 0 || secondary_pph === 0) ? 0 : secondary_rate / secondary_pph;

  const outside = (outside_cost === 0 && outside_freight === 0)
    ? 0
    : outside_cost + (outside_freight / Math.max(order_qty, outside_min_qty));

  const total = material + purge + molding + setup + insert + secondary + outside;

  return { material, purge, molding, setup, insert, secondary, outside, parts_per_hour, shot_g, total };
}

/** Apply scrap allowance and markup to a per-part total cost, returning the sell price/part. */
export function sellPrice(total: number, scrap_pct: number, markup_pct: number): number {
  return total * (1 + scrap_pct / 100) * (1 + markup_pct / 100);
}

/** Resolve the markup percent for a given order quantity from the tier table. */
export function resolveMarkupTier(order_qty: number, tiers: MarkupTier[]): number {
  for (const t of tiers) {
    if (t.max_qty === null || order_qty <= t.max_qty) return t.markup_pct;
  }
  return tiers[tiers.length - 1].markup_pct;
}

/**
 * Build the full volume-break price ladder.
 * For each order_qty: compute the cost stack, resolve the markup tier, compute the
 * sell price, and (if tooling is folded in) amortize tooling across that quantity.
 */
export function priceLadder(
  inputs: CostInputs,
  order_qtys: number[],
  tiers: MarkupTier[],
  tooling_cost: number,
  tooling_separate: boolean,
): LadderLine[] {
  return order_qtys.map((order_qty) => {
    const cs = costStack(inputs, order_qty);
    const unit_cost = cs.total;
    const markup_pct = resolveMarkupTier(order_qty, tiers);
    let unit_price = sellPrice(unit_cost, inputs.scrap_pct, markup_pct);
    if (!tooling_separate) {
      unit_price += tooling_cost / order_qty;
    }
    return { order_qty, unit_cost, markup_pct, unit_price };
  });
}

/** Parametric tooling estimate. Returns a point estimate plus a low/high range. */
export function toolingEstimate(params: ToolingParams): ToolingResult {
  const baseByClass: Record<string, number> = { "101": 40000, "102": 28000, "103": 15000, "104": 8000, "105": 5000 };
  const base = baseByClass[params.tooling_class];
  const perCavityAdder = 0.35 * base * (params.cavities - 1);
  const point = (base + perCavityAdder) * params.size_factor * params.complexity_factor * params.finish_material_factor + params.runner_adder;
  return { low: point * 0.85, point, high: point * 1.15 };
}

/** Deterministic 0..100 confidence score with traffic-light band. */
export function confidenceScore(factors: ConfidenceFactors): ConfidenceResult {
  const points: [keyof ConfidenceFactors, number][] = [
    ["material_matched", 15],
    ["weight_from_cad", 15],
    ["tonnage_within_capacity", 15],
    ["cavitation_confirmed", 10],
    ["cycle_from_cad", 10],
    ["tooling_from_quote", 15],
    ["qty_present_sane", 10],
    ["tolerances_readable", 10],
  ];
  const score = points.reduce((sum, [k, v]) => sum + (factors[k] ? v : 0), 0);
  const band = score >= 80 ? "green" : score >= 60 ? "amber" : "red";
  return { score, band };
}

/**
 * Validate confirmed inputs before the engine runs.
 * Throw an Error whose message STARTS WITH one of these codes (followed by ": ..."):
 *   CAV_INVALID, PART_WEIGHT_INVALID, CYCLE_INVALID, QTY_INVALID, RUNNER_INVALID, SCRAP_INVALID
 * Return void if everything is valid.
 */
export function validateQuoteInput(inputs: CostInputs, order_qtys: number[]): void {
  if (!Number.isInteger(inputs.cav) || inputs.cav <= 0) throw new Error("CAV_INVALID: cavities must be a positive integer");
  if (inputs.part_g <= 0) throw new Error("PART_WEIGHT_INVALID: part weight must be > 0");
  if (inputs.cycle_s <= 0) throw new Error("CYCLE_INVALID: cycle time must be > 0");
  if (order_qtys.length === 0 || order_qtys.some((q) => !Number.isInteger(q) || q <= 0)) throw new Error("QTY_INVALID: order quantities must be positive integers");
  if (inputs.runner_g < 0) throw new Error("RUNNER_INVALID: runner weight must be >= 0");
  if (inputs.scrap_pct < 0) throw new Error("SCRAP_INVALID: scrap percent must be >= 0");
}
