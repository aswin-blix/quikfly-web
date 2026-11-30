import java.util.Base64
import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Phone notifications (Firebase): the owner downloads each app's google-services.json from the
// Firebase console into src/customer/ and src/partner/ (git-ignored: the repo is public). With both
// present the Google services plugin configures Firebase; without them the apps build as before and
// push stays off (lib/state/push.dart). See apps/mobile/README.md → Phone notifications.
if (file("src/customer/google-services.json").exists() && file("src/partner/google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
    // QuikFly Captain joins once its own Android app is added to the Firebase project and its file is in
    // src/captain/. Until then its Firebase step is skipped, so it builds with push off (lib/state/push.dart).
    if (!file("src/captain/google-services.json").exists()) {
        tasks.configureEach {
            if (name.startsWith("processCaptain") && name.endsWith("GoogleServices")) enabled = false
        }
    }
}

// Google Maps (docs/maps-plan.md): the key comes from `--dart-define=GOOGLE_MAPS_KEY=…`, the same value the Dart side
// reads (lib/core/env.dart). Flutter passes dart-defines to Gradle base64-encoded in the `dart-defines` property.
// No key = an empty value: the apps then show the demo map and never create a Google map.
val googleMapsKey: String = (project.findProperty("dart-defines") as String?)
    ?.split(",")
    ?.map { String(Base64.getDecoder().decode(it)) }
    ?.firstOrNull { it.startsWith("GOOGLE_MAPS_KEY=") }
    ?.substringAfter("=")
    ?: ""

android {
    namespace = "com.quikfly.app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // Fixed for good once the app is on the Play Store (decision 2026-11-17).
        applicationId = "com.quikfly.app"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["googleMapsKey"] = googleMapsKey
    }

    // Three apps from one project: the customer app (default, lib/main.dart), QuikFly Partner
    // for vehicle owners (lib/main_partner.dart) and QuikFly Captain for drivers (lib/main_captain.dart). pubspec.yaml sets the default flavor, so
    // `flutter run` / `flutter build apk` keep building the customer app.
    flavorDimensions += "app"
    productFlavors {
        create("customer") {
            dimension = "app"
            applicationId = "com.quikfly.app"
            manifestPlaceholders["appLabel"] = "QuikFly"
        }
        create("partner") {
            dimension = "app"
            applicationId = "com.quikfly.partner"
            manifestPlaceholders["appLabel"] = "QuikFly Partner"
        }
        // QuikFly Captain, for drivers (lib/main_captain.dart; docs/driver-app-plan.md).
        create("captain") {
            dimension = "app"
            applicationId = "com.quikfly.captain"
            manifestPlaceholders["appLabel"] = "QuikFly Captain"
        }
    }

    // Release signing: android/key.properties (git-ignored) holds storeFile and keyAlias. The password
    // comes from the QUIKFLY_KEYSTORE_PASSWORD environment variable, so it is never written to disk
    // (a storePassword line in key.properties also works). See apps/mobile/README.md.
    // Without key.properties, release builds use the debug key so `flutter run --release` still works.
    val keyProps = Properties().apply {
        val f = rootProject.file("key.properties")
        if (f.exists()) f.inputStream().use { load(it) }
    }
    val keystorePassword: String? = System.getenv("QUIKFLY_KEYSTORE_PASSWORD") ?: keyProps.getProperty("storePassword")
    signingConfigs {
        if (keyProps.isNotEmpty()) {
            create("release") {
                storeFile = file(keyProps.getProperty("storeFile"))
                keyAlias = keyProps.getProperty("keyAlias")
                storePassword = keystorePassword
                // PKCS12 keystores (keytool's default) use one password for the store and the key.
                keyPassword = System.getenv("QUIKFLY_KEY_PASSWORD") ?: keyProps.getProperty("keyPassword") ?: keystorePassword
            }
        }
    }
    // A configured key without its password must fail loudly, not quietly ship a debug-signed APK.
    if (keyProps.isNotEmpty() && keystorePassword == null) {
        gradle.taskGraph.whenReady {
            if (allTasks.any { it.name.contains("Release") }) {
                throw GradleException("Set QUIKFLY_KEYSTORE_PASSWORD to the upload key's password before building a release APK.")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (keyProps.isNotEmpty()) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
