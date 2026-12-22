import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Download, Send } from "lucide-react";
import { CodeBlock, EmptyState, LoadError, Loading, PageHeader, StatusBadge, type Tone } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/card";
import { Field, FormError, SelectField } from "@/components/ui/form";
import { useOrg } from "@/layouts/AppShell";
import { useAction } from "@/lib/action";
import { APK_COMPLETO } from "@/lib/downloads";
import { dateTime } from "@/lib/format";
import { panel, post, useResource } from "@/lib/session";
import type { Application, MessageRow, MessagesPage, MessageStatus } from "@/lib/types";

const status: Record<MessageStatus, { tone: Tone; label: string }> = {
  queued: { tone: "wait", label: "Na fila" },
  dispatched: { tone: "wait", label: "No aparelho" },
  sent: { tone: "ok", label: "Enviado" },
  delivered: { tone: "ok", label: "Entregue" },
  failed: { tone: "error", label: "Falhou" },
};

const failure: Record<string, string> = {
  device_unavailable: "Nenhum aparelho buscou a mensagem a tempo",
  no_confirmation: "O aparelho não confirmou o envio",
  "device:send_error": "O Android recusou o envio",
  "device:not_delivered": "A operadora não entregou",
};

const failureText = (r: string) => failure[r] ?? (r.startsWith("device:sms_error_") ? "Erro da operadora ou sem sinal" : r);

const EXAMPLE = `curl -X POST https://simvio.com.br/api/v1/messages \\
  -H "Authorization: Bearer $SIMVIO_SECRET_KEY" \\
  -H "Idempotency-Key: pedido-123" \\
  -H "Content-Type: application/json" \\
  -d '{"to": "+5511987654321", "body": "Seu pedido 123 saiu para entrega."}'`;

export default function MessagesPage() {
  const { base, env, canEdit } = useOrg();
  const apps = useResource<Application[]>(`${base}/applications`);
  const path = `${base}/messages?environment=${env}`;
  const first = useResource<MessagesPage>(path, { interval: 10_000 });
  const [more, setMore] = useState<MessageRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [appId, setAppId] = useState("");
  const [to, setTo] = useState("");
  const [body, setBody] = useState("");
  const [sentOk, setSentOk] = useState(false);

  useEffect(() => {
    setMore([]);
    setCursor(null);
  }, [path]);
  const next = more.length ? cursor : (first.data?.next_cursor ?? null);

  const loadMore = useAction(async () => {
    const p = await panel<MessagesPage>(`${path}&cursor=${encodeURIComponent(next!)}`);
    setMore((m) => [...m, ...p.items]);
    setCursor(p.next_cursor);
  });

  const send = useAction(async (e: FormEvent) => {
    e.preventDefault();
    setSentOk(false);
    await post(`${base}/applications/${appId || apps.data?.[0]?.id}/messages`, { to, body, environment: env });
    setSentOk(true);
    setBody("");
    first.reload();
  });

  const page = first.data;
  const rows = [...(page?.items ?? []), ...more.filter((r) => !page?.items.some((f) => f.id === r.id))];

  return (
    <>
      <PageHeader
        title="Envio de SMS"
        description="Para mensagens avulsas, como avisos e códigos: sua aplicação pede pela API e o seu Android envia pelo próprio chip, com um limite de SMS por hora em cada aparelho conforme o plano. Não é para envio em massa. O texto não fica guardado na Simvio."
      />

      {page && !page.sending_enabled && (
        <Notice tone="warn" className="flex-col sm:flex-row sm:items-center sm:justify-between">
          <span>O envio de SMS faz parte dos planos pagos. Assine um plano para liberar.</span>
          <Button asChild size="sm"><Link to="/app/assinatura">Ver planos</Link></Button>
        </Notice>
      )}

      <Card className="space-y-3">
        <h2 className="text-lg font-bold">1. Instale o Simvio Completo no Android</h2>
        <ol className="list-decimal space-y-1 pl-5 text-[15px]">
          <li>No Android com o chip, baixe o app e permita a instalação (ele não está na Play Store).</li>
          <li>Abra o app, conecte pelo QR em <Link to="/app/aparelhos" className="font-semibold underline">Aparelhos</Link> e defina-o como app de SMS padrão.</li>
          <li>Deixe o aparelho na tomada, com internet. A notificação “Simvio pronto para enviar SMS” indica que está ligado.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild><a href={APK_COMPLETO} download><Download aria-hidden /> Baixar Simvio Completo</a></Button>
          {page && (
            <StatusBadge tone={page.connected_devices > 0 ? "ok" : "off"}>
              {page.connected_devices > 0 ? `${page.connected_devices} aparelho(s) pronto(s) para enviar` : "Nenhum aparelho pronto para enviar"}
            </StatusBadge>
          )}
          {page?.sending_enabled && <span className="text-[15px] text-petroleo-soft">Seu plano: até {page.sms_per_hour} SMS por hora em cada aparelho.</span>}
        </div>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-bold">2. Envie pela API</h2>
        <p className="text-[15px]">
          Use a chave secreta da aplicação. A mesma <code>Idempotency-Key</code> nunca envia duas vezes. O resultado chega pelos{" "}
          <Link to="/app/avisos" className="font-semibold underline">avisos automáticos</Link> (<code>message.sent</code>, <code>message.delivered</code>,{" "}
          <code>message.failed</code>). Um agente de IA também envia pela ferramenta <code>enviar_sms</code> do MCP.
        </p>
        <CodeBlock code={EXAMPLE} />
      </Card>

      {canEdit && page?.sending_enabled && (
        <Card>
          <form className="space-y-3" onSubmit={(e) => void send.run(e)}>
            <h2 className="text-lg font-bold">Enviar um SMS de teste</h2>
            <p className="text-[15px] text-petroleo-soft">Sai de verdade pelo chip do seu aparelho; a operadora pode cobrar.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Aplicação" value={appId} onChange={(e) => setAppId(e.target.value)} required>
                {apps.data?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </SelectField>
              <Field label="Celular" placeholder="(11) 98765-4321" inputMode="tel" value={to} onChange={(e) => setTo(e.target.value)} required />
            </div>
            <Field label="Texto" value={body} maxLength={1600} onChange={(e) => setBody(e.target.value)} required />
            <FormError message={send.error} />
            {sentOk && <Notice tone="success">Mensagem na fila. Acompanhe a situação abaixo.</Notice>}
            <Button type="submit" disabled={send.busy || !apps.data?.length}><Send aria-hidden /> {send.busy ? "Enviando…" : "Enviar"}</Button>
          </form>
        </Card>
      )}

      {first.loading && !page && <Loading />}
      {first.error && !page && <LoadError error={first.error} onRetry={first.reload} />}
      {page && rows.length === 0 && (
        <EmptyState icon={Send} title="Nenhum SMS enviado" text={`Os envios do ambiente de ${env === "live" ? "Produção" : "Teste"} aparecem aqui, com o número mascarado.`} />
      )}
      {rows.length > 0 && (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y divide-linha">
            {rows.map((m) => {
              const s = status[m.status];
              return (
                <li key={m.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold">{m.to_masked} <span className="font-normal text-petroleo-soft">· {m.application_name} · {m.device_name}</span></p>
                    <p className="truncate text-sm text-petroleo-soft">
                      Criado {dateTime(m.created_at)}
                      {m.reference && ` · Referência ${m.reference}`}
                      {m.delivered_at && ` · entregue ${dateTime(m.delivered_at)}`}
                      {m.failure_reason && ` · ${failureText(m.failure_reason)}`}
                    </p>
                  </div>
                  <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {next && (
        <Button variant="outline" className="self-start" disabled={loadMore.busy} onClick={() => loadMore.run()}>
          {loadMore.busy ? "Carregando…" : "Carregar mais"}
        </Button>
      )}
      {loadMore.error && <p role="alert" className="text-erro">{loadMore.error}</p>}
    </>
  );
}
