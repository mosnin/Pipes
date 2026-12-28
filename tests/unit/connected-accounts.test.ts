// @vitest-environment node
import { resolve } from "node:path";
import { createLocalJWKSet } from "jose";
import { expect, it } from "vitest";
import { admetosConfig } from "@/lib/admetos/config";
import { discover } from "@/lib/admetos/oidc";
import { startSignIn, completeSignIn, currentSession, backchannelLogout } from "@/lib/admetos/flow";
import { convexAdmetosStore, mockAdmetosStore } from "@/lib/admetos/store";
import { installationFacts } from "@/lib/admin/installation";
import { createConvexRepositories } from "@/lib/repositories/convex";
import { ensureSubscriptions, webhookEndpoint } from "@/lib/admetos/subscriptions";
import { CONSUMED_EVENT_TYPES, SIGNING_KEY_RETIRED, WEBHOOK_SIGNATURE_HEADER, receiveDelivery } from "@/lib/admetos/inbound";
import { BusTokenCache } from "@/lib/admetos/bus";
import { recordOutboxRow, rowsOutboxStore, drainOutbox } from "@/lib/admetos/outbox";
import { httpGraphReader } from "@/lib/admetos/graph";
import { related, visibleCard } from "@/domain/cloud/connected";
import { projectReference, taskCards, taskReference } from "@/domain/cloud/directory";
import { startProject } from "@/domain/cloud/runtime";
import { planOf } from "@/domain/cloud/plan";
import { EVENTS_AUDIENCE } from "@/lib/admetos/events-contract";
import { metricEvent, period, WIDTH } from "@/domain/cloud/metrics";
import { traceIdOf } from "@/lib/admetos/trace";
import manifest from "../../public/.well-known/admetos-app.json";

// Runs entirely on a sibling checkout's test Accounts application with an in-memory
// issuer database, isolated mail sink and freshly registered, short-lived client.
const directory = process.env.ADMETOS_ACCOUNTS_DIR;
const local = process.env.FABRIC1_LOAD === "local";
it.runIf(!!directory)("registers Fabric1, signs in, picks another organization and revokes both sessions through Accounts", async () => {
  if (local && process.env.CONVEX_URL !== "http://127.0.0.1:3210") throw new Error("Use a disposable loopback Convex server.");
  const helpers = await import(/* @vite-ignore */ resolve(directory!, "test/helpers.ts"));
  const env = await helpers.setup();
  try {
    const registered = await helpers.register(env, manifest);
    const config = admetosConfig({
      ADMETOS_ISSUER: helpers.ISSUER, ADMETOS_CLIENT_ID: registered.clientId, ADMETOS_CLIENT_SECRET: registered.clientSecret,
      NEXT_PUBLIC_APP_URL: new URL(manifest.homepage).origin
    })!;
    expect(!!config && config.redirectUri === manifest.auth.redirectUris[0]).toBe(true);
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== helpers.ISSUER) throw new Error("Unexpected network request in Accounts fixture.");
      return env.app.request(url.toString(), init);
    };
    const discovery = await discover(helpers.ISSUER, fetchImpl);
    const jwks = createLocalJWKSet(await (await fetchImpl(discovery.jwks_uri)).json());
    const store = local ? convexAdmetosStore() : mockAdmetosStore();
    const secret = crypto.randomUUID() + crypto.randomUUID();
    const deps = { config, store, secret, discovery, fetchImpl, jwks };
    const browser = new helpers.Browser(env);
    const email = crypto.randomUUID() + "@example.test";
    const first = await startSignIn({ ...deps, returnTo: "/systems?new=1" });
    const step = await helpers.signUpThroughPages(env, browser, { ...first, app: registered }, { email, org: "studio" });
    const finish = async (url: string, flowCookie: string) => {
      const next = new URL(url);
      const callback = next.pathname === "/consent" ? new URL(await helpers.consent(browser, url)) : next;
      expect(callback.origin + callback.pathname).toBe(config.redirectUri);
      const result = await completeSignIn({ ...deps, query: callback.searchParams, flowCookie });
      if (!result.ok) throw new Error("Callback refused with " + result.reason);
      const session = await currentSession({ store, secret, cookie: result.sessionCookie });
      if (!session) throw new Error("No session after callback");
      expect(session.emailVerified).toBe(true);
      expect(await store.orgOfWorkspace(session.workspaceId)).toBe(result.orgId);
      return { session, result };
    };
    const a = await finish(step.url, first.flowCookie);
    expect(a.result.returnTo).toBe("/systems?new=1");
    expect(a.session.orgSlug).toBe("studio");
    // Install through the same Accounts page an organization owner uses, then
    // hand a real outbox record to the Events Worker's local D1 test adapter.
    const load = (entry: string) => import(/* @vite-ignore */ resolve(directory!, entry));
    const [{ createApp }, { testD1 }, grants, sdk] = await Promise.all([
      load("../events/src/app.ts"), load("../events/test/d1.ts"), load("src/installations.ts"),
      load("../../packages/sdk/dist/index.js")
    ]);
    const installation = await browser.post("/install", { app: manifest.id, organizationId: a.result.orgId });
    expect(installation.status).toBe(303);
    const { d1, raw } = testD1();
    try {
      const verifier = await helpers.verifier(env, EVENTS_AUDIENCE);
      const deliveries: unknown[] = [];
      const workerKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      const workerDeps = {
        db: d1, realtime: sdk.memoryProvider(), verify: (token: string) => verifier.verifyAccessToken(token),
        queue: { async send(body: unknown) { deliveries.push(body); },
          async sendBatch(batch: { body: unknown }[]) { for (const { body } of batch) deliveries.push(body); } },
        secretKey: () => Promise.resolve(workerKey),
        installations: {
          grant: async (org: string, app: string) => grants.installationGrant((await env.auth.$context).adapter, org, app),
          removedGrant: async (org: string, app: string, id: string) => grants.removedInstallationGrant((await env.auth.$context).adapter, org, app, id)
        }
      };
      const bus = createApp(workerDeps);
      const eventsUrl = "https://events.example.test";
      const traceIds: string[] = [];
      const send: typeof fetch = async (input, init) => {
        traceIds.push(traceIdOf(new Headers(init?.headers).get("traceparent")));
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.origin === eventsUrl) return bus.request(url.toString(), init);
        return fetchImpl(input, init);
      };
      const record = metricEvent(crypto.randomUUID().replaceAll("-", ""), { start: period(Date.now()) - WIDTH, partial: false,
        calls: 24, mcp: 16, errors: 0, conflicts: 1, invalid: 0, denied: 0, limited: 0, replays: 2, mean: 50, p95: 100,
        peak: 190, condition: "clear", guards:{claim:{commands:20,stopped:1,diverted:1,granted:18,missing:1,unverified:1}} },true);
      const row = await recordOutboxRow({ record, workspaceId: a.session.workspaceId, orgId: a.result.orgId });
      const transport = { fetch: send, now: Date.now, cache: new BusTokenCache() };
      for (let attempt = 0; attempt < 2; attempt++) {
        let rows = [structuredClone(row)];
        const outbox = rowsOutboxStore(() => rows, (next) => { rows = next; });
        const result = await drainOutbox(outbox, { ...config, eventsUrl }, transport);
        expect(result).toEqual({ claimed: 1, sent: 1, retrying: 0, dead: 0 });
      }
      expect(new Set(traceIds)).toEqual(new Set([traceIdOf(row.traceparent)]));
      expect(raw.prepare("select orgid, publisher_app from events where id = ?").all(row.eventId))
        .toEqual([{ orgid: a.result.orgId, publisher_app: "pipes" }]);
      const stored=raw.prepare("select envelope from events where id = ?").get(row.eventId) as {envelope:string};
      const aggregate=JSON.parse(stored.envelope).data.guardedDispatch;
      expect(aggregate).toEqual({claim:{commands:20,stopped:1,diverted:1,granted:18,missing:1,unverified:1}});
      // Exercise registration, storage, delivery and duplicate acknowledgement
      // through the sibling Events Worker. All transport stays inside this fixture.
      const consumer = { ...config, eventsUrl, secretKey: crypto.getRandomValues(new Uint8Array(32)) };
      const sourceEnv = {
        PIPES_USE_MOCKS: "false", CONVEX_URL: "http://127.0.0.1:3210", NEXT_PUBLIC_APP_URL: new URL(manifest.homepage).origin,
        ADMETOS_ISSUER: config.issuer, ADMETOS_CLIENT_ID: config.clientId, ADMETOS_CLIENT_SECRET: config.clientSecret,
        ADMETOS_EVENTS_URL: eventsUrl, ADMETOS_WEBHOOK_SECRET_KEY: Buffer.from(consumer.secretKey).toString("base64")
      };
      const endpoint = webhookEndpoint(sourceEnv);
      const ensure = () => ensureSubscriptions(a.result.orgId, { store, cfg: consumer, endpoint, deps: transport });
      const created = await ensure();
      if (!created.ok) throw new Error("Subscription registration failed in the local issuer fixture.");
      expect(created.created.length).toBe(CONSUMED_EVENT_TYPES.length);
      const repeated = await ensure();
      expect(repeated.ok && repeated.kept.length).toBe(CONSUMED_EVENT_TYPES.length);
      const docs = local ? createConvexRepositories().documents : { eventsReady: async () => true };
      const facts = await installationFacts(a.session.workspaceId, store, docs, sourceEnv);
      expect(facts).toMatchObject({ organization: "linked", subscriptions: "complete", readable: CONSUMED_EVENT_TYPES.length });
      expect(facts.publisher).not.toBe("unknown");
      const orgid = a.result.orgId;
      const sub = (await store.subscriptions(orgid)).find((s) => s.filter === SIGNING_KEY_RETIRED)!;
      const kid = "retired-test-key";
      const event = {
        specversion: "1.0", id: "evt_" + crypto.randomUUID(), type: SIGNING_KEY_RETIRED, orgid, source: "adm://accounts",
        time: new Date().toISOString(), actortype: "system", actorid: "accounts", subject: "urn:admetos:accounts:signing_key:" + kid,
        datacontenttype: "application/json", data: { kid }
      };
      raw.prepare("INSERT INTO events (orgid,id,type,source,publisher_org,publisher_app,envelope,received_at,subject) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(orgid, event.id, event.type, event.source, orgid, "accounts", JSON.stringify(event), Date.now(), event.subject);
      const { handleQueue } = await load("../events/src/queue.ts");
      const retired: string[] = [], accepted: number[] = [];
      const deliver: typeof fetch = async (url, init) => {
        if (String(url) !== endpoint || init?.method !== "POST") throw new Error("Unexpected delivery target.");
        const outcome = await receiveDelivery(consumer, {
          sealedSecrets: (org) => store.subscriptions(org),
          apply: (input) => store.applyMemberEvent(input),
          forgetSigningKey: (id) => { retired.push(id); }
        }, String(init.body), new Headers(init.headers).get(WEBHOOK_SIGNATURE_HEADER));
        accepted.push(outcome.status);
        return new Response(null, { status: outcome.status });
      };
      const body = { kind: "deliver", orgid, eventId: event.id, subscriptionId: sub.subscriptionId };
      for (const attempt of [1, 2]) {
        let acked = false;
        const message = { id: String(attempt), timestamp: new Date(), attempts: attempt, body,
          ack: () => { acked = true; }, retry: () => { acked = false; } };
        await handleQueue({ messages: [message] }, { ...workerDeps, fetch: deliver, resolve: async () => ["93.184.216.34"] });
        expect(acked).toBe(true);
      }
      expect(accepted).toEqual([204, 204]);
      expect(retired).toEqual([kid, kid]);
      // Submit the real card vocabulary to the Events worker. Its graph must retain the structural
      // edges, remove withdrawn subjects and ignore a late, previously unsubmitted older update.
      const plan = planOf({ name: "Private", goal: "Private", tasks: [
        { id: "hidden", title: "Private source" }, { id: "redacted", title: "Private review", needs: ["hidden"] }
      ] });
      const project = startProject({ id: "prj_" + "3".repeat(32), version: "sample", input: "private" },
        { at: Date.now() - 3000, plan, actor: { id: "test", type: "user" } });
      const reader = httpGraphReader({ ...config, eventsUrl }, a.result.orgId, transport);
      // Index the counterpart through the actual graph reducer. Only the external record is a fixture.
      const { graphStatements } = await load("../events/src/graph.ts");
      const foreign = "urn:admetos:orbit:project:sample";
      const contribute = async (orgid: string) => d1.batch(graphStatements(d1, {
        id: crypto.randomUUID(), subject: foreign, type: "project.changed", orgid, time: new Date().toISOString(),
        data: { object: { is: "document", title: "External and confidential" } }
      }, "orbit", Date.now()));
      await contribute("unrelated");
      expect(await visibleCard(reader, foreign)).toBe(false);
      await contribute(a.result.orgId);
      expect(await visibleCard(reader, foreign)).toBe(true);
      const traverse = () => related({
        userId: "fixture", actorId: "fixture", actorType: "user", role: "Owner", plan: "Builder", workspaceId: a.session.workspaceId
      }, { kind: "project", key: "project:" + project.id, ref: project.id, title: "Synthetic", href: "/projects/" + project.id },
      2, 10, async () => reader);
      const publish = async (enabled: boolean, delta: number) => {
        project.rev++;
        project.sharing = { enabled, at: project.createdAt + delta, generation: 1 };
        let rows = await Promise.all([...taskCards(project, plan), projectReference(project, enabled ? foreign : undefined)].map((record) => recordOutboxRow({
          record, workspaceId: a.session.workspaceId, orgId: a.result.orgId
        })));
        const count = rows.length;
        const outbound = rowsOutboxStore(() => rows, (next) => { rows = next; });
        const result = await drainOutbox(outbound, { ...config, eventsUrl }, transport);
        expect(result.sent).toBe(count);
      };
      const source = taskReference(project.id, 1, 1), review = taskReference(project.id, 1, 2);
      await publish(true, 200);
      const connected = await reader.neighbours(review, 1);
      expect(connected.edges).toContainEqual(expect.objectContaining({ from: review, to: source, rel: "from" }));
      expect(JSON.stringify(connected)).not.toMatch(/Private|hidden|redacted/);
      const association = await traverse();
      expect(association.items).toEqual([{ urn: foreign, app: "orbit", distance: 2, direction: "out", relation: "about" }]);
      expect(JSON.stringify(association)).not.toMatch(/External|confidential/);
      await publish(false, 1200);
      await publish(true, 800);
      const deleted = raw.prepare("select deleted, card from objects where urn = ? and orgid = ?").get(review, a.result.orgId);
      expect(deleted).toMatchObject({ deleted: 1, card: null });
      expect((await reader.neighbours(review, 1)).edges).toEqual([]);
      expect((await traverse()).items).toEqual([]);
      expect(await visibleCard(reader, foreign)).toBe(true);
      const removed = await browser.post("/orgs/studio/apps/remove", { app: manifest.id });
      expect(removed.status).toBe(303);
      const afterRemoval = await recordOutboxRow({ record: { ...record, id: record.id + "-stopped" },
        workspaceId: a.session.workspaceId, orgId: a.result.orgId });
      let rows = [afterRemoval];
      const outbox = rowsOutboxStore(() => rows, (next) => { rows = next; });
      const denied = await drainOutbox(outbox, { ...config, eventsUrl }, transport);
      expect(denied.sent).toBe(0);
      expect(raw.prepare("select count(*) as n from events where id = ?").get(afterRemoval.eventId)).toEqual({ n: 0 });
    } finally { raw.close(); }
    const second = await startSignIn({ ...deps, returnTo: "/systems/private", selectWorkspace: true });
    const choose = await helpers.follow(browser, second.url);
    expect(new URL(choose.url).pathname).toBe("/select-org");
    const personal = env.sqlite.prepare('select o.id from organization o join member m on m.organizationId = o.id join user u on u.id = m.userId where u.email = ? and o.id != ?').get(email, a.result.orgId);
    const selection = await browser.post("/select-org", { organizationId: personal.id, oauth_query: helpers.queryOf(choose.url) });
    const next = await helpers.follow(browser, helpers.location(selection));
    const b = await finish(next.url, second.flowCookie);
    expect(b.result.returnTo).toBe("/dashboard");
    expect(b.session.externalId).toBe(a.session.externalId);
    expect(b.session.workspaceId).not.toBe(a.session.workspaceId);
    expect(b.result.orgId).toBe(personal.id);
    const logout = await browser.post("/logout", {});
    expect(logout.status).toBe(303);
    expect(env.deliveries.length).toBe(1);
    const [delivery] = env.deliveries;
    expect(delivery.uri).toBe(manifest.auth.backchannelLogoutUri);
    const revoke = () => backchannelLogout({ config, jwks, store, logoutToken: delivery.token });
    expect(await revoke()).toEqual({ status: 200, revoked: 2 });
    expect(await revoke()).toEqual({ status: 400, reason: "replay" });
    for (const signIn of [a, b]) expect(await currentSession({ store, secret, cookie: signIn.result.sessionCookie })).toBeNull();
  } finally { env.sqlite.close(); }
}, 60000);
