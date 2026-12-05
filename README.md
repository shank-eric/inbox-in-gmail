# Inbox for Gmail & Outlook
#### *A fork of Inbox Reborn (formerly Inbox in Gmail)*

Web extension which modifies Gmail™ and Outlook on the web to bring back the features and uncluttered design you knew and loved from Google's discontinued Inbox

![inbox screenshot](screenshots/inbox%20v0.4.8-3.png)

## Installing

### This fork (load unpacked)

This fork is not published to any extension store. To install it:
1. Clone this repo and build the stylesheets (see [Development](#development)): `yarn install && yarn build`
2. Chrome or Edge: open `chrome://extensions` (or `edge://extensions`), turn on Developer mode, click "Load unpacked" and pick the `src/` folder
3. Firefox: open `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on..." and pick `src/manifest.json` (temporary add-ons are removed when Firefox restarts)

After pulling changes, run `yarn build` again and click reload on the extension.

### The original extension

These store listings are for the original Inbox Reborn extension by its original authors. They do not ship this fork's changes (including Outlook support):
- Chrome Web Store: [Inbox Reborn theme for Gmail™](https://chrome.google.com/webstore/detail/inbox-reborn-theme-for-gm/bkphmihkdbdgedlaflnkhnmnmibffomf)
- Firefox Add-ons: [Inbox in Gmail](https://addons.mozilla.org/firefox/addon/inbox-in-gmail)


## Features

- Bundle emails by label and category
- Group emails by date (today, yesterday, this month, etc)
- Clean interface to return to the simplicity of Inbox
- Display emails sent to yourself with subject "Reminder" as reminders
- Colored avatars based on senders name
- Calendar events displayed in a small card, with inline responses


## Extension Options

![options popup screenshot](screenshots/options%20v0.4.8-2.png)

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

Requires Node 20+ and Yarn 4 (run `corepack enable` once; the `packageManager` field in `package.json` pins the version).

- `yarn install` installs the dev tools (Sass, ESLint).
- `yarn build` compiles `src/scss` into `src/css`, which the extension loads. `src/css` is not committed, so build before loading the extension.
- `yarn watch` (or `yarn start`) rebuilds the CSS on every change.
- `yarn js:lint` lints `src/js` (`yarn js:lint:fix` to auto-fix).

Load the `src/` folder as an unpacked extension (see [Installing](#installing)) and reload it after changes.
