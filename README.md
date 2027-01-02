# Lifting Tracker

[Open the app](https://lifting-log-workspace-8c41.vercel.app/)

Lifting Tracker is a workout log for people who follow a weekly training plan but sometimes need to change it on the fly. It runs in the browser, saves sets locally and can sync with Google Sheets.

If the gym has no lat pulldown machine, choose **Substitute** and log pull-ups instead. The workout keeps the pull-ups in its history. Next week, the original pulldowns are back on the plan.

## Log a workout

1. Open **Settings** to set up your training days and exercises.
2. In **Train**, select the day and check the session date. Enter weight and reps, then tap the checkmark to log a set and start the rest timer.
3. Use **Substitute** before logging a planned movement, or **Add exercise** for an extra movement. Both apply to the selected session. For weighted bodyweight exercises, enter only the added load.
4. Open **History** to review completed sets. In **Progress**, switch between touch-and-go and paused bench or between conventional and Romanian deadlifts.

The **Body** section records weigh-ins and nutrition. The progress view also supports photos stored in Google Drive.

## Google Sheets

Under **Settings**, create a tracker or choose an existing workbook. Review the tab mapping when using a custom layout. Use **Import workout history** to bring existing sets into the app.

**Add sets to sheet** previews all unsent completed sets across sessions. Check the destination tabs before confirming. If a connection drops mid-write, check the sheet before retrying to avoid duplicates.

| Destination | What gets logged |
| --- | --- |
| Bench | Weight, reps, sets, top-set status and paused status |
| Back Squat, Front Squat, Deadlift, Romanian Deadlift | Lift-specific sets and calculated metrics |
| Accessories | Named exercises, including one-session additions and substitutions |
| Nutrition | Dated weigh-ins and nutrition entries |

The workbook can be customized independently. Extra dashboard layouts, charts and analysis tabs in individual workbooks are separate from the starter template.

### How to read the numbers

- **Estimated one-rep max (e1RM)** uses load and repetitions. The app treats a single as the recorded load and estimates sets of 2–15 reps. It leaves higher-rep sets out of the estimate.
- **External volume** is load × reps × sets. Two sets of eight pull-ups at bodyweight add two sets and 16 reps with zero external volume.
- **Imported sets** are matched against local records by date, exercise or variant, load and reps. The app preserves repeated occurrences when reconciling grouped spreadsheet rows.

## Run locally

Use Node.js and Python 3 from the repository root. The static build uses Node’s built-in file system module.

```sh
node build.cjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

Open [localhost:8000](http://localhost:8000). Rebuild after editing source files. The static server is suitable for local UI checks. It does not emulate Vercel functions, authentication rewrites or hosted integrations.

For a separate deployment, configure Firebase Authentication and Firestore for your project, authorize the deployment origin with Google OAuth, and review the Firebase configuration and authentication rewrite. Use a test account and a separate spreadsheet when testing sync.

## Repository guide

| Path | Responsibility |
| --- | --- |
| `app.js` | Session state, IndexedDB persistence, workout screens, history and Sheets integration |
| `data.js`, `build.cjs` | Starter exercises and generation of the browser-ready program data |
| `sync.js`, `firebase-config.js` | Sign-in and cloud workspace sync |
| `photos.js` | Progress photo integration |
| `plan.js`, `foods.json`, `recipes.js` | Nutrition planning, food data and recipes |
| `index.html`, `style.css` | App shell and layout |
| `sw.js`, `manifest.webmanifest` | Offline asset caching and installation |
| `api/tracker.js` | Google Sheets tracker template and layout |
| `vercel.json` | Deployment build, output directory and auth routing |

Vercel runs `node build.cjs` and serves `public/`. Edit the source files at the repository root. The build regenerates the files in `public/`.

## Before merging

- Run `node --check app.js` and `node build.cjs`.
- Log an extra exercise, reload, then switch to the same weekday next week. Check that only the original session contains the extra exercise.
- Log one paused set and one touch-and-go set. Confirm that the Progress controls separate them.
- Sync a test workout and import it again. Check that the total set count stays the same.
- Keep real workout exports, photos, access tokens and service credentials out of commits. Use **Settings → Export backup** before testing changes to storage or sync.
