# Money Hub

Personal Windows app to track mutual funds and SIPs, stocks, gold and other investments in one place, with live NAVs, an analyzer and a light/dark theme.

Your portfolio data is stored only on your own computer (`%APPDATA%\Money Hub\portfolio.json`). Nothing personal is in this repo.

## Install

Download `Money-Hub-Setup-x.y.z.exe` from the [latest release](https://github.com/Nithin0029/Fund-Tracker/releases/latest) and run it. After that the app keeps itself up to date.

## How updates work

1. The app checks this repo's Releases when it opens and every 4 hours.
2. If there is a newer version it downloads it in the background.
3. A "Version x is ready · Restart" box appears at the bottom of the sidebar. Click it, or just close the app and the update installs then.

## Shipping a new version

Make your changes, then:

```bash
npm test                 # make sure the maths still passes
git add -A
git commit -m "What you changed"
npm version patch        # 2.1.0 -> 2.1.1 (use "minor" for bigger features)
git push --follow-tags
```

Pushing the `v2.1.1` tag starts the **Release** workflow (Actions tab). In about 5 minutes it builds the installer and publishes the release, and every installed copy picks it up.

Shortcut: `npm run release` runs the tests, bumps the patch version and pushes the tag in one go (commit your changes first).

To write "What's new" text, edit the release on GitHub after it's published; the app shows that text in Settings.

## Develop

```bash
npm install
npm start        # run from source (auto-update is off here)
npm test
```
