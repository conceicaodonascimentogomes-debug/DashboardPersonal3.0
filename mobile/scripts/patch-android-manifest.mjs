import fs from 'node:fs';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
if (!fs.existsSync(manifestPath)) throw new Error('AndroidManifest.xml não encontrado.');

let xml = fs.readFileSync(manifestPath, 'utf8');
const activityPattern = /<activity\\b(?=[^>]*android:name="[^"]*MainActivity")[^>]*>[\\s\\S]*?<\\/activity>/m;
const match = xml.match(activityPattern);
if (!match) throw new Error('MainActivity não encontrada no AndroidManifest.xml.');

const filter = `
            <intent-filter android:autoVerify="false">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.monera.financy" android:host="auth" android:path="/callback" />
            </intent-filter>`;
if (!xml.includes('android:scheme="com.monera.financy"')) {
  xml = xml.replace(match[0], match[0].replace('</activity>', filter + '\\n        </activity>'));
  fs.writeFileSync(manifestPath, xml);
}
console.log('Deep link com.monera.financy://auth/callback configurado.');
