import { GRAPH_VERSION, type Annotation, type DelaySpec, type GraphEdge, type GraphNode, type Polarity, type SystemGraph } from "./types";

/**
 * Ready graphs for the system archetypes, each with its canonical loops
 * labelled. They are ordinary models: open one, change a constant, run it.
 * Every loop label here is checked against the loop finder by a test, so a
 * template can never claim a loop its structure does not have.
 */

export type ModelTemplate = {
  id: string;
  name: string;
  /** The glossary term the template illustrates. */
  term: string;
  category: "archetype" | "agent";
  summary: string;
  /** The variable whose behaviour tells the story, for the run view to open on. */
  focus: string;
  graph: SystemGraph;
};

const p = (x: number, y: number) => ({ x, y });
const stock = (id: string, name: string, unit: string, initial: string | number, at: [number, number], nonNegative = true): GraphNode => ({ id, name, kind: "stock", unit, initial: String(initial), position: p(...at), ...(nonNegative ? { nonNegative } : {}) });
const flow = (id: string, name: string, unit: string, equation: string, at: [number, number], nonNegative = false): GraphNode => ({ id, name, kind: "flow", unit, equation, position: p(...at), ...(nonNegative ? { nonNegative } : {}) });
const aux = (id: string, name: string, unit: string, equation: string, at: [number, number], table?: Array<[number, number]>): GraphNode => ({ id, name, kind: "auxiliary", unit, equation, position: p(...at), ...(table ? { table } : {}) });
const konst = (id: string, name: string, unit: string, value: number, at: [number, number]): GraphNode => ({ id, name, kind: "constant", unit, value, position: p(...at) });
const cloud = (id: string, at: [number, number]): GraphNode => ({ id, name: "Outside the model", kind: "cloud", position: p(...at) });

let seq = 0;
const mat = (from: string, to: string, delay?: DelaySpec): GraphEdge => ({ id: `m${++seq}`, kind: "material", from, to, ...(delay ? { delay } : {}) });
const info = (from: string, to: string, polarity: Polarity, delay?: DelaySpec): GraphEdge => ({ id: `i${++seq}`, kind: "information", from, to, polarity, ...(delay ? { delay } : {}) });
const loop = (id: string, name: string, polarity: "R" | "B", nodes: string[], at: [number, number]): Annotation => ({ id, kind: "loop", name, polarity, nodes, position: p(...at) });

function graph(time: SystemGraph["time"], nodes: GraphNode[], edges: GraphEdge[], annotations: Annotation[]): SystemGraph {
  seq = 0;
  return { version: GRAPH_VERSION, time, method: "rk4", seed: 20261208, nodes, edges, annotations };
}

function limitsToGrowth(): ModelTemplate {
  return {
    id: "limits-to-growth",
    name: "Limits to growth",
    term: "limits-to-growth",
    category: "archetype",
    focus: "population",
    summary: "Growth feeds on itself until crowding slows births. The reinforcing loop dominates early and the balancing loop takes over near the limit, so the population traces an S.",
    graph: graph(
      { start: 0, stop: 100, dt: 0.25, unit: "year" },
      [
        cloud("births_source", [40, 200]),
        flow("births", "Births", "people/year", "population * normal_birth_fraction * crowding_effect", [230, 200], true),
        stock("population", "Population", "people", 10, [430, 200]),
        flow("deaths", "Deaths", "people/year", "population / lifetime", [630, 200], true),
        cloud("deaths_sink", [820, 200]),
        konst("normal_birth_fraction", "Normal birth fraction", "1/year", 0.15, [150, 60]),
        konst("lifetime", "Average lifetime", "year", 20, [720, 60]),
        aux("crowding", "Crowding", "dimensionless", "population / capacity", [430, 380]),
        konst("capacity", "Carrying capacity", "people", 1000, [620, 420]),
        aux("crowding_effect", "Effect of crowding on births", "dimensionless", "crowding", [230, 380], [[0, 1], [0.25, 0.95], [0.5, 0.8], [0.75, 0.55], [1, 0.33], [1.25, 0.15], [1.5, 0.05], [2, 0]])
      ],
      [
        mat("births_source", "births"),
        mat("births", "population"),
        mat("population", "deaths"),
        mat("deaths", "deaths_sink"),
        info("population", "births", "+"),
        info("normal_birth_fraction", "births", "+"),
        info("crowding_effect", "births", "+"),
        info("population", "deaths", "+"),
        info("lifetime", "deaths", "-"),
        info("population", "crowding", "+"),
        info("capacity", "crowding", "-"),
        info("crowding", "crowding_effect", "-")
      ],
      [
        loop("growth", "Growth", "R", ["population", "births"], [330, 130]),
        loop("limit", "Limit", "B", ["population", "crowding", "crowding_effect", "births"], [330, 300]),
        loop("mortality", "Mortality", "B", ["population", "deaths"], [530, 130]),
        { id: "archetype", kind: "archetype", archetype: "limits-to-growth", position: p(40, 470) }
      ]
    )
  };
}

function fixesThatFail(): ModelTemplate {
  return {
    id: "fixes-that-fail",
    name: "Fixes that fail",
    term: "fixes-that-fail",
    category: "archetype",
    focus: "problem",
    summary: "Fixing issues brings the backlog down at once, but every fix leaves harm behind that turns into new issues weeks later. The backlog dips, then climbs past where it started.",
    graph: graph(
      { start: 0, stop: 104, dt: 0.25, unit: "week" },
      [
        cloud("issues_source", [40, 180]),
        flow("arrivals", "Issues arriving", "issues/week", "base_arrivals + impact", [220, 180]),
        stock("problem", "Open issues", "issues", 50, [420, 180]),
        flow("fixing", "Fixing", "issues/week", "problem * fix_fraction", [620, 180], true),
        cloud("fixed_sink", [820, 180]),
        konst("base_arrivals", "Underlying arrivals", "issues/week", 10, [140, 50]),
        konst("fix_fraction", "Share fixed a week", "1/week", 0.3, [720, 50]),
        cloud("harm_source", [820, 420]),
        flow("harm_creation", "Harm created", "harms/week", "fixing * side_effect_ratio", [640, 420], true),
        stock("side_effects", "Side effects", "harms", 0, [420, 420]),
        flow("harm_decay", "Harm fading", "harms/week", "side_effects / harm_life", [420, 540], true),
        cloud("harm_sink", [220, 540]),
        konst("side_effect_ratio", "Harm per fix", "harms/issues", 0.5, [760, 520]),
        konst("harm_life", "Harm lifetime", "week", 10, [600, 560]),
        aux("impact", "Issues caused by harm", "issues/week", "side_effects * impact_per_harm", [220, 360]),
        konst("impact_per_harm", "Issues per harm", "issues/week/harms", 0.15, [60, 420])
      ],
      [
        mat("issues_source", "arrivals"),
        mat("arrivals", "problem"),
        mat("problem", "fixing"),
        mat("fixing", "fixed_sink"),
        mat("harm_source", "harm_creation"),
        mat("harm_creation", "side_effects"),
        mat("side_effects", "harm_decay"),
        mat("harm_decay", "harm_sink"),
        info("base_arrivals", "arrivals", "+"),
        info("impact", "arrivals", "+"),
        info("problem", "fixing", "+"),
        info("fix_fraction", "fixing", "+"),
        info("fixing", "harm_creation", "+"),
        info("side_effect_ratio", "harm_creation", "+"),
        info("side_effects", "harm_decay", "+"),
        info("harm_life", "harm_decay", "-"),
        info("side_effects", "impact", "+", { order: 3, time: 8 }),
        info("impact_per_harm", "impact", "+")
      ],
      [
        loop("the_fix", "The fix", "B", ["problem", "fixing"], [520, 100]),
        loop("side_effect", "Side effect", "R", ["problem", "fixing", "harm_creation", "side_effects", "impact", "arrivals"], [420, 300]),
        { id: "archetype", kind: "archetype", archetype: "fixes-that-fail", position: p(40, 620) }
      ]
    )
  };
}

function shiftingTheBurden(): ModelTemplate {
  return {
    id: "shifting-the-burden",
    name: "Shifting the burden",
    term: "shifting-the-burden",
    category: "archetype",
    focus: "capability",
    summary: "Quick fixes clear problems fast and wear down the capability the lasting solution needs. Reliance on quick fixes grows while capability falls.",
    graph: graph(
      { start: 0, stop: 104, dt: 0.25, unit: "week" },
      [
        cloud("problems_source", [40, 220]),
        flow("arrivals", "Problems arriving", "problems/week", "pressure", [200, 220]),
        konst("pressure", "Underlying pressure", "problems/week", 8, [200, 80]),
        stock("symptom", "Open problems", "problems", 40, [400, 220]),
        flow("quick_fixing", "Quick fixes", "problems/week", "symptom * quick_fix_fraction", [620, 120], true),
        flow("fundamental_fixing", "Lasting fixes", "problems/week", "symptom * fundamental_rate * capability", [620, 320], true),
        cloud("quick_sink", [820, 120]),
        cloud("fundamental_sink", [820, 320]),
        konst("quick_fix_fraction", "Quick fix share", "1/week", 0.25, [620, 20]),
        konst("fundamental_rate", "Lasting fix share", "1/week", 0.1, [820, 420]),
        stock("capability", "Capability", "dimensionless", 1, [620, 520]),
        flow("capability_building", "Capability built", "1/week", "(target_capability - capability) / build_time", [420, 520], true),
        flow("capability_erosion", "Capability eroded", "1/week", "quick_fixing * erosion_per_fix", [820, 560], true),
        cloud("capability_source", [240, 520]),
        cloud("capability_sink", [960, 560]),
        konst("target_capability", "Full capability", "dimensionless", 1, [320, 640]),
        konst("build_time", "Time to build capability", "week", 20, [520, 640]),
        konst("erosion_per_fix", "Erosion per quick fix", "1/problems", 0.004, [960, 660])
      ],
      [
        mat("problems_source", "arrivals"),
        mat("arrivals", "symptom"),
        mat("symptom", "quick_fixing"),
        mat("quick_fixing", "quick_sink"),
        mat("symptom", "fundamental_fixing"),
        mat("fundamental_fixing", "fundamental_sink"),
        mat("capability_source", "capability_building"),
        mat("capability_building", "capability"),
        mat("capability", "capability_erosion"),
        mat("capability_erosion", "capability_sink"),
        info("pressure", "arrivals", "+"),
        info("symptom", "quick_fixing", "+"),
        info("quick_fix_fraction", "quick_fixing", "+"),
        info("symptom", "fundamental_fixing", "+", { order: 3, time: 6 }),
        info("fundamental_rate", "fundamental_fixing", "+"),
        info("capability", "fundamental_fixing", "+"),
        info("target_capability", "capability_building", "+"),
        info("capability", "capability_building", "-"),
        info("build_time", "capability_building", "-"),
        info("quick_fixing", "capability_erosion", "+"),
        info("erosion_per_fix", "capability_erosion", "+")
      ],
      [
        loop("symptomatic", "Symptomatic fix", "B", ["symptom", "quick_fixing"], [520, 180]),
        loop("fundamental", "Fundamental fix", "B", ["symptom", "fundamental_fixing"], [520, 280]),
        loop("side_effect", "Side effect", "R", ["symptom", "quick_fixing", "capability_erosion", "capability", "fundamental_fixing"], [720, 420]),
        { id: "archetype", kind: "archetype", archetype: "shifting-the-burden", position: p(40, 660) }
      ]
    )
  };
}

function successToTheSuccessful(): ModelTemplate {
  return {
    id: "success-to-the-successful",
    name: "Success to the successful",
    term: "success-to-the-successful",
    category: "archetype",
    focus: "a_success",
    summary: "Two teams share one budget, split by how well each is doing. A small early lead wins more of the budget, which widens the lead.",
    graph: graph(
      { start: 0, stop: 52, dt: 0.25, unit: "week" },
      [
        stock("a_success", "Team A results", "points", 11, [200, 120]),
        stock("b_success", "Team B results", "points", 10, [200, 460]),
        aux("share_a", "Share to A", "dimensionless", "a_success ^ 2 / (a_success ^ 2 + b_success ^ 2)", [420, 290]),
        konst("total_resources", "Shared budget", "hours/week", 10, [620, 290]),
        aux("resources_a", "Hours to A", "hours/week", "total_resources * share_a", [600, 120]),
        aux("resources_b", "Hours to B", "hours/week", "total_resources * (1 - share_a)", [600, 460]),
        konst("productivity", "Results per hour", "points/hours", 0.5, [820, 290]),
        cloud("a_source", [20, 40]),
        flow("a_growth", "A improving", "points/week", "resources_a * productivity", [200, 20]),
        flow("a_decay", "A fading", "points/week", "a_success / decay_time", [20, 160], true),
        cloud("a_sink", [20, 260]),
        cloud("b_source", [20, 560]),
        flow("b_growth", "B improving", "points/week", "resources_b * productivity", [200, 600]),
        flow("b_decay", "B fading", "points/week", "b_success / decay_time", [20, 420], true),
        cloud("b_sink", [20, 340]),
        konst("decay_time", "Time results last", "week", 10, [-120, 290])
      ],
      [
        mat("a_source", "a_growth"),
        mat("a_growth", "a_success"),
        mat("a_success", "a_decay"),
        mat("a_decay", "a_sink"),
        mat("b_source", "b_growth"),
        mat("b_growth", "b_success"),
        mat("b_success", "b_decay"),
        mat("b_decay", "b_sink"),
        info("a_success", "share_a", "+"),
        info("b_success", "share_a", "-"),
        info("total_resources", "resources_a", "+"),
        info("share_a", "resources_a", "+"),
        info("total_resources", "resources_b", "+"),
        info("share_a", "resources_b", "-"),
        info("resources_a", "a_growth", "+"),
        info("resources_b", "b_growth", "+"),
        info("productivity", "a_growth", "+"),
        info("productivity", "b_growth", "+"),
        info("a_success", "a_decay", "+"),
        info("b_success", "b_decay", "+"),
        info("decay_time", "a_decay", "-"),
        info("decay_time", "b_decay", "-")
      ],
      [
        loop("success_a", "Success to A", "R", ["a_success", "share_a", "resources_a", "a_growth"], [420, 160]),
        loop("success_b", "Success to B", "R", ["b_success", "share_a", "resources_b", "b_growth"], [420, 420]),
        { id: "archetype", kind: "archetype", archetype: "success-to-the-successful", position: p(-120, 640) }
      ]
    )
  };
}

function tragedyOfTheCommons(): ModelTemplate {
  return {
    id: "tragedy-of-the-commons",
    name: "Tragedy of the commons",
    term: "tragedy-of-the-commons",
    category: "archetype",
    focus: "resource",
    summary: "Two fleets fish one stock. Each buys boats while catches pay, and sees falling catches only after a delay, so together they take the stock past what it can regrow.",
    graph: graph(
      { start: 0, stop: 60, dt: 0.125, unit: "year" },
      [
        cloud("regen_source", [40, 300]),
        flow("regeneration", "Regrowth", "fish/year", "resource * regen_rate * (1 - resource / capacity)", [220, 300]),
        stock("resource", "Fish", "fish", 1000, [420, 300]),
        konst("regen_rate", "Regrowth rate", "1/year", 0.5, [220, 420]),
        konst("capacity", "Carrying capacity", "fish", 1000, [60, 420]),
        flow("harvest_a", "Catch by fleet A", "fish/year", "boats_a * yield_per_boat", [620, 180], true),
        flow("harvest_b", "Catch by fleet B", "fish/year", "boats_b * yield_per_boat", [620, 420], true),
        cloud("catch_a_sink", [820, 180]),
        cloud("catch_b_sink", [820, 420]),
        aux("yield_per_boat", "Catch per boat", "fish/boats/year", "resource * catchability", [420, 520]),
        konst("catchability", "Catchability", "1/boats/year", 0.0005, [420, 640]),
        aux("profitability", "Profit signal", "dimensionless", "yield_per_boat / break_even_yield - 1", [820, 560]),
        konst("break_even_yield", "Break-even catch per boat", "fish/boats/year", 0.15, [960, 640]),
        stock("boats_a", "Fleet A", "boats", 10, [820, 40]),
        stock("boats_b", "Fleet B", "boats", 10, [1000, 420]),
        cloud("boats_a_source", [1000, 40]),
        cloud("boats_b_source", [1000, 260]),
        flow("fleet_growth_a", "A buying boats", "boats/year", "boats_a * investment_rate * profitability", [920, 120]),
        flow("fleet_growth_b", "B buying boats", "boats/year", "boats_b * investment_rate * profitability", [1000, 340]),
        konst("investment_rate", "Reinvestment rate", "1/year", 0.3, [1160, 260])
      ],
      [
        mat("regen_source", "regeneration"),
        mat("regeneration", "resource"),
        mat("resource", "harvest_a"),
        mat("harvest_a", "catch_a_sink"),
        mat("resource", "harvest_b"),
        mat("harvest_b", "catch_b_sink"),
        mat("boats_a_source", "fleet_growth_a"),
        mat("fleet_growth_a", "boats_a"),
        mat("boats_b_source", "fleet_growth_b"),
        mat("fleet_growth_b", "boats_b"),
        info("resource", "regeneration", "?"),
        info("regen_rate", "regeneration", "+"),
        info("capacity", "regeneration", "+"),
        info("boats_a", "harvest_a", "+"),
        info("boats_b", "harvest_b", "+"),
        info("yield_per_boat", "harvest_a", "+"),
        info("yield_per_boat", "harvest_b", "+"),
        info("resource", "yield_per_boat", "+"),
        info("catchability", "yield_per_boat", "+"),
        info("yield_per_boat", "profitability", "+", { order: 3, time: 3 }),
        info("break_even_yield", "profitability", "-"),
        info("boats_a", "fleet_growth_a", "+"),
        info("boats_b", "fleet_growth_b", "+"),
        info("profitability", "fleet_growth_a", "+"),
        info("profitability", "fleet_growth_b", "+"),
        info("investment_rate", "fleet_growth_a", "+"),
        info("investment_rate", "fleet_growth_b", "+")
      ],
      [
        loop("fleet_a_grows", "Fleet A grows", "R", ["boats_a", "fleet_growth_a"], [880, 80]),
        loop("fleet_b_grows", "Fleet B grows", "R", ["boats_b", "fleet_growth_b"], [1060, 380]),
        loop("commons_a", "A depletes the commons", "B", ["boats_a", "harvest_a", "resource", "yield_per_boat", "profitability", "fleet_growth_a"], [620, 300]),
        loop("commons_b", "B depletes the commons", "B", ["boats_b", "harvest_b", "resource", "yield_per_boat", "profitability", "fleet_growth_b"], [720, 480]),
        { id: "archetype", kind: "archetype", archetype: "tragedy-of-the-commons", position: p(40, 700) }
      ]
    )
  };
}

function escalation(): ModelTemplate {
  return {
    id: "escalation",
    name: "Escalation",
    term: "escalation",
    category: "archetype",
    focus: "arms_a",
    summary: "Each side aims to stay a little ahead of the other. Each one's catching up is the other's reason to build, so both climb without end.",
    graph: graph(
      { start: 0, stop: 52, dt: 0.25, unit: "week" },
      [
        cloud("a_source", [40, 120]),
        flow("build_a", "A building", "weapons/week", "max(0, desired_a - arms_a) / adjust_time", [220, 120], true),
        stock("arms_a", "A's position", "weapons", 10, [420, 120]),
        aux("desired_b", "B's target", "weapons", "arms_a * edge", [620, 220]),
        cloud("b_source", [820, 420]),
        flow("build_b", "B building", "weapons/week", "max(0, desired_b - arms_b) / adjust_time", [620, 420], true),
        stock("arms_b", "B's position", "weapons", 12, [420, 420]),
        aux("desired_a", "A's target", "weapons", "arms_b * edge", [220, 320]),
        konst("edge", "Margin each wants", "dimensionless", 1.1, [420, 270]),
        konst("adjust_time", "Time to build", "week", 4, [40, 270])
      ],
      [
        mat("a_source", "build_a"),
        mat("build_a", "arms_a"),
        mat("b_source", "build_b"),
        mat("build_b", "arms_b"),
        info("arms_a", "desired_b", "+"),
        info("edge", "desired_b", "+"),
        info("desired_b", "build_b", "+"),
        info("arms_b", "build_b", "-"),
        info("arms_b", "desired_a", "+"),
        info("edge", "desired_a", "+"),
        info("desired_a", "build_a", "+"),
        info("arms_a", "build_a", "-"),
        info("adjust_time", "build_a", "-"),
        info("adjust_time", "build_b", "-")
      ],
      [
        loop("escalation", "Escalation", "R", ["arms_a", "desired_b", "build_b", "arms_b", "desired_a", "build_a"], [420, 270]),
        loop("a_catches_up", "A catches up", "B", ["arms_a", "build_a"], [320, 60]),
        loop("b_catches_up", "B catches up", "B", ["arms_b", "build_b"], [520, 480]),
        { id: "archetype", kind: "archetype", archetype: "escalation", position: p(40, 520) }
      ]
    )
  };
}

function erodingGoals(): ModelTemplate {
  return {
    id: "eroding-goals",
    name: "Eroding goals",
    term: "eroding-goals",
    category: "archetype",
    focus: "goal",
    summary: "Improvement takes weeks to land, and while the gap lasts the goal is lowered to meet it. Goal and performance drift down together.",
    graph: graph(
      { start: 0, stop: 104, dt: 0.25, unit: "week" },
      [
        cloud("improve_source", [40, 120]),
        flow("improvement", "Improving", "points/week", "gap / improvement_time", [220, 120]),
        stock("performance", "Performance", "points", 60, [420, 120]),
        flow("performance_decay", "Slipping", "points/week", "performance * decay_fraction", [620, 120], true),
        cloud("decay_sink", [820, 120]),
        konst("decay_fraction", "Slip a week", "1/week", 0.02, [620, 20]),
        aux("gap", "Gap", "points", "goal - performance", [420, 300]),
        konst("improvement_time", "Time to improve", "week", 8, [220, 20]),
        stock("goal", "Goal", "points", 80, [420, 480]),
        flow("goal_erosion", "Lowering the goal", "points/week", "max(0, gap) / erosion_time", [620, 480], true),
        cloud("goal_sink", [820, 480]),
        konst("erosion_time", "Time to give up", "week", 20, [620, 600])
      ],
      [
        mat("improve_source", "improvement"),
        mat("improvement", "performance"),
        mat("performance", "performance_decay"),
        mat("performance_decay", "decay_sink"),
        mat("goal", "goal_erosion"),
        mat("goal_erosion", "goal_sink"),
        info("gap", "improvement", "+", { order: 3, time: 10 }),
        info("improvement_time", "improvement", "-"),
        info("performance", "performance_decay", "+"),
        info("decay_fraction", "performance_decay", "+"),
        info("goal", "gap", "+"),
        info("performance", "gap", "-"),
        info("gap", "goal_erosion", "+"),
        info("erosion_time", "goal_erosion", "-")
      ],
      [
        loop("closing_the_gap", "Closing the gap", "B", ["performance", "gap", "improvement"], [300, 220]),
        loop("lowering_the_goal", "Lowering the goal", "B", ["goal", "gap", "goal_erosion"], [540, 390]),
        { id: "archetype", kind: "archetype", archetype: "eroding-goals", position: p(40, 620) }
      ]
    )
  };
}

function growthAndUnderinvestment(): ModelTemplate {
  return {
    id: "growth-and-underinvestment",
    name: "Growth and underinvestment",
    term: "growth-and-underinvestment",
    category: "archetype",
    focus: "demand",
    summary: "Customers grow until service slips. Capacity is added only once the shortfall shows, after a delay, and the standard that triggers it erodes meanwhile, so growth stalls below what investment could have reached.",
    graph: graph(
      { start: 0, stop: 156, dt: 0.25, unit: "week" },
      [
        cloud("customer_source", [40, 120]),
        flow("customer_growth", "Customers won", "customers/week", "demand * growth_fraction * service_effect", [220, 120]),
        stock("demand", "Customers", "customers", 80, [420, 120]),
        konst("growth_fraction", "Word of mouth", "1/week", 0.05, [220, 20]),
        aux("service_ratio", "Service ratio", "dimensionless", "capacity / demand", [420, 300]),
        aux("service_effect", "Effect of service", "dimensionless", "service_ratio", [220, 300], [[0, -1], [0.5, -0.5], [0.8, 0], [1, 0.5], [1.5, 1], [2, 1]]),
        stock("capacity", "Capacity", "customers", 100, [620, 300]),
        cloud("capacity_source", [820, 300]),
        flow("investment", "Investing", "customers/week", "shortfall * demand / invest_time", [720, 180], true),
        aux("shortfall", "Perceived shortfall", "dimensionless", "max(0, standard - service_ratio)", [620, 460]),
        konst("invest_time", "Time to invest", "week", 10, [880, 180]),
        stock("standard", "Service standard", "dimensionless", 1.2, [420, 600]),
        flow("standard_erosion", "Lowering the standard", "1/week", "max(0, standard - service_ratio) / erosion_time", [220, 600], true),
        cloud("standard_sink", [40, 600]),
        konst("erosion_time", "Time to accept worse", "week", 30, [220, 720])
      ],
      [
        mat("customer_source", "customer_growth"),
        mat("customer_growth", "demand"),
        mat("capacity_source", "investment"),
        mat("investment", "capacity"),
        mat("standard", "standard_erosion"),
        mat("standard_erosion", "standard_sink"),
        info("demand", "customer_growth", "+"),
        info("growth_fraction", "customer_growth", "+"),
        info("service_effect", "customer_growth", "+"),
        info("capacity", "service_ratio", "+"),
        info("demand", "service_ratio", "-"),
        info("service_ratio", "service_effect", "+"),
        info("standard", "shortfall", "+"),
        info("service_ratio", "shortfall", "-"),
        info("shortfall", "investment", "+", { order: 3, time: 12 }),
        info("demand", "investment", "+"),
        info("invest_time", "investment", "-"),
        info("standard", "standard_erosion", "+"),
        info("service_ratio", "standard_erosion", "-"),
        info("erosion_time", "standard_erosion", "-")
      ],
      [
        loop("growth", "Growth", "R", ["demand", "customer_growth"], [320, 60]),
        loop("limit", "Limit", "B", ["demand", "service_ratio", "service_effect", "customer_growth"], [320, 210]),
        loop("investment", "Investment", "B", ["capacity", "service_ratio", "shortfall", "investment"], [640, 380]),
        loop("eroding_standard", "Eroding standard", "R", ["service_ratio", "standard_erosion", "standard", "shortfall", "investment", "capacity"], [420, 470]),
        { id: "archetype", kind: "archetype", archetype: "growth-and-underinvestment", position: p(40, 740) }
      ]
    )
  };
}

function accidentalAdversaries(): ModelTemplate {
  return {
    id: "accidental-adversaries",
    name: "Accidental adversaries",
    term: "accidental-adversaries",
    category: "archetype",
    focus: "a_success",
    summary: "Two partners lift each other, and each also takes a local shortcut that sets the other back. The shortcuts weaken the partnership both depend on.",
    graph: graph(
      { start: 0, stop: 104, dt: 0.25, unit: "week" },
      [
        cloud("a_source", [40, 120]),
        flow("a_gain", "A gaining", "points/week", "b_success * partner_support + a_local", [220, 120]),
        stock("a_success", "A's success", "points", 10, [420, 120]),
        flow("a_loss", "A losing", "points/week", "b_local * harm_ratio + a_success / lifetime", [620, 120], true),
        cloud("a_sink", [820, 120]),
        aux("a_local", "A's local shortcut", "points/week", "a_success * local_fraction", [420, 260]),
        cloud("b_source", [40, 520]),
        flow("b_gain", "B gaining", "points/week", "a_success * partner_support + b_local", [220, 520]),
        stock("b_success", "B's success", "points", 10, [420, 520]),
        flow("b_loss", "B losing", "points/week", "a_local * harm_ratio + b_success / lifetime", [620, 520], true),
        cloud("b_sink", [820, 520]),
        aux("b_local", "B's local shortcut", "points/week", "b_success * local_fraction", [420, 380]),
        konst("partner_support", "Support each gives", "1/week", 0.04, [40, 320]),
        konst("local_fraction", "Shortcut effort", "1/week", 0.03, [220, 320]),
        konst("harm_ratio", "Harm per shortcut", "dimensionless", 1.5, [820, 320]),
        konst("lifetime", "Time success lasts", "week", 20, [640, 320])
      ],
      [
        mat("a_source", "a_gain"),
        mat("a_gain", "a_success"),
        mat("a_success", "a_loss"),
        mat("a_loss", "a_sink"),
        mat("b_source", "b_gain"),
        mat("b_gain", "b_success"),
        mat("b_success", "b_loss"),
        mat("b_loss", "b_sink"),
        info("b_success", "a_gain", "+"),
        info("a_success", "b_gain", "+"),
        info("partner_support", "a_gain", "+"),
        info("partner_support", "b_gain", "+"),
        info("a_local", "a_gain", "+"),
        info("b_local", "b_gain", "+"),
        info("a_success", "a_local", "+"),
        info("b_success", "b_local", "+"),
        info("local_fraction", "a_local", "+"),
        info("local_fraction", "b_local", "+"),
        info("b_local", "a_loss", "+"),
        info("a_local", "b_loss", "+"),
        info("harm_ratio", "a_loss", "+"),
        info("harm_ratio", "b_loss", "+"),
        info("a_success", "a_loss", "+"),
        info("b_success", "b_loss", "+"),
        info("lifetime", "a_loss", "-"),
        info("lifetime", "b_loss", "-")
      ],
      [
        loop("partnership", "Partnership", "R", ["a_success", "b_gain", "b_success", "a_gain"], [160, 320]),
        loop("a_shortcut", "A's shortcut", "R", ["a_success", "a_local", "a_gain"], [320, 190]),
        loop("b_shortcut", "B's shortcut", "R", ["b_success", "b_local", "b_gain"], [320, 450]),
        loop("a_hurts_b", "A sets B back", "B", ["a_success", "a_local", "b_loss", "b_success", "a_gain"], [560, 320]),
        loop("b_hurts_a", "B sets A back", "B", ["b_success", "b_local", "a_loss", "a_success", "b_gain"], [560, 220]),
        { id: "archetype", kind: "archetype", archetype: "accidental-adversaries", position: p(40, 640) }
      ]
    )
  };
}

function agentQueue(): ModelTemplate {
  return {
    id: "agent-run-queue",
    name: "Agent-run queue",
    term: "agent-node",
    category: "agent",
    focus: "backlog",
    summary: "An agent sets how much work to take on from a backlog it sees only through a weekly report. It closes the gap to its target, and the reporting delay makes it overshoot.",
    graph: graph(
      { start: 0, stop: 52, dt: 0.125, unit: "week" },
      [
        cloud("ticket_source", [40, 200]),
        flow("arrivals", "Tickets arriving", "tickets/week", "base_arrivals + step(surge, 10)", [220, 200]),
        konst("base_arrivals", "Usual arrivals", "tickets/week", 40, [120, 60]),
        konst("surge", "Surge from week 10", "tickets/week", 20, [300, 60]),
        stock("backlog", "Backlog", "tickets", 80, [420, 200]),
        flow("resolving", "Resolving", "tickets/week", "min(capacity, backlog / min_resolve_time)", [620, 200], true),
        cloud("done_sink", [820, 200]),
        konst("min_resolve_time", "Fastest turnaround", "week", 0.5, [800, 60]),
        { id: "triage_agent", name: "Triage agent", kind: "agent", unit: "tickets/week", rule: "base_arrivals + (backlog - target_backlog) / correction_time", position: p(420, 420) },
        aux("capacity", "Work taken on", "tickets/week", "max(0, triage_agent)", [620, 420]),
        konst("target_backlog", "Target backlog", "tickets", 80, [220, 520]),
        konst("correction_time", "Time to correct", "week", 2, [420, 560])
      ],
      [
        mat("ticket_source", "arrivals"),
        mat("arrivals", "backlog"),
        mat("backlog", "resolving"),
        mat("resolving", "done_sink"),
        info("base_arrivals", "arrivals", "+"),
        info("surge", "arrivals", "+"),
        info("backlog", "resolving", "+"),
        info("min_resolve_time", "resolving", "-"),
        info("capacity", "resolving", "+"),
        info("backlog", "triage_agent", "+", { order: 1, time: 1 }),
        info("target_backlog", "triage_agent", "-"),
        info("correction_time", "triage_agent", "-"),
        info("base_arrivals", "triage_agent", "+"),
        info("triage_agent", "capacity", "+")
      ],
      [loop("agent_corrects", "Agent corrects", "B", ["backlog", "triage_agent", "capacity", "resolving"], [520, 320])]
    )
  };
}

export const MODEL_TEMPLATES: readonly ModelTemplate[] = [
  limitsToGrowth(),
  fixesThatFail(),
  shiftingTheBurden(),
  successToTheSuccessful(),
  tragedyOfTheCommons(),
  escalation(),
  erodingGoals(),
  growthAndUnderinvestment(),
  accidentalAdversaries(),
  agentQueue()
];

export function getTemplate(id: string): ModelTemplate | null {
  return MODEL_TEMPLATES.find((t) => t.id === id) ?? null;
}

/** A fresh copy, so editing a model never changes the template. */
export function templateGraph(id: string): SystemGraph | null {
  const t = getTemplate(id);
  return t ? (JSON.parse(JSON.stringify(t.graph)) as SystemGraph) : null;
}
