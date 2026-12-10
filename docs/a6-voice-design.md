# A6 design note: voice for the employee app

Status: reviewed. A6b (spoken output) is built (section 14); the spike (A6a) has not been run (`docs/a6-voice-spike-report.md`), so voice input (A6c) is not built. It follows the plan in `docs/product-architecture.md` (section 6) and the
requirements V1 to V5 in `docs/product-a-corporate-requirements.md`, and plugs into the seam built in module A5b (section 3 below).

## 1. What A6 delivers

Spoken ride updates and, if a short test shows it can work, hands-free commands, in the employee app (`apps/employee`) only. Every
voice action has a touch equivalent, everything spoken is also shown as text, and the person can turn voice off. The passenger,
driver, admin and company apps are not touched.

| In A6                                                                                          | Not in A6                                                    |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Spoken updates with the phone's own free text-to-speech, always shown as a caption             | Any language but English (decision Q7)                       |
| A settings screen: voice on or off, speak updates, voice commands, speaking speed              | Entering a place (pickup, destination) by voice: touch only  |
| A short **spike** to find out whether free on-device speech recognition works, before any menu | Speech while the app is closed, phone-call menus (section 2) |
| If the spike passes: push-to-talk voice commands with spoken confirmation                      | A wake word or always-on listening                           |
| If it fails: a fully usable tap-only app, with the reason shown                                | Any paid or cloud speech service                             |

## 2. What free on-device voice cannot do

Stated plainly, so nobody expects it:

- **No speech while the app is closed.** The phone's text-to-speech is driven by the app. When the app is closed, or the phone is locked and
  the app is suspended, nothing is spoken. A push notification shows text only; it cannot carry custom audio. (Phone push is itself
  deferred, decision for A5.)
- **No phone-call menus.** The app cannot ring a phone and talk, or let someone dial in and press keys. That needs a paid telephony
  provider, which is out of scope unless you later approve one.
- **No always-listening and no wake word.** The microphone is on only while the person has just tapped the microphone button.
- **No guarantee of recognition.** Free on-device recognition depends on the phone, its Android or iOS version, and whether the English
  language pack is installed. Where it is not available, the app says so and nothing is lost (section 6).
- **No recognition in a web browser.** A browser's speech recognition sends audio to the browser maker's servers, which breaks the "on
  the device only" rule, so it stays off there. Spoken output works in a browser (that is how it is tested).
- **Recognition is not perfect.** Noise, accents and unusual names get misheard, which is why anything that changes something is
  confirmed first (section 7).

## 3. What already exists (A5b)

The seam, in `apps/employee/src/voice`, built and unit-tested, with nothing spoken yet:

- **Actions.** Each screen describes what can be done on it as data (an id, a label, spoken phrases, whether it changes anything, whether
  it must be confirmed and what is asked), registered per screen. The touch buttons are drawn from the same list, so a voice action cannot
  exist without a touch twin. Today these are accept and decline a match (decline confirms), apply to drive and ask for another review.
- **Announcements.** `announce(text, key)` does nothing until something is attached, and says each keyed thing once. A new match calls it.
- **The privacy rule** (A5b): before a driver accepts, only a first name and an approximate area are known. Spoken text is built from the
  same safe view, so a spoken announcement can never say more than the screen does.

## 4. Voice output (text-to-speech)

- **Engine.** `expo-speech` (bundled with the Expo SDK, version 57.0.3), which uses the phone's own text-to-speech. Free, no account, works
  offline for the voices installed on the phone. It also runs in Expo Go, so this part needs no special build.
- **Language.** English only. It asks for British English first, then American, then whatever English voice the phone has. Names are read as
  written; the voice may mispronounce an unusual name, which is why the caption always shows the text.
- **What is spoken** (while the app is open, and only if the person turned it on):

  | Event                                           | Example                                                                                   |
  | ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
  | A rider's request was sent, found a driver      | "Your ride is matched."                                                                   |
  | The driver is on the way, has arrived           | "Your driver is on the way." / "Your driver has arrived."                                 |
  | The ride was cancelled or released to searching | "Your driver can't take this ride. Finding a new match."                                  |
  | A driver is delayed, the route changed          | The server's own notice text (Updates tab)                                                |
  | A new match for a driver                        | "New match. Rana is near Street 5, F-7/2, Islamabad. You have 4:32 to accept or decline." |
  | The driver accepted or declined                 | "Accepted." / "You declined the ride."                                                    |

  The countdown is spoken once, not every second.

- **Queue.** One message at a time; urgent ones (a match waiting for an answer) go first and may interrupt; the same keyed message is
  never repeated; a message older than a minute is dropped instead of being spoken late.
- **Captions** (V4). The latest spoken text stays on screen in a caption bar (a polite live region, scales with the phone's text size,
  can be dismissed), and the last ten messages can be reviewed in Profile. They are kept for the session only. Captions appear even when
  voice is off or no voice is installed, so the screen always says what the phone would have said.
- **Wiring without editing shared screens.** The Ride screen is the shared passenger screen, so a small hidden component in the employee
  app watches the person's request status (the same live hook the screen uses) and announces changes; the Updates tab's notices announce
  when they arrive. No shared screen is changed.

## 5. Voice input: the spike (before any menu is built)

**The question:** can this app get free, on-device speech recognition that works well enough on a real phone, with no audio leaving it?

**The candidate.** The Expo SDK has no built-in recognition. The community module `expo-speech-recognition` wraps the phone's own
recognizers (Android `SpeechRecognizer`, iOS `SFSpeechRecognizer`). It has a `requiresOnDeviceRecognition` option, which only takes effect when
the phone supports it, and a check for that. It is a native module, so it needs a **development build**, not Expo Go. It has releases per
Expo SDK, so the version that matches SDK 57 is confirmed as the first step of the spike. This is the module as I found it described, not yet
something I have run.

**What the spike builds.** A throwaway app in a folder outside the workspaces (so the project's lockfile and apps are not touched), one
screen with a microphone button, the list of commands the real menu would use, and a log of what the recognizer returned.

**What it needs, and what this machine has.** It has no Android SDK and no phone connected. So the spike needs one of:

1. A **physical Android phone** with developer mode, with the English offline language pack installed (recommended: emulators usually
   lack the phone's speech services, so they tend to fail for reasons that say nothing about real phones); and the Android SDK installed on
   this machine (free, several gigabytes).
2. Otherwise an emulator, which I would expect to fail and would report as inconclusive, not as a verdict.

**iOS cannot be built or tested here** (it needs a Mac). The spike will say "iOS: not verified" and the app treats iOS recognition as
unavailable until someone tests it on a Mac. Builds are made locally (`expo run:android`), not with a paid or cloud build service.

**What it measures** (each recorded in a table, per device):

| Check                                         | How                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- |
| On-device support is reported                 | The module's own check, and the installed-language list on Android                        |
| It works with no network at all               | Airplane mode on, the same phrases as with a network                                      |
| It never falls back to the cloud              | With on-device required and the language pack removed, it must **fail**, not quietly work |
| Accuracy on the real command list             | 30 utterances: the commands, "accept"/"decline" with names (Rana, Aisha, Omar), yes/no    |
| Names and Pakistani-English speech            | At least two speakers, quiet room and noisy room                                          |
| Speaking while the phone is speaking          | Does it hear its own voice? (decides whether listening pauses speech)                     |
| Permission flows                              | Allowed, denied once, blocked for good: each must produce a clear message                 |
| Start-up delay, and what a failure looks like | Time from tap to listening; what the module reports when nothing is heard or it errors    |

**Pass.** On-device support reported, working in airplane mode, never using the cloud, and at least 90% of the command phrases correct for
the speakers tested in the quiet room, with every failure reported clearly enough to show a message.
**The decision** is written in `docs/a6-voice-spike-report.md` with the full table, the devices, what was not tested and a plain **Go** or
**No-go**. The menu (section 7) is built only on **Go**; if the answer is partial (some phones yes, some no) the menu is offered only where
the phone itself reports it works.

## 6. If the spike fails: tap-only, and still fully usable

Nothing in the app depends on voice, by construction (every action is a button first). If recognition is not available:

- The microphone button and the command menu are simply not shown.
- Profile shows, in plain words, "Voice commands are not available on this phone" with the reason the check gave (for example "the English
  language pack is not installed" or "this phone does not support on-device recognition").
- Spoken updates still work if the phone has a text-to-speech voice, with captions.
- If there is no voice at all, captions still show every update in text.
- A person using a screen reader gets the same information through it (section 8).

## 7. The voice menu (only on Go)

- **Push-to-talk.** A microphone button, with a visible and spoken "listening" state, that stops by itself after about eight seconds of
  silence. No wake word. The first tap explains why the microphone is needed before the phone asks.
- **On-device only.** It asks for on-device recognition and, if the phone cannot, reports "not available" instead of falling back to a cloud
  service. No audio is stored or sent anywhere; what was heard is kept in the session caption log only.
- **What can be said** (each runs the same action as its button; things not listed are touch only):

  | Say                                                     | It does                                                                  |
  | ------------------------------------------------------- | ------------------------------------------------------------------------ |
  | "Accept" or "Accept Rana" / "Decline" or "Decline Rana" | Accepts or declines that match; a bare word asks "Which one?" if several |
  | "Apply to drive" / "Ask for another review"             | The Drive tab's steps                                                    |
  | "Cancel my ride"                                        | Cancels the rider's open request, after confirming                       |
  | "What's my ride" / "Read my updates"                    | Reads the ride's status / the latest updates aloud                       |
  | "Open Ride", "Open Drive", "Open Trips", "Open Updates" | Goes to that tab                                                         |
  | "Repeat", "Help" / "What can I say", "Stop"             | Repeats the last message, lists what can be said now, stops listening    |

  "Request a ride" opens the Ride tab and says that the places are chosen by touch; "offer a ride" opens the Drive tab. Going online and
  offline are buttons on the shared driver Home screen, which is not changed, so they are touch only for now.

- **Confirmation** (V3). Anything that changes something is read back and needs a spoken "yes": "Decline Rana? Say yes to decline, or no to
  keep the match." A "no", a different answer, or **silence means it did not happen**. (In a decline window, silence confirms the _match_;
  here silence never confirms an _action_.) The touch dialog is always available as well.
- **When it does not understand.** "I didn't catch that", up to two tries, then it stops and shows the list of commands. The words it
  heard are shown as a caption so a misheard command is visible before anything is confirmed.
- **Privacy rule.** Spoken and shown text for a match before acceptance follows A5b: first name and approximate area only.

## 8. Accessibility

- **Captions** of everything spoken and everything heard (V4), as a live region, at the phone's text size, with enough contrast (the employee
  app's own accessible colours).
- **Screen readers.** If a screen reader is running, spoken updates go through the screen reader (`AccessibilityInfo`) instead of a second
  voice, so two voices never talk over each other. The voice menu stays available and its button has a clear name and state.
- **Large text and reduced motion.** The caption bar and settings use the same scalable text; the listening indicator does not rely on
  animation or colour alone.
- **Control.** One switch turns all voice off; separate switches for spoken updates and for voice commands; a speaking-speed choice. All
  settings are labelled, reachable by keyboard on the web build, and remembered on the device.
- **No pressure.** Prompts can be repeated, nothing times out into an action, and spoken updates are never required to use the app.
- **Default off.** Spoken updates start **off** until the person turns them on in Profile (a phone that suddenly speaks in an office is a
  worse surprise than a switch that is off). The caption bar still appears, so nothing is hidden.

## 9. What is built, where

```
packages/voice            (new, imported by apps/employee only, so the passenger and driver bundles do not change)
  core/       intents (phrase to action), menu state machine, confirmation flow, caption and transcript log,
              speech queue (priority, dedupe, expiry), settings, announcement text      (pure TypeScript)
  output/     SpeechOutput interface -> expo-speech adapter, browser speechSynthesis adapter, "no voice" adapter
  input/      SpeechInput interface  -> expo-speech-recognition adapter (only on Go), "not available" adapter
apps/employee
  VoiceProvider at the root, caption bar, microphone button (only when recognition is available), Voice settings in Profile,
  hidden announcer components for the ride status and the notices
```

Dependencies: `expo-speech` (already in the SDK's tested set) for A6b; `expo-speech-recognition` and `expo-dev-client` only if the spike says
Go. Lockfile changes are additive only (no existing version moves), as agreed for new workspaces. The Android and iOS permission text
(microphone, speech recognition) is added through the module's config plugin, in `apps/employee/app.json` only.

## 10. How it will be tested

| Layer                     | What                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (pure core)          | Intent matching (phrases, names, yes/no, ambiguity, near misses), the menu state machine, confirmation (yes, no, other, silence, timeout, a second command mid-confirmation), the speech queue (priority, dedupe, expiry, interrupt), settings, captions                                                                        |
| Privacy rule              | Every announcement and spoken reading is built from the safe match view, and a test fails if one contains an exact address or coordinates before the reveal                                                                                                                                                                     |
| Adapters                  | A shared contract test run against fakes and against the real adapters' wrappers: speak, stop, voices missing, error, permission denied, recognizer unavailable                                                                                                                                                                 |
| Browser (end to end)      | The Expo web build with the browser's speech synthesis stubbed to record what is spoken: announcements say the right text once, captions match, voice off stays silent, the settings persist, the "not available" message is honest, every flow still works by touch with voice off, and axe scans the caption bar and settings |
| Voice menu in the browser | Only through a **test-only recognizer** that a build flag switches on (a fake that returns scripted phrases), so the menu's flows (accept, decline with confirmation, silence, "which one?", help) are tested without a microphone. The flag is off in every real build                                                         |
| Regression gate           | As for every module: unit, typecheck, lint, format, the full integration suite (optimizer files from Docker), the full browser suite once at the end, an empty diff for the other apps and the golden files, mutation checks (intent parser, confirmation, queue dedupe, privacy rule)                                          |
| Real speech               | **Not automated.** The spike report and a final `docs/voice-report.md` give, per device, what was actually heard and recognized, kept apart from the automated results. Real phones and iOS are not available here, which the report says                                                                                       |

## 11. Splitting A6

| Module  | Content                                                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A6a** | The spike and its report (Android only), on a throwaway branch; only the report is merged. Needs a phone and the Android SDK                                 |
| **A6b** | Voice output: the core, text-to-speech adapters, queue, captions, settings, announcements wired, browser tests. Independent of the spike, so it can go first |
| **A6c** | Voice input: the menu, only if A6a says Go. If not, A6c is replaced by the tap-only fallback text (section 6), which is small                                |

## 12. Risks

| Risk                                                  | Mitigation                                                                                     |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| The recognizer module has no release for Expo SDK 57  | The spike's first step; if there is none, report it and fall back to tap-only                  |
| Recognition works on one phone and not another        | Report per device; offer the menu only where the phone itself reports on-device support        |
| The phone's voice mispronounces names                 | Captions always show the text; nothing depends on the pronunciation                            |
| Two voices at once (screen reader and spoken updates) | Use the screen reader's own announcements when one is running                                  |
| A misheard "yes" confirms the wrong thing             | Read back what will happen, show what was heard, and treat anything but a clear "yes" as no    |
| A test-only recognizer ships by mistake               | A build-time flag that is absent from real builds, with a test that the flag is off by default |

## 13. Questions for review

1. **Phone and tools for the spike.** Do you have an Android phone I can ask you to connect, and is it fine to install the Android SDK on this machine
   (free, several gigabytes)? Without a phone the spike can only be inconclusive.
2. **iOS.** There is no Mac here, so iOS recognition is "not verified" and treated as unavailable. Agreed?
3. **Web.** Recognition off in the browser build (it would use a cloud service), with spoken output on? Agreed?
4. **Push-to-talk only**, no wake word, no always-on microphone. Agreed?
5. **A test-only recognizer** behind a build flag, so the menu can be tested in the browser. Agreed?
6. **Order and split:** A6b (spoken output) first, in parallel with the spike, and A6c only on a **Go**. Agreed?
7. **Spoken updates default to off** until the person turns them on, with captions always on. Agreed, or should they start on?
8. **Which events are spoken** (the table in section 4), and is "read my updates" and "what's my ride" the right pair of reading commands?
9. **Builds:** local development builds only, no cloud build service. Agreed?

## 14. As built: A6b, spoken output

Review answers that apply: iOS recognition is not verified and treated as unavailable; recognition stays off in the web build and
spoken output stays on; push-to-talk only (A6c); spoken updates default to off with captions always on.

**Built.** `packages/voice` (core: queue, captions, settings, wording, output choice; one `expo-speech` adapter, which uses the
browser's speech synthesis on the web, and a silent one), used by `apps/employee` only: a provider that attaches the A5b announcer, a
caption bar, a Voice section on Profile (voice, speak updates, speed, test, recent messages), and two components that watch the
person's rides and notices. `expo-speech` is the one new third-party dependency; the lockfile change is additive only.

**Where it differs from the plan above.**

| Plan                                         | As built                                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| "Your driver has arrived"                    | Not said: a ride has no "arrived" status to hear                                                                             |
| "Accepted."                                  | "You accepted the ride."                                                                                                     |
| Watch the open ride, as the Ride screen does | Watches the person's ride list: a cancelled ride is no longer "open", so watching only the open one could never say so       |
| The same keyed message is never repeated     | Ride messages have no lasting key (matched, released, matched again is all news); a match is keyed by ride and answer window |
| Urgent messages may interrupt                | An urgent message cuts off an ordinary one, never another urgent one                                                         |
| Screen reader: spoken updates go through it  | No second voice on a phone with a screen reader on; Android reads the caption bar (live region), iOS is told by the app      |
| A separate browser adapter                   | Not needed: `expo-speech` covers the browser                                                                                 |

**Limits of what was tested.** The browser tests replace the speech engine with a recorder: they prove what the app asks the device to
say, not how a phone sounds. Nothing was run on a real Android or iOS device, so the native voice, TalkBack and VoiceOver behaviour are
**not verified**. A browser cannot tell whether a screen reader is running, so on the web the app speaks if spoken updates are on.
