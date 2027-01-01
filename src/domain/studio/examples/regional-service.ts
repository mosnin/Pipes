import { book, carry, component, constant, flow, input, measure, mount, outside, output, read, stock, wire } from "./helpers";

const rate = "case/hour";
// A fluid approximation. Capacity is continuous, not a head count. Each site
// installs the same component. Portable and remote capacity are split once.
export function regionalService() {
  const model = book(24, .25, "hour",
    component("service", "Regional service",
      "Two service regions share remote and mobile capacity. Size the four rates to contain both queues during a surge, even with imperfect availability and allocation error.",
      [mount("east", "East region", "region"), mount("west", "West region", "region"),
        constant("remote", "Remote reserve", 4, rate), constant("mobile", "Mobile reserve", 4, rate),
        read("east_share", "East reserve", ".6 * remote + .25 * mobile", rate),
        read("west_share", "West reserve", ".4 * remote + .75 * mobile", rate),
        read("waiting", "Waiting across regions", "east.waiting + west.waiting", "case")],
      [wire("east_share", "east.extra", "60% remote and 25% mobile", "+", "control"),
        wire("west_share", "west.extra", "40% remote and 75% mobile", "+", "control")],
      [output("waiting", "Waiting across regions")],
      [measure("Combined backlog", "waiting", "maximum", { max: 200 })]),
    component("region", "Service region",
      "Combine the regional desk with centrally allocated reserve. Each desk carries its own range of demand and availability.",
      [constant("extra", "Reserve capacity", 0, rate), mount("queue", "Service desk", "desk")],
      [wire("extra", "queue.extra", "Reserve capacity", "+", "control")],
      [input("extra", "Reserve capacity"), output("waiting", "Open cases", "queue.waiting")]),
    component("desk", "Service desk",
      "The service rate increases in proportion to the queue up to the operating limit of 100 cases.",
      [constant("local", "Local capacity", 9, rate), constant("extra", "Reserve capacity", 0, rate),
        constant("availability", "Availability", .9), constant("demand", "Incoming cases", 10, rate),
        constant("capacity", "Queue limit", 100, "case"), outside("inbox", "Incoming"),
        flow("arrivals", "Case intake", "demand", rate, true),
        stock("waiting", "Open cases", 65, "case", true),
        flow("closed", "Cases resolved", "waiting / capacity * availability * (local + extra)", rate, true),
        outside("archive", "Resolved")],
      [...carry("inbox", "arrivals", "waiting"), ...carry("waiting", "closed", "archive"),
        wire("waiting", "closed")],
      [input("extra", "Reserve capacity"), output("waiting", "Open cases")],
      [measure("Peak open cases", "waiting", "maximum", { max: 100 })]));
  const [service, , desk] = model.definitions;
  const local = { path: "local", lo: 3, hi: 19 };
  desk.operating = {
    tune: local, stocks: [{ path: "waiting", lo: 0, hi: 100 }],
    inputs: [{ path: "availability", lo: .8, hi: 1 }, { path: "demand", lo: 8, hi: 12 },
      { path: "extra", lo: 0, hi: 15 }]
  };
  desk.joint = { controls: [{ ...local, cost: 4, tolerance: .1 }], limits: [], euler: false };
  service.joint = {
    controls: [
      { ...local, path: "east.queue.local", cost: 5, tolerance: .1 },
      { ...local, path: "west.queue.local", cost: 4, tolerance: .1 },
      { path: "remote", lo: 0, hi: 14, cost: 2, tolerance: .2 },
      { path: "mobile", lo: 0, hi: 8, cost: 3, tolerance: .2 }
    ],
    limits: [
      { name: "Shared reserve", factors: { remote: 1, mobile: 1 }, max: 18 },
      { name: "Total capacity", factors: { "east.queue.local": 1, "west.queue.local": 1, remote: 1, mobile: 1 }, max: 36 }
    ],
    euler: true
  };
  return model;
}
