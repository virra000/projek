plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Nomor build dari GitHub Actions (-PbuildNumber=<run_number>). Dipakai sebagai versionCode
// supaya UpdateChecker bisa membandingkannya dengan tag rilis "build-N". Build lokal: 1.
val buildNumber: Int = (project.findProperty("buildNumber") as String?)?.toIntOrNull() ?: 1

// Keystore penandatangan (diisi GitHub Actions). Kalau kosong, pakai debug keystore bawaan.
val ciKeystore: String? = System.getenv("WABOTROMA_KEYSTORE")?.takeIf { it.isNotBlank() }

// Node.js untuk Android (nodejs-mobile), disiapkan GitHub Actions ke app/libnode.
// Hanya arm64-v8a (hampir semua HP Android sekarang) supaya ukuran APK tidak membengkak.
val hasLibnode: Boolean =
    file("libnode/bin/arm64-v8a/libnode.so").exists() &&
        file("libnode/include/node.h").exists()

android {
    namespace = "com.byhasstudio.wabotroma"
    compileSdk = 34
    if (hasLibnode) {
        ndkVersion = "26.1.10909125"
    }

    defaultConfig {
        applicationId = "com.byhasstudio.wabotroma"
        minSdk = 28
        targetSdk = 34
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
        if (hasLibnode) {
            externalNativeBuild {
                cmake {
                    arguments += listOf("-DANDROID_STL=c++_shared")
                }
            }
        }
    }

    // Library native (libnode.so besar) dikompres di dalam APK, jadi unduhan update jauh lebih kecil.
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }

    if (hasLibnode) {
        externalNativeBuild {
            cmake {
                path = file("src/main/cpp/CMakeLists.txt")
                version = "3.22.1"
            }
        }
        sourceSets {
            getByName("main") {
                jniLibs.srcDirs("libnode/bin")
            }
        }
    }

    signingConfigs {
        if (ciKeystore != null) {
            create("ci") {
                storeFile = ciKeystore?.let { file(it) }
                storePassword = System.getenv("WABOTROMA_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("WABOTROMA_KEY_ALIAS")
                keyPassword = System.getenv("WABOTROMA_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("debug") {
            if (ciKeystore != null) {
                signingConfig = signingConfigs.getByName("ci")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
}
