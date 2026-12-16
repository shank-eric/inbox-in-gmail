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
- Clean interface to return to the simplicity of Inbox
- Display emails sent to yourself with subject "Reminder" as reminders
- Colored avatars based on senders name
- Calendar events displayed in a small card, with inline responses


## Extension Options

Click the extension's icon at the top right of your browser to adjust the behavior of some features:

#### Reminders
This option is used to determine how to treat emails sent to yourself.

- All are treated as reminders. 
- Only emails with a subject containing the word "reminder" are treated as reminders. 
- Leave the emails as they are. (Disable)

#### Email Bundling
This option is used to bundle emails by label in the inbox.

- Toggle Enable/Disable

#### Email Avatars
This option will show a circle with the first letter initial of the sender, to the left of the email in your folder.
- Toggle Enable/Disable

#### Row Chips
This option adds small link chips to list rows, and shows Gmail's own Track package and View order buttons on Gmail rows (Gmail hides them in this layout). Off by default.
- Toggle Enable/Disable

#### Archive and Delete
This option marks unread mail as read when you archive or delete it, and is on by default. On Gmail it applies to a row's buttons, the e and # keys and sweeps. On Outlook it applies to a row's Archive and Delete buttons and to Shift-click on Archive (which deletes); Outlook's keys and ribbon don't mark mail read yet, and nothing changes in Deleted Items or while Outlook's Unread filter is on.
- Toggle Enable/Disable

#### Quick Actions
This option chooses which buttons appear when you hover a row, on Gmail and Outlook, and in what order, laid out left to right as on a row. By default a Gmail row shows only Archive, Snooze and Label. The Archive view shows Delete, Move to Inbox and Label (no Snooze), Trash shows Snooze, Move to Inbox and Label, and Snoozed adds Move to Inbox. On Outlook a row shows Archive, plus Pin when Outlook offers it. Delete, Mark read and Flag are otherwise hidden. Greyed-out buttons and the Archive view's Snooze are always hidden. Hiding is visual only. Hold Shift over a row and its Delete button takes Archive's place, so Shift-click deletes the mail. On Gmail, Shift also turns the sweep buttons into trash icons, since Shift-click on a sweep deletes the group. Outlook only shows the buttons turned on in Outlook's own settings.

Drag a button between the order and Hidden areas to hide or show it, or focus one and use the arrow keys: Left and Right move it within its area, Down hides it and Up shows it again. Until you reorder them, each site keeps its own order. "Reset to defaults" restores the hidden buttons and each site's own order.


## Recommended Gmail™ Settings

Using these settings will more closely replicate the visual style of Inbox:

- Settings/Inbox/Categories -> Leave only Primary ticked
- Settings/Inbox/Inbox Type -> Default or Starred First
- Settings/Advanced/Multiple Inbox -> Disabled
- Settings/Advanced/Preview Pane -> Disabled
- Settings/General/Maximum Page Size -> Show 100 conversations per page
- Settings/General/Personal level indicators -> No indicators
- Settings/Inbox/Importance markers -> No markers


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
- CI (`.github/workflows/ci.yml`) runs the install, the Sass build, lint and a real `tsc` compile on every push and pull request.

Load the `src/` folder as an unpacked extension (see [Installing](#installing)) and reload it after changes.
