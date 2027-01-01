import type { Task } from "./plan";

/** A path contains only active tasks. Joins wait for the selected branch. */
export type Station = { kind: Exclude<Task["kind"], "rule"|"merge"> | "external"; role: string };
export type Step = {
  station: number; rank: number; order: number; duration: number; after: number; children: number[];
};
export type Schedule = {
  steps: Step[]; charges: number; attempts: number; service: number[]; path: number;
};

type Ticket = { at: number; job: number; index: number; rank: number };

/** Stable task order without an O(backlog) sort on every lease. */
class Calendar {
  private items: Ticket[] = [];
  get next() { return this.items[0]; }
  private first(a: Ticket, b: Ticket) {
    return a.at - b.at || a.job - b.job || b.rank - a.rank || a.index - b.index;
  }
  push(value: Ticket) {
    let i = this.items.length;
    while (i) {
      const parent = (i - 1) >> 1;
      if (this.first(this.items[parent], value) <= 0) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = value;
  }
  pop(): Ticket {
    const { items } = this;
    const first = items[0], last = items.pop()!;
    if (items.length) {
      let i = 0;
      for (let child = 1; child < items.length; child = i * 2 + 1) {
        if (child + 1 < items.length && this.first(items[child + 1], items[child]) < 0) child++;
        if (this.first(last, items[child]) <= 0) break;
        items[i] = items[child];
        i = child;
      }
      items[i] = last;
    }
    return first;
  }
}

/**
 * Process every completion at time t before offering the newly available slots.
 * A waiting ticket belongs to a project OR a role, never both. It reserves
 * neither. Freeing the constraint wakes it with its original ready time.
 */
export function calendar(batch: Schedule[], slots: number[], intervalMs: number, parallelism: number,
  targetMs: number, budgetMicros: number) {
  const ready = new Calendar(), events = new Calendar();
  const pools = slots.map((size) => ({ size, active: 0, peak: 0, serviceMs: 0, waitMs: 0, count: 0, blocked: new Calendar() }));
  const jobs = batch.map(({ steps }, job) => {
    const arrival = job * intervalMs;
    events.push({ at: arrival, job, index: -1, rank: 0 });
    return { arrival, finish: arrival, active: 0, pending: steps.map((s) => s.after), blocked: new Calendar(), completed: 0 };
  });
  let at = 0, queuedMs = 0;
  function offer(job: number, index: number) {
    const t = batch[job].steps[index];
    ready.push({ job, index, rank: t.rank, at });
  }
  function finish(job: number, step: Step) {
    const item = jobs[job];
    item.completed++;
    item.finish = at;
    for (const child of step.children) if (!--item.pending[child]) offer(job, child);
  }
  function wake(station: number) {
    const pool = pools[station];
    if (pool.blocked.next && pool.active < pool.size) ready.push(pool.blocked.pop());
  }
  function wakeProject(job: number) {
    const item = jobs[job];
    if (item.blocked.next && item.active < parallelism) ready.push(item.blocked.pop());
  }
  while (events.next) {
    at = events.next.at;
    do {
      const { job, index } = events.pop();
      const item = jobs[job], steps = batch[job].steps;
      if (index < 0) {
        for (let i = 0; i < steps.length; i++) if (!steps[i].after) offer(job, i);
        continue;
      }
      const step = steps[index];
      item.active--;
      pools[step.station].active--;
      wake(step.station);
      wakeProject(job);
      finish(job, step);
    } while (events.next?.at === at);
    while (ready.next) {
      const ticket = ready.pop();
      const { job, index } = ticket;
      const item = jobs[job], step = batch[job].steps[index];
      if (step.station < 0) {
        finish(job, step);
        continue;
      }
      const pool = pools[step.station];
      if (item.active >= parallelism) {
        item.blocked.push(ticket);
        wake(step.station);
        continue;
      }
      if (pool.active >= pool.size) {
        pool.blocked.push(ticket);
        wakeProject(job);
        continue;
      }
      item.active++;
      pool.active++;
      pool.peak = Math.max(pool.peak, pool.active);
      pool.serviceMs += step.duration;
      pool.waitMs += at - ticket.at;
      pool.count++;
      queuedMs += at - ticket.at;
      events.push({ ...ticket, at: at + step.duration });
    }
  }
  const elapsed = jobs.map(({ arrival, finish, completed }, i) => {
    if (completed !== batch[i].steps.length) throw new Error("Unresolved dependencies in capacity calendar.");
    return finish - arrival;
  });
  const met = elapsed.filter((ms, i) => ms <= targetMs && batch[i].charges <= budgetMicros).length;
  const overBudget = batch.filter((s) => s.charges > budgetMicros).length;
  const late = elapsed.filter((ms) => ms > targetMs).length;
  const p95Ms = elapsed.sort((a, b) => a - b)[Math.ceil(jobs.length * .95) - 1];
  const spend = batch.reduce((n, p) => n + p.charges, 0);
  return {
    metrics: { met, total: jobs.length, p95Ms, maxMs: elapsed.at(-1)!, windowMs: at, queuedMs, late, overBudget,
      attempts: batch.reduce((n, p) => n + p.attempts, 0), costMicros: Number.isSafeInteger(spend) ? spend : null },
    pools: pools.map(({ size, peak, serviceMs, waitMs, count }) => ({ size, peak, serviceMs, waitMs, count }))
  };
}
