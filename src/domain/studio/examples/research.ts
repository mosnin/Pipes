import { book, carry, component, constant, flow, input, measure, mount, outside, output, read, rule, stock, wire } from "./helpers";

import { peerReview } from "./modes";

export function researchProgram() {
  const model = book(52, .1, "week",
    component("program", "Research program", "Generate hypotheses, compare two independent review teams and replicate only claims that survive both reviews. Estimates track throughput and expected false acceptances.",
      [mount("lab", "Experiment design"), mount("methods", "Methods review", "review"), mount("data", "Data review", "review", { capacity: 8, recall: .92, miss: .18 }),
        mount("screen", "Joint decision"), mount("replica", "Replication")],
      [wire("lab.submitted", "methods.volume", "Protocols"), wire("lab.submitted", "data.volume", "Datasets"),
        wire("methods.speed", "screen.first", "Methods coverage"), wire("data.speed", "screen.second", "Data coverage"),
        wire("methods.recall", "screen.rec_a"), wire("data.recall", "screen.rec_b"),
        wire("methods.miss", "screen.err_a"), wire("data.miss", "screen.err_b"),
        wire("screen.positive", "replica.sound", "Valid claims"), wire("screen.noise", "replica.weak", "Spurious claims"),
        wire("replica.backlog", "lab.backlog", "Capacity signal", "+", "evaluation", { order: 1, time: 2 })],
      [output("results", "Supported claims", "replica.results")],
      [measure("Replicated findings", "replica.verified", "end", { min: 55 }),
        measure("False acceptances", "replica.mistakes", "end", { max: 1 }),
        measure("Queue peak", "replica.pending", "maximum", { max: 9 })]),
    component("lab", "Experiment design", "Reduce submission pressure if the replication queue grows.",
      [constant("backlog", "Waiting claims", 0, "claim"), constant("base", "Investigation rate", 10, "claim/week"),
        constant("threshold", "Work in progress", 5, "claim"), rule("allocate", "Capacity rule", "base / (1 + backlog / threshold)", "claim/week"),
        read("submitted", "Sent for review", "allocate", "claim/week")],
      [wire("backlog", "allocate", undefined, "-"), wire("allocate", "submitted", undefined, "+", "control")],
      [input("backlog", "Waiting claims"), output("submitted", "Investigation rate")]),
    component("review", "Review team", "Assumed sensitivity and false acceptance rate. Each team sees the same proposals.",
      [constant("volume", "Proposals", 5, "claim/week"), constant("capacity", "Weekly reviews", 7, "claim/week"),
        constant("recall", "True positive rate", .86), constant("miss", "False positive rate", .12),
        read("speed", "Reviewed", "min(volume, capacity)", "claim/week")],
      [], [input("volume", "Submitted"), output("speed", "Reviewed"), output("recall", "Recall"), output("miss", "False positives")],
      [measure("Reviews", "speed", "integral")]),
    component("screen", "Joint decision", "Paired throughput is set by the slower reviewer. Conditional independence of errors is an assumption to test.",
      [constant("first", "Methods coverage", 6, "claim/week"), constant("second", "Data coverage", 6, "claim/week"),
        constant("rec_a", "Methods sensitivity", .85), constant("rec_b", "Data sensitivity", .85), constant("fraction", "Prevalence", .36),
        constant("err_a", "Methods errors", .12), constant("err_b", "Data errors", .18), read("paired", "Paired reviews", "min(first, second)", "claim/week"),
        read("positive", "Sound", "paired * fraction * rec_a * rec_b", "claim/week"), read("noise", "Spurious", "paired * (1 - fraction) * err_a * err_b", "claim/week")],
      [], [input("first", "Methods"), input("second", "Data"), input("rec_a", "Sensitivity A"), input("rec_b", "Sensitivity B"),
        input("err_a", "Error A"), input("err_b", "Error B"), output("positive", "Sound"), output("noise", "Spurious")]),
    component("replica", "Independent replication", "Separate stocks preserve the mix of valid and spurious submissions as the queue changes.",
      [constant("sound", "Valid arrivals", 1, "claim/week"), constant("weak", "Spurious arrivals", .12, "claim/week"),
        constant("capacity", "Weekly replications", 1.65, "claim/week"), constant("time_cost", "Review time", 1.25, "week"),
        constant("power", "Statistical power", .86), constant("alpha", "False positive rate", .05),
        stock("good", "Valid queue", 0, "claim", true), stock("bad", "Spurious queue", 0, "claim", true),
        read("pending", "Waiting", "good + bad", "claim"),
        read("fraction", "Completion rate", "min(1 / time_cost, safediv(capacity, pending, 1 / time_cost))", "1/week"),
        flow("incoming", "Valid submissions", "sound", "claim/week"), flow("noise", "Spurious submissions", "weak", "claim/week"),
        flow("tried", "Valid replications", "good * fraction", "claim/week"), flow("invalid", "Null replications", "bad * fraction", "claim/week"),
        stock("verified", "Supported findings", 0, "claim", true), stock("mistakes", "False findings", 0, "claim", true), outside(),
        flow("accepted", "True positives", "tried * power", "claim/week"), flow("false", "False positives", "invalid * alpha", "claim/week")],
      [...carry("outside", "incoming", "good"), ...carry("outside", "noise", "bad"), ...carry("good", "tried", "outside"),
        ...carry("bad", "invalid", "outside"), ...carry("outside", "accepted", "verified"), ...carry("outside", "false", "mistakes")],
      [input("sound", "Valid"), input("weak", "Spurious"), output("backlog", "Pending", "pending"), output("results", "Supported", "verified")]));
  model.pools = [{ id: "review_slots", name: "Review capacity", unit: "claim/week", limit: 14 }];
  for (const def of model.definitions)
    def.reservations = [{ pool: "review_slots", own: def.id === "review" ? "capacity" : 0, mode: "concurrent" }];
  return peerReview(model);
}
