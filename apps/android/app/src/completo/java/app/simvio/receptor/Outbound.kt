package app.simvio.receptor

import android.content.Context
import android.content.Intent
import app.simvio.receptor.data.SecureStore
import app.simvio.receptor.outbound.OutboundService

/** APK Completo: mantém o serviço de envio ativo enquanto o aparelho estiver conectado. */
object Outbound {
    fun start(ctx: Context) {
        if (!SecureStore.get(ctx).isPaired) return
        // Em segundo plano o Android pode recusar; abrir o app ou reiniciar o aparelho tenta de novo.
        runCatching { ctx.startForegroundService(Intent(ctx, OutboundService::class.java)) }
    }

    fun stop(ctx: Context) {
        ctx.stopService(Intent(ctx, OutboundService::class.java))
    }
}
