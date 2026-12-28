import { protocolSchema, type Definition } from "../format";
import { book, component, constant, mount, output, read, wire } from "./helpers";

const choices = [
  ["standard", "Standard desk", 32],
  ["express", "Express desk", 48],
  ["checked", "Checked desk", 43],
  ["polling", "Polling desk", 41],
  ["review", "Review only", 25],
] as const;
type Design = typeof choices[number][0];

function desk(variant: Design, label: string, rate: number) {
  const privateStep = variant === "checked" || variant === "express" || variant === "polling";
  const extra = privateStep ? ["sealed"] : [];
  const worker = component(variant + "_agent", "Decision agent",
    "An agent can prepare a decision internally. The caller learns only of events forwarded by the desk.",
    [constant("rate", "Nominal capacity", rate, "case/h")], [], [output("rate", "Nominal capacity")]);
  worker.protocol = protocolSchema.parse({
    initial: "ready",
    states: [
      { id: "ready", name: "Ready" }, { id: "open", name: "Open" },
      ...(privateStep ? [{ id: "sealed", name: "Prepared" }] : []),
      { id: "closed", name: "Closed" }
    ],
    transitions: [
      { from: "ready", on: "submit", name: "Submit", to: "open", external: true },
      { from: "closed", on: "reset", name: "Reset", to: "ready", external: true },
      ...(privateStep ? [{ from: "open", on: "prepare", name: "Prepare decision", to: "sealed" }] : []),
      ...(variant === "polling" ? [{ from: "sealed", on: "poll", name: "Poll for updates", to: "sealed" }] : []),
      ...["open", ...extra].flatMap((from) => [
        ...(variant !== "express" || from !== "sealed" ?
          [{ from, on: "cancel", name: "Cancel", to: "ready", external: true }] : []),
        ...(variant !== "review" ? [{ from, on: "approve", name: "Approve", to: "closed" }] : []),
        { from, on: "escalate", name: "Escalate", to: "closed" }
      ])
    ]
  });
  function wrapper(id: string, name: string, position: string, inner: Definition) {
    const system = component(id, name,
      "The caller can submit, cancel and reset. Only the desk can approve or escalate.",
      [mount(position, inner.name, inner.id)], [], [output("rate", "Nominal capacity", position + ".rate")]);
    const events = ["submit", "cancel", "reset", ...(variant === "review" ? [] : ["approve"]), "escalate"];
    system.protocol = protocolSchema.parse({
      sync: events.map((event) => ({ id: event, name: event[0].toUpperCase() + event.slice(1), members: [position + "." + event] }))
    });
    return system;
  }
  const team = wrapper(variant + "_team", "Review team", "agent", worker);
  return [wrapper(variant + "_desk", label, "team", team), team, worker];
}

/** Five alternative services installed on one test bench. The bench itself
 * does not issue commands. Capacity is a nameplate value, not a measured rate. */
export function deskBench() {
  const designs = choices.map(([key, name, rate]) => desk(key, name, rate));
  const lab = component("comparison", "Request desks",
    "Compare the public behavior of five desks. Each desk delegates to a team and an agent. Test cancellation after private preparation.",
    [...choices.map(([id, name], i) => mount(id, name, designs[i][0].id)),
      read("capacity", "Total nominal capacity", choices.map(([id]) => id + ".rate").join(" + "), "case/h")],
    choices.map(([id, name]) => wire(id + ".rate", "capacity", name)), [output("capacity", "Nominal capacity")]);
  return book(4, 0.25, "h", lab, ...designs.flat());
}
