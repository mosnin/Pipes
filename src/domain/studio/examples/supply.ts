import { book, carry, component, constant, flow, input, measure, mount, outside, output, read, stock, wire } from "./helpers";

// Each installation has a stable first-order return to its normal backlog.
// Cascading the demands can nevertheless amplify an initial stock deviation.
// In days and deviations from target, the four stages obey x' = (-I + 3N)x,
// N the subdiagonal shift. Their closed solution is a useful independent test.
export function replenishment() {
  return book(16, .05, "day",
    component("supply", "Replenishment network",
      "Each site corrects its own backlog. Extra orders amplify the deviation as it travels from store to supplier.",
      [mount("market", "Retail network"), mount("sourcing", "Production network")],
      [wire("market.call", "sourcing.signal", "Replenishment request")], [],
      [measure("Highest supplier backlog", "sourcing.supplier.orders", "maximum", { max: 145 }),
       measure("Store at close", "market.store.orders", "end", { min: 99, max: 101 }),
       measure("Supplier at close", "sourcing.supplier.orders", "end", { min: 99, max: 101 })]),
    component("market", "Retail network", "Retail demand reaches distribution first.",
      [mount("store", "Store", "site"), mount("depot", "Distribution center", "site")],
      [wire("store.call", "depot.signal", "Restock")], [output("call", "Buy", "depot.call")]),
    component("sourcing", "Production network", "The factory and its supplier respond to distribution orders.",
      [mount("factory", "Factory", "site"), mount("supplier", "Supplier", "site")],
      [wire("factory.call", "supplier.signal", "Source parts")],
      [input("signal", "Buy", "factory.signal"), output("call", "Source", "supplier.call")]),
    component("site", "Fulfillment site",
      "The signed adjustment represents incoming orders minus fulfillment. At target, they balance.",
      [constant("signal", "Additional orders", 0, "item/day"), constant("target", "Normal backlog", 100, "item"),
        constant("days", "Correction time", 1, "day"), constant("gain", "Ordering multiplier", 3),
        stock("orders", "Open orders", "target", "item", true), outside(),
        read("gap", "Excess orders", "orders - target", "item"),
        read("call", "Request upstream", "gain * gap / days", "item/day"),
        flow("net", "Net change", "signal - gap / days", "item/day")],
      [...carry("outside", "net", "orders"), wire("gap", "net", "Correction", "-")],
      [input("signal", "Additional orders"), output("call", "Request upstream")]));
}
