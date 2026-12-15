import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val root: File = rootProject.projectDir.parentFile
val pkgVersion = (JsonSlurper().parse(File(root, "package.json")) as Map<*, *>)["version"] as String
val (vMaj, vMin, vPat) = pkgVersion.split(".").map { it.toInt() }

android {
    namespace = "com.ucakbakim.app"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.ucakbakim.app"
        minSdk = 26
        targetSdk = 34
        versionCode = vMaj * 10000 + vMin * 100 + vPat
        versionName = pkgVersion
    }
    signingConfigs {
        create("release") {
            System.getenv("ANDROID_KEYSTORE_FILE")?.let {
                storeFile = File(it)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "ucakbakim"
                keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            // Anahtar yoksa APK imzasız çıkar; güncelleme için hep aynı anahtar kullanılmalı
            if (System.getenv("ANDROID_KEYSTORE_FILE") != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
    sourceSets["main"].assets.srcDir(File(root, "www"))
}

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
}
