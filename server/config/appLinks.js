// Values Android App Links / iOS Universal Links need to verify this domain
// against the mobile app. These must match the mobile repo exactly —
// see lib/main.dart, android/app/src/main/AndroidManifest.xml and
// android/key.properties there. Fill IOS_TEAM_ID and the SHA-256
// fingerprint via env vars once available; nothing else changes.
module.exports = {
    domain: process.env.APP_LINKS_DOMAIN || 'hayyrly.com.tm',
    customScheme: 'hayyrly',

    // tm.com.hayyrly.mobile_client is both the Android applicationId and the
    // iOS bundle id (see mobile repo's AndroidManifest.xml / Info.plist).
    appId: 'tm.com.hayyrly.mobile_client',
    iosTeamId: process.env.IOS_TEAM_ID || '', // TODO: Apple Developer → Membership

    // From: keytool -list -v -keystore android/app/hayyrly-release.jks -alias <alias>
    androidSha256Fingerprints: (process.env.ANDROID_SHA256_FINGERPRINTS || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean), // TODO

    // Direct APK download — no Play Store / App Store listing yet.
    apkUrl: `https://${process.env.APP_LINKS_DOMAIN || 'hayyrly.com.tm'}/mobile/hayyrly.apk`,
};
