import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyError, FastifyInstance, FastifyRequest } from "fastify";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { audit } from "../lib/audit.js";
import { forgotPassword } from "../modules/auth/service.js";
import { adminRoutes } from "./admin.js";

/**
 * Conector Fuse Admin v1 (/fuse-admin/v1; público em /api/fuse-admin/v1): o painel Fuse Control lê contas,
 * métricas e assinaturas e age sobre elas. Toda chamada é assinada com HMAC-SHA256(FUSE_ADMIN_KEY,
 * ts \n MÉTODO \n caminho com query \n corpo cru). Sem a chave, as rotas não existem (404).
 * "Usuário" aqui é o dono de uma organização; superadmin fica de fora.
 */
const WINDOW_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

class FuseError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const signFuse = (key: string, ts: string, method: string, path: string, body: string) =>
  createHmac("sha256", key).update(`${ts}\n${method}\n${path}\n${body}`).digest("hex");

const ListQuery = z.object({
  q: z.string().trim().max(200).default(""),
  status: z.string().default(""),
  page: z.coerce.number().int().min(1).catch(1),
  per_page: z.coerce.number().int().min(1).catch(50),
});
const Period = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() });
const Action = z.object({
  action: z.string(),
  plan: z.string().max(40).optional(),
  reason: z.string().trim().min(1).max(500),
  actor: z.string().trim().min(1).max(200),
});
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input ?? {});
  if (!r.success) throw new FuseError(400, `Campo inválido: ${r.error.issues[0]?.path.join(".") ?? ""}`);
  return r.data;
}

const OWNER = { role: "owner" as const };
const CUSTOMER: Prisma.UserWhereInput = { isSuperAdmin: false, memberships: { some: OWNER } };
const SUSPENDED: Prisma.UserWhereInput = { memberships: { some: { ...OWNER, organization: { suspendedAt: { not: null } } } } };
const include = {
  memberships: {
    where: OWNER,
    orderBy: { createdAt: "asc" },
    include: { organization: { include: { subscription: { include: { plan: true } } } } },
  },
} satisfies Prisma.UserInclude;
type Owner = Prisma.UserGetPayload<{ include: typeof include }>;

const orgsOf = (u: Owner) => u.memberships.map((m) => m.organization);
const toUser = (u: Owner) => {
  const subscribed = orgsOf(u).find((o) => o.subscription && o.subscription.status !== "cancelled");
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: null,
    plan: subscribed?.subscription?.plan.code ?? null,
    status: orgsOf(u).some((o) => o.suspendedAt) ? "blocked" : u.emailVerifiedAt ? "active" : "pending",
    created_at: u.createdAt.toISOString(),
  };
};
async function find(id: string): Promise<Owner> {
  const u = await prisma.user.findFirst({ where: { id, ...CUSTOMER }, include });
  if (!u) throw new FuseError(404, "Usuário não encontrado.");
  return u;
}

export async function fuseAdminRoutes(app: FastifyInstance) {
  const key = config.FUSE_ADMIN_KEY;
  if (!key) return;

  await app.register(
    async (inst) => {
      const raw = new WeakMap<FastifyRequest, string>();
      /** Assinaturas de ações já aceitas: a mesma ação copiada não roda duas vezes. */
      const used = new Map<string, number>();

      inst.removeContentTypeParser("application/json");
      inst.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
        raw.set(req, String(body));
        try {
          done(null, body ? JSON.parse(String(body)) : undefined);
        } catch {
          done(new FuseError(400, "JSON inválido."), undefined);
        }
      });
      inst.setErrorHandler((err: FastifyError | FuseError, req, reply) => {
        if (err instanceof FuseError) return reply.code(err.status).send({ error: err.message });
        const status = err.statusCode;
        if (status && status >= 400 && status < 500) return reply.code(status).send({ error: "Pedido recusado." });
        req.log.error({ err: { message: err.message, stack: err.stack } }, "fuse-admin");
        return reply.code(500).send({ error: "Erro interno." });
      });
      inst.addHook("preHandler", async (req) => {
        const now = Date.now();
        const ts = String(req.headers["x-fuse-timestamp"] ?? "");
        if (!/^\d{13}$/.test(ts) || Math.abs(now - Number(ts)) > WINDOW_MS) throw new FuseError(401, "Assinatura expirada ou ausente.");
        const want = signFuse(key, ts, req.method, req.url, raw.get(req) ?? "");
        const got = Buffer.from(String(req.headers["x-fuse-signature"] ?? ""));
        if (got.length !== want.length || !timingSafeEqual(got, Buffer.from(want))) throw new FuseError(401, "Assinatura inválida.");
        if (req.method === "GET" || req.method === "HEAD") return;
        for (const [s, until] of used) if (until < now) used.delete(s);
        if (used.has(want)) throw new FuseError(401, "Chamada repetida.");
        used.set(want, Number(ts) + WINDOW_MS);
      });

      inst.get("/capabilities", async () => ({
        version: "1",
        app: "simvio",
        features: ["health", "metrics", "users", "actions", "pending", "billing", "super_admin"],
      }));

      inst.get("/health", async () => {
        const ok = await prisma.$queryRaw`SELECT 1`.then(
          () => true,
          () => false,
        );
        return { ok, version: "1", checks: { db: ok ? "ok" : "fail" } };
      });

      inst.get("/metrics/summary", async (req) => {
        const q = parse(Period, req.query);
        const to = q.to ?? new Date();
        const from = q.from ?? new Date(to.getTime() - 30 * DAY_MS);
        // Só existe a data de criação da sessão: "ativo" aqui é quem entrou no período.
        const active = async (days: number) =>
          (
            await prisma.webSession.findMany({
              where: { createdAt: { gte: new Date(to.getTime() - days * DAY_MS), lte: to }, user: CUSTOMER },
              distinct: ["userId"],
              select: { userId: true },
            })
          ).length;
        const [signups, daily, monthly, paying] = await Promise.all([
          prisma.user.count({ where: { ...CUSTOMER, createdAt: { gte: from, lte: to } } }),
          active(1),
          active(30),
          prisma.subscription.count({ where: { status: "active", plan: { priceCents: { gt: 0 } }, organization: { suspendedAt: null } } }),
        ]);
        // O Simvio não guarda pagamentos (ficam no Asaas): a receita recorrente sai de /billing/subscriptions.
        return { signups, active_daily: daily, active_monthly: monthly, paying, revenue_cents: 0, currency: "BRL" };
      });

      const list = async (where: Prisma.UserWhereInput, skip: number, take: number) => {
        const [total, rows] = await Promise.all([
          prisma.user.count({ where }),
          prisma.user.findMany({ where, include, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take }),
        ]);
        return { total, users: rows.map(toUser) };
      };
      const PENDING: Prisma.UserWhereInput = { emailVerifiedAt: null, NOT: SUSPENDED };

      inst.get("/users", async (req) => {
        const { q, status, page, per_page } = parse(ListQuery, req.query);
        const take = Math.min(per_page, 200);
        const like = { contains: q, mode: "insensitive" as const };
        const byStatus: Record<string, Prisma.UserWhereInput> = {
          "": {},
          active: { emailVerifiedAt: { not: null }, NOT: SUSPENDED },
          pending: PENDING,
          blocked: SUSPENDED,
        };
        const filter = byStatus[status];
        if (!filter) return { total: 0, page, users: [] };
        const search: Prisma.UserWhereInput = q
          ? { OR: [{ name: like }, { email: like }, { memberships: { some: { ...OWNER, organization: { name: like } } } }] }
          : {};
        return { page, ...(await list({ AND: [CUSTOMER, search, filter] }, (page - 1) * take, take)) };
      });

      inst.get("/users/pending", async () => ({ users: (await list({ AND: [CUSTOMER, PENDING] }, 0, 200)).users }));

      inst.get<{ Params: { id: string } }>("/users/:id", async (req) => {
        const u = await find(req.params.id);
        return {
          user: toUser(u),
          extra: {
            email_confirmado: !!u.emailVerifiedAt,
            organizacoes: orgsOf(u).map((o) => ({ nome: o.name, suspensa: !!o.suspendedAt, assinatura: o.subscription?.status ?? "sandbox" })),
          },
        };
      });

      inst.post<{ Params: { id: string } }>("/users/:id/actions", async (req) => {
        const b = parse(Action, req.body);
        const u = await find(req.params.id);
        const by = { reason: b.reason, via: "fuse-control", by: b.actor };

        if (b.action === "block" || b.action === "unblock") {
          const suspend = b.action === "block";
          for (const o of orgsOf(u)) {
            if (!!o.suspendedAt === suspend) continue;
            await prisma.organization.update({
              where: { id: o.id },
              data: suspend ? { suspendedAt: new Date(), suspendedReason: b.reason } : { suspendedAt: null, suspendedReason: null },
            });
            await audit({
              organizationId: o.id,
              actorType: "superadmin",
              action: suspend ? "admin.organization_suspended" : "admin.organization_reactivated",
              targetType: "organization",
              targetId: o.id,
              metadata: by,
            });
          }
        } else if (b.action === "approve") {
          if (!u.emailVerifiedAt) {
            await prisma.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
            await audit({ actorType: "superadmin", action: "admin.user_confirm_email", targetType: "user", targetId: u.id, metadata: by });
          }
        } else if (b.action === "reset_access") {
          await forgotPassword(u.email);
          await audit({ actorType: "superadmin", action: "admin.user_send_reset", targetType: "user", targetId: u.id, metadata: by });
        } else if (b.action === "set_plan") {
          const orgs = orgsOf(u);
          const org = orgs[0]!;
          if (orgs.length > 1) throw new FuseError(400, "Esta conta tem mais de uma organização; troque o plano no painel do Simvio.");
          if (org.asaasSubscriptionId) throw new FuseError(400, "Esta organização tem assinatura no Asaas; troque o plano pela assinatura.");
          const plan = b.plan ? await prisma.plan.findFirst({ where: { code: b.plan, active: true } }) : null;
          if (!plan) throw new FuseError(400, "Plano não encontrado.");
          await prisma.subscription.upsert({
            where: { organizationId: org.id },
            update: { planId: plan.id, status: "active" },
            create: { organizationId: org.id, planId: plan.id },
          });
          await audit({
            organizationId: org.id,
            actorType: "superadmin",
            action: "admin.subscription_changed",
            targetType: "organization",
            targetId: org.id,
            metadata: { before: org.subscription?.plan.code ?? null, after: plan.code, ...by },
          });
        } else throw new FuseError(400, "Ação não suportada neste app.");

        return { ok: true, user: toUser(await find(u.id)) };
      });

      inst.get<{ Querystring: { status?: string } }>("/billing/subscriptions", async (req) => {
        const rows = await prisma.subscription.findMany({
          include: {
            plan: true,
            organization: { include: { memberships: { where: OWNER, orderBy: { createdAt: "asc" }, take: 1, select: { userId: true } } } },
          },
          orderBy: { updatedAt: "desc" },
          take: 1000,
        });
        const subscriptions = rows
          .flatMap((s) => {
            const owner = s.organization.memberships[0];
            if (!owner) return [];
            const late = s.status === "suspended" || !!s.organization.billingOverdueSince;
            return [
              {
                user_id: owner.userId,
                plan: s.plan.code,
                status: s.status === "cancelled" ? "canceled" : late ? "past_due" : "active",
                amount_cents: s.plan.priceCents,
                currency: "BRL",
                interval: "month",
                current_period_end: s.currentPeriodEnd?.toISOString() ?? null,
              },
            ];
          })
          .filter((s) => !req.query.status || s.status === req.query.status);
        return { subscriptions };
      });

      /** Superadmin completo pelo painel: as mesmas rotas, regras, validações e auditoria de /v1/admin. */
      await inst.register(
        async (sub) => {
          sub.setErrorHandler((err, req, reply) => {
            if (err instanceof FuseError) return reply.code(err.status).send({ error: err.message });
            return app.errorHandler(err, req, reply);
          });
          sub.addHook("preHandler", async (req) => {
            const admin = await prisma.user.findFirst({ where: { isSuperAdmin: true }, orderBy: { createdAt: "asc" } });
            if (!admin) throw new FuseError(503, "Nenhum superadmin no Simvio.");
            req.fuseAdminUser = admin;
            req.log.info({ fuse: { method: req.method, actor: String(req.headers["x-fuse-actor"] ?? "").slice(0, 100) } }, "fuse-admin: superadmin");
          });
          await adminRoutes(sub);
        },
        { prefix: "/internal" },
      );
    },
    { prefix: "/fuse-admin/v1" },
  );
}
