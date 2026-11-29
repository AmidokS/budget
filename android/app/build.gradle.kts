// Android-приложение «Наш бюджет»: Trusted Web Activity — открывает сайт приложения
// во весь экран, без адресной строки. Код приложения — сам сайт, поэтому обновления приходят без переустановки.

import java.util.Properties

plugins {
    id("com.android.application")
}

// Ключ подписи хранится вне проекта: %USERPROFILE%\.budget\signing.properties
val signingFile = File(System.getProperty("user.home"), ".budget/signing.properties")
val signing = Properties().apply { if (signingFile.exists()) signingFile.inputStream().use { load(it) } }

android {
    namespace = "com.amidoks.budget"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.amidoks.budget"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "3.0"
    }

    signingConfigs {
        create("release") {
            if (signing.isNotEmpty()) {
                storeFile = File(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
}
