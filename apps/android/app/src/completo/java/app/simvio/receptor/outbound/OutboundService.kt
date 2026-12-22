package app.simvio.receptor.outbound

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import android.telephony.SmsManager
import android.telephony.SmsMessage
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import app.simvio.receptor.Outbound
import app.simvio.receptor.data.ApiClient
import app.simvio.receptor.data.ApiException
import app.simvio.receptor.data.EventSender
import app.simvio.receptor.data.RevokedException
import app.simvio.receptor.data.SecureStore
import app.simvio.receptor.sms.SmsBox
import app.simvio.receptor.ui.MainActivity
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * Envio ativo: consulta longa da fila na Simvio e envio pelo chip. Fica em primeiro plano (notificação fixa)
 * e segura a CPU acordada: pensado para aparelho dedicado, na tomada.
 */
class OutboundService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Envio ativo", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("Simvio pronto para enviar SMS")
            .setContentText("Deixe o aparelho na tomada e conectado à internet.")
            .setOngoing(true)
            .setContentIntent(open)
            .build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(NOTIFICATION_ID, notification)
        // Sem prazo de propósito: vale enquanto o serviço existir e é solto no onDestroy.
        wakeLock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "simvio:envio").apply {
            setReferenceCounted(false)
            acquire()
        }
        scope.launch { loop() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_STICKY

    override fun onDestroy() {
        scope.cancel()
        wakeLock?.takeIf { it.isHeld }?.release()
        super.onDestroy()
    }

    private suspend fun loop() {
        var backoff = MIN_BACKOFF_MS
        while (scope.isActive) {
            val store = SecureStore.get(this)
            val base = store.apiBase
            val credential = store.credential
            if (base == null || credential == null) {
                stopSelf()
                return
            }
            // Sem o papel de app padrão não há permissão de envio: não busca mensagens que falhariam.
            if (!SmsBox.isDefault(this)) {
                delay(15_000)
                continue
            }
            try {
                val messages = ApiClient(base, credential).pollOutbound(WAIT_SECONDS).optJSONArray("messages")
                store.lastContactAt = System.currentTimeMillis()
                for (i in 0 until (messages?.length() ?: 0)) {
                    val m = messages!!.getJSONObject(i)
                    val subId = if (m.isNull("subscription_id")) null else m.getInt("subscription_id")
                    OutboundSender.send(this, m.getString("id"), m.getString("to"), m.getString("body"), subId)
                    // Ritmo para não parecer disparo em massa para a operadora.
                    delay(PACE_MS)
                }
                backoff = MIN_BACKOFF_MS
            } catch (e: CancellationException) {
                throw e
            } catch (e: RevokedException) {
                EventSender.handleRevoked(this@OutboundService)
                return
            } catch (e: Exception) {
                delay(backoff)
                backoff = (backoff * 2).coerceAtMost(60_000)
            }
        }
    }

    private companion object {
        const val CHANNEL = "envio-ativo"
        const val NOTIFICATION_ID = 7001
        // O Nginx da Simvio corta a resposta em 30 s.
        const val WAIT_SECONDS = 20
        const val PACE_MS = 3_000L
        const val MIN_BACKOFF_MS = 5_000L
    }
}

object OutboundSender {
    const val ACTION_SENT = "app.simvio.receptor.OUTBOUND_SENT"
    const val ACTION_DELIVERED = "app.simvio.receptor.OUTBOUND_DELIVERED"
    const val EXTRA_ID = "message_id"

    @Suppress("DEPRECATION")
    fun send(ctx: Context, id: String, to: String, body: String, subscriptionId: Int?) {
        try {
            val manager = if (Build.VERSION.SDK_INT >= 31) {
                ctx.getSystemService(SmsManager::class.java).let { if (subscriptionId != null) it.createForSubscriptionId(subscriptionId) else it }
            } else {
                if (subscriptionId != null) SmsManager.getSmsManagerForSubscriptionId(subscriptionId) else SmsManager.getDefault()
            }
            val parts = manager.divideMessage(body)
            val sent = intent(ctx, id, ACTION_SENT)
            val delivered = intent(ctx, id, ACTION_DELIVERED)
            // Confirmação de entrega só na última parte: é ela que fecha a mensagem no aparelho de destino.
            val deliveries = ArrayList<PendingIntent?>(parts.indices.map { if (it == parts.lastIndex) delivered else null })
            manager.sendMultipartTextMessage(to, null, parts, ArrayList(parts.map { sent }), deliveries)
        } catch (e: Exception) {
            ReportWorker.enqueue(ctx, id, "failed", "send_error")
        }
    }

    private fun intent(ctx: Context, id: String, action: String) = PendingIntent.getBroadcast(
        ctx,
        (id + action).hashCode(),
        Intent(ctx, OutboundStatusReceiver::class.java).setAction(action).putExtra(EXTRA_ID, id),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}

/** Resultado do envio (cada parte) e confirmação de entrega da operadora. */
class OutboundStatusReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(OutboundSender.EXTRA_ID) ?: return
        when (intent.action) {
            OutboundSender.ACTION_SENT ->
                if (resultCode == Activity.RESULT_OK) ReportWorker.enqueue(context, id, "sent", null)
                else ReportWorker.enqueue(context, id, "failed", "sms_error_$resultCode")
            OutboundSender.ACTION_DELIVERED -> {
                val pdu = intent.getByteArrayExtra("pdu") ?: return
                val status = SmsMessage.createFromPdu(pdu, intent.getStringExtra("format"))?.status ?: return
                // TP-Status: abaixo de 0x20 entregue; 0x20–0x3F a operadora ainda tenta; 0x40+ falhou de vez.
                when {
                    status < 0x20 -> ReportWorker.enqueue(context, id, "delivered", null)
                    status >= 0x40 -> ReportWorker.enqueue(context, id, "failed", "not_delivered")
                }
            }
        }
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Outbound.start(context)
    }
}

/** Avisa a Simvio do resultado; persiste e repete sem internet. */
class ReportWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = SecureStore.get(applicationContext)
        val base = store.apiBase ?: return@withContext Result.success()
        val credential = store.credential ?: return@withContext Result.success()
        val id = inputData.getString("id") ?: return@withContext Result.success()
        try {
            ApiClient(base, credential).reportOutbound(id, inputData.getString("status")!!, inputData.getString("error"))
            Result.success()
        } catch (e: RevokedException) {
            Result.success()
        } catch (e: ApiException) {
            // 4xx: mensagem já fechada ou inexistente; repetir não muda nada.
            if (e.status in 400..499) Result.success() else Result.retry()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    companion object {
        fun enqueue(ctx: Context, id: String, status: String, error: String?) {
            val req = OneTimeWorkRequestBuilder<ReportWorker>()
                .setInputData(workDataOf("id" to id, "status" to status, "error" to error))
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
                .build()
            // Uma parte de cada vez chama o retorno: o mesmo estado da mesma mensagem é enviado uma vez só.
            WorkManager.getInstance(ctx).enqueueUniqueWork("outbound-$id-$status", ExistingWorkPolicy.KEEP, req)
        }
    }
}
