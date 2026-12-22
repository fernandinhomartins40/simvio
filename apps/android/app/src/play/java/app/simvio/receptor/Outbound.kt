package app.simvio.receptor

import android.content.Context

/** Versão da Play Store: sem envio ativo (a política de SMS da loja não permite envio automático). */
object Outbound {
    fun start(ctx: Context) = Unit
    fun stop(ctx: Context) = Unit
}
