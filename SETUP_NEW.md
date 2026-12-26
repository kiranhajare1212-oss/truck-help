# New features setup (Expo Go is no longer enough)
1. Run upgrade3.sql in Supabase.
2. npx expo install expo-notifications expo-task-manager expo-constants expo-dev-client
3. OTP: Supabase > Authentication > Phone. Enable it. For testing, add test phone numbers with fixed OTPs.
   Real SMS needs a provider and Indian DLT registration.
   Phone accounts are new accounts: make profiles again and verify the mechanic again.
4. Run: npx eas-cli init   (creates the Expo project ID)
5. Firebase: add an Android app, put google-services.json in the project folder,
   and upload the FCM V1 service account key with: npx eas-cli credentials
6. In app.json, inside "expo", add (keep the existing "extra.eas"):
   "android": { "package": "com.yourname.truckhelp", "googleServicesFile": "./google-services.json",
     "config": { "googleMaps": { "apiKey": "YOUR_MAPS_KEY" } } },
   "plugins": [["expo-location", { "isAndroidBackgroundLocationEnabled": true,
     "isAndroidForegroundServiceEnabled": true }], "expo-notifications"]
7. npx eas-cli build --profile development --platform android
   Install the APK on both phones, then run: npx expo start --dev-client
