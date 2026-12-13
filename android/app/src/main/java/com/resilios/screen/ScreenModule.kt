package com.resilios.screen

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Arguments
import android.content.Context
import java.util.Locale

/**
 * Réglages d'affichage gardés hors du coffre : « Autoriser les captures
 * d'écran » et langue de l'interface.
 */
class ScreenModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

  override fun getName() = "ResiliosScreen"

  @ReactMethod
  fun isCaptureAllowed(promise: Promise) {
    promise.resolve(ScreenCapture.isAllowed(context))
  }

  @ReactMethod
  fun setCaptureAllowed(allowed: Boolean, promise: Promise) {
    ScreenCapture.setAllowed(context, allowed)
    val activity = context.currentActivity
    if (activity == null) {
      promise.resolve(allowed)
      return
    }
    activity.runOnUiThread {
      ScreenCapture.apply(activity)
      promise.resolve(allowed)
    }
  }

  /** Langue choisie (« fr », « en » ou null) et locale du téléphone. */
  @ReactMethod
  fun getLanguage(promise: Promise) {
    val map = Arguments.createMap()
    val saved =
        context.getSharedPreferences(LANG_PREFS, Context.MODE_PRIVATE).getString(KEY_LANG, null)
    if (saved == null) map.putNull("saved") else map.putString("saved", saved)
    map.putString("system", Locale.getDefault().toLanguageTag())
    promise.resolve(map)
  }

  @ReactMethod
  fun setLanguage(lang: String, promise: Promise) {
    context
        .getSharedPreferences(LANG_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putString(KEY_LANG, lang)
        .apply()
    promise.resolve(lang)
  }

  private companion object {
    const val LANG_PREFS = "fenrir_display"
    const val KEY_LANG = "language"
  }
}
