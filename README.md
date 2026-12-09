# Money Hub

A private, offline-first Windows app for tracking everything you own and owe, built for Indian investors. Mutual funds and SIPs, stocks (Indian and US), FDs, PPF/EPF and small savings, gold by grams, property, vehicles, cash, loans and insurance in one place.

Your data stays only on your computer (`%APPDATA%\Money Hub\portfolio.json`), with automatic daily backups to `Documents\Money Hub Backups` (or a OneDrive / Google Drive folder you pick). No account, no login, no ads, nothing uploaded. The only network calls are for public prices (AMFI via mfapi.in and portal.amfiindia.com, Yahoo Finance) and app updates from this repo.

## What it does

**Investments**
- Mutual funds with live NAVs from AMFI; SIPs logged automatically and marked "assumed" until a CAS confirms them
- CAS PDF import (CAMS / KFintech), password unlocked in memory only
- Each fund compared with an index fund for its own category (Nifty 100, Midcap 150, Smallcap 250, Nifty 500), plus "same money in the index" replay
- XIRR per holding and overall; FIFO capital gains, tax-harvesting amount under the ₹1.25 lakh LTCG limit
- Keep / Review / Consider-exiting board from fixed, transparent rules
- Indian (NSE/BSE) and US stocks, US prices converted to rupees

**Net worth**
- FDs, RDs, bonds, NSC, KVP, SCSS, Post Office schemes: value worked out from the rate and compounding
- PPF, EPF, SSY: opening balance plus regular contributions at the declared rate
- Gold and silver by grams at live prices (international price × USD/INR + India's import duty)
- Property and land (growth rate or your latest valuation), vehicles (depreciation), cash, crypto, ESOPs and more
- Loans with EMI, outstanding balance and interest paid
- Whole-wealth asset mix, "how quickly could you get to it?" liquidity view, net worth by month
- "For my family" PDF listing where everything is, with folio numbers, nominees and policy details

**Planning and habits**
- Goals with on-track status and an emergency fund measured in months of expenses
- Target mix that tells you where new money should go, without selling
- My rules: decide in calm times what you'll do when markets fall; the app shows your own words when it happens
- Decision journal with look-back reminders
- Monthly review: money in, market move, to-do list, data-health check, one idea to learn
- Calendar of SIPs, EMIs, maturities, premiums and tax deadlines, exportable to Google Calendar (.ics)
- Insurance policies with premium reminders
- Windows reminders, privacy mode (Ctrl+H), quick search (Ctrl+K), light and dark themes

## Install

Download `Money-Hub-Setup-x.y.z.exe` from the [latest release](https://github.com/Nithin0029/Fund-Tracker/releases/latest) and run it. After that the app updates itself.

## Shipping a new version

```bash
npm test
git add -A && git commit -m "What changed"
npm version patch        # or minor
git push --follow-tags   # the Release workflow builds and publishes the installer
```

Installed copies download the update in the background and show "Version x is ready · Restart".

## Develop

```bash
npm install
npm start
npm test
```

Code layout: `core.js` (all money maths, no UI, tested in `test/core.test.js`), `analyzer.js` (rule-based findings), `cas.js` (CAS PDF parsing), `app.js` (UI), `main.js` (storage, network, backups, updates).

The findings, action board and example target mixes are information from fixed rules applied to your own data, not investment advice.
