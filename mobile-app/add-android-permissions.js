const fs = require('fs');
const path = require('path');

const manifestPath = path.join(__dirname, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.log('Android folder not generated yet. Run: npx cap add android');
  process.exit(0);
}

let xml = fs.readFileSync(manifestPath, 'utf8');
const permissions = [
  'android.permission.INTERNET',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.ACCESS_NETWORK_STATE'
];

permissions.forEach((permName) => {
  if (!xml.includes(permName)) {
    xml = xml.replace('<application', `<uses-permission android:name="${permName}" />\n    <application`);
  }
});

fs.writeFileSync(manifestPath, xml, 'utf8');
console.log('Successfully added Microphone & Network permissions to AndroidManifest.xml!');
