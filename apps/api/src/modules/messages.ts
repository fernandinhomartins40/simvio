import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Device, MessageStatus, OutboundMessage } from "@prisma/client";
import { isBrazilianMobileE164, maskPhone, normalizeUserPhone, type WebhookEventType } from "@simvio/contracts";
import { Prisma, prisma, type Tx } from "../db.js";
import { decrypt, encrypt } from "../lib/crypto.js";
import { ApiError, invalid, notFound } from "../lib/errors.js";
import { getEntitlements } from "./plans.js";
import type { AppScope } from "./verifications/service.js";

/** Aparelho que consultou a fila há menos que isto está conectado para envio. */
export const SEND_ONLINE_MS = 2 * 60_000;
// Mensagem sem aparelho que a busque, ou buscada e sem retorno do aparelho, falha em vez de sair horas depois.
export const QUEUED_TTL_MS = 60 * 60_000;
export const DISPATCHED_TTL_MS = 10 * 60_000;
const CLAIM_BATCH = 5;

export interface MessageInput {
  to: string;
  body: string;
  device_id?: string;
  reference?: string;
}

export function serializeMessage(m: OutboundMessage) {
  return {
    id: m.id,
    object: "message",
    status: m.status,
    to_masked: m.toMasked,
    device_id: m.deviceId,
    application_id: m.applicationId,
    environment: m.environment,
    reference: m.reference,
    failure_reason: m.failureReason,
    created_at: m.createdAt.toISOString(),
    dispatched_at: m.dispatchedAt?.toISOString() ?? null,
    sent_at: m.sentAt?.toISOString() ?? null,
    delivered_at: m.deliveredAt?.toISOString() ?? null,
    failed_at: m.failedAt?.toISOString() ?? null,
  };
}

/** Envio ativo é dos planos pagos: sandbox, cancelado ou suspenso não envia. */
export async function sendingEnabled(organizationId: string) {
  const ent = await getEntitlements(organizationId);
  return { enabled: !!ent.planCode && ent.status === "active", status: ent.status, smsPerHour: ent.maxSmsPerHour };
}

/** Devolve o teto de SMS por hora de cada aparelho, que vem do plano. */
async function assertCanSend(organizationId: string) {
  const ent = await getEntitlements(organizationId);
  if (ent.status === "suspended") throw new ApiError("suspended", "A organização está suspensa. Não é possível enviar SMS.");
  if (!ent.planCode || ent.status !== "active") throw new ApiError("plan_limit", "O envio de SMS está disponível nos planos pagos. Assine um plano no painel.");
  return ent.maxSmsPerHour;
}

export function connectedSince(now = Date.now()) {
  return new Date(now - SEND_ONLINE_MS);
}

// Teto por hora (do plano) contra disparo em massa: a operadora bloqueia chip que dispara muito.
async function pickDevice(organizationId: string, hourlyLimit: number, deviceId?: string) {
  const devices = await prisma.device.findMany({
    where: { organizationId, status: "active", outboundSeenAt: { gt: connectedSince() }, ...(deviceId ? { id: deviceId } : {}) },
    orderBy: { outboundSeenAt: "desc" },
  });
  const since = new Date(Date.now() - 60 * 60_000);
  for (const d of devices) {
    if ((await prisma.outboundMessage.count({ where: { deviceId: d.id, createdAt: { gt: since } } })) < hourlyLimit) return d;
  }
  if (devices.length) {
    throw new ApiError(
      "rate_limited",
      `Limite do plano de ${hourlyLimit} SMS por hora por aparelho atingido. Conecte outro aparelho ou mude de plano. O envio é para mensagens avulsas (avisos, códigos), não para disparo em massa.`,
    );
  }
  throw new ApiError(
    "receiver_unavailable",
    deviceId
      ? "Este aparelho não está conectado para envio. Abra o app Simvio Completo nele."
      : "Nenhum aparelho conectado para envio. Instale o app Simvio Completo (baixe pelo painel) e deixe-o aberto.",
  );
}

export async function createMessage(scope: AppScope, input: MessageInput, idempotencyKey?: string) {
  const key = idempotencyKey?.trim() || null;
  if (key && key.length > 200) throw invalid("Idempotency-Key muito longa (máximo 200).");
  const where = key
    ? { applicationId_environment_idempotencyKey: { applicationId: scope.applicationId, environment: scope.environment, idempotencyKey: key } }
    : null;
  if (where) {
    const existing = await prisma.outboundMessage.findUnique({ where });
    if (existing) return { replayed: true, message: existing };
  }

  const hourlyLimit = await assertCanSend(scope.organizationId);
  const to = normalizeUserPhone(input.to);
  // Só celular brasileiro: evita número curto pago e envio internacional pelo chip do cliente.
  if (!to || !isBrazilianMobileE164(to)) throw invalid("Informe um celular brasileiro com DDD, ex.: (11) 98765-4321.", { field: "to" });
  const body = input.body.trim();
  if (!body) throw invalid("O texto não pode ficar vazio.", { field: "body" });
  const device = await pickDevice(scope.organizationId, hourlyLimit, input.device_id);

  try {
    const message = await prisma.outboundMessage.create({
      data: {
        organizationId: scope.organizationId,
        applicationId: scope.applicationId,
        environment: scope.environment,
        deviceId: device.id,
        reference: input.reference ?? null,
        idempotencyKey: key,
        toEnc: encrypt(to),
        bodyEnc: encrypt(body),
        toMasked: maskPhone(to),
      },
    });
    return { replayed: false, message };
  } catch (err) {
    // Mesma chave chegando em paralelo: a outra requisição criou; responde com ela.
    if (where && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { replayed: true, message: await prisma.outboundMessage.findUniqueOrThrow({ where }) };
    }
    throw err;
  }
}

export async function getMessage(scope: AppScope, id: string) {
  const m = await prisma.outboundMessage.findFirst({ where: { id, ...scope } });
  if (!m) throw notFound("Mensagem");
  return m;
}

export async function listMessages(where: Prisma.OutboundMessageWhereInput, cursor?: string) {
  const rows = await prisma.outboundMessage.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 26,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { application: { select: { name: true } }, device: { select: { name: true } } },
  });
  const page = rows.slice(0, 25);
  return {
    items: page.map((m) => ({ ...serializeMessage(m), application_name: m.application.name, device_name: m.device.name })),
    next_cursor: rows.length > 25 ? page[page.length - 1]!.id : null,
  };
}

// ---------------------------------------------------------------------------
// Mudanças de estado (aparelho e worker)

const NEXT: Partial<Record<MessageStatus, MessageStatus[]>> = {
  dispatched: ["sent", "delivered", "failed"],
  sent: ["delivered", "failed"],
};

const EVENT: Partial<Record<MessageStatus, WebhookEventType>> = {
  sent: "message.sent",
  delivered: "message.delivered",
  failed: "message.failed",
};

/** Muda o estado só se ainda estiver em `m.status` (corrida segura) e grava o aviso na mesma transação. */
async function transition(m: OutboundMessage, status: MessageStatus, failureReason?: string) {
  const now = new Date();
  return prisma.$transaction(async (tx: Tx) => {
    const done = await tx.outboundMessage.updateMany({
      where: { id: m.id, status: m.status },
      data: {
        status,
        toEnc: null,
        bodyEnc: null,
        ...(status === "sent" ? { sentAt: now } : {}),
        ...(status === "delivered" ? { deliveredAt: now, sentAt: m.sentAt ?? now } : {}),
        ...(status === "failed" ? { failedAt: now, failureReason: failureReason ?? "failed" } : {}),
      },
    });
    const type = EVENT[status];
    if (done.count !== 1 || !type) return done.count === 1;
    const id = `evt_${randomUUID().replace(/-/g, "")}`;
    await tx.outboxEvent.create({
      data: {
        id,
        organizationId: m.organizationId,
        applicationId: m.applicationId,
        environment: m.environment,
        type,
        payload: {
          event_id: id,
          type,
          message_id: m.id,
          application_id: m.applicationId,
          environment: m.environment,
          reference: m.reference,
          status,
          to_masked: m.toMasked,
          failure_reason: status === "failed" ? failureReason ?? "failed" : null,
          occurred_at: now.toISOString(),
        },
      },
    });
    return true;
  });
}

/** Entrega até CLAIM_BATCH mensagens ao aparelho. O texto sai do banco no mesmo instante. */
async function claim(device: Device) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "OutboundMessage" WHERE "deviceId" = ${device.id} AND status = 'queued'
      ORDER BY "createdAt" LIMIT ${CLAIM_BATCH} FOR UPDATE SKIP LOCKED`;
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const msgs = await tx.outboundMessage.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: "asc" } });
    await tx.outboundMessage.updateMany({ where: { id: { in: ids } }, data: { status: "dispatched", dispatchedAt: new Date(), toEnc: null, bodyEnc: null } });
    const line = await tx.receiverLine.findUnique({ where: { deviceId: device.id } });
    const subscriptionId = line?.status === "active" ? line.subscriptionId : null;
    return msgs.map((m) => ({ id: m.id, to: decrypt(m.toEnc!), body: decrypt(m.bodyEnc!), subscription_id: subscriptionId }));
  });
}

/**
 * Consulta longa do app: devolve na hora se houver mensagem, senão espera até `waitSeconds`.
 * shortcut: confere o banco a cada 1 s por aparelho esperando; trocar por LISTEN/NOTIFY se houver centenas de aparelhos.
 */
export async function pollOutbound(device: Device, waitSeconds: number, closed: () => boolean) {
  const now = new Date();
  await prisma.device.update({ where: { id: device.id }, data: { outboundSeenAt: now, lastSeenAt: now } });
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    // Conexão caída antes de entregar: não marca nada como despachado.
    if (closed()) return [];
    const msgs = await claim(device);
    if (msgs.length || Date.now() >= deadline) return msgs;
    await sleep(1000);
  }
}

export async function reportStatus(device: Device, id: string, status: "sent" | "delivered" | "failed", errorCode?: string) {
  const m = await prisma.outboundMessage.findFirst({ where: { id, deviceId: device.id } });
  if (!m) throw notFound("Mensagem");
  // Retorno repetido ou fora de ordem (ex.: "enviado" depois de "entregue") é ignorado.
  if (m.status !== status && NEXT[m.status]?.includes(status)) await transition(m, status, errorCode ? `device:${errorCode}` : undefined);
  return { id, status: (await prisma.outboundMessage.findUniqueOrThrow({ where: { id } })).status };
}

/** Worker: falha o que ficou parado na fila ou sem retorno do aparelho. */
export async function expireStaleMessages(now = Date.now()) {
  const stale = await prisma.outboundMessage.findMany({
    where: {
      OR: [
        { status: "queued", createdAt: { lt: new Date(now - QUEUED_TTL_MS) } },
        { status: "dispatched", dispatchedAt: { lt: new Date(now - DISPATCHED_TTL_MS) } },
      ],
    },
    take: 100,
  });
  let n = 0;
  for (const m of stale) if (await transition(m, "failed", m.status === "queued" ? "device_unavailable" : "no_confirmation")) n++;
  return n;
}
