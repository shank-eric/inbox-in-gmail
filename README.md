# Inbox for Gmail & Outlook
#### *A fork of Inbox Reborn (formerly Inbox in Gmail)*

Web extension which modifies Gmail™ and Outlook on the web to bring back the features and uncluttered design you knew and loved from Google's discontinued Inbox

## Installing

### This fork (load unpacked)

This fork is not published to any extension store. To install it:
1. Clone this repo and build the extension (see [Development](#development)): `yarn install && yarn build`
2. Chrome or Edge: open `chrome://extensions` (or `edge://extensions`), turn on Developer mode, click "Load unpacked" and pick the `src/` folder
3. Firefox: open `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on..." and pick `src/manifest.json` (temporary add-ons are removed when Firefox restarts)

To update a checkout made before the `yarn update` script existed, do this the first time:
1. `git pull`
2. `corepack enable` (once, on Node 24)
3. `corepack yarn install`
4. `corepack yarn build`
5. Click reload on the extension

From then on, run `yarn update` (pulls, installs and rebuilds) instead of a plain `git pull`, then click reload on the extension. The compiled `src/js` and `src/css` are not committed, so the extension won't load until the build has run.

## Features

- Bundle emails by label and category
- Group emails by date (today, yesterday, this month, etc)
- Mark all as done: the button on a date group's header archives the group (Gmail only). Starred mail stays.
- Clean interface to return to the simplicity of Inbox
- Display emails sent to yourself with subject "Reminder" as reminders
- Colored avatars based on senders name
- Calendar events displayed in a small card, with inline responses
- Optional Reminders section at the top of the Gmail inbox, with a chip showing when each calendar reminder was due
- Optional editing and creating of calendar reminders inside Gmail, through the Google Calendar API (needs a one-time setup)


## Extension Options

Click the extension's icon at the top right of your browser to adjust the behavior of some features:

#### Reminders
This option is used to determine how to treat emails sent to yourself.

- All are treated as reminders. 
- Only emails with a subject containing the word "reminder" are treated as reminders. 
- Leave the emails as they are. (Disable)

#### Gmail's snooze times
Open the popup from a Gmail tab to read, change or reset the morning, afternoon and evening times Gmail's own Snooze menu uses (saved to your Google account).

#### Email Bundling
This option is used to bundle emails by label in the inbox.

- Toggle Enable/Disable

#### Email Avatars
This option will show a circle with the first letter initial of the sender, to the left of the email in your folder.
- Toggle Enable/Disable

#### Row Chips
This option adds small link chips to list rows, and shows Gmail's own Track package and View order buttons on Gmail rows (Gmail hides them in this layout). Off by default.
- Toggle Enable/Disable

#### Reminders section
Gmail only. Shows the calendar reminders that sit loose in the inbox together in a Reminders group above Today, each with a chip showing when it was due (tinted when that day has passed). Reminders filed in a bundle such as Chores stay in their bundle. The due time is read from the email's subject, in English, and a reminder whose subject does not read as a dated time gets no chip. Gmail's own j and k keys follow the order of the list in the page, so they can jump to and from this group. Off by default.
- Toggle Enable/Disable

#### Google Calendar editing
Gmail only, for your own build. Edit on a calendar reminder, and the New reminder button, normally open a Google Calendar popup, because Calendar cannot be shown inside Gmail. With this option on they open a form inside Gmail and save through the Google Calendar API: filled in from the event, with "This reminder only" or "All reminders in the series" for a repeating reminder (the date is not editable for the whole series, and Calendar's "This and following reminders" is not offered; a repeat the form cannot name, such as every other week, shows as "Custom (kept)" and is left alone). Reminders that last all day still open the popup. If anything fails (not signed in, no permission, offline, Google refusing) the form says why and **Open in Calendar** opens the popup as before. Off by default, and needs the one-time setup below. Turning it on asks Chrome for access to `www.googleapis.com`; Google's own Allow window comes the first time you use it.
- Toggle Enable/Disable

##### One-time setup in Google's developer console
Do this signed in to the Google account that owns your Reminders calendar, in a Chrome profile that is signed in to that same account (Google's sign-in window uses the account you choose).
1. Open https://console.cloud.google.com/ and, in the project picker at the top, choose New project. Name it `Inbox reminders`, leave Organization as "No organization", click Create, and make sure that project is selected.
2. Open https://console.cloud.google.com/apis/library/calendar-json.googleapis.com and click Enable on "Google Calendar API".
3. Open https://console.cloud.google.com/auth/overview ("Google Auth Platform") and click Get started. App name `Inbox reminders`, your address as the support email, Next. Audience: External, Next. Your address as the contact email, Next. Tick the agreement, then Continue and Create.
4. In the left menu choose Data Access, then Add or remove scopes. Filter for `calendar.events`, tick only `.../auth/calendar.events` ("View and edit events on all your calendars"), then Update and Save.
5. In the left menu choose Audience. If Publishing status says Testing, click Publish app and Confirm, so it says "In production". (In Testing, Google expires the permission after about 7 days and you would have to Allow again every week.) The app stays unverified, so Google shows "Google hasn't verified this app" when you Allow it: click Advanced, then "Go to Inbox reminders (unsafe)". Do not submit it for verification.
6. Open `chrome://extensions`, turn on Developer mode, and copy this extension's ID (32 letters under its name). In the console choose Clients, then Create client. Application type: Web application. Name `Inbox extension`. Under Authorized redirect URIs click Add URI and enter `https://<extension ID>.chromiumapp.org/` exactly, with the trailing slash and no path. Click Create and copy the Client ID (it ends in `.apps.googleusercontent.com`).
7. In `src/ts/background/calendar.ts`, replace the `CLIENT_ID` constant with that Client ID (keep the edit to your own copy), run `yarn build`, and click Reload on the extension in `chrome://extensions`.
8. Open the extension's options, tick "Edit and create reminders inside Gmail with Google Calendar", and click Allow when Chrome asks. Reload Gmail, click a reminder's pencil, and click Allow in Google's window (step 5's warning). You see that once, until you remove the app at https://myaccount.google.com/permissions.

The extension's ID depends on the folder Chrome loads it from, so keep loading the same folder; a different folder is a different ID and needs its own redirect URI on the client. Google may delete a client that goes unused for a long time; if sign-in later says the client is invalid, repeat step 6 and paste the new ID. This costs nothing and needs no billing.

#### Archive and Delete
This option marks unread mail as read when you archive or delete it, and is on by default. On Gmail it applies to a row's buttons, the e and # keys and sweeps. On Outlook it applies to a row's Archive and Delete buttons and to Shift-click on Archive (which deletes); Outlook's keys and ribbon don't mark mail read yet, and nothing changes in Deleted Items or while Outlook's Unread filter is on.
- Toggle Enable/Disable

#### Quick Actions
This option chooses which buttons appear when you hover a row, on Gmail and Outlook, and in what order, laid out left to right as on a row. By default a Gmail row shows only Archive, Snooze and Label. The Archive view shows Delete, Move to Inbox and Label (no Snooze), Trash shows Snooze, Move to Inbox and Label, and Snoozed adds Move to Inbox. Search results show Move to Inbox on archived and trashed mail, and on snoozed mail when you search in:snoozed. On Outlook a row shows Archive, plus Pin when Outlook offers it. Delete, Mark read and Flag are otherwise hidden. Greyed-out buttons and the Archive view's Snooze are always hidden. Hiding is visual only. Hold Shift over a row and its Delete button takes Archive's place, so Shift-click deletes the mail. On Gmail, Shift also turns the sweep buttons into trash icons, since Shift-click on a sweep deletes the group. Outlook only shows the buttons turned on in Outlook's own settings.

Drag a button between the order and Hidden areas to hide or show it, or focus one and use the arrow keys: Left and Right move it within its area, Down hides it and Up shows it again. Until you reorder them, each site keeps its own order. "Reset to defaults" restores the hidden buttons and each site's own order.


## Needed Gmail™ Settings

Each was switched on a test account and the inbox checked, then put back. Required means the extension breaks without it, recommended means it looks or works best, no effect means nothing changed, not tested means nobody has checked it.

- Settings/General/Hover actions -> Enable hover actions. Required: with it off, rows lose the archive, snooze and label buttons on hover
- Settings/General/Conversation View -> On. Recommended: with it off, a bundle holding a multi-message thread showed as an ordinary row (seen on one bundle)
- Settings/Inbox/Reading pane -> Ticked, position Below inbox. Recommended: Right of inbox also opens mail under its row but the list then shows stars beside the avatars; No split, or unticked, opens mail as a full page
- Settings/General/Personal level indicators -> No indicators. Recommended: Show indicators adds a `>>` column before the sender and pushes the row right
- Density (gear/Quick settings) -> Default. Recommended: file chips under the subject show at Default and not at Comfortable or Compact. Hover buttons work at all three
- Settings/Inbox/Inbox Type -> Default. Recommended. Starred first and Unread first also draw fine (Starred first adds an empty starred section on top; Unread first lists unread bundles in their own section first). Multiple Inboxes breaks it: only the Starred and Drafts panes drew, the inbox rows had no height. Important first and Priority Inbox: not tested
- Settings/Inbox/Importance markers -> No markers. Recommended: Show markers adds an arrow before the sender and shifts the row right, nothing overlaps. Gmail switches this to Show markers by itself when you change the Inbox Type
- Settings/Inbox/Categories -> Only Primary ticked. No effect: with Promotions and Social ticked a tab row appears above the list and the list, bundles and hover buttons still work
- Settings/General/Maximum Page Size -> 100. Recommended: a bundle only holds and counts the mail on the current page, so a small page splits it. Everything else works at 10
- Settings/General/Snippets -> Any. No effect: No snippets only hides the grey preview text

Settings/Advanced/Preview Pane and Settings/Advanced/Multiple Inbox no longer exist; Gmail moved them to Settings/Inbox/Reading pane and the Inbox Type list.


## Needed Outlook Settings

Each was switched on a personal outlook.live.com account (gear, then Mail) and the inbox checked, then put back. Opening a mail under its row was not checked, as the account had no mail of ours to open. Every check was made with Message organization at "Do not group messages"; grouped messages are not tested.

- Reading Pane/Layout -> Fill screen or Bottom. Required: Right drops the extension's list (stock narrow list, no column headings, no Focused/Other tabs). Popout only: not tested
- Message List/Focused Inbox -> Either. No effect: with it on, the Focused and Other tabs take the place of the From heading
- Message List/Message organization -> Do not group messages. Recommended: it was the value for every check. Grouped: not tested
- Message List/Show preview text -> Any. No effect: Off only hides the preview text
- Message List/Text size and spacing -> Any. No effect: Small and Large both draw, Small tightens the rows
- Customize actions/Quick actions -> Tick Archive, Delete and Mark as read or unread (Pin is also ticked here; Move and Flag are off). The extension can only show buttons Outlook draws on the row. Archive is required for the Archive button. Delete is required for the hold-Shift swap, which hides Delete until Shift is held. Mark as read is required for the option that marks mail read when you archive it


## Email Bundling Tips

Disable inbox category tabs:
- Settings Dropdown/Configure Inbox -> Leave only Primary ticked -> Save

Allow default category labels (Promotions, Social, Updates, Forums) to be bundled:
- Settings/Labels/Categories/Show in message List -> Click show for each category

If you'd like a specific label not to be bundled, create a label called 'Unbundled', and nest that label within it.


## Known Issues

- This extension works best in English, because it relies on specific date formats.
- The extension has no dark theme of its own. With Gmail™'s Dark theme some text and icons may be hard to read; for a dark look, the [Dark Reader](https://darkreader.org/) extension is recommended.


## Privacy

- The only network requests it makes go to Google, as you, from your open Gmail™ tab: a contact lookup for sender profile photos (the same lookup Gmail itself uses). Nothing is sent anywhere else.
- Only if you turn on Google Calendar editing: your reminders' titles, times and repeats are read from and saved to `www.googleapis.com/calendar` as you, through a token Chrome keeps (the extension never stores it), and Google's sign-in window comes from `accounts.google.com`.
- This extension does not use any analytics platforms.
- The code is open source, ready for you to audit.

In other words, you are not being tracked, and your data is not sent to any third party. This extension just sits as a layer on top of Gmail™ and Outlook, modifying the style and behavior of the page.


## Development

Requires Node 24+ and Yarn 4 (run `corepack enable` once; the `packageManager` field in `package.json` pins the version).

The scripts are TypeScript in `src/ts`, compiled file for file into `src/js` (the paths `manifest.json` and `options.html` load). `src/js` and `src/css` are build output and are not committed.

- `yarn install` installs the dev tools (Sass, TypeScript, ESLint).
- `yarn build` cleans, compiles `src/scss` into `src/css` and `src/ts` into `src/js`, then stamps the short git sha into `src/build-info.json` (with `-dirty` when tracked files have uncommitted changes); the options popup shows it next to the version. Build before loading the extension.
- `yarn watch` (or `yarn start`) rebuilds the CSS and the scripts on every change. It does not restamp, so the popup keeps the sha of the last full build.
- `yarn update` pulls, installs and rebuilds in one step.
- `yarn lint` lints `src/ts` (`yarn lint:fix` to auto-fix); `yarn typecheck` type-checks without emitting.
- `yarn test` runs the unit tests and the selector smoke test (which skips until page snapshots are saved) with `node --test` on the compiled `src/js`, so build first. `yarn test:browser` runs the ten headless-Chrome case scripts in `scripts/` and needs Chrome; CI doesn't run it.
- CI (`.github/workflows/ci.yml`) runs the install, the Sass build, lint, a real `tsc` compile and `yarn test` on every push and pull request.

Load the `src/` folder as an unpacked extension (see [Installing](#installing)) and reload it after changes.
