# FAJR FORCE 🕌💪

**An advanced Islamic accountability alarm app with custom physical tasks, prayer tracking, and focus mode.**

Fajr Force is designed specifically to help Muslims wake up for Fajr and build consistent prayer habits. By requiring physical tasks (like pushups or walking) to dismiss the alarm, it ensures you actually get out of bed. It also features a real-time prayer tracker and focus mode to help you stay on top of your daily Salah.

---

## 🚀 Run on Your iPhone in 5 Minutes

### What You Need
- Your iPhone with **Expo Go** app installed (free from App Store)
- A computer (Mac, Windows, or Linux) on the **same WiFi** as your phone

### Step-by-Step Setup

#### 1. Install Expo Go on your iPhone
Open the App Store, search "Expo Go", install it. It's free.

#### 2. Install Node.js on your computer
Download from https://nodejs.org (pick the LTS version).
To check if already installed, open Terminal and type: `node --version`

#### 3. Download this project
Copy the entire `fajr-force-app` folder to your computer.

#### 4. Open Terminal and navigate to the project
```bash
cd path/to/fajr-force-app
```

#### 5. Install dependencies
```bash
npm install
```

#### 6. Start the dev server
```bash
npx expo start
```

#### 7. Scan the QR code
- A QR code will appear in your terminal
- Open the **Camera app** on your iPhone
- Point it at the QR code
- Tap the notification that appears — it'll open in Expo Go
- The app will load and run on your phone!

---

## 📱 Features

### 🔔 Alarm System
- Create alarms with custom times
- Assign **multiple tasks** per alarm — alarm won't stop until ALL are done
- No snooze button — you MUST complete tasks

### 📋 Custom Tasks
- **8 built-in tasks**: Pushups, Squats, Jumping Jacks, Cold Water, Walk Steps, Drink Water, Recite Ayah, Make Bed
- **Create your own**: Any task with custom name, emoji, and detection type
- **3 detection modes**:
  - **Confirm**: Just tap "Yes I did it"
  - **Manual Count**: Tap once per rep
  - **Motion + Manual**: Uses iPhone accelerometer to detect movement OR tap

### 🕌 Prayer Tracker (Salah)
- Real-time prayer times calculated using **ISNA method**
- Uses your GPS location for accurate times
- Live countdown to next prayer
- Tap "I PRAYED" to confirm each salah
- Day streak tracker (requires all 5 prayers)

### 🛡️ Focus Mode (App Blocking)
- Tracks missed prayers and shows block status
- Step-by-step iOS Screen Time setup guide
- Works with a trusted friend holding your Screen Time passcode

---

## 🔒 Privacy & Security
- **All data stays on your device** — AsyncStorage only
- **No accounts, no servers, no tracking**
- **Rate limiter** on motion sensors (120 events/min) to prevent battery drain
- **Zero API calls** — everything calculated locally
- **Free forever** — no subscriptions, no in-app purchases

---

## 🛠️ Technical Details
- Built with React Native + Expo SDK 52
- Uses: expo-sensors (accelerometer), expo-location, expo-av, AsyncStorage
- ISNA prayer time algorithm (same as used by ISNA mosques)
- Tested for iPhone (iOS 15+)

---

## ⚡ Quick Commands
```bash
npm install          # Install dependencies
npx expo start      # Start dev server
npx expo start -c   # Start with cache cleared
```

## Troubleshooting
- **QR code won't scan**: Make sure phone and computer are on the same WiFi network
- **App crashes on load**: Run `npx expo start -c` to clear cache
- **Location not working**: Check that you allowed location access when prompted
- **Motion detection not working**: Make sure you allowed motion access; place phone face-down on floor while doing pushups
