import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { prisma } from "../db.js";
import { DISPATCHED_TTL_MS, expireStaleMessages } from "../modules/messages.js";
import { bearer, createTenant, nextPhone, resetDb, type Tenant } from "./helpers.js";

let app: FastifyInstance;
let A: Tenant;
let B: Tenant;

beforeAll(async () => {
  app = await buildApp({ logger: false });
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  await resetDb();
  A = await createTenant("A");
  B = await createTenant("B");
});

const send = (t: Tenant, payload: Record<string, unknown>, key?: string) =>
  app.inject({ method: "POST", url: "/v1/messages", headers: { ...bearer(t.liveKey), ...(key ? { "idempotency-key": key } : {}) }, payload });
const poll = (t: Tenant) => app.inject({ method: "GET", url: "/v1/devices/outbound?wait=0", headers: { authorization: t.device.auth } });
const report = (t: Tenant, id: string, status: string) =>
  app.inject({ method: "POST", url: `/v1/devices/outbound/${id}/status`, headers: { authorization: t.device.auth }, payload: { status } });

describe("envio ativo", () => {
  it("recusa sem aparelho conectado e aceita depois da primeira consulta do app", async () => {
    const to = nextPhone();
    expect((await send(A, { to, body: "Seu código é 1234" })).statusCode).toBe(503);

    expect((await poll(A)).json()).toEqual({ messages: [] });
    const created = await send(A, { to, body: "Seu código é 1234", reference: "pedido-1" });
    expect(created.statusCode).toBe(201);
    const msg = created.json();
    expect(msg).toMatchObject({ status: "queued", reference: "pedido-1", device_id: A.device.id });
    expect(msg.to_masked).not.toContain(to.slice(-8));

    // O aparelho de outra organização não enxerga a mensagem.
    await poll(B);
    expect((await poll(B)).json().messages).toEqual([]);

    const got = (await poll(A)).json().messages;
    expect(got).toEqual([{ id: msg.id, to, body: "Seu código é 1234", subscription_id: null }]);
    // Texto e número completo saem do banco na entrega ao aparelho.
    const row = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: msg.id } });
    expect(row).toMatchObject({ status: "dispatched", toEnc: null, bodyEnc: null });
    expect((await poll(A)).json().messages).toEqual([]);

    expect((await report(B, msg.id, "sent")).statusCode).toBe(404);
    expect((await report(A, msg.id, "sent")).json()).toEqual({ id: msg.id, status: "sent" });
    expect((await report(A, msg.id, "delivered")).json().status).toBe("delivered");
    // Retorno atrasado não volta o estado.
    expect((await report(A, msg.id, "sent")).json().status).toBe("delivered");

    const events = await prisma.outboxEvent.findMany({ where: { organizationId: A.orgId }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => e.type)).toEqual(["message.sent", "message.delivered"]);
    expect(events[1]!.payload).toMatchObject({ message_id: msg.id, reference: "pedido-1", status: "delivered" });

    const fetched = await app.inject({ method: "GET", url: `/v1/messages/${msg.id}`, headers: bearer(A.liveKey) });
    expect(fetched.json().status).toBe("delivered");
    expect((await app.inject({ method: "GET", url: `/v1/messages/${msg.id}`, headers: bearer(B.liveKey) })).statusCode).toBe(404);
  });

  it("repete a mesma resposta com a mesma Idempotency-Key", async () => {
    await poll(A);
    const to = nextPhone();
    const first = await send(A, { to, body: "oi" }, "chave-1");
    const again = await send(A, { to, body: "oi" }, "chave-1");
    expect(first.statusCode).toBe(201);
    expect(again.statusCode).toBe(200);
    expect(again.json().id).toBe(first.json().id);
    expect(await prisma.outboundMessage.count()).toBe(1);
  });

  it("valida o destino e bloqueia quem não tem plano pago", async () => {
    await poll(A);
    expect((await send(A, { to: "+14155550123", body: "oi" })).statusCode).toBe(400);
    await prisma.subscription.deleteMany({ where: { organizationId: A.orgId } });
    const res = await send(A, { to: nextPhone(), body: "oi" });
    expect(res.statusCode).toBe(402);
    expect(res.json().error.code).toBe("plan_limit");
  });

  it("limita os SMS por hora de cada aparelho conforme o plano (sem envio em massa)", async () => {
    await poll(A);
    const limit = 3;
    await prisma.plan.update({ where: { code: "agencia" }, data: { maxSmsPerHour: limit } });
    await prisma.outboundMessage.createMany({
      data: Array.from({ length: limit }, () => ({
        organizationId: A.orgId,
        applicationId: A.appId,
        environment: "live" as const,
        deviceId: A.device.id,
        toMasked: "x",
        status: "sent" as const,
      })),
    });
    const res = await send(A, { to: nextPhone(), body: "oi" });
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("rate_limited");
  });

  it("falha mensagem despachada sem retorno do aparelho", async () => {
    await poll(A);
    const msg = (await send(A, { to: nextPhone(), body: "oi" })).json();
    await poll(A);
    expect(await expireStaleMessages(Date.now() + DISPATCHED_TTL_MS + 1000)).toBe(1);
    const row = await prisma.outboundMessage.findUniqueOrThrow({ where: { id: msg.id } });
    expect(row).toMatchObject({ status: "failed", failureReason: "no_confirmation" });
  });
});
