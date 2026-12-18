# Reglas R8/ProGuard para Tienda Doña Paty (Capacitor 8 + plugins + SQLCipher + MLKit)

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# Capacitor core y plugins (invocados por reflexión desde JS)
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.getcapacitor.community.database.sqlite.** { *; }
-keep class com.aparajita.** { *; }
-keep class ee.forgr.capacitor_updater.** { *; }
-keep class ee.forgr.capacitor.social.login.** { *; }
-keep class io.capawesome.capacitorjs.plugins.mlkit.barcodescanning.** { *; }
-keep class com.google.mlkit.** { *; }
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }

# SQLCipher (métodos nativos JNI / reflexión)
-keep class net.zetetic.** { *; }
-keep class net.sqlcipher.** { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}

# Modelos serializados/JSON usados por plugins
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}
-keep class * implements java.io.Serializable { *; }

# Firebase Installations incluye clases KTX opcionales que no se empaquetan en la app.
-dontwarn com.google.firebase.ktx.**
