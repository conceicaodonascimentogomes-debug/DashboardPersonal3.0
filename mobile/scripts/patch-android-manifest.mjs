import fs from 'node:fs';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
if (!fs.existsSync(manifestPath)) {
  throw new Error(`Android manifest not found: ${manifestPath}`);
}

let xml = fs.readFileSync(manifestPath, 'utf8');
if (xml.includes('com.monera.financy://auth/callback') || xml.includes('android:scheme="com.monera.financy"')) {
  console.log('OAuth deep link already configured.');
  process.exit(0);
}

const launcherActivity = /<activity\b(?=[^>]*android:name="[^"]*MainActivity")[^>]*>[\s\S]*?<\/activity>/m;
const match = xml.match(launcherActivity);
if (!match) {
  throw new Error('Could not locate MainActivity in AndroidManifest.xml');
}

const intentFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.monera.financy" android:host="auth" android:path="/callback" />
            </intent-filter>`;
const updatedActivity = match[0].replace('</activity>', `${intentFilter}\n        </activity>`);
xml = xml.replace(match[0], updatedActivity);
fs.writeFileSync(manifestPath, xml);
console.log('Configured com.monera.financy://auth/callback on MainActivity.');
