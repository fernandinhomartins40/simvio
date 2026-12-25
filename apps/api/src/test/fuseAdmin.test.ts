import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = vi.hoisted(() => (process.env.FUSE_ADMIN_KEY = "ab".repeat(32)));

import { buildApp } from "../app.js";
import { prisma } from "../db.js";
import { signFuse } from "../routes/fuseAdmin.js";
import { createTenant, resetDb } from "./helpers.js";

let app: FastifyInstance;
let owner = "";
let orgId = "";
let seq = 0;
const BASE = "/fuse-admin/v1";

const call = (method: "GET" | "POST" | "PATCH", path: string, body?: object, o: { key?: string; ts?: string } = {}) => {
  const raw = body ? JSON.stringify(body) : "";
  const ts = o.ts ?? String(Date.now() + seq++);
  return app.inject({
    method,
    url: BASE + path,
    headers: {
      "x-fuse-timestamp": ts,
      "x-fuse-signature": signFuse(o.key ?? KEY, ts, method, BASE + path, raw),
      ...(raw ? { "content-type": "application/json" } : {}),
    },
    ...(raw ? { payload: raw } : {}),
  });
};
const act = (action: string, extra: object = {}) =>
  call("POST", `/users/${owner}/actions`, { action, reason: "teste", actor: "dono@fuse", ...extra });

beforeAll(async () => {
  app = await buildApp({ logger: false });
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  await resetDb();
  orgId = (await createTenant("Cliente")).orgId;
  const u = await prisma.user.create({ data: { email: "dono@cliente.dev", name: "Dono", passwordHash: "segredo-hash" } });
  await prisma.membership.create({ data: { organizationId: orgId, userId: u.id, role: "owner" } });
  owner = u.id;
});

describe("fuse-admin", () => {
  it("recusa sem assinatura, com chave errada, fora do horário e ação repetida", async () => {
    expect((await app.inject({ method: "GET", url: `${BASE}/users` })).statusCode).toBe(401);
    expect((await call("GET", "/users", undefined, { key: "cd".repeat(32) })).statusCode).toBe(401);
    expect((await call("GET", "/users", undefined, { ts: String(Date.now() - 6 * 60_000) })).statusCode).toBe(401);
    const ts = String(Date.now() + 5000);
    const body = { action: "unblock", reason: "x", actor: "y" };
    expect((await call("POST", `/users/${owner}/actions`, body, { ts })).statusCode).toBe(200);
    expect((await call("POST", `/users/${owner}/actions`, body, { ts })).statusCode).toBe(401);
  });

  it("superadmin: usa as rotas de /v1/admin só com assinatura, com a auditoria do app", async () => {
    const root = await prisma.user.create({ data: { email: "root@simvio.dev", name: "Root", passwordHash: "x", isSuperAdmin: true } });
    expect((await app.inject({ method: "GET", url: `${BASE}/internal/v1/admin/overview` })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/admin/overview" })).statusCode).toBe(401);
    expect((await call("GET", "/internal/v1/admin/overview")).json().organizations.total).toBe(1);
    expect((await call("PATCH", `/internal/v1/admin/organizations/${orgId}`, { name: "Pelo painel" })).statusCode).toBe(200);
    expect(await prisma.auditLog.findFirst({ where: { action: "admin.organization_renamed" } })).toMatchObject({ actorId: root.id });
    const bad = await call("PATCH", `/internal/v1/admin/organizations/${orgId}`, { name: "" });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).not.toContain("Pedido recusado");
  });

  it("lista donos sem expor senha; superadmin fica de fora", async () => {
    const root = await prisma.user.create({ data: { email: "root@simvio.dev", name: "Root", passwordHash: "x", isSuperAdmin: true } });
    await prisma.membership.create({ data: { organizationId: orgId, userId: root.id, role: "owner" } });
    const res = (await call("GET", "/users")).json();
    expect(res.total).toBe(1);
    expect(res.users[0]).toMatchObject({ id: owner, plan: "agencia", status: "pending" });
    expect(JSON.stringify(res)).not.toContain("segredo-hash");
    expect((await call("GET", `/users/${root.id}`)).statusCode).toBe(404);
    expect((await call("GET", "/metrics/summary")).json()).toMatchObject({ signups: 1, paying: 1 });
  });

  it("aprova, bloqueia, desbloqueia e audita", async () => {
    expect((await call("GET", "/users/pending")).json().users).toHaveLength(1);
    expect((await act("approve")).json().user.status).toBe("active");
    expect((await call("GET", "/users/pending")).json().users).toHaveLength(0);
    expect((await act("block")).json().user.status).toBe("blocked");
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: orgId } })).suspendedReason).toBe("teste");
    expect((await call("GET", "/users?status=blocked")).json().total).toBe(1);
    expect((await act("unblock")).json().user.status).toBe("active");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "admin.organization_suspended" } });
    expect(log.metadata).toMatchObject({ via: "fuse-control", by: "dono@fuse" });
  });

  it("troca o plano manual, mas não mexe em assinatura do Asaas", async () => {
    await prisma.plan.upsert({
      where: { code: "fuse-teste" },
      update: {},
      create: { code: "fuse-teste", name: "Teste", priceCents: 9900, maxLiveApplications: 1, maxDevices: 1 },
    });
    expect((await act("set_plan", { plan: "fuse-teste" })).json().user.plan).toBe("fuse-teste");
    expect((await act("set_plan", { plan: "nao-existe" })).statusCode).toBe(400);
    const subs = (await call("GET", "/billing/subscriptions")).json().subscriptions;
    expect(subs).toEqual([expect.objectContaining({ user_id: owner, amount_cents: 9900, status: "active" })]);
    await prisma.organization.update({ where: { id: orgId }, data: { asaasSubscriptionId: "sub_teste" } });
    expect((await act("set_plan", { plan: "agencia" })).statusCode).toBe(400);
  });
});
