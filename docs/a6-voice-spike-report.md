# A6a: speech recognition spike

**Status: not run. This is neither a Go nor a No-go.**

The spike in `docs/a6-voice-design.md` (section 5) needs a physical Android phone and the Android SDK. Neither was set up, so nothing
was built or measured.

## What this means for the app

- Voice commands (A6c) are not built. Everything is done by touch.
- Profile says "Voice commands are not available yet."
- Spoken updates and captions (A6b) do not depend on this and are built.
- The app asks for no microphone permission.

## What is known without running it

| Item                    | Finding                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| Candidate library       | `expo-speech-recognition`, which uses the phone's own recognizer                                     |
| Version for Expo SDK 57 | 57.1.1, to be pinned exactly (the package's `latest` tag is for SDK 58). Not proven by a build       |
| Build type              | Needs a development build; it does not run in Expo Go                                                |
| On-device only          | Has an option to require it, which only works where the phone supports it; the spike must check that |
| iOS                     | Not verified, treated as unavailable                                                                 |
| Web                     | Recognition stays off, because a browser may send the audio to its maker's servers                   |

## To run it later

1. An Android phone with developer mode on and the English offline speech pack installed.
2. The Android SDK on the development machine (free, about 5 GB), after accepting Google's licences.
3. Follow section 5 of the design note, record the results here and replace the status with **Go** or **No-go**.
