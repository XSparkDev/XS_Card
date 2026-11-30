# 16 KB Page Size Compliance Status

## Summary
✅ **Verified compliant.** The app was rejected by Google Play Console for versionCode 42 ("Your app does not support 16 KB memory page sizes"), root-caused, fixed, and empirically re-verified — see below.

## What actually happened (corrected record)

An earlier revision of this document claimed compliance based solely on bumping the local Android NDK to r28 in `android/build.gradle`. **That claim was wrong**, and the upload built on top of it was rejected by Google Play. Direct inspection with `llvm-readelf -l` against every `.so` in the built AAB showed **14 of 17 native libraries were still 4 KB-aligned** (`p_align 0x1000` instead of the required `0x4000`), including `libreactnative.so`, `libhermes.so`, `libjsi.so`, `libfbjni.so`, `libexpo-modules-core.so`, `librnscreens.so`, and `libbarhopper_v3.so` (ML Kit, via `expo-camera`).

**Why the NDK bump alone couldn't work**: the local NDK version only affects code *this project* compiles from source. It cannot retroactively re-align already-prebuilt `.so` binaries shipped inside third-party npm packages (React Native core, Hermes, Fresco/image-pipeline, react-native-screens, ML Kit). Those binaries are only 16 KB-aligned if the *upstream package itself* was built with a 16 KB-aware toolchain.

**The real fix**: React Native only gained genuine 16 KB support starting at **0.77** (Expo SDK 53+). This project was on Expo ~52.0.47 / React Native 0.76.9, below that threshold. The fix was upgrading to **Expo SDK 53 / React Native 0.79.6**, which pulls in 16 KB-aligned prebuilt binaries for every affected package.

## Verified result (empirical, not assumed)

After the SDK 53 upgrade, a fresh production AAB (versionCode 43) was built and every arm64-v8a `.so` was re-checked the same way the problem was originally diagnosed:

```bash
~/Library/Android/sdk/ndk/27.1.12297006/toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-readelf -l <file.so> | grep -A1 LOAD
```

**Result: 16 / 16 libraries now show `0x4000` (16 KB) LOAD segment alignment**, including the previously-worst offenders (`libreactnative.so`, `libhermes.so`) and `libbarhopper_v3.so` (the Google-controlled ML Kit binary, which is not directly controlled by Expo/RN — it moved from `com.google.mlkit:barcode-scanning:17.2.0` to `17.3.0` as a transitive result of the `expo-camera` version bump, and the newer version is compliant).

The NDK version bump to r28 (now effectively superseded — current default via the Expo/RN toolchain) and the `abiFilters`/`useLegacyPackaging=false` settings in `android/app/build.gradle` are harmless and remain in place, but they were never the actual fix.

## Compliance checklist

- [x] Expo SDK 53 / React Native 0.79.6 (the actual fix — prebuilt binaries ship 16 KB-aligned)
- [x] AGP version 8.5.1+ (8.6.0)
- [x] Uncompressed native libraries (`useLegacyPackaging=false`)
- [x] Target SDK 36 (Android 16)
- [x] Verified with `llvm-readelf -l` against every `.so` in the built AAB — 16/16 compliant
- [x] Functional smoke test on emulator (Medium_Phone_API_36) — clean launch, no crashes

## If a future dependency bump regresses this

Re-run the same verification any time a native dependency changes:

```bash
cd android && ./gradlew bundleRelease
mkdir -p /tmp/aab-check && cd /tmp/aab-check
unzip -o <path-to>/app-release.aab -d extracted
READELF=~/Library/Android/sdk/ndk/<version>/toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-readelf
for f in extracted/base/lib/arm64-v8a/*.so; do
  echo "$f -> $("$READELF" -l "$f" | awk '/^  LOAD/{print $NF}' | sort -u)"
done
```

Every LOAD segment should report `0x4000`. Do not trust a Gradle "BUILD SUCCESSFUL" or a documentation claim alone — this is the only real proof.

---

**Status**: ✅ **COMPLIANT** — verified via `llvm-readelf`, not assumed
**Fix**: Expo SDK 52 → 53 / React Native 0.76.9 → 0.79.6 upgrade
**Verified**: 16/16 arm64-v8a native libraries 16 KB-aligned in the production AAB (versionCode 43)
