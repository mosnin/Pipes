import { book, carry, component, constant, flow, measure, mount, outside, output, stock, wire } from "./helpers";

// Equal-area storage vessels coupled through a common header. In deviations
// from equilibrium with both rates 1, (1,-1,0) decays invisibly at the header.
export function twinTanks() {
  return book(8, .025, "hour",
    component("tanks", "Twin balancing tanks",
      "Two interchangeable vessels drain into one header. Equal and opposite changes can leave the common gauge unchanged.",
      [mount("east", "East tank", "tank"), mount("west", "West tank", "tank"),
        stock("header", "Common header", 100, "m^3", true),
        constant("east_rate", "East coupling", 1, "1/hour"),
        constant("west_rate", "West coupling", 1, "1/hour"),
        constant("rate", "Header recovery", .5, "1/hour"), constant("normal", "Target", 100, "m^3"),
        flow("east_exchange", "East transfer", "east_rate * (east.stored - header)", "m^3/hour"),
        flow("west_exchange", "West transfer", "west_rate * (west.stored - header)", "m^3/hour"),
        flow("balance", "Net correction", "rate * (normal - header)", "m^3/hour"), outside()],
      [...carry("east.draw", "east_exchange", "header"), ...carry("west.draw", "west_exchange", "header"),
        ...carry("outside", "balance", "header"), wire("header", "balance", undefined, "-"),
        wire("header", "east_exchange", undefined, "-"), wire("header", "west_exchange", undefined, "-")],
      [output("gauge", "Header volume", "header")],
      [measure("Header ceiling", "header", "maximum", { max: 105 }),
        measure("East ceiling", "east.volume", "maximum", { max: 105 }),
        measure("West floor", "west.volume", "minimum", { min: 95 })]),
    component("tank", "Balancing tank", "The transfer is signed and can reverse as the header fills.",
      [constant("initial_volume", "Initial volume", 100, "m^3"),
        stock("volume", "Stored volume", "initial_volume", "m^3", true)], [],
      [{ id: "draw", name: "Connection", kind: "outflow", binds: "volume" }, output("stored", "Volume", "volume")]));
}
